import { CloudOff, CloudUpload, LogOut, RefreshCw, UserRound } from 'lucide-react';
import { useRef, useState } from 'react';
import { signOut, useAuth, useIsGuest } from '../auth';
import { openAccountPanel } from './AccountPanel';
import { motion } from '../motion';
import {
  clearLocalWorkspace,
  hasUnsyncedChanges,
  stopSync,
  syncNow,
  useSync,
  type SyncStatus,
} from '../sync';
import { Presence } from './Motion';
import { Menu } from './ui';

const statusText: Record<SyncStatus, string> = {
  idle: 'Not syncing',
  loading: 'Loading your canvases…',
  syncing: 'Syncing…',
  saved: 'All changes synced',
  offline: 'Offline: changes are kept on this device',
  error: 'Sync problem: changes are kept on this device',
};

/** Header avatar with the signed-in email, sync status and Sign out (hosted mode only). */
export function AccountMenu() {
  const email = useAuth((s) => s.session?.user.email ?? '');
  const guest = useIsGuest();
  const sync = useSync();
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [warning, setWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const initial = guest ? 'G' : (email.trim()[0] || '?').toUpperCase();
  const label = guest ? 'Guest' : email;
  const open = () => {
    const box = button.current!.getBoundingClientRect();
    setWarning(false);
    setMenu({ x: box.right - 280, y: box.bottom + 8 });
  };
  const leave = async (force: boolean) => {
    setBusy(true);
    try {
      await syncNow();
    } catch {
      /* Reported below through hasUnsyncedChanges. */
    }
    if (!force && hasUnsyncedChanges()) {
      setBusy(false);
      setWarning(true);
      return;
    }
    clearLocalWorkspace();
    stopSync();
    await signOut();
    window.location.replace('/');
  };
  return (
    <>
      {guest && (
        <button
          type="button"
          className="sync-cta"
          aria-label="Sign in to sync"
          title="Sign in to sync"
          onClick={() => useAuth.setState({ signInOpen: true })}
        >
          <CloudUpload size={18} aria-hidden="true" />
          <span>Sign in to sync</span>
        </button>
      )}
      <button
        ref={button}
        type="button"
        className="icon-button account-button"
        aria-label={guest ? 'Account: guest' : email ? `Account: ${email}` : 'Account'}
        title={label || 'Account'}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        onClick={() => (menu ? setMenu(null) : open())}
      >
        <span className="account-avatar" data-guest={guest} aria-hidden="true">
          {guest ? <UserRound size={18} /> : initial}
        </span>
        {!guest && (sync.status === 'offline' || sync.status === 'error') && (
          <span className="account-badge" aria-hidden="true" />
        )}
      </button>
      <Presence duration={motion.spatial.fast.duration}>
        {menu && (
          <Menu
            x={menu.x}
            y={menu.y}
            label="Account"
            className="account-menu"
            onClose={() => setMenu(null)}
          >
            <div className="account-summary">
              <span
                className="account-avatar account-avatar-large"
                data-guest={guest}
                aria-hidden="true"
              >
                {guest ? <UserRound size={20} /> : initial}
              </span>
              <span className="account-identity">
                <span className="account-email">{guest ? 'Guest' : email || 'Signed in'}</span>
                <span className="account-sync" role="status">
                  {guest
                    ? 'Canvases stay on this device'
                    : sync.message && sync.status !== 'saved'
                      ? sync.message
                      : statusText[sync.status]}
                </span>
              </span>
            </div>
            {guest && (
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  useAuth.setState({ signInOpen: true });
                }}
              >
                <CloudUpload size={18} /> Sign in to sync
              </button>
            )}
            <button
              role="menuitem"
              onClick={() => {
                setMenu(null);
                openAccountPanel();
              }}
            >
              <UserRound size={18} /> Account
            </button>
            {!guest && (sync.status === 'offline' || sync.status === 'error') && (
              <button role="menuitem" onClick={() => void syncNow().catch(() => {})}>
                <RefreshCw size={18} /> Sync now
              </button>
            )}
            {warning && (
              <p className="account-warning" role="alert">
                <CloudOff size={18} aria-hidden="true" />
                Some changes have not reached the server. Signing out removes them from this device.
              </p>
            )}
            {!guest && (
              <button
                role="menuitem"
                className={warning ? 'danger' : undefined}
                disabled={busy}
                onClick={() => void leave(warning)}
              >
                <LogOut size={18} />{' '}
                {warning ? 'Sign out anyway' : busy ? 'Signing out…' : 'Sign out'}
              </button>
            )}
          </Menu>
        )}
      </Presence>
    </>
  );
}
