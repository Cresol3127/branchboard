import { GitCompare } from 'lucide-react';
import { resolveConflict, useSync, type SyncConflict } from '../sync';
import { AuthSplash } from './SignIn';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

function Conflict({ conflict }: { conflict: SyncConflict }) {
  const { mine, theirs } = conflict;
  return (
    <li className="conflict-item">
      <h2>{conflict.name}</h2>
      <p>
        <strong>Other device:</strong> {cards(theirs.cards)}, edited {when.format(theirs.updatedAt)}
        <br />
        <strong>This device:</strong> {cards(mine.cards)}, edited {when.format(mine.updatedAt)}
      </p>
      <div className="auth-row">
        <button
          type="button"
          className="auth-tonal"
          aria-label={`Use this device's version of ${conflict.name}`}
          onClick={() => resolveConflict(conflict.copyId, 'mine')}
        >
          Use this device
        </button>
        <button
          type="button"
          className="auth-tonal"
          aria-label={`Use the other device's version of ${conflict.name}`}
          onClick={() => resolveConflict(conflict.copyId, 'theirs')}
        >
          Use other device
        </button>
        <button
          type="button"
          className="auth-text-button"
          aria-label={`Keep both versions of ${conflict.name}`}
          onClick={() => resolveConflict(conflict.copyId, 'both')}
        >
          Keep both
        </button>
      </div>
    </li>
  );
}

/** Shown right after sign-in or a sync when a canvas was changed on two devices. */
export function SyncConflicts() {
  const conflicts = useSync((s) => s.conflicts);
  if (!conflicts.length) return null;
  return (
    <AuthSplash
      message={
        conflicts.length === 1
          ? 'A canvas was changed on two devices. Nothing was lost: choose which version to keep.'
          : `${conflicts.length} canvases were changed on two devices. Nothing was lost: choose which version to keep.`
      }
    >
      <ul className="conflict-list" aria-label="Canvases with conflicting changes">
        {conflicts.map((c) => (
          <Conflict key={c.copyId} conflict={c} />
        ))}
      </ul>
      <div className="auth-row">
        <button
          type="button"
          className="auth-text-button"
          onClick={() => conflicts.forEach((c) => resolveConflict(c.copyId, 'both'))}
        >
          <GitCompare size={16} aria-hidden="true" /> Keep both for all
        </button>
      </div>
    </AuthSplash>
  );
}
