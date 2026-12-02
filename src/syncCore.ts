import type { Board } from './types';

/**
 * Pure three-way board sync (hosted mode). `known` records, per board, the server revision and
 * content hash this device last agreed on. Comparing local and remote against it tells which
 * side changed, so edits are pushed, remote edits are pulled, and when both changed nothing is
 * lost: the remote version keeps the board's place and the local one becomes a conflict copy.
 */
export type KnownBoard = { revision: number; hash: string };
export type Known = Record<string, KnownBoard>;
export type RemoteBoard = { id: string; data: Board; revision: number; position: number };

export type SyncPlan = {
  /** The local board list after applying remote changes and conflict copies. */
  boards: Board[];
  /** Boards to send: `revision` is the expected server revision, or null for a new board. */
  pushes: { board: Board; revision: number | null }[];
  /** Server boards to delete, only if still at the expected revision. */
  deletes: { id: string; revision: number }[];
  /** Known entries for boards taken from the server. */
  known: Known;
  /** True when `boards` differs from the local list (the store must be updated). */
  changedLocal: boolean;
  conflicts: number;
  /** One entry per kept conflict copy, so the user can choose which version stays. */
  conflictList: { id: string; copyId: string }[];
};

/** Board content that syncs: transient selection/drag state is left out. */
export function syncedBoard(board: Board): Board {
  return {
    ...board,
    nodes: board.nodes.map((node) => {
      const { selected: _selected, dragging: _dragging, ...rest } = node;
      return rest as typeof node;
    }),
    edges: board.edges.map((edge) => {
      const { selected: _selected, ...rest } = edge;
      return rest as typeof edge;
    }),
  };
}

/** 53-bit FNV-1a style hash of the synced content; equality is all it is used for. */
export function hashText(text: string) {
  let h1 = 0xdeadbeef ^ text.length,
    h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + text.length;
}

export const boardHash = (board: Board) => hashText(JSON.stringify(syncedBoard(board)));

export function conflictCopy(board: Board, id: string): Board {
  return { ...board, id, name: `${board.name} (conflict copy)`.slice(0, 200) };
}

export function reconcile(
  local: Board[],
  remote: RemoteBoard[],
  known: Known,
  makeId: () => string,
): SyncPlan {
  const remoteById = new Map(remote.map((r) => [r.id, r]));
  const localIds = new Set(local.map((b) => b.id));
  const result: Board[] = [];
  const pushes: SyncPlan['pushes'] = [];
  const deletes: SyncPlan['deletes'] = [];
  const nextKnown: Known = {};
  let changedLocal = false;
  let conflicts = 0;
  const conflictList: SyncPlan['conflictList'] = [];

  for (const board of local) {
    const seen = known[board.id];
    const server = remoteById.get(board.id);
    const localChanged = !seen || boardHash(board) !== seen.hash;
    if (!server) {
      if (!seen) {
        // Created on this device since the last sync.
        result.push(board);
        pushes.push({ board, revision: null });
      } else if (localChanged) {
        // Deleted elsewhere but edited here: keep the edits as a new board.
        result.push(board);
        pushes.push({ board, revision: null });
      } else {
        // Deleted elsewhere and untouched here.
        changedLocal = true;
      }
      continue;
    }
    const remoteChanged = !seen || server.revision !== seen.revision;
    if (!localChanged) {
      if (remoteChanged) changedLocal = true;
      result.push(remoteChanged ? server.data : board);
      nextKnown[board.id] = { revision: server.revision, hash: boardHash(server.data) };
    } else if (!remoteChanged) {
      result.push(board);
      pushes.push({ board, revision: server.revision });
    } else if (boardHash(server.data) === boardHash(board)) {
      // Both sides made the same change.
      result.push(board);
      nextKnown[board.id] = { revision: server.revision, hash: boardHash(board) };
    } else if (!board.nodes.length) {
      // An empty canvas (such as a fresh default one) has nothing to lose: take the server's.
      changedLocal = true;
      result.push(server.data);
      nextKnown[board.id] = { revision: server.revision, hash: boardHash(server.data) };
    } else {
      conflicts++;
      changedLocal = true;
      result.push(server.data);
      nextKnown[board.id] = { revision: server.revision, hash: boardHash(server.data) };
      const copy = conflictCopy(board, makeId());
      result.push(copy);
      pushes.push({ board: copy, revision: null });
      conflictList.push({ id: board.id, copyId: copy.id });
    }
  }

  for (const server of [...remote].sort((a, b) => a.position - b.position)) {
    if (localIds.has(server.id)) continue;
    const seen = known[server.id];
    if (seen && seen.revision === server.revision) {
      // Deleted on this device since the last sync.
      deletes.push({ id: server.id, revision: server.revision });
    } else {
      // New on the server, or edited there after this device deleted it: keep it.
      result.push(server.data);
      nextKnown[server.id] = { revision: server.revision, hash: boardHash(server.data) };
      changedLocal = true;
    }
  }
  return {
    boards: result,
    pushes,
    deletes,
    known: nextKnown,
    changedLocal,
    conflicts,
    conflictList,
  };
}
