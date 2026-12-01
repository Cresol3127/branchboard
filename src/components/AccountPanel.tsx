import type { UserIdentity } from '@supabase/supabase-js';
import {
  Download,
  KeyRound,
  Link2,
  LogOut,
  ShieldAlert,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { create } from 'zustand';
import { apiFetch } from '../api';
import {
  identities as loadIdentities,
  oauthProviders,
  signIn,
  signOut,
  unlinkIdentity,
  useAuth,
  useIsGuest,
} from '../auth';
import { workspaceBackup } from '../store';
import { clearLocalWorkspace, forgetAccountOnDevice, stopSync, syncNow, useSync } from '../sync';
import { ProviderGlyph } from './SignIn';
import { Modal } from './ui';

/** Whether the Account panel is open (hosted mode only). */
export const useAccountPanel = create<{ open: boolean }>(() => ({ open: false }));
export const openAccountPanel = () => useAccountPanel.setState({ open: true });

const providerName: Record<string, string> = { google: 'Google', github: 'GitHub', email: 'Email' };
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SignInMethods({ guest, email }: { guest: boolean; email: string }) {
  const [list, setList] = useState<UserIdentity[] | null>(null);
  const [message, setMessage] = useState('');
  const pending = useAuth((s) => s.pending);
  const refresh = useCallback(() => void loadIdentities().then(setList), []);
  useEffect(refresh, [refresh]);
  const linked = new Set((list ?? []).map((i) => i.provider));
  return (
    <section className="account-section" aria-labelledby="account-methods">
      <h3 id="account-methods">{guest ? 'Create an account with' : 'Sign-in methods'}</h3>
      <ul className="account-list">
        {(list ?? []).map((identity) => (
          <li key={identity.identity_id} className="account-row">
            <span className="account-row-icon" aria-hidden="true">
              {identity.provider === 'google' || identity.provider === 'github' ? (
                <ProviderGlyph id={identity.provider} />
              ) : (
                <KeyRound size={18} />
              )}
            </span>
            <span className="account-row-text">
              <strong>{providerName[identity.provider] ?? identity.provider}</strong>
              <span>
                {(identity.identity_data?.email as string | undefined) ?? email}
                {identity.created_at
                  ? `, linked ${dateFormat.format(new Date(identity.created_at))}`
                  : ''}
              </span>
            </span>
            {(list ?? []).length > 1 && (
              <button
                type="button"
                className="auth-text-button"
                disabled={pending !== null}
                aria-label={`Unlink ${providerName[identity.provider] ?? identity.provider}`}
                onClick={async () => {
                  const result = await unlinkIdentity(identity);
                  setMessage(result.ok ? 'Sign-in method removed.' : result.error);
                  refresh();
                }}
              >
                <Unlink size={16} aria-hidden="true" /> Unlink
              </button>
            )}
          </li>
        ))}
        {list === null && <li className="account-row account-loading">Loading…</li>}
        {oauthProviders
          .filter((p) => list !== null && !linked.has(p.id))
          .map((provider) => (
            <li key={provider.id} className="account-row">
              <span className="account-row-icon" aria-hidden="true">
                <ProviderGlyph id={provider.id} />
              </span>
              <span className="account-row-text">
                <strong>{provider.name}</strong>
                <span>Not linked</span>
              </span>
              <button
                type="button"
                className="auth-tonal"
                disabled={pending !== null}
                onClick={async () => {
                  const result = await signIn(provider.id, { link: true });
                  if (!result.ok) setMessage(result.error);
                }}
              >
                <Link2 size={16} aria-hidden="true" /> Link
              </button>
            </li>
          ))}
      </ul>
      {message && (
        <p className="account-message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

function DangerZone({ guest, email, userId }: { guest: boolean; email: string; userId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputId = useId();
  const phrase = guest || !email ? 'delete' : email;
  return (
    <section className="account-section account-danger" aria-labelledby="account-danger">
      <h3 id="account-danger">{guest ? 'Delete guest data' : 'Delete account'}</h3>
      <p className="account-hint">
        {guest
          ? 'Removes your saved keys from the server and the canvases on this device. This cannot be undone.'
          : 'Permanently deletes your account, synced canvases and saved API keys. Export your data first if you want a copy. This cannot be undone.'}
      </p>
      {!confirming ? (
        <button type="button" className="auth-danger" onClick={() => setConfirming(true)}>
          <Trash2 size={16} aria-hidden="true" /> {guest ? 'Delete guest data' : 'Delete account'}
        </button>
      ) : (
        <form
          className="account-confirm"
          onSubmit={async (event) => {
            event.preventDefault();
            if (typed.trim().toLowerCase() !== phrase.toLowerCase()) return;
            setBusy(true);
            setError('');
            const response = await apiFetch('/api/account', { method: 'DELETE' }).catch(() => null);
            if (!response?.ok) {
              const body = await response?.json().catch(() => null);
              setError(body?.error || 'The account could not be deleted. Please retry.');
              setBusy(false);
              return;
            }
            forgetAccountOnDevice(userId);
            stopSync();
            await signOut();
            window.location.replace('/?deleted=1');
          }}
        >
          <label htmlFor={inputId}>
            Type <strong>{phrase}</strong> to confirm
          </label>
          <input
            id={inputId}
            value={typed}
            autoComplete="off"
            onChange={(event) => setTyped(event.target.value)}
          />
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <div className="auth-row">
            <button
              type="submit"
              className="auth-danger"
              disabled={busy || typed.trim().toLowerCase() !== phrase.toLowerCase()}
            >
              <ShieldAlert size={16} aria-hidden="true" />
              {busy ? 'Deleting…' : 'Delete permanently'}
            </button>
            <button
              type="button"
              className="auth-text-button"
              onClick={() => {
                setConfirming(false);
                setTyped('');
                setError('');
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Account settings (hosted mode): profile, sign-in methods, data and danger zone. */
export function AccountPanel() {
  const session = useAuth((s) => s.session);
  const notice = useAuth((s) => s.notice);
  const user = session?.user;
  const guest = useIsGuest();
  const sync = useSync();
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  if (!user) return null;
  const email = user.email ?? '';
  const initial = guest ? 'G' : (email.trim()[0] || '?').toUpperCase();
  const close = () => useAccountPanel.setState({ open: false });
  return (
    <Modal
      title="Account"
      kind="account"
      className="settings-dialog account-dialog"
      onClose={close}
    >
      <div className="dialog-body account-body">
        <section className="account-profile" aria-label="Profile">
          <span className="account-avatar account-avatar-xl" aria-hidden="true">
            {initial}
          </span>
          <div>
            <h2>{guest ? 'Guest' : email}</h2>
            <p>
              {guest
                ? 'Canvases stay on this device'
                : `Member since ${dateFormat.format(new Date(user.created_at))}`}
            </p>
            {!guest && (
              <p className="account-sync-line" role="status">
                {sync.status === 'saved' && sync.lastSynced
                  ? `All canvases synced at ${timeFormat.format(sync.lastSynced)}`
                  : sync.status === 'syncing'
                    ? 'Syncing…'
                    : sync.message || 'Sync is ready'}
              </p>
            )}
          </div>
        </section>

        {notice && (
          <p className="auth-notice" role="status">
            {notice}
          </p>
        )}

        <SignInMethods guest={guest} email={email} />

        <section className="account-section" aria-labelledby="account-data">
          <h3 id="account-data">Your data</h3>
          <div className="account-row">
            <span className="account-row-icon" aria-hidden="true">
              <Download size={18} />
            </span>
            <span className="account-row-text">
              <strong>Export my data</strong>
              <span>All canvases, folders and snapshots as one file. Never includes API keys.</span>
            </span>
            <button
              type="button"
              className="auth-tonal"
              disabled={busy !== ''}
              onClick={async () => {
                setBusy('export');
                if (!guest) await syncNow().catch(() => {});
                download('branchboard-my-data.json', JSON.stringify(workspaceBackup(), null, 2));
                setBusy('');
                setMessage('Your data was downloaded.');
              }}
            >
              Export
            </button>
          </div>
          {!guest && (
            <div className="account-row">
              <span className="account-row-icon" aria-hidden="true">
                <LogOut size={18} />
              </span>
              <span className="account-row-text">
                <strong>Sign out everywhere</strong>
                <span>Ends your session on every device, including this one.</span>
              </span>
              <button
                type="button"
                className="auth-tonal"
                disabled={busy !== ''}
                onClick={async () => {
                  setBusy('global');
                  await syncNow().catch(() => {});
                  clearLocalWorkspace();
                  stopSync();
                  await signOut('global');
                  window.location.replace('/');
                }}
              >
                {busy === 'global' ? 'Signing out…' : 'Sign out all'}
              </button>
            </div>
          )}
          {message && (
            <p className="account-message" role="status">
              {message}
            </p>
          )}
        </section>

        <DangerZone guest={guest} email={email} userId={user.id} />
      </div>
    </Modal>
  );
}
