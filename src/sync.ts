import { create } from 'zustand';
import { tokenClaim } from './jwtClaim';
import { supabase } from './auth';
import { emptyOrganization, validateOrganization } from './organization';
import { saveWorkspace, stopWorkspaceSaving, useStore, validateBoard } from './store';
import {
  boardHash,
  hashText,
  reconcile,
  syncedBoard,
  type Known,
  type RemoteBoard,
} from './syncCore';
import type { Json } from './supabase.types';
import type { Board, WorkspaceOrganization } from './types';

/**
 * Hosted board sync. The browser keeps a local copy (fast start, offline edits) and syncs it with
 * the signed-in user's rows in Supabase, which RLS restricts to that user. Boards use a revision
 * check so concurrent edits from two devices produce a conflict copy instead of a lost edit.
 * Organization and the open canvas are last-writer-wins. Snapshots stay on the device.
 */
/** Mirrors the limits in supabase/migrations/*_abuse_limits.sql. */
const MAX_SYNCED_BOARDS = 100;
const MAX_SYNCED_MB = 25;

export type SyncStatus = 'idle' | 'loading' | 'syncing' | 'saved' | 'offline' | 'error';
export type SyncConflict = {
  id: string;
  copyId: string;
  name: string;
  mine: { cards: number; updatedAt: number };
  theirs: { cards: number; updatedAt: number };
};

export const useSync = create<{
  status: SyncStatus;
  message: string;
  ready: boolean;
  /** A guest signed in to an existing account: ask before adding this device's canvases. */
  merge: { count: number } | null;
  /** Canvases edited on two devices: the other device's version kept its place, this one is a copy. */
  conflicts: SyncConflict[];
  /** When the server last confirmed this device's canvases. */
  lastSynced: number | null;
}>(() => ({
  status: 'idle',
  message: '',
  ready: false,
  merge: null,
  conflicts: [],
  lastSynced: null,
}));

const RECORD_KEY = 'branchboard.sync.v1';
const WORKSPACE_KEY = 'branchboard.workspace.v1';
const SNAPSHOT_KEY = 'branchboard.snapshots.v1';
const DRAFTS_KEY = 'branchboard.drafts.v1';

/**
 * Device data that belongs to one account is set aside under `<key>:<user id>` when another
 * account (or nobody) uses this browser, so it is never shown to someone else, and comes back
 * when its owner signs in here again. Snapshots exist only on the device, so they are always
 * kept; a workspace copy is kept only when its owner's session ended without signing out.
 */
function stash(userId: string, keys: string[]) {
  for (const key of keys) {
    const value = localStorage.getItem(key);
    if (value !== null) localStorage.setItem(`${key}:${userId}`, value);
    localStorage.removeItem(key);
  }
}
function unstash(userId: string) {
  let restored = false;
  for (const key of [WORKSPACE_KEY, RECORD_KEY, SNAPSHOT_KEY, DRAFTS_KEY]) {
    const value = localStorage.getItem(`${key}:${userId}`);
    if (value === null) continue;
    localStorage.setItem(key, value);
    localStorage.removeItem(`${key}:${userId}`);
    restored = true;
  }
  return restored;
}
/**
 * Make this browser's local data belong to `userId`. Returns true when the page must reload so
 * the store reads the switched data (it loads storage once, at start).
 */
function switchLocalOwner(userId: string) {
  try {
    const previous = localOwner();
    if (previous === userId) return false;
    if (previous) {
      stopWorkspaceSaving();
      stash(previous, [WORKSPACE_KEY, RECORD_KEY, SNAPSHOT_KEY, DRAFTS_KEY]);
    }
    const restored = unstash(userId);
    return Boolean(previous) || restored;
  } catch {
    return false;
  }
}
type SyncRecord = {
  owner: string;
  boards: Known;
  meta?: { revision: number; hash: string };
  /** The local copy belongs to a guest: nothing synced, canvases may be adopted on sign-up. */
  guest?: boolean;
};
function rawRecord(): Partial<SyncRecord> | null {
  try {
    return JSON.parse(localStorage.getItem(RECORD_KEY) || 'null');
  } catch {
    return null;
  }
}

function readRecord(owner: string): SyncRecord {
  try {
    const value = JSON.parse(localStorage.getItem(RECORD_KEY) || 'null');
    if (value && value.owner === owner && value.boards && typeof value.boards === 'object')
      return value;
  } catch {
    /* A missing or unreadable record means "nothing synced yet". */
  }
  return { owner, boards: {} };
}
function writeRecord(record: SyncRecord) {
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(record));
  } catch {
    /* Storage errors already surface through workspace autosave. */
  }
}
/** Whose data the local workspace copy holds (undefined: a fresh install on this device). */
function localOwner() {
  try {
    return JSON.parse(localStorage.getItem(RECORD_KEY) || 'null')?.owner as string | undefined;
  } catch {
    return undefined;
  }
}

/** Drop folder/favorite references to boards that no longer exist. */
export function pruneOrganization(
  organization: WorkspaceOrganization,
  boards: Board[],
): WorkspaceOrganization {
  const ids = new Set(boards.map((b) => b.id));
  return {
    ...organization,
    boardFolders: Object.fromEntries(
      Object.entries(organization.boardFolders).filter(([id]) => ids.has(id)),
    ),
    favoriteBoardIds: organization.favoriteBoardIds.filter((id) => ids.has(id)),
  };
}
const metaHash = (organization: WorkspaceOrganization, currentId: string) =>
  hashText(JSON.stringify({ organization, currentId }));

let owner = '';
let record: SyncRecord = { owner: '', boards: {} };
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let unsubscribe: (() => void) | undefined;
/** Boards the server refused (too large); not retried until they change. */
const refused = new Map<string, string>();

function status(status: SyncStatus, message = '') {
  useSync.setState({ status, message });
}
function failure(error: unknown) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    status('offline', 'Offline. Changes are kept on this device and will sync when you reconnect.');
    return;
  }
  status(
    'error',
    error instanceof Error && error.message
      ? error.message
      : 'Your canvases could not be synced. They are kept on this device.',
  );
}

async function pullRemote(): Promise<RemoteBoard[]> {
  const client = supabase!;
  const { data: heads, error } = await client.from('boards').select('id, revision, position');
  if (error) throw new Error('Could not load your canvases from the server.');
  const stale = heads.filter((h) => record.boards[h.id]?.revision !== h.revision).map((h) => h.id);
  const bodies = new Map<string, Json>();
  for (let i = 0; i < stale.length; i += 50) {
    const { data, error: bodyError } = await client
      .from('boards')
      .select('id, data')
      .in('id', stale.slice(i, i + 50));
    if (bodyError) throw new Error('Could not load your canvases from the server.');
    for (const row of data) bodies.set(row.id, row.data);
  }
  const local = new Map(useStore.getState().boards.map((b) => [b.id, b]));
  const remote: RemoteBoard[] = [];
  for (const head of heads) {
    let data: Board | undefined;
    if (bodies.has(head.id)) {
      try {
        data = validateBoard(bodies.get(head.id));
        if (data.id !== head.id) data = undefined;
      } catch {
        data = undefined;
      }
      if (!data) {
        status('error', 'A canvas on the server could not be read and was skipped.');
        continue;
      }
    } else data = local.get(head.id); // Unchanged since the last sync: the local copy is current.
    if (data) remote.push({ id: head.id, revision: head.revision, position: head.position, data });
  }
  return remote;
}

async function pushBoards(plan: ReturnType<typeof reconcile>, order: Board[]) {
  const client = supabase!;
  let retry = false;
  const position = new Map(order.map((b, i) => [b.id, i]));
  for (const { board, revision } of plan.pushes) {
    const hash = boardHash(board);
    if (refused.get(board.id) === hash) continue;
    const data = syncedBoard(board) as unknown as NonNullable<Json>;
    const at = position.get(board.id) ?? 0;
    const result =
      revision === null
        ? await client
            .from('boards')
            .insert({ id: board.id, data, position: at, user_id: owner })
            .select('revision')
        : await client
            .from('boards')
            .update({ data, position: at })
            .eq('id', board.id)
            .eq('revision', revision)
            .select('revision');
    if (result.error) {
      if (result.error.code === '23514') {
        refused.set(board.id, hash);
        status(
          'error',
          `“${board.name}” is too large to sync (5 MB limit). It stays on this device.`,
        );
        continue;
      }
      if (result.error.code === '54000') {
        // Server-side abuse limits (see supabase/migrations/*_abuse_limits.sql).
        if (result.error.message === 'write_limit')
          throw new Error('Too many saves in the last hour. Syncing resumes shortly.');
        refused.set(board.id, hash);
        status(
          'error',
          result.error.message === 'board_limit'
            ? `You have reached the limit of ${MAX_SYNCED_BOARDS} synced canvases. “${board.name}” stays on this device.`
            : `Your synced canvases use all ${MAX_SYNCED_MB} MB of server storage. “${board.name}” stays on this device.`,
        );
        continue;
      }
      if (result.error.code === '23505') {
        retry = true; // Created elsewhere at the same moment: reconcile again.
        continue;
      }
      throw new Error('Some changes could not be saved to the server.');
    }
    const row = result.data[0];
    if (!row) {
      retry = true; // Someone else saved a newer revision: the next pass makes a conflict copy.
      continue;
    }
    refused.delete(board.id);
    record.boards[board.id] = { revision: row.revision, hash };
  }
  for (const { id, revision } of plan.deletes) {
    const { error } = await client
      .from('boards')
      .delete()
      .eq('id', id)
      .eq('revision', revision)
      .select('id');
    if (error) throw new Error('A deleted canvas could not be removed from the server.');
    delete record.boards[id];
  }
  return retry;
}

async function syncMeta(remoteBoards: Board[]) {
  const client = supabase!;
  const { data, error } = await client
    .from('workspace_meta')
    .select('current_id, organization, revision')
    .maybeSingle();
  if (error) throw new Error('Could not load your workspace settings.');
  const state = useStore.getState();
  const localHash = metaHash(state.organization, state.currentId);
  // A device that never synced settings takes the server's; a new account uploads its own.
  const localChanged = record.meta ? record.meta.hash !== localHash : !data;
  const remoteChanged = data && (!record.meta || record.meta.revision !== data.revision);
  if (data && remoteChanged && !localChanged) {
    let organization: WorkspaceOrganization;
    try {
      organization = validateOrganization(
        pruneOrganization(
          (data.organization ?? emptyOrganization()) as WorkspaceOrganization,
          remoteBoards,
        ),
        remoteBoards,
        validateBoard,
      );
    } catch {
      organization = state.organization;
    }
    useStore.getState().applySyncedWorkspace({
      boards: state.boards,
      currentId: data.current_id ?? undefined,
      organization,
    });
    const next = useStore.getState();
    record.meta = { revision: data.revision, hash: metaHash(next.organization, next.currentId) };
    return;
  }
  if (!localChanged && data) return;
  const row = {
    user_id: owner,
    current_id: state.currentId,
    organization: state.organization as unknown as Json,
  };
  const saved = await client
    .from('workspace_meta')
    .upsert(row, { onConflict: 'user_id' })
    .select('revision')
    .single();
  if (saved.error) throw new Error('Could not save your workspace settings.');
  record.meta = { revision: saved.data.revision, hash: localHash };
}

async function cycle() {
  if (!supabase || !owner) return;
  const state = useStore.getState();
  if (Object.values(state.streaming).some(Boolean)) {
    schedule(3000); // Never swap boards under an active answer; try again shortly.
    return;
  }
  if (useSync.getState().ready) status('syncing');
  const snapshot = state.boards;
  const remote = await pullRemote();
  const plan = reconcile(snapshot, remote, record.boards, () => crypto.randomUUID());
  record.boards = {
    ...plan.known,
    ...pick(record.boards, [
      ...plan.pushes.map((p) => p.board.id),
      ...plan.deletes.map((d) => d.id),
    ]),
  };
  if (plan.changedLocal && plan.boards.length) {
    if (useStore.getState().boards !== snapshot) {
      again = true; // Edited during the request: start over with the newer local state.
      return;
    }
    const current = useStore.getState();
    useStore.getState().applySyncedWorkspace({
      boards: plan.boards,
      organization: pruneOrganization(current.organization, plan.boards),
    });
    saveWorkspace();
  }
  if (plan.conflictList.length) {
    const byId = new Map(plan.boards.map((b) => [b.id, b]));
    const found = plan.conflictList.flatMap(({ id, copyId }) => {
      const theirs = byId.get(id);
      const mine = byId.get(copyId);
      if (!theirs || !mine) return [];
      return [
        {
          id,
          copyId,
          name: theirs.name,
          mine: { cards: mine.nodes.length, updatedAt: mine.updatedAt },
          theirs: { cards: theirs.nodes.length, updatedAt: theirs.updatedAt },
        },
      ];
    });
    useSync.setState((s) => ({ conflicts: [...s.conflicts, ...found] }));
  }
  const retry = await pushBoards(plan, useStore.getState().boards);
  await syncMeta(useStore.getState().boards);
  writeRecord(record);
  if (retry) again = true;
  if (useSync.getState().status !== 'error' || !refused.size) status('saved');
  useSync.setState({ lastSynced: Date.now() });
}
const pick = (known: Known, ids: string[]) =>
  Object.fromEntries(ids.filter((id) => known[id]).map((id) => [id, known[id]]));

/**
 * Settle one conflict. "mine" puts this device's version back under the original canvas, "theirs"
 * drops this device's copy, "both" keeps the two canvases. Either way the pair is no longer asked about.
 */
export function resolveConflict(copyId: string, choice: 'mine' | 'theirs' | 'both') {
  const conflict = useSync.getState().conflicts.find((c) => c.copyId === copyId);
  useSync.setState((s) => ({ conflicts: s.conflicts.filter((c) => c.copyId !== copyId) }));
  if (!conflict || choice === 'both') return;
  const { boards, organization } = useStore.getState();
  const copy = boards.find((b) => b.id === conflict.copyId);
  const next = boards
    .filter((b) => b.id !== conflict.copyId)
    .map((b) =>
      choice === 'mine' && copy && b.id === conflict.id
        ? { ...copy, id: conflict.id, name: conflict.name }
        : b,
    );
  if (!next.length) return;
  useStore.getState().applySyncedWorkspace({
    boards: next,
    organization: pruneOrganization(organization, next),
  });
  saveWorkspace();
  void syncNow();
}

/** Run one sync pass now (or after the current one), resolving when the data is saved. */
export function syncNow(): Promise<void> {
  clearTimeout(timer);
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await cycle();
      } while (again);
    } catch (error) {
      failure(error);
      throw error;
    } finally {
      running = null;
    }
  })();
  return running;
}
function schedule(delay = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow().catch(() => {}), delay);
}

const onVisible = () => {
  if (document.visibilityState === 'visible') schedule(200);
};
const onOnline = () => schedule(200);

/** Load the signed-in user's canvases, then keep them in sync until `stopSync`. */
/**
 * Guests keep canvases on this device only (the server refuses guest canvases). Mark the local
 * copy as theirs so a later sign-up keeps it and another account never sees it.
 */
export function startGuest(userId: string) {
  const previous = rawRecord();
  if (previous?.owner !== userId && switchLocalOwner(userId)) {
    window.location.reload();
    return;
  }
  owner = userId;
  record = { owner: userId, boards: {}, guest: true };
  writeRecord(record);
  useSync.setState({ status: 'idle', message: '', ready: true, merge: null });
}

let mergeDecision: ((add: boolean) => void) | undefined;
/** Answer the "add this device's canvases?" question shown after a guest signs in. */
export function decideMerge(add: boolean) {
  mergeDecision?.(add);
}

export async function startSync(userId: string) {
  if (!supabase) return;
  const previous = rawRecord();
  let guestBoards: Board[] = [];
  if (previous?.guest && previous.owner !== userId) {
    // A guest signed in to an existing account. Their canvases were never uploaded: ask.
    const boards = useStore.getState().boards;
    const add = await new Promise<boolean>((resolve) => {
      mergeDecision = resolve;
      useSync.setState({ ready: false, status: 'idle', merge: { count: boards.length } });
    });
    mergeDecision = undefined;
    useSync.setState({ merge: null });
    if (add) {
      guestBoards = boards;
      try {
        localStorage.removeItem(RECORD_KEY);
      } catch {
        /* Storage errors surface through autosave. */
      }
    }
  }
  if (!guestBoards.length && switchLocalOwner(userId)) {
    window.location.reload();
    return new Promise<never>(() => {});
  }
  owner = userId;
  if (previous?.guest && previous.owner === userId) {
    // The guest just created an account (same user): upload everything on this device. The
    // database decides from the token's is_anonymous claim, which can lag behind the user
    // object after an upgrade, so get a fresh token before the first push.
    await refreshUpgradedToken();
    record = { owner: userId, boards: {} };
  } else if (localOwner() !== userId) {
    // A copy written for a different account (or a fresh device) is never uploaded here.
    record = { owner: userId, boards: {} };
    adoptFreshDevice = true;
  } else record = readRecord(userId);
  useSync.setState({ status: 'loading', message: '', ready: false });
  try {
    if (adoptFreshDevice) await adoptServerWorkspace();
    if (guestBoards.length) addDeviceBoards(guestBoards);
    await syncNow();
    useSync.setState({ ready: true });
  } catch (error) {
    failure(error);
    // Opening offline: this device already holds the account's canvases, so use them now and
    // sync when the connection returns (the online listener below does that).
    if (navigator.onLine !== false || adoptFreshDevice || guestBoards.length) throw error;
    useSync.setState({ ready: true });
  }
  unsubscribe?.();
  unsubscribe = useStore.subscribe((s, previous) => {
    if (
      s.boards !== previous.boards ||
      s.organization !== previous.organization ||
      s.currentId !== previous.currentId
    )
      schedule();
  });
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
}
let adoptFreshDevice = false;

/**
 * First sign-in on this device: if the account already has canvases, show them instead of the
 * local welcome canvas. A brand-new account keeps the welcome canvas and uploads it.
 */
async function refreshUpgradedToken() {
  const { data } = await supabase!.auth.getSession();
  if (tokenClaim(data.session?.access_token, 'is_anonymous') !== true) return;
  const refreshed = await supabase!.auth.refreshSession();
  if (tokenClaim(refreshed.data.session?.access_token, 'is_anonymous') === true)
    throw new Error('Your new account is still being set up. Reload in a moment to sync.');
}

/** Add a guest's canvases to the signed-in account; they upload as new boards on the next pass. */
function addDeviceBoards(boards: Board[]) {
  const state = useStore.getState();
  // Boards still on screen (the account had none, so nothing was replaced) are already here.
  const shown = new Set(state.boards.map((b) => b.id));
  const added = boards.filter((b) => !shown.has(b.id));
  if (!added.length) return;
  useStore.getState().applySyncedWorkspace({ boards: [...state.boards, ...added] });
  saveWorkspace();
}

async function adoptServerWorkspace() {
  adoptFreshDevice = false;
  const { count, error } = await supabase!
    .from('boards')
    .select('id', { count: 'exact', head: true });
  if (error) throw new Error('Could not load your canvases from the server.');
  if (!count) return;
  const remote = await pullRemote();
  const boards = [...remote].sort((a, b) => a.position - b.position).map((r) => r.data);
  for (const r of remote) record.boards[r.id] = { revision: r.revision, hash: boardHash(r.data) };
  useStore.getState().applySyncedWorkspace({ boards, organization: emptyOrganization() });
  saveWorkspace();
}

export function stopSync() {
  clearTimeout(timer);
  unsubscribe?.();
  unsubscribe = undefined;
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('online', onOnline);
  owner = '';
  useSync.setState({ status: 'idle', message: '', ready: false });
}

/** True when this device has edits the server has not confirmed yet. */
export function hasUnsyncedChanges() {
  if (!owner || record.guest) return false;
  const { boards, organization, currentId } = useStore.getState();
  if (boards.some((b) => record.boards[b.id]?.hash !== boardHash(b) && !refused.has(b.id)))
    return true;
  return (
    Object.keys(record.boards).some((id) => !boards.some((b) => b.id === id)) ||
    record.meta?.hash !== metaHash(organization, currentId)
  );
}

/** Forget this account's local copy (used at sign-out, after a final sync). */
export function clearLocalWorkspace() {
  stopWorkspaceSaving();
  try {
    // Snapshots exist only here: set them aside for this account rather than delete them.
    if (owner) stash(owner, [SNAPSHOT_KEY]);
    localStorage.removeItem(WORKSPACE_KEY);
    localStorage.removeItem(RECORD_KEY);
    localStorage.removeItem(DRAFTS_KEY);
  } catch {
    /* Nothing more can be done when storage is unavailable. */
  }
}

/** Account deleted: remove every trace of it from this browser, including set-aside copies. */
export function forgetAccountOnDevice(userId: string) {
  stopWorkspaceSaving();
  try {
    for (const key of [WORKSPACE_KEY, RECORD_KEY, SNAPSHOT_KEY, DRAFTS_KEY]) {
      localStorage.removeItem(`${key}:${userId}`);
      localStorage.removeItem(key);
    }
  } catch {
    /* Nothing more can be done when storage is unavailable. */
  }
}
