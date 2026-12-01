import type { Board, BoardNode } from './types';

/**
 * A small canvas that shows what cards can do. It holds notes that explain themselves and
 * empty conversation cards wired the way real work gets wired: a note feeding a card, a
 * balanced fan of branches, a card that merges three parents, and a note far across the
 * canvas feeding it too. There are no sample answers: ask in any card to try it for real.
 */
export function sampleBoard(newId: () => string = () => crypto.randomUUID()): Board {
  const size = { chat: { width: 340, height: 320 }, note: { width: 340, height: 260 } };
  const node = (
    type: 'chat' | 'note',
    x: number,
    y: number,
    title: string,
    note = '',
    color = type === 'note' ? 'amber' : 'purple',
  ): BoardNode => ({
    id: newId(),
    type,
    position: { x, y },
    style: size[type],
    data: { title, color, messages: [], note },
  });
  const context = node(
    'note',
    0,
    0,
    '1. Notes are context',
    'A note holds background for your thinking.\n\nConnect it to a card (card menu, Connect to another card) and that card uses the note as context. It can sit anywhere on the canvas.',
  );
  const start = node('chat', 440, 0, '2. Ask here');
  const branching = node(
    'note',
    880,
    0,
    '3. Branch, don’t scroll',
    'Each card holds one question. Answer a card, then ask again to branch from it, or press Branch on a card.\n\nA branch sees its parent’s whole history. Siblings fan out evenly below.',
    'sage',
  );
  const first = node('chat', 40, 400, 'A branch');
  const second = node('chat', 440, 400, 'Another angle');
  const third = node('chat', 840, 400, 'A third angle');
  const merged = node('chat', 440, 800, 'Merge · A branch + Another angle + A third angle');
  const merging = node(
    'note',
    880,
    800,
    '4. Merge what works',
    'Press Merge on any cards to mark them. Confirm in the small overlay and one new card appears that sees all of them.\n\nThis card already has three parents.',
    'sage',
  );
  const far = node(
    'note',
    1300,
    400,
    '5. Far away still counts',
    'Connections reach across the canvas. This note feeds the merged card at the bottom.\n\nOnce a card has an answer, its connections lock: the answer was built from them.',
    'blue',
  );
  const link = (source: BoardNode, target: BoardNode) => ({
    id: newId(),
    source: source.id,
    target: target.id,
  });
  return {
    id: newId(),
    name: 'Sample canvas',
    nodes: [context, start, branching, first, second, third, merged, merging, far],
    edges: [
      link(context, start),
      link(start, first),
      link(start, second),
      link(start, third),
      link(first, merged),
      link(second, merged),
      link(third, merged),
      link(far, merged),
    ],
    updatedAt: Date.now(),
    createdAt: Date.now(),
  };
}
