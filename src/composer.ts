import type { Board, BoardNode } from './types';

export type ComposerTarget =
  { kind: 'new' } | { kind: 'choose' } | { kind: 'chat'; node: BoardNode };

export function composerTarget(board: Board): ComposerTarget {
  const selected = board.nodes.filter((node) => node.selected);
  if (selected.length > 1) return { kind: 'choose' };
  const node = selected[0];
  return node?.type === 'chat' ? { kind: 'chat', node } : { kind: 'new' };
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
