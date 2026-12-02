import { useState } from 'react';
import { friendlyError } from '../errorMessage';
import { useStore } from '../store';
import { useWorkspacePanels } from '../workspacePanels';
import { copyText } from './ChatContent';

function openModels() {
  useStore.setState({ modelsOpen: true });
  requestAnimationFrame(() => useWorkspacePanels.getState().raiseKind('models'));
}

/**
 * A failed model call: one plain sentence with a next step, and the provider's own text tucked
 * behind "Details" for copying. Used by the card and by the message bar.
 */
export function ErrorNotice({
  error,
  onRetry,
  className = '',
}: {
  error: string;
  onRetry?: () => void;
  className?: string;
}) {
  const info = friendlyError(error);
  const [copied, setCopied] = useState(false);
  return (
    <div role="alert" className={`error-notice nodrag nopan ${className}`} data-kind={info.kind}>
      <p className="error-title">{info.title}</p>
      {info.hint && <p className="error-hint">{info.hint}</p>}
      {(info.action === 'models' || onRetry) && (
        <div className="error-actions">
          {info.action === 'models' && (
            <button type="button" onClick={openModels}>
              Open Models
            </button>
          )}
          {onRetry && (
            <button type="button" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      )}
      {info.details && (
        <details className="error-details">
          <summary>Details</summary>
          <pre>{error}</pre>
          <button
            type="button"
            onClick={async () => {
              if (await copyText(error)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }
            }}
          >
            {copied ? 'Copied' : 'Copy details'}
          </button>
        </details>
      )}
    </div>
  );
}
