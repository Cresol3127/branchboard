import { create } from 'zustand';

/**
 * Cards marked for merging. Marking is cheap and reversible: each card has a Merge button, and
 * a small overlay confirms before one new empty card is created under all of them. The basket
 * belongs to one canvas and is cleared when the canvas changes.
 */
type MergeBasket = {
  boardId: string | null;
  marked: string[];
  toggle: (boardId: string, id: string) => void;
  remove: (id: string) => void;
  /** Drop ids that no longer exist (deleted cards). */
  keepOnly: (ids: Set<string>) => void;
  clear: () => void;
};

export const useMergeBasket = create<MergeBasket>((set) => ({
  boardId: null,
  marked: [],
  toggle: (boardId, id) =>
    set((s) => {
      const base = s.boardId === boardId ? s.marked : [];
      return {
        boardId,
        marked: base.includes(id) ? base.filter((m) => m !== id) : [...base, id],
      };
    }),
  remove: (id) => set((s) => ({ marked: s.marked.filter((m) => m !== id) })),
  keepOnly: (ids) =>
    set((s) =>
      s.marked.every((id) => ids.has(id)) ? s : { marked: s.marked.filter((id) => ids.has(id)) },
    ),
  clear: () => set({ boardId: null, marked: [] }),
}));
