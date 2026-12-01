import type { Board, BoardNode } from './types';

/**
 * The three-card canvas new workspaces used to open with. Real builds start empty; only
 * Playwright's dev server (VITE_E2E_LEGACY_WELCOME=1) starts here, because most end-to-end
 * specs were written against it. `/?empty-start` opts out. The branch compiles away when the
 * variable is not set.
 */
export const useLegacyWelcome = () =>
  import.meta.env.VITE_E2E_LEGACY_WELCOME === '1' &&
  typeof location !== 'undefined' &&
  !new URLSearchParams(location.search).has('empty-start');

export function legacyWelcome(board: Board, uid: () => string): Board {
  const node = (
    type: 'chat' | 'note',
    x: number,
    y: number,
    title: string,
    color: string,
    note = '',
  ): BoardNode => ({
    id: uid(),
    type,
    position: { x, y },
    style: { width: 340, height: type === 'note' ? 260 : 320 },
    data: { title, color, messages: [], note },
  });
  const chat = node('chat', 500, 40, 'Where ideas begin', 'purple');
  const context = node(
    'note',
    40,
    40,
    'A little context',
    'amber',
    'A note holds the background for your thinking.\n\nFollow the connection → this conversation can use this note as context.',
  );
  const tip = node(
    'note',
    500,
    500,
    'Make it your own',
    'sage',
    'Drag any card to make space. Double-click the canvas for a new thought.\n\nPress / to write · Ctrl / ⌘ K for commands.',
  );
  return {
    ...board,
    nodes: [chat, context, tip],
    edges: [{ id: uid(), source: context.id, target: chat.id }],
  };
}
