import type { Board, BoardNode } from './types';

export type ComposerTarget =
  | { kind: 'new' }
  | { kind: 'choose' }
  | { kind: 'chat'; node: BoardNode }
  | { kind: 'merge'; nodes: [BoardNode, BoardNode] };

/**
 * Where the message bar sends. Two selected cards that both have something to say
 * (answered conversations or written notes) become a merge-and-ask: one request into one
 * new child card, never a broadcast. Any other multi-selection needs an explicit choice.
 */
export function composerTarget(
  board: Board,
  streaming: Record<string, boolean> = {},
): ComposerTarget {
  const selected = board.nodes.filter((node) => node.selected);
  if (selected.length > 1) {
    const merging =
      selected.length === 2 &&
      !Object.values(streaming).some(Boolean) &&
      selected.every(
        (node) =>
          (node.type === 'note' && Boolean(node.data.note?.trim())) ||
          (isUsedConversation(node) && !awaitsReply(node)),
      );
    return merging
      ? { kind: 'merge', nodes: selected as [BoardNode, BoardNode] }
      : { kind: 'choose' };
  }
  const node = selected[0];
  return node?.type === 'chat' ? { kind: 'chat', node } : { kind: 'new' };
}

/** The draft/model key for a target: a card id, a merge pair, or null for a new card. */
export function destinationId(target: ComposerTarget): string | null {
  if (target.kind === 'chat') return target.node.id;
  if (target.kind === 'merge')
    return `merge:${target.nodes
      .map((n) => n.id)
      .sort()
      .join(',')}`;
  return null;
}

export const draftKey = (boardId: string, nodeId: string | null) =>
  JSON.stringify([boardId, nodeId]);

/**
 * One question per card: once a conversation card holds a user turn, a new message
 * becomes a branch (a child card) instead of a second turn in the same card.
 */
export const isUsedConversation = (node: Pick<BoardNode, 'type' | 'data'>) =>
  node.type === 'chat' && node.data.messages.some((m) => m.role === 'user');

/** A used card whose last turn is an unanswered question cannot be branched from yet. */
export const awaitsReply = (node: Pick<BoardNode, 'data'>) =>
  node.data.messages.at(-1)?.role === 'user';

/** Parse a draft key back into its board and destination; null for anything unrecognised. */
function parseDraftKey(key: string): { boardId: string; nodeId: string | null } | null {
  try {
    const [boardId, nodeId] = JSON.parse(key);
    return typeof boardId === 'string' && (nodeId === null || typeof nodeId === 'string')
      ? { boardId, nodeId }
      : null;
  } catch {
    return null;
  }
}

/**
 * A draft follows the person: when the destination changes (Branch, another card, a new
 * conversation) the text moves to the new destination, unless that destination already has its
 * own draft, which is never touched. Returns the same object when nothing moves.
 */
export function carryDraft(
  drafts: Record<string, string>,
  boardId: string,
  from: string | null,
  to: string | null,
): Record<string, string> {
  if (from === to) return drafts;
  const fromKey = draftKey(boardId, from);
  const toKey = draftKey(boardId, to);
  if (!drafts[fromKey] || drafts[toKey]) return drafts;
  const { [fromKey]: text, ...rest } = drafts;
  return { ...rest, [toKey]: text };
}

/** Drop drafts whose board or card no longer exists (deleted cards, merged pairs, old canvases). */
export function pruneDrafts(
  drafts: Record<string, string>,
  boards: Pick<Board, 'id' | 'nodes'>[],
): Record<string, string> {
  const ids = new Map(boards.map((b) => [b.id, new Set(b.nodes.map((n) => n.id))]));
  let changed = false;
  const kept: Record<string, string> = {};
  for (const [key, text] of Object.entries(drafts)) {
    const parsed = parseDraftKey(key);
    const nodes = parsed && ids.get(parsed.boardId);
    const alive =
      nodes &&
      (parsed.nodeId === null ||
        (parsed.nodeId.startsWith('merge:')
          ? parsed.nodeId
              .slice(6)
              .split(',')
              .every((id) => nodes.has(id))
          : nodes.has(parsed.nodeId)));
    if (alive) kept[key] = text;
    else changed = true;
  }
  return changed ? kept : drafts;
}

export const DRAFTS_KEY = 'branchboard.drafts.v1';

/** Drafts saved on this device (never synced, exported or part of undo). */
export function loadDrafts(boards: Pick<Board, 'id' | 'nodes'>[]): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(DRAFTS_KEY) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const drafts = Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === 'string' && entry[1].length > 0 && entry[1].length <= 100_000,
      ),
    );
    return pruneDrafts(drafts, boards);
  } catch {
    return {};
  }
}

export function saveDrafts(drafts: Record<string, string>) {
  try {
    if (Object.keys(drafts).length) localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    else localStorage.removeItem(DRAFTS_KEY);
  } catch {
    /* Drafts are a convenience: storage being full or blocked is not worth an error. */
  }
}
