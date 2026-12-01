import { GitMerge, X } from 'lucide-react';
import { useEffect } from 'react';
import { nodeLabel } from '../nodeLabel';
import { useMergeBasket } from '../mergeBasket';
import { currentBoard, useStore } from '../store';

/** Confirmation for merging marked cards: one new empty card that sees all of them. */
export function MergeBasket() {
  const { marked, boardId } = useMergeBasket();
  const board = useStore(currentBoard);
  const generating = useStore((s) => Object.values(s.streaming).some(Boolean));
  const clear = useMergeBasket((s) => s.clear);
  // Switching canvases, or deleting a marked card, quietly updates the basket.
  useEffect(() => {
    if (boardId && boardId !== board.id) clear();
    else useMergeBasket.getState().keepOnly(new Set(board.nodes.map((n) => n.id)));
  }, [board, boardId, clear]);
  useEffect(() => {
    if (!marked.length) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) clear();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [marked.length, clear]);
  const cards = marked
    .map((id) => board.nodes.find((n) => n.id === id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));
  if (boardId !== board.id || !cards.length) return null;
  const merge = () => {
    const id = useStore.getState().mergeCards(cards.map((n) => n.id));
    if (!id) return;
    clear();
    useStore.setState({
      historyTarget: { boardId: board.id, nodeId: id, focus: false, reveal: true },
    });
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.unified-composer textarea')?.focus(),
    );
  };
  return (
    <section className="merge-basket nodrag nopan" role="region" aria-label="Merge cards">
      <p className="merge-basket-hint" role="status">
        {cards.length < 2
          ? 'Mark one more card to merge.'
          : 'The new card will see all marked cards.'}
      </p>
      <ul className="merge-basket-chips">
        {cards.map((n) => (
          <li key={n.id}>
            <span>{nodeLabel(n)}</span>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${nodeLabel(n)} from merge`}
              onClick={() => useMergeBasket.getState().remove(n.id)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="merge-basket-actions">
        <button type="button" className="auth-text-button" onClick={clear}>
          Cancel
        </button>
        <button
          type="button"
          className="auth-primary"
          disabled={cards.length < 2 || generating}
          onClick={merge}
        >
          <GitMerge size={16} aria-hidden="true" />
          Merge {cards.length} cards
        </button>
      </div>
    </section>
  );
}
