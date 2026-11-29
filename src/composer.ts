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
