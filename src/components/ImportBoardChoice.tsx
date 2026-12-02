import { useStore } from '../store';
import { Modal } from './ui';

/**
 * A board backup holds one canvas (a whole canvas, or just the cards someone exported from a
 * selection). Say where it goes: into the canvas that is open, or as a canvas of its own.
 */
export function ImportBoardChoice({ board, onClose }: { board: unknown; onClose: () => void }) {
  const count = Array.isArray((board as { nodes?: unknown })?.nodes)
    ? (board as { nodes: unknown[] }).nodes.length
    : 0;
  const run = (action: () => unknown) => {
    try {
      action();
    } catch (error) {
      useStore.setState({ toast: error instanceof Error ? error.message : 'Import failed.' });
    }
    onClose();
  };
  return (
    <Modal title="Import board backup" kind="import" className="import-choice" onClose={onClose}>
      <p>
        This backup has {count} {count === 1 ? 'card' : 'cards'}. Where should they go?
      </p>
      <div className="auth-row">
        <button
          type="button"
          data-autofocus
          className="auth-primary"
          onClick={() => run(() => useStore.getState().importIntoBoard(board))}
        >
          Add to this canvas
        </button>
        <button
          type="button"
          className="auth-tonal"
          onClick={() => run(() => useStore.getState().importBoard(board))}
        >
          As a new canvas
        </button>
        <button type="button" className="auth-text-button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
