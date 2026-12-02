import { useRef } from 'react';
import { create } from 'zustand';
import {
  applyEdgeChanges,
  applyNodeChanges,
  type EdgeChange,
  type NodeChange,
  type XYPosition,
  type Viewport,
} from '@xyflow/react';
import {
  absolutePosition,
  canConnect,
  contextFor,
  estimateTokens,
  isEdgeLocked,
  layoutNodes,
  resolveNodeCollisions,
} from './graph';
import { assignFamilies } from './families';
import { readGeneration, reportedUsage } from './tokenUsage';
import { estimatedUsage } from './tokens';
import { sseData } from '../server/stream';
import type {
  AnnotationState,
  Board,
  BoardNode,
  NodeData,
  TokenUsage,
  Snapshot,
  WorkspaceBackup,
  WorkspaceOrganization,
} from './types';
import {
  emptyOrganization,
  FOLDER_COLORS,
  nextFolderColor,
  folderSubtree,
  organizationName,
  validateOrganization,
} from './organization';
import { validateAnnotations } from './annotations';
import {
  awaitsReply,
  carryDraft,
  composerTarget,
  destinationId,
  draftKey,
  isUsedConversation,
  loadDrafts,
  pruneDrafts,
  saveDrafts,
} from './composer';
import { isProviderId, type AIConfig, type ProviderId, type PublicProvider } from './providers';
import type { ModelDiscoveryState } from './modelDiscovery';
import {
  loadModelPreferences,
  rememberModel,
  saveModelPreferences,
  selectableProviders,
  type ModelChoice,
  type ModelPreferences,
} from './modelPreferences';
import {
  loadModelCatalog,
  MODEL_CATALOG_STORAGE_KEY,
  validModelId,
  validateModelCatalog,
  type ModelCatalogState,
} from './modelCatalog';
import { apiFetch } from './api';
import { sampleBoard } from './sampleCanvas';
import { legacyWelcome, useLegacyWelcome } from './legacyWelcome';

const uid = () => crypto.randomUUID();
const blankBoard = (name = 'Untitled canvas'): Board => ({
  id: uid(),
  name,
  nodes: [],
  edges: [],
  updatedAt: Date.now(),
  createdAt: Date.now(),
});
/** Default chat card height: compact, and equal to the auto-size minimum. */
export const CHAT_HEIGHT = 320;
const makeNode = (type: BoardNode['type'], position: XYPosition): BoardNode => ({
  id: uid(),
  type,
  position,
  style: {
    width: type === 'group' ? 700 : 340,
    height: type === 'group' ? 450 : type === 'note' ? 260 : CHAT_HEIGHT,
  },
  data: {
    title:
      type === 'chat' ? 'Untitled conversation' : type === 'note' ? 'Untitled note' : 'New group',
    color: type === 'note' ? 'amber' : 'purple',
    messages: [],
    note: '',
  },
});

export function validateBoard(input: unknown): Board {
  if (!input || typeof input !== 'object') throw new Error('Invalid board.');
  const b = input as Board;
  if (
    typeof b.id !== 'string' ||
    typeof b.name !== 'string' ||
    !b.name.trim() ||
    !Array.isArray(b.nodes) ||
    !Array.isArray(b.edges) ||
    b.nodes.length > 5000 ||
    b.edges.length > 20000
  )
    throw new Error('Invalid board structure or size.');
  const ids = new Set<string>();
  const finite = (n: unknown): n is number =>
    typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e8;
  const nodes = b.nodes.map((n): BoardNode => {
    if (
      !n ||
      typeof n.id !== 'string' ||
      ids.has(n.id) ||
      !['chat', 'note', 'group'].includes(n.type || '') ||
      !n.position ||
      !finite(n.position.x) ||
      !finite(n.position.y) ||
      !n.data ||
      typeof n.data.title !== 'string' ||
      typeof n.data.note !== 'string' ||
      typeof n.data.color !== 'string' ||
      !Array.isArray(n.data.messages)
    )
      throw new Error('Invalid node.');
    ids.add(n.id);
    for (const key of ['contextInclude', 'contextExclude'] as const) {
      const value = n.data[key];
      if (
        value !== undefined &&
        (!Array.isArray(value) ||
          value.length > 5000 ||
          value.some((id) => typeof id !== 'string') ||
          new Set(value).size !== value.length)
      )
        throw new Error('Invalid context sources.');
    }
    if (
      n.data.contextTokenLimit !== undefined &&
      (!Number.isSafeInteger(n.data.contextTokenLimit) ||
        n.data.contextTokenLimit < 1 ||
        n.data.contextTokenLimit > 10_000_000)
    )
      throw new Error('Invalid context token limit.');
    if (
      (n.data.provider !== undefined && !isProviderId(n.data.provider)) ||
      (n.data.model !== undefined &&
        (typeof n.data.model !== 'string' ||
          !n.data.model.trim() ||
          n.data.model.length > 512 ||
          /[\r\n]/.test(n.data.model))) ||
      (n.data.provider === undefined) !== (n.data.model === undefined)
    )
      throw new Error('Invalid provider or model selection.');
    if (
      !n.data.messages.every(
        (m) =>
          m &&
          typeof m.id === 'string' &&
          ['user', 'assistant', 'system'].includes(m.role) &&
          typeof m.content === 'string',
      )
    )
      throw new Error('Invalid messages.');
    if (new Set(n.data.messages.map((m) => m.id)).size !== n.data.messages.length)
      throw new Error('Duplicate message IDs.');
    if (
      n.data.messages.some(
        (m) =>
          m.generation !== undefined && (m.role !== 'assistant' || !readGeneration(m.generation)),
      )
    )
      throw new Error('Invalid generation usage.');
    if (n.data.autoSize !== undefined && typeof n.data.autoSize !== 'boolean')
      throw new Error('Invalid automatic sizing preference.');
    const ports = n.data.portPositions;
    if (ports) {
      if (
        typeof ports !== 'object' ||
        Object.values(ports).some(
          (p) =>
            p !== undefined &&
            (!p || !finite(p.x) || !finite(p.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1),
        )
      )
        throw new Error('Invalid port positions.');
    }
    if (n.parentId !== undefined && typeof n.parentId !== 'string')
      throw new Error('Invalid hierarchy.');
    const width = Number(n.style?.width),
      height = Number(n.style?.height);
    return {
      id: n.id,
      type: n.type,
      position: { ...n.position },
      parentId: n.parentId,
      style: {
        width: finite(width) && width >= 200 ? width : 340,
        height: n.data.collapsed ? 50 : finite(height) && height >= 100 ? height : 300,
      },
      data: {
        title: n.data.title,
        color: n.data.color,
        note: n.data.note,
        ...(n.data.provider ? { provider: n.data.provider, model: n.data.model } : {}),
        messages: n.data.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          ...(m.generation ? { generation: readGeneration(m.generation) } : {}),
        })),
        collapsed: Boolean(n.data.collapsed),
        autoSize: Boolean(n.data.autoSize),
        expandedHeight:
          finite(n.data.expandedHeight) && n.data.expandedHeight >= 100
            ? n.data.expandedHeight
            : undefined,
        ...(ports
          ? {
              portPositions: Object.fromEntries(
                Object.entries(ports).filter(([, p]) => p !== undefined),
              ),
            }
          : {}),
        ...(n.data.contextInclude ? { contextInclude: [...n.data.contextInclude] } : {}),
        ...(n.data.contextExclude ? { contextExclude: [...n.data.contextExclude] } : {}),
        ...(n.data.contextTokenLimit !== undefined
          ? { contextTokenLimit: n.data.contextTokenLimit }
          : {}),
      },
    };
  });
  for (const n of nodes) {
    const included = new Set(n.data.contextInclude);
    const sources = [...included, ...(n.data.contextExclude || [])];
    if (
      sources.some(
        (id) => id === n.id || !nodes.some((source) => source.id === id && source.type !== 'group'),
      ) ||
      n.data.contextExclude?.some((id) => included.has(id))
    )
      throw new Error('Invalid context source reference.');
  }
  const ordered: BoardNode[] = [];
  const visiting = new Set<string>(),
    visited = new Set<string>();
  const visit = (n: BoardNode) => {
    if (visiting.has(n.id)) throw new Error('Circular group hierarchy.');
    if (visited.has(n.id)) return;
    visiting.add(n.id);
    if (n.parentId) {
      const parent = nodes.find((p) => p.id === n.parentId);
      if (!parent || parent.type !== 'group') throw new Error('Invalid group hierarchy.');
      visit(parent);
    }
    visiting.delete(n.id);
    visited.add(n.id);
    ordered.push(n);
  };
  nodes.forEach(visit);
  const edges: Board['edges'] = [];
  const edgeIds = new Set<string>();
  for (const e of b.edges) {
    if (
      !e ||
      typeof e.id !== 'string' ||
      edgeIds.has(e.id) ||
      !ids.has(e.source) ||
      !ids.has(e.target) ||
      !canConnect(e.source, e.target, edges)
    )
      throw new Error('Invalid, duplicate or cyclic connection.');
    const history = e.data?.historyMessageIds;
    if (
      history !== undefined &&
      (!Array.isArray(history) ||
        history.length > 100_000 ||
        history.some((id) => typeof id !== 'string') ||
        new Set(history).size !== history.length ||
        nodes.find((n) => n.id === e.source)?.type !== 'chat')
    )
      throw new Error('Invalid historical branch.');
    edges.push({
      id: e.id,
      source: e.source,
      target: e.target,
      ...(history !== undefined ? { data: { historyMessageIds: [...history] } } : {}),
    });
    edgeIds.add(e.id);
  }
  const viewport =
    b.viewport &&
    finite(b.viewport.x) &&
    finite(b.viewport.y) &&
    finite(b.viewport.zoom) &&
    b.viewport.zoom > 0
      ? { ...b.viewport }
      : undefined;
  return {
    id: b.id,
    name: b.name.trim(),
    nodes: ordered,
    edges,
    viewport,
    updatedAt: Number(b.updatedAt) || Date.now(),
    ...(finite(b.createdAt) && b.createdAt >= 0 ? { createdAt: b.createdAt } : {}),
    ...(b.annotations !== undefined ? { annotations: validateAnnotations(b.annotations) } : {}),
  };
}

let protectSavedData = false;
function loadWorkspace(): {
  boards: Board[];
  currentId: string;
  organization: WorkspaceOrganization;
  storageError: string;
} {
  try {
    const raw = localStorage.getItem('branchboard.workspace.v1');
    if (raw) {
      const value = JSON.parse(raw);
      if (!Array.isArray(value.boards) || !value.boards.length)
        throw new Error('Invalid workspace');
      const boards: Board[] = value.boards.map(validateBoard);
      if (new Set(boards.map((b) => b.id)).size !== boards.length)
        throw new Error('Duplicate boards');
      return {
        boards,
        organization: validateOrganization(value.organization, boards, validateBoard),
        currentId: boards.some((b) => b.id === value.currentId) ? value.currentId : boards[0].id,
        storageError: '',
      };
    }
  } catch {
    protectSavedData = true;
  }
  // A new workspace opens on an empty canvas, where the start page invites a first question.
  const blank = blankBoard('My first canvas');
  const board = useLegacyWelcome() ? legacyWelcome(blank, uid) : blank;
  return {
    boards: [board],
    organization: emptyOrganization(),
    currentId: board.id,
    storageError: protectSavedData
      ? 'Saved data could not be read. It has not been overwritten. Export your work before starting a new canvas.'
      : '',
  };
}

type State = {
  boards: Board[];
  organization: WorkspaceOrganization;
  createFolder: (name: string, parentId?: string) => string;
  renameFolder: (id: string, name: string) => void;
  setFolderColor: (id: string, color: string) => void;
  setFolderCollapsed: (id: string, collapsed: boolean) => void;
  deleteFolder: (id: string) => void;
  moveBoard: (id: string, folderId?: string) => void;
  toggleFavorite: (id: string) => void;
  currentId: string;
  past: Board[];
  future: Board[];
  configured: boolean;
  model: string;
  providers: PublicProvider[];
  modelDiscovery: ModelDiscoveryState;
  modelCatalog: ModelCatalogState;
  refreshModelCatalog: (force?: boolean, signal?: AbortSignal) => Promise<void>;
  applyConfig: (config: AIConfig, changedProvider?: ProviderId) => void;
  refreshModels: (id?: ProviderId, signal?: AbortSignal) => Promise<void>;
  settingsOpen: boolean;
  modelsOpen: boolean;
  settingsProvider: ProviderId;
  streaming: Record<string, boolean>;
  composerDrafts: Record<string, string>;
  composerModels: Record<string, { provider: ProviderId; model: string }>;
  /** Session-only model choice for the next branch from a used card, keyed by draftKey. */
  branchModels: Record<string, { provider: ProviderId; model: string }>;
  modelPreferences: ModelPreferences;
  modelPreferenceError: string;
  rememberModel: (choice: ModelChoice) => void;
  setComposerDraft: (boardId: string, nodeId: string | null, text: string) => void;
  setComposerModel: (
    boardId: string,
    nodeId: string | null,
    provider: ProviderId,
    model: string,
  ) => boolean;
  sendComposerMessage: (
    boardId: string,
    nodeId: string | null,
    text: string,
    position: XYPosition,
  ) => string | null;
  storageError: string;
  toast: string;
  historyTarget: {
    boardId: string;
    nodeId: string;
    messageId?: string;
    focus?: boolean;
    /** Pan just enough to show the card, keeping the zoom: used for newly created cards. */
    reveal?: boolean;
  } | null;
  checkpoint: () => void;
  newBoard: () => void;
  /** A new canvas that demonstrates notes, branching, merging and far connections. */
  addSampleBoard: () => void;
  switchBoard: (id: string) => void;
  renameBoard: (name: string) => void;
  deleteBoard: (id?: string) => void;
  nodesChange: (changes: NodeChange<BoardNode>[]) => void;
  settleNodes: (ids: string[]) => void;
  sizeToContent: (id: string, height: number) => void;
  edgesChange: (changes: EdgeChange[]) => void;
  /** Remove one connection (undoable). False when its target already has an answer. */
  disconnect: (edgeId: string) => boolean;
  addNode: (type: BoardNode['type'], position: XYPosition) => string;
  updateNode: (id: string, data: Partial<NodeData>, checkpoint?: boolean) => void;
  editMessage: (id: string, messageId: string, content: string) => boolean;
  deleteMessage: (id: string, messageId: string) => boolean;
  setContextSource: (id: string, source: string, mode: 'auto' | 'include' | 'exclude') => void;
  connect: (source: string, target: string) => void;
  duplicate: () => void;
  nodeClipboard: Board | null;
  copySelection: () => void;
  pasteSelection: (position?: XYPosition) => void;
  removeSelected: (selection?: { nodes: string[]; edges: string[] }) => void;
  group: () => void;
  ungroup: (id: string) => void;
  branch: (id: string) => string;
  branchFromMessage: (id: string, messageId: string) => string;
  branchOnDrop: (source: string, dragged: string, original: XYPosition) => void;
  mergeParents: () => string;
  /** Merge any number (2+) of cards into one new empty card that sees all of them. */
  mergeCards: (ids: string[]) => string;
  undo: () => void;
  redo: () => void;
  layout: () => void;
  importBoard: (input: unknown) => void;
  /** Add a board backup's cards to the open canvas as one undo step; returns how many were added. */
  importIntoBoard: (input: unknown) => number;
  importWorkspace: (input: unknown) => void;
  /** Hosted sync: replace boards/organization with the reconciled server state. */
  applySyncedWorkspace: (next: {
    boards: Board[];
    currentId?: string;
    organization?: WorkspaceOrganization;
  }) => void;
  snapshots: Snapshot[];
  snapshotError: string;
  createSnapshot: (name: string) => void;
  restoreSnapshot: (id: string) => void;
  deleteSnapshot: (id: string) => void;
  setViewport: (viewport: Viewport) => void;
  setAnnotations: (annotations: AnnotationState) => boolean;
  generate: (id: string, text?: string, record?: boolean) => Promise<void>;
  stop: (id: string) => void;
};

export const currentBoard = (s: Pick<State, 'boards' | 'currentId'>) =>
  s.boards.find((b) => b.id === s.currentId)!;
const controllers = new Map<string, AbortController>();
/** Spacing for new branch and merge cards: room for the connection between cards. */
const BRANCH_GAP_X = 60;
const BRANCH_GAP_Y = 80;
const CHAT_SIZE = { width: 340, height: CHAT_HEIGHT };
/** Column of the nth sibling below a parent: 0, +1, -1, +2, -2, ... (a balanced fan). */
export const fanLane = (n: number) => (n === 0 ? 0 : (n % 2 === 1 ? 1 : -1) * Math.ceil(n / 2));

/**
 * First free slot for a new chat card in one row, trying the given column offsets in order.
 * Keeps new cards in their row instead of letting collision resolution push them down behind
 * another card, where their connection would cross it. Null when every slot is taken.
 */
function freeSlot(board: Board, x: number, y: number, offsets: number[]) {
  const margin = 24;
  const occupied = board.nodes
    .filter((n) => n.type !== 'group')
    .map((n) => ({
      ...absolutePosition(n, board.nodes),
      width: Number(n.style?.width) || CHAT_SIZE.width,
      height: Number(n.style?.height) || CHAT_SIZE.height,
    }));
  const step = CHAT_SIZE.width + BRANCH_GAP_X;
  for (const offset of offsets) {
    const left = x + offset * step;
    const clear = occupied.every(
      (r) =>
        left + CHAT_SIZE.width + margin <= r.x ||
        left >= r.x + r.width + margin ||
        y + CHAT_SIZE.height + margin <= r.y ||
        y >= r.y + r.height + margin,
    );
    if (clear) return { x: left, y };
  }
  return null;
}
const remapContext = (data: NodeData, remap: Map<string, string>): NodeData => ({
  ...data,
  ...(data.contextInclude
    ? { contextInclude: data.contextInclude.map((id) => remap.get(id) || id) }
    : {}),
  ...(data.contextExclude
    ? { contextExclude: data.contextExclude.map((id) => remap.get(id) || id) }
    : {}),
});
function copyBoard(board: Board, preserveCreation = false): Board {
  const b = structuredClone(board);
  const map = new Map(b.nodes.map((n) => [n.id, uid()]));
  const layers = new Map(b.annotations?.layers.map((l) => [l.id, uid()]));
  return {
    ...b,
    id: uid(),
    ...(preserveCreation ? {} : { createdAt: Date.now() }),
    updatedAt: Date.now(),
    ...(b.annotations
      ? {
          annotations: {
            layers: b.annotations.layers.map((l) => ({ ...l, id: layers.get(l.id)! })),
            items: b.annotations.items.map((a) => ({
              ...a,
              id: uid(),
              layerId: layers.get(a.layerId)!,
            })),
          },
        }
      : {}),
    nodes: b.nodes.map((n) => ({
      ...n,
      id: map.get(n.id)!,
      parentId: n.parentId ? map.get(n.parentId) : undefined,
      data: remapContext(n.data, map),
    })),
    edges: b.edges.map((e) => ({
      ...e,
      id: uid(),
      source: map.get(e.source)!,
      target: map.get(e.target)!,
    })),
  };
}

const SNAPSHOT_KEY = 'branchboard.snapshots.v1';
let protectSnapshots = false;
function validateSnapshots(input: unknown): Snapshot[] {
  if (!Array.isArray(input) || input.length > 30)
    throw new Error(
      'At most 30 snapshots can be stored. Export a workspace backup, then delete older snapshots to make room.',
    );
  const ids = new Set<string>();
  return input.map((s) => {
    if (
      !s ||
      typeof s.id !== 'string' ||
      ids.has(s.id) ||
      typeof s.name !== 'string' ||
      !s.name.trim() ||
      s.name.length > 120 ||
      !Number.isFinite(s.createdAt) ||
      s.createdAt <= 0
    )
      throw new Error('Invalid snapshot.');
    ids.add(s.id);
    return { id: s.id, name: s.name.trim(), createdAt: s.createdAt, board: validateBoard(s.board) };
  });
}
function loadSnapshots(): { snapshots: Snapshot[]; snapshotError: string } {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return { snapshots: raw ? validateSnapshots(JSON.parse(raw)) : [], snapshotError: '' };
  } catch {
    protectSnapshots = true;
    return {
      snapshots: [],
      snapshotError:
        'Saved snapshots could not be read. They have not been overwritten. Snapshot changes are blocked; export a workspace backup to protect your current canvases.',
    };
  }
}
function writeSnapshots(snapshots: Snapshot[]) {
  if (protectSnapshots)
    throw new Error('Unreadable saved snapshots are protected from overwriting.');
  validateSnapshots(snapshots);
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshots));
  } catch {
    throw new Error(
      'Snapshots could not be saved: browser storage is full or unavailable. Export a workspace backup.',
    );
  }
}
export function validateWorkspaceBackup(input: unknown): WorkspaceBackup {
  const value = input as WorkspaceBackup | null;
  if (
    !value ||
    value.version !== 1 ||
    value.kind !== 'workspace' ||
    !Array.isArray(value.boards) ||
    !value.boards.length ||
    value.boards.length > 100
  )
    throw new Error('Invalid workspace backup (maximum 100 canvases).');
  const boards = value.boards.map(validateBoard);
  if (
    new Set(boards.map((b) => b.id)).size !== boards.length ||
    !boards.some((b) => b.id === value.currentId)
  )
    throw new Error('Invalid workspace board IDs or active canvas.');
  return {
    version: 1,
    kind: 'workspace',
    boards,
    currentId: value.currentId,
    snapshots: validateSnapshots(value.snapshots),
    organization: validateOrganization(value.organization, boards, validateBoard),
  };
}
export function workspaceBackup(): WorkspaceBackup {
  const { boards, currentId, snapshots, organization } = useStore.getState();
  return validateWorkspaceBackup({
    version: 1,
    kind: 'workspace',
    boards: boards.map((b) => ({ ...b, name: b.name.trim() || 'Untitled canvas' })),
    currentId,
    snapshots,
    organization,
  });
}
const descendants = (nodes: BoardNode[], ids: Set<string>) => {
  let size = -1;
  while (size !== ids.size) {
    size = ids.size;
    nodes.forEach((n) => {
      if (n.parentId && ids.has(n.parentId)) ids.add(n.id);
    });
  }
  return ids;
};

export const useStore = create<State>((set, get) => {
  const modelRequests = new Map<ProviderId, { controller: AbortController; task: Promise<void> }>();
  let catalogRequest: { controller: AbortController; task: Promise<void> } | undefined;
  const organize = (fn: (o: WorkspaceOrganization) => WorkspaceOrganization) => {
    const organization = fn(get().organization);
    validateOrganization(organization, get().boards, validateBoard);
    set({ organization });
  };
  const checkFolder = (id?: string) => {
    if (id !== undefined && !get().organization.folders.some((f) => f.id === id))
      throw new Error('Folder no longer exists.');
  };
  const mutate = (fn: (b: Board) => Board, boardId = get().currentId) =>
    set((s) => ({
      boards: s.boards.map((b) => (b.id === boardId ? { ...fn(b), updatedAt: Date.now() } : b)),
    }));
  const checkpoint = () => {
    if (Object.values(get().streaming).some(Boolean)) return;
    set((s) => ({ past: [...s.past.slice(-49), structuredClone(currentBoard(s))], future: [] }));
  };
  const changeMessage = (id: string, messageId: string, content?: string) => {
    if (Object.values(get().streaming).some(Boolean)) return false;
    const node = currentBoard(get()).nodes.find((n) => n.id === id && n.type === 'chat');
    const message = node?.data.messages.find((m) => m.id === messageId);
    if (!node || !message) return false;
    if (content !== undefined) {
      if (!content.trim() || content.length > 100_000) return false;
      if (content === message.content) return true;
    }
    checkpoint();
    mutate((b) => ({
      ...b,
      nodes: b.nodes.map((n) =>
        n.id === id
          ? {
              ...n,
              data: {
                ...n.data,
                error: undefined,
                messages:
                  content === undefined
                    ? n.data.messages.filter((m) => m.id !== messageId)
                    : n.data.messages.map((m) => (m.id === messageId ? { ...m, content } : m)),
              },
            }
          : n,
      ),
    }));
    return true;
  };
  const branch = (id: string, position?: XYPosition, record = true, messageId?: string) => {
    const b = currentBoard(get()),
      parent = b.nodes.find((n) => n.id === id);
    if (!parent) return '';
    const index = parent.data.messages.findIndex((m) => m.id === messageId);
    if (
      messageId !== undefined &&
      (parent.type !== 'chat' || index < 0 || Object.values(get().streaming).some(Boolean))
    )
      return '';
    if (record) checkpoint();
    const origin = absolutePosition(parent, b.nodes);
    // Trees grow downward and stay balanced (as in the first BranchBoard): the first follow-up
    // sits under its parent, then siblings alternate right, left, right... Collision
    // resolution below keeps every card visible.
    const siblings = b.edges.filter((e) => e.source === id).length;
    const row = origin.y + (Number(parent.style?.height) || CHAT_SIZE.height) + BRANCH_GAP_Y;
    const step = (Number(parent.style?.width) || CHAT_SIZE.width) + BRANCH_GAP_X;
    const child = makeNode(
      'chat',
      position ||
        freeSlot(
          b,
          origin.x,
          row,
          Array.from({ length: 9 }, (_, i) => fanLane(siblings + i)),
        ) || { x: origin.x + fanLane(siblings) * step, y: row },
    );
    child.data.color = parent.data.color;
    if (parent.data.provider && parent.data.model) {
      child.data.provider = parent.data.provider;
      child.data.model = parent.data.model;
    }
    if (messageId !== undefined) child.data.title = `Branch · ${parent.data.title}`;
    child.selected = true;
    mutate((b) => ({
      ...b,
      // A branch dropped under an existing card must stay reachable and selectable.
      nodes: resolveNodeCollisions(
        [...b.nodes.map((n) => ({ ...n, selected: false })), child],
        [child.id],
      ),
      edges: [
        ...b.edges,
        {
          id: uid(),
          source: id,
          target: child.id,
          ...(messageId !== undefined
            ? {
                data: {
                  historyMessageIds: parent.data.messages.slice(0, index + 1).map((m) => m.id),
                },
              }
            : {}),
        },
      ],
    }));
    return child.id;
  };
  /** One new empty card under any number (2 or more) of cards: it sees all of them. */
  const mergeCards = (ids: string[]) => {
    const state = get();
    if (Object.values(state.streaming).some(Boolean)) return '';
    const b = currentBoard(state);
    const wanted = new Set(ids);
    const chosen = b.nodes.filter((n) => wanted.has(n.id));
    if (wanted.size < 2 || chosen.length !== wanted.size || chosen.some((n) => n.type === 'group'))
      return '';
    const parents = [...chosen].sort((a, c) => {
      const pa = absolutePosition(a, b.nodes),
        pc = absolutePosition(c, b.nodes);
      return pa.x - pc.x || pa.y - pc.y || a.id.localeCompare(c.id);
    });
    const size = (node: BoardNode) => ({
      width: Number(node.style?.width) || 340,
      height: Number(node.style?.height) || CHAT_HEIGHT,
    });
    const positions = parents.map((parent) => absolutePosition(parent, b.nodes));
    // The merged card sits below both parents, centred between them.
    const middle =
      positions.reduce((sum, position, i) => sum + position.x + size(parents[i]).width / 2, 0) /
      parents.length;
    const bottom = Math.max(
      ...positions.map((position, i) => position.y + size(parents[i]).height),
    );
    const centred = { x: middle - CHAT_SIZE.width / 2, y: bottom + BRANCH_GAP_Y };
    const child = makeNode(
      'chat',
      freeSlot(b, centred.x, centred.y, [0, 1, -1, 2, -2, 3, -3]) || centred,
    );
    const label = (title: string) => title.trim().slice(0, 60) || 'Untitled';
    const shown = parents.slice(0, 3).map((parent) => label(parent.data.title));
    child.data.title = `Merge · ${shown.join(' + ')}${
      parents.length > 3 ? ` + ${parents.length - 3} more` : ''
    }`;
    const firstChat = parents.find((parent) => parent.type === 'chat');
    if (firstChat?.data.provider && firstChat.data.model) {
      child.data.provider = firstChat.data.provider;
      child.data.model = firstChat.data.model;
    }
    const edges = [
      ...b.edges.map((edge) => ({ ...edge, selected: false })),
      ...parents.map((parent) => ({ id: uid(), source: parent.id, target: child.id })),
    ];
    const merged = assignFamilies([...b.nodes, child], edges).find((node) => node.id === child.id);
    if (merged?.data.familyId && merged.data.familyColor) {
      child.data.familyId = merged.data.familyId;
      child.data.familyColor = merged.data.familyColor;
      child.data.color = merged.data.color;
    }
    child.selected = true;
    checkpoint();
    mutate((b) => ({
      ...b,
      nodes: resolveNodeCollisions(
        [...b.nodes.map((node) => ({ ...node, selected: false })), child],
        [child.id],
      ),
      edges,
    }));
    return child.id;
  };
  /** The two selected cards: used by merge-and-ask in the message bar and the selection bar. */
  const mergeParents = () => {
    const chosen = currentBoard(get()).nodes.filter((n) => n.selected);
    return chosen.length === 2 ? mergeCards(chosen.map((n) => n.id)) : '';
  };
  /**
   * A provider was just connected. New questions (the message bar's default) and still-empty
   * chat cards that point at a provider without a key switch to it, so the key works at once.
   * Cards that already hold messages keep their model; a usable choice is never replaced.
   */
  const adoptConnectedProvider = (provider: PublicProvider) => {
    const model = provider.defaultModel || provider.models[0];
    if (!model) return;
    const state = get();
    const usable = (id: string | undefined) =>
      state.providers.some((p) => p.id === (id || 'openai') && p.configured);
    const choice = { provider: provider.id, model };
    const boardId = state.currentId;
    const pinned = state.composerModels[boardId];
    // Without any choice yet, new questions go to OpenAI: that counts as the current choice.
    const fallback = state.modelPreferences.recent[0] ?? { provider: 'openai' };
    let changed = false;
    if (pinned && !usable(pinned.provider)) {
      set((s) => ({ composerModels: { ...s.composerModels, [boardId]: choice } }));
      changed = true;
    }
    if (!pinned && !usable(fallback.provider)) {
      // Recorded as the latest choice (not pinned), so a later pick on a card still wins.
      state.rememberModel(choice);
      changed = true;
    }
    set((s) => ({
      boards: s.boards.map((b) => {
        let touched = false;
        const nodes = b.nodes.map((n) => {
          if (n.type !== 'chat' || n.data.messages.length || s.streaming[n.id]) return n;
          if (usable(n.data.provider)) return n;
          touched = true;
          return { ...n, data: { ...n.data, ...choice } };
        });
        if (touched) changed = true;
        return touched ? { ...b, nodes } : b;
      }),
    }));
    if (changed) set({ toast: `${provider.name} is connected. New questions now use ${model}.` });
  };
  const initialWorkspace = loadWorkspace();
  return {
    ...initialWorkspace,
    composerDrafts: loadDrafts(initialWorkspace.boards),
    composerModels: {},
    branchModels: {},
    ...loadModelPreferences(),
    rememberModel: (choice) => {
      if (!isProviderId(choice.provider) || !validModelId(choice.model)) return;
      const modelPreferences = rememberModel(get().modelPreferences, {
        provider: choice.provider,
        model: choice.model.trim(),
      });
      const modelPreferenceError = saveModelPreferences(modelPreferences);
      set({ modelPreferences, modelPreferenceError });
    },
    setComposerModel: (boardId, nodeId, provider, model) => {
      const state = get();
      const board = currentBoard(state);
      const target = composerTarget(board, state.streaming);
      if (
        board.id !== boardId ||
        target.kind === 'choose' ||
        destinationId(target) !== nodeId ||
        (nodeId !== null && state.streaming[nodeId]) ||
        !isProviderId(provider) ||
        !selectableProviders(state.providers, state.modelDiscovery).some(
          (p) => p.id === provider,
        ) ||
        !validModelId(model)
      )
        return false;
      if (
        nodeId !== null &&
        (target.kind === 'merge' || (target.kind === 'chat' && isUsedConversation(target.node)))
      )
        set((s) => ({
          branchModels: {
            ...s.branchModels,
            [draftKey(boardId, nodeId)]: { provider, model: model.trim() },
          },
        }));
      else if (nodeId !== null)
        state.updateNode(nodeId, { provider, model: model.trim(), error: undefined }, true);
      else
        set((s) => ({
          composerModels: { ...s.composerModels, [boardId]: { provider, model: model.trim() } },
        }));
      get().rememberModel({ provider, model });
      return true;
    },
    setComposerDraft: (boardId, nodeId, text) => {
      set((s) => {
        const composerDrafts = { ...s.composerDrafts };
        const key = draftKey(boardId, nodeId);
        if (text) composerDrafts[key] = text.slice(0, 100_000);
        else delete composerDrafts[key];
        return { composerDrafts };
      });
    },
    sendComposerMessage: (boardId, nodeId, text, position) => {
      const state = get();
      const board = currentBoard(state);
      const target = composerTarget(board, state.streaming);
      // Reject stale submissions rather than sending a draft to a newly selected conversation.
      if (
        board.id !== boardId ||
        target.kind === 'choose' ||
        destinationId(target) !== nodeId ||
        !text.trim() ||
        text.length > 100_000 ||
        (nodeId !== null && state.streaming[nodeId])
      )
        return null;
      if (target.kind === 'merge') {
        const choice = state.branchModels[draftKey(boardId, nodeId)];
        // Same inheritance rule as mergeParents(): the leftmost chat parent's model.
        const inherited = [...target.nodes]
          .sort((a, c) => {
            const pa = absolutePosition(a, board.nodes),
              pc = absolutePosition(c, board.nodes);
            return pa.x - pc.x || pa.y - pc.y || a.id.localeCompare(c.id);
          })
          .find((n) => n.type === 'chat' && n.data.provider && n.data.model);
        const provider = choice?.provider ?? inherited?.data.provider ?? 'openai';
        if (!state.providers.find((p) => p.id === provider)?.configured) {
          set({ modelsOpen: true, settingsProvider: provider });
          return null;
        }
        // mergeParents() records the single undo step; the first turn joins it.
        const child = get().mergeParents();
        if (!child) return null;
        if (choice) get().updateNode(child, choice);
        void get().generate(child, text, false);
        get().setComposerDraft(boardId, nodeId, '');
        set((s) => {
          const branchModels = { ...s.branchModels };
          delete branchModels[draftKey(boardId, nodeId)];
          return { branchModels };
        });
        return child;
      }
      const branching = target.kind === 'chat' && isUsedConversation(target.node);
      // Never stack two user turns: an unanswered question must be regenerated first.
      if (branching && awaitsReply(target.node)) return null;
      const branchChoice = branching ? state.branchModels[draftKey(boardId, nodeId)] : undefined;
      const selection = state.composerModels[boardId] || state.modelPreferences.recent[0];
      const provider =
        branchChoice?.provider ??
        (target.kind === 'chat'
          ? target.node.data.provider || 'openai'
          : selection?.provider || 'openai');
      const model =
        branchChoice?.model ??
        (target.kind === 'chat'
          ? target.node.data.model || state.model
          : selection?.model || state.model);
      if (!state.providers.find((p) => p.id === provider)?.configured) {
        set({ modelsOpen: true, settingsProvider: provider });
        return null;
      }
      if (branching) {
        // branch() records the single undo step; the first turn joins it.
        const child = get().branch(nodeId!);
        if (!child) return null;
        if (branchChoice) get().updateNode(child, { provider, model });
        void get().generate(child, text, false);
        get().setComposerDraft(boardId, nodeId, '');
        set((s) => {
          const branchModels = { ...s.branchModels };
          delete branchModels[draftKey(boardId, nodeId)];
          return { branchModels };
        });
        return child;
      }
      if (target.kind === 'chat' && target.node.data.contextTokenLimit) {
        const messages = contextFor(nodeId!, board.nodes, board.edges);
        messages.push({ id: 'draft', role: 'user', content: text.trim() });
        if (estimateTokens(messages) > target.node.data.contextTokenLimit) {
          // Use generation's existing visible budget error without consuming the draft.
          void state.generate(nodeId!, text);
          return null;
        }
      }
      const id = nodeId || state.addNode('chat', position);
      if (nodeId === null) get().updateNode(id, { provider, model });
      void get().generate(id, text, nodeId !== null);
      get().setComposerDraft(boardId, nodeId, '');
      return id;
    },
    ...loadSnapshots(),
    createFolder: (name, parentId) => {
      checkFolder(parentId);
      const id = uid();
      organize((o) => ({
        ...o,
        folders: [
          ...o.folders,
          {
            id,
            name: organizationName(name),
            color: nextFolderColor(o.folders),
            ...(parentId ? { parentId } : {}),
          },
        ],
      }));
      return id;
    },
    renameFolder: (id, name) => {
      checkFolder(id);
      const title = organizationName(name);
      organize((o) => ({
        ...o,
        folders: o.folders.map((f) => (f.id === id ? { ...f, name: title } : f)),
      }));
    },
    setFolderColor: (id, color) => {
      checkFolder(id);
      if (!(FOLDER_COLORS as readonly string[]).includes(color)) return;
      organize((o) => ({
        ...o,
        folders: o.folders.map((f) => (f.id === id ? { ...f, color } : f)),
      }));
    },
    setFolderCollapsed: (id, collapsed) => {
      checkFolder(id);
      organize((o) => ({
        ...o,
        folders: o.folders.map((f) => {
          if (f.id !== id) return f;
          const { collapsed: _was, ...rest } = f;
          return collapsed ? { ...rest, collapsed: true } : rest;
        }),
      }));
    },
    deleteFolder: (id) => {
      checkFolder(id);
      const o = get().organization;
      const parentId = o.folders.find((f) => f.id === id)!.parentId;
      const ids = folderSubtree(id, o.folders);
      organize((o) => ({
        ...o,
        folders: o.folders.filter((f) => !ids.has(f.id)),
        boardFolders: Object.fromEntries(
          Object.entries(o.boardFolders).flatMap(([boardId, folder]) =>
            !ids.has(folder) ? [[boardId, folder]] : parentId ? [[boardId, parentId]] : [],
          ),
        ),
      }));
    },
    moveBoard: (id, folderId) => {
      checkFolder(folderId);
      if (!get().boards.some((b) => b.id === id)) throw new Error('Canvas no longer exists.');
      organize((o) => ({
        ...o,
        boardFolders: Object.fromEntries([
          ...Object.entries(o.boardFolders).filter(([boardId]) => boardId !== id),
          ...(folderId ? [[id, folderId]] : []),
        ]),
      }));
    },
    toggleFavorite: (id) => {
      if (!get().boards.some((b) => b.id === id)) return;
      organize((o) => ({
        ...o,
        favoriteBoardIds: o.favoriteBoardIds.includes(id)
          ? o.favoriteBoardIds.filter((favorite) => favorite !== id)
          : [...o.favoriteBoardIds, id],
      }));
    },
    past: [],
    future: [],
    configured: false,
    model: 'gpt-4o-mini',
    providers: [],
    modelDiscovery: {},
    modelCatalog: loadModelCatalog(),
    refreshModelCatalog: async (force = false, signal) => {
      if (catalogRequest && !catalogRequest.controller.signal.aborted) return catalogRequest.task;
      if (signal?.aborted) return;
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 20_000);
      const request = { controller, task: Promise.resolve() };
      catalogRequest = request;
      set((s) => ({
        modelCatalog: { ...s.modelCatalog, loading: true, error: undefined, cacheError: undefined },
      }));
      request.task = (async () => {
        try {
          const response = await apiFetch(`/api/models/catalog${force ? '?refresh=1' : ''}`, {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error('Public model catalog is unavailable.');
          const result = validateModelCatalog(await response.json());
          if (controller.signal.aborted || catalogRequest !== request) return;
          const providers = { ...get().modelCatalog.providers, ...result.providers };
          set({ modelCatalog: { ...result, providers, loading: false, checkedAt: Date.now() } });
          try {
            localStorage.setItem(
              MODEL_CATALOG_STORAGE_KEY,
              JSON.stringify({ version: 2, providers }),
            );
          } catch {
            set((s) => ({
              modelCatalog: {
                ...s.modelCatalog,
                cacheError: 'Catalog updated, but its offline cache could not be saved.',
              },
            }));
          }
        } catch (error) {
          if (catalogRequest !== request) return;
          const cancelled = controller.signal.aborted && !timedOut;
          const message = timedOut
            ? 'Public catalog check timed out.'
            : error instanceof Error
              ? error.message
              : 'Public catalog check failed.';
          set((s) => ({
            modelCatalog: {
              ...s.modelCatalog,
              loading: false,
              ...(cancelled ? {} : { checkedAt: Date.now(), error: message }),
            },
          }));
          if (!cancelled) throw new Error(message);
        } finally {
          clearTimeout(timeout);
          signal?.removeEventListener('abort', abort);
          if (catalogRequest === request) catalogRequest = undefined;
        }
      })();
      return request.task;
    },
    applyConfig: (config, changedProvider) => {
      const previous = get();
      const discovery = { ...previous.modelDiscovery };
      // Hosted mode marks providers that need this computer (Ollama); they are not offered.
      const providers = config.providers
        .filter((p) => !p.localOnly)
        .map((incoming) => {
          const old = previous.providers.find((p) => p.id === incoming.id);
          const unchanged =
            old &&
            incoming.id !== changedProvider &&
            old.baseURL === incoming.baseURL &&
            old.configured === incoming.configured &&
            old.hasKey === incoming.hasKey &&
            old.defaultModel === incoming.defaultModel &&
            JSON.stringify(old.extraModels) === JSON.stringify(incoming.extraModels);
          if (unchanged) return old;
          modelRequests.get(incoming.id)?.controller.abort();
          modelRequests.delete(incoming.id);
          delete discovery[incoming.id];
          return incoming;
        });
      set({
        configured: config.configured,
        model: config.model,
        providers,
        modelDiscovery: discovery,
      });
      // Saving a key for a provider makes it the choice wherever the current one cannot run.
      const connected = providers.find((p) => p.id === changedProvider);
      const wasConnected = previous.providers.find((p) => p.id === changedProvider)?.configured;
      if (connected?.configured && !wasConnected) adoptConnectedProvider(connected);
    },
    refreshModels: async (id, signal) => {
      const providers = get().providers.filter((p) => p.configured && (!id || p.id === id));
      const results = await Promise.allSettled(
        providers.map((provider) => {
          const existing = modelRequests.get(provider.id);
          if (existing && !existing.controller.signal.aborted) return existing.task;
          if (signal?.aborted) return Promise.resolve();
          const controller = new AbortController();
          const abort = () => controller.abort();
          signal?.addEventListener('abort', abort, { once: true });
          let timedOut = false;
          const timeout = setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, 20_000);
          const request = { controller, task: Promise.resolve() };
          modelRequests.set(provider.id, request);
          set((s) => ({
            modelDiscovery: {
              ...s.modelDiscovery,
              [provider.id]: { ...s.modelDiscovery[provider.id], loading: true, error: undefined },
            },
          }));
          request.task = (async () => {
            try {
              const response = await apiFetch(`/api/providers/${provider.id}/models`, {
                signal: controller.signal,
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || 'Unable to load models.');
              if (
                !Array.isArray(result.models) ||
                !result.models.every(
                  (m: unknown) =>
                    typeof m === 'string' && m.trim() && m.length <= 512 && !/[\r\n]/.test(m),
                )
              )
                throw new Error('Provider returned an invalid model list.');
              if (controller.signal.aborted || modelRequests.get(provider.id) !== request) return;
              const now = Date.now();
              set((s) => ({
                providers: s.providers.map((p) =>
                  p === provider
                    ? {
                        ...p,
                        models: [
                          ...new Set<string>([
                            ...result.models.map((m: string) => m.trim()),
                            ...p.extraModels,
                            ...(p.defaultModel ? [p.defaultModel] : []),
                          ]),
                        ].sort(),
                      }
                    : p,
                ),
                modelDiscovery: {
                  ...s.modelDiscovery,
                  [provider.id]: {
                    loading: false,
                    checkedAt: now,
                    updatedAt: now,
                    accessible: [
                      ...new Set<string>(result.models.map((m: string) => m.trim())),
                    ].sort(),
                  },
                },
              }));
            } catch (error) {
              if (modelRequests.get(provider.id) !== request) return;
              const cancelled = controller.signal.aborted && !timedOut;
              const message = timedOut
                ? 'Model discovery timed out.'
                : error instanceof Error
                  ? error.message
                  : 'Unable to load models.';
              set((s) => ({
                modelDiscovery: {
                  ...s.modelDiscovery,
                  [provider.id]: {
                    ...s.modelDiscovery[provider.id],
                    loading: false,
                    ...(cancelled ? {} : { checkedAt: Date.now(), error: message }),
                  },
                },
              }));
              if (!cancelled) throw new Error(message);
            } finally {
              clearTimeout(timeout);
              signal?.removeEventListener('abort', abort);
              if (modelRequests.get(provider.id) === request) modelRequests.delete(provider.id);
            }
          })();
          return request.task;
        }),
      );
      if (id && results[0]?.status === 'rejected') throw results[0].reason;
    },
    settingsOpen: false,
    modelsOpen: false,
    settingsProvider: 'openai',
    streaming: {},
    toast: '',
    historyTarget: null,
    editMessage: (id, messageId, content) => changeMessage(id, messageId, content),
    deleteMessage: (id, messageId) => changeMessage(id, messageId),
    checkpoint,
    setAnnotations: (input) => {
      if (Object.values(get().streaming).some(Boolean)) return false;
      const annotations = validateAnnotations(input);
      if (JSON.stringify(currentBoard(get()).annotations) === JSON.stringify(annotations))
        return true;
      checkpoint();
      mutate((b) => ({ ...b, annotations }));
      return true;
    },
    newBoard: () => {
      const b = blankBoard();
      protectSavedData = false;
      set((s) => ({
        boards: [...s.boards, b],
        currentId: b.id,
        past: [],
        future: [],
        storageError: '',
        historyTarget: null,
      }));
    },
    addSampleBoard: () => {
      const b = sampleBoard();
      protectSavedData = false;
      set((s) => ({
        boards: [...s.boards, b],
        currentId: b.id,
        past: [],
        future: [],
        storageError: '',
        historyTarget: null,
      }));
    },
    switchBoard: (id) => {
      if (get().boards.some((b) => b.id === id))
        set({ currentId: id, past: [], future: [], historyTarget: null });
    },
    renameBoard: (name) => mutate((b) => ({ ...b, name })),
    deleteBoard: (id = get().currentId) => {
      const target = get().boards.find((b) => b.id === id);
      if (!target) return;
      target.nodes.forEach((n) => controllers.get(n.id)?.abort());
      const boards = get().boards.filter((b) => b.id !== id);
      if (!boards.length) boards.push(blankBoard());
      const o = get().organization;
      set({
        boards,
        ...(get().currentId === id
          ? { currentId: boards[0].id, past: [], future: [], historyTarget: null }
          : {}),
        composerDrafts: Object.fromEntries(
          Object.entries(get().composerDrafts).filter(
            ([key]) => !key.startsWith(`${JSON.stringify([id]).slice(0, -1)},`),
          ),
        ),
        composerModels: Object.fromEntries(
          Object.entries(get().composerModels).filter(([key]) => key !== id),
        ),
        branchModels: Object.fromEntries(
          Object.entries(get().branchModels).filter(
            ([key]) => !key.startsWith(`${JSON.stringify([id]).slice(0, -1)},`),
          ),
        ),
        organization: {
          ...o,
          favoriteBoardIds: o.favoriteBoardIds.filter((favorite) => favorite !== id),
          boardFolders: Object.fromEntries(
            Object.entries(o.boardFolders).filter(([boardId]) => boardId !== id),
          ),
        },
      });
    },
    nodesChange: (changes) =>
      mutate((b) => ({
        ...b,
        nodes: applyNodeChanges(changes, b.nodes).map((node) => {
          const resized = changes.find(
            (c) => c.type === 'dimensions' && c.id === node.id && c.setAttributes,
          );
          if (!resized || resized.type !== 'dimensions' || !resized.dimensions) return node;
          return {
            ...node,
            style: {
              ...node.style,
              ...(resized.setAttributes === true || resized.setAttributes === 'width'
                ? { width: resized.dimensions.width }
                : {}),
              ...(resized.setAttributes === true || resized.setAttributes === 'height'
                ? { height: resized.dimensions.height }
                : {}),
            },
          };
        }),
      })),
    settleNodes: (ids) => mutate((b) => ({ ...b, nodes: resolveNodeCollisions(b.nodes, ids) })),
    sizeToContent: (id, height) => {
      const node = currentBoard(get()).nodes.find((n) => n.id === id);
      if (
        !node ||
        !node.data.autoSize ||
        node.data.collapsed ||
        node.type === 'group' ||
        !Number.isFinite(height)
      )
        return;
      const next = Math.ceil(Math.max(node.type === 'chat' ? 320 : 180, Math.min(900, height)));
      if (Number(node.style?.height) === next) return;
      mutate((b) => ({
        ...b,
        nodes: resolveNodeCollisions(
          b.nodes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  height: next,
                  style: { ...n.style, height: next },
                }
              : n,
          ),
          [id],
        ),
      }));
    },
    edgesChange: (changes) =>
      mutate((b) => ({
        ...b,
        // Edges into answered cards are locked: ignore removals of those.
        edges: applyEdgeChanges(
          changes.filter(
            (c) =>
              c.type !== 'remove' ||
              !isEdgeLocked(b.edges.find((e) => e.id === c.id) ?? { target: '' }, b.nodes),
          ),
          b.edges,
        ),
      })),
    disconnect: (edgeId) => {
      const b = currentBoard(get());
      const edge = b.edges.find((e) => e.id === edgeId);
      if (!edge || isEdgeLocked(edge, b.nodes)) return false;
      checkpoint();
      mutate((board) => ({ ...board, edges: board.edges.filter((e) => e.id !== edgeId) }));
      return true;
    },
    setViewport: (viewport) => mutate((b) => ({ ...b, viewport })),
    addNode: (type, position) => {
      checkpoint();
      const node = { ...makeNode(type, position), selected: true };
      const choice = get().composerModels[get().currentId] || get().modelPreferences.recent[0];
      if (type === 'chat' && choice) Object.assign(node.data, choice);
      mutate((b) => ({ ...b, nodes: [...b.nodes.map((n) => ({ ...n, selected: false })), node] }));
      return node.id;
    },
    updateNode: (id, data, record = false) => {
      if (record) checkpoint();
      mutate((b) => ({
        ...b,
        nodes: b.nodes.map((n) => {
          if (n.id !== id) return n;
          const toggled =
            data.collapsed !== undefined &&
            data.collapsed !== Boolean(n.data.collapsed) &&
            n.type !== 'group';
          return {
            ...n,
            ...(toggled
              ? {
                  height: data.collapsed
                    ? 50
                    : n.data.expandedHeight || (n.type === 'chat' ? CHAT_HEIGHT : 260),
                  style: {
                    ...n.style,
                    height: data.collapsed
                      ? 50
                      : n.data.expandedHeight || (n.type === 'chat' ? CHAT_HEIGHT : 260),
                  },
                }
              : {}),
            data: {
              ...n.data,
              ...data,
              ...(toggled && data.collapsed
                ? { expandedHeight: Number(n.style?.height) || 300 }
                : {}),
            },
          };
        }),
      }));
    },
    setContextSource: (id, source, mode) => {
      const b = currentBoard(get());
      const node = b.nodes.find((n) => n.id === id && n.type === 'chat');
      if (
        !node ||
        source === id ||
        !b.nodes.some((n) => n.id === source && n.type !== 'group') ||
        get().streaming[id]
      )
        return;
      get().updateNode(
        id,
        {
          contextInclude: [
            ...(node.data.contextInclude || []).filter((key) => key !== source),
            ...(mode === 'include' ? [source] : []),
          ],
          contextExclude: [
            ...(node.data.contextExclude || []).filter((key) => key !== source),
            ...(mode === 'exclude' ? [source] : []),
          ],
        },
        true,
      );
    },
    connect: (source, target) => {
      const b = currentBoard(get());
      if (
        !b.nodes.some((n) => n.id === source) ||
        !b.nodes.some((n) => n.id === target) ||
        !canConnect(source, target, b.edges)
      )
        return;
      checkpoint();
      mutate((b) => ({ ...b, edges: [...b.edges, { id: uid(), source, target }] }));
    },
    nodeClipboard: null,
    copySelection: () => {
      const board = currentBoard(get());
      const ids = descendants(
        board.nodes,
        new Set(board.nodes.filter((n) => n.selected).map((n) => n.id)),
      );
      if (!ids.size) return;
      const nodes = board.nodes
        .filter((n) => ids.has(n.id))
        .map((n) => ({
          ...n,
          parentId: n.parentId && ids.has(n.parentId) ? n.parentId : undefined,
          position:
            n.parentId && ids.has(n.parentId) ? n.position : absolutePosition(n, board.nodes),
          data: {
            ...n.data,
            contextInclude: n.data.contextInclude?.filter((id) => ids.has(id)),
            contextExclude: n.data.contextExclude?.filter((id) => ids.has(id)),
          },
        }));
      set({
        nodeClipboard: validateBoard({
          ...board,
          nodes,
          edges: board.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
          viewport: undefined,
          annotations: undefined,
        }),
        toast: 'Nodes copied. Paste within Branchboard with Ctrl / ⌘ V.',
      });
    },
    pasteSelection: (position) => {
      const source = get().nodeClipboard;
      if (!source) return;
      const copy = copyBoard(source);
      const roots = copy.nodes.filter((n) => !n.parentId);
      const left = Math.min(...roots.map((n) => n.position.x));
      const top = Math.min(...roots.map((n) => n.position.y));
      const dx = position ? position.x - left : 60;
      const dy = position ? position.y - top : 60;
      const nodes = copy.nodes.map((n) => ({
        ...n,
        selected: true,
        position: n.parentId ? n.position : { x: n.position.x + dx, y: n.position.y + dy },
      }));
      checkpoint();
      mutate((b) => ({
        ...b,
        nodes: resolveNodeCollisions(
          [...b.nodes.map((n) => ({ ...n, selected: false })), ...nodes],
          roots.map((n) => n.id),
        ),
        edges: [...b.edges, ...copy.edges],
      }));
    },
    duplicate: () => {
      const b = currentBoard(get()),
        ids = descendants(b.nodes, new Set(b.nodes.filter((n) => n.selected).map((n) => n.id)));
      if (!ids.size) return;
      checkpoint();
      const remap = new Map([...ids].map((id) => [id, uid()]));
      const copies = b.nodes
        .filter((n) => ids.has(n.id))
        .map((n) => ({
          ...structuredClone(n),
          id: remap.get(n.id)!,
          selected: true,
          parentId: n.parentId && remap.has(n.parentId) ? remap.get(n.parentId) : n.parentId,
          position:
            n.parentId && remap.has(n.parentId)
              ? n.position
              : { x: n.position.x + 60, y: n.position.y + 60 },
          data: { ...remapContext(structuredClone(n.data), remap), error: undefined },
        }));
      mutate((b) => ({
        ...b,
        nodes: [...b.nodes.map((n) => ({ ...n, selected: false })), ...copies],
        edges: [
          ...b.edges,
          ...b.edges
            .filter((e) => ids.has(e.source) && ids.has(e.target))
            .map((e) => ({
              ...e,
              id: uid(),
              source: remap.get(e.source)!,
              target: remap.get(e.target)!,
            })),
        ],
      }));
    },
    removeSelected: (selection) => {
      const b = currentBoard(get()),
        ids = descendants(
          b.nodes,
          new Set(selection?.nodes || b.nodes.filter((n) => n.selected).map((n) => n.id)),
        ),
        edgeIds = new Set(
          (selection?.edges || b.edges.filter((e) => e.selected).map((e) => e.id)).filter((id) => {
            const edge = b.edges.find((e) => e.id === id);
            return edge && !isEdgeLocked(edge, b.nodes);
          }),
        );
      if (!ids.size && !edgeIds.size) return;
      checkpoint();
      ids.forEach((id) => controllers.get(id)?.abort());
      mutate((b) => ({
        ...b,
        nodes: b.nodes
          .filter((n) => !ids.has(n.id))
          .map((n) => ({
            ...n,
            data: {
              ...n.data,
              ...(n.data.contextInclude
                ? { contextInclude: n.data.contextInclude.filter((id) => !ids.has(id)) }
                : {}),
              ...(n.data.contextExclude
                ? { contextExclude: n.data.contextExclude.filter((id) => !ids.has(id)) }
                : {}),
            },
          })),
        edges: b.edges.filter(
          (e) => !edgeIds.has(e.id) && !ids.has(e.source) && !ids.has(e.target),
        ),
      }));
    },
    group: () => {
      const b = currentBoard(get());
      const selectedIds = new Set(b.nodes.filter((n) => n.selected).map((n) => n.id));
      const chosen = b.nodes.filter((n) => n.selected && !selectedIds.has(n.parentId || ''));
      if (!chosen.length) return;
      checkpoint();
      const positions = chosen.map((n) => absolutePosition(n, b.nodes));
      const x = Math.min(...positions.map((p) => p.x)) - 30,
        y = Math.min(...positions.map((p) => p.y)) - 60;
      const group = makeNode('group', { x, y });
      group.selected = true;
      group.style = {
        width:
          Math.max(...chosen.map((n, i) => positions[i].x + (Number(n.style?.width) || 340))) -
          x +
          30,
        height:
          Math.max(...chosen.map((n, i) => positions[i].y + (Number(n.style?.height) || 300))) -
          y +
          30,
      };
      const ids = new Set(chosen.map((n) => n.id));
      mutate((b) => ({
        ...b,
        nodes: [
          group,
          ...b.nodes.map((n) => ({
            ...n,
            selected: false,
            ...(ids.has(n.id)
              ? {
                  parentId: group.id,
                  position: {
                    x: absolutePosition(n, b.nodes).x - x,
                    y: absolutePosition(n, b.nodes).y - y,
                  },
                }
              : {}),
          })),
        ],
      }));
    },
    ungroup: (id) => {
      const b = currentBoard(get());
      if (!b.nodes.some((n) => n.id === id && n.type === 'group')) return;
      checkpoint();
      mutate((b) => ({
        ...b,
        nodes: b.nodes
          .filter((n) => n.id !== id)
          .map((n) =>
            n.parentId === id
              ? { ...n, parentId: undefined, position: absolutePosition(n, b.nodes) }
              : n,
          ),
        edges: b.edges.filter((e) => e.source !== id && e.target !== id),
      }));
    },
    branch: (id) => branch(id),
    branchFromMessage: (id, messageId) => branch(id, undefined, true, messageId),
    mergeParents,
    mergeCards,
    branchOnDrop: (source, dragged, original) => {
      const node = currentBoard(get()).nodes.find((n) => n.id === dragged);
      if (!node) return;
      const position = absolutePosition(node, currentBoard(get()).nodes);
      mutate((b) => ({
        ...b,
        nodes: b.nodes.map((n) => (n.id === dragged ? { ...n, position: original } : n)),
      }));
      branch(source, position, false);
    },
    undo: () => {
      const s = get();
      if (!s.past.length || Object.values(s.streaming).some(Boolean)) return;
      const previous = s.past.at(-1)!;
      set({
        boards: s.boards.map((b) => (b.id === s.currentId ? previous : b)),
        past: s.past.slice(0, -1),
        future: [structuredClone(currentBoard(s)), ...s.future],
      });
    },
    redo: () => {
      const s = get();
      if (!s.future.length || Object.values(s.streaming).some(Boolean)) return;
      set({
        boards: s.boards.map((b) => (b.id === s.currentId ? s.future[0] : b)),
        past: [...s.past, structuredClone(currentBoard(s))],
        future: s.future.slice(1),
      });
    },
    layout: () => {
      checkpoint();
      mutate((b) => ({ ...b, nodes: layoutNodes(b.nodes, b.edges) }));
    },
    importBoard: (input) => {
      const copy = copyBoard(validateBoard(input));
      protectSavedData = false;
      set((s) => ({
        boards: [...s.boards, copy],
        currentId: copy.id,
        past: [],
        future: [],
        toast: 'Board imported.',
        storageError: '',
        historyTarget: null,
      }));
    },
    importIntoBoard: (input) => {
      const incoming = copyBoard(validateBoard(input));
      if (!incoming.nodes.length) return 0;
      const target = currentBoard(get());
      const roots = incoming.nodes.filter((n) => !n.parentId);
      const boxes = (nodes: BoardNode[], all: BoardNode[]) =>
        nodes.map((n) => ({
          ...absolutePosition(n, all),
          right: absolutePosition(n, all).x + (Number(n.style?.width) || CHAT_SIZE.width),
        }));
      const existing = boxes(
        target.nodes.filter((n) => n.type !== 'group'),
        target.nodes,
      );
      const imported = boxes(roots, incoming.nodes);
      // Put the block to the right of everything already here, tops aligned.
      const dx = existing.length
        ? Math.max(...existing.map((r) => r.right)) + 120 - Math.min(...imported.map((r) => r.x))
        : 0;
      const dy = existing.length
        ? Math.min(...existing.map((r) => r.y)) - Math.min(...imported.map((r) => r.y))
        : 0;
      checkpoint();
      const added = incoming.nodes.map((n) => ({
        ...n,
        selected: true,
        ...(n.parentId ? {} : { position: { x: n.position.x + dx, y: n.position.y + dy } }),
      }));
      mutate((b) => ({
        ...b,
        nodes: [...b.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), ...added],
        edges: [...b.edges, ...incoming.edges],
      }));
      const first = added.find((n) => !n.parentId) ?? added[0];
      set({
        toast: `Added ${added.length} ${added.length === 1 ? 'card' : 'cards'} to this canvas.`,
        historyTarget: { boardId: target.id, nodeId: first.id, focus: false, reveal: true },
      });
      return added.length;
    },
    applySyncedWorkspace: ({ boards, currentId, organization }) => {
      if (!boards.length) return;
      set((s) => {
        const id = [currentId, s.currentId].find((c) => c && boards.some((b) => b.id === c));
        const nextId = id ?? boards[0].id;
        const replacedCurrent = currentBoard(s) !== boards.find((b) => b.id === nextId);
        return {
          boards,
          currentId: nextId,
          organization: organization ?? s.organization,
          ...(replacedCurrent ? { past: [], future: [], historyTarget: null } : {}),
        };
      });
    },
    importWorkspace: (input) => {
      const backup = validateWorkspaceBackup(input);
      const boards = backup.boards.map((board) => copyBoard(board));
      const source = backup.organization;
      const folderIds = new Map(source.folders.map((f) => [f.id, uid()]));
      const boardIds = new Map(backup.boards.map((b, i) => [b.id, boards[i].id]));
      const existing = get().organization;
      const organization: WorkspaceOrganization = {
        folders: [
          ...existing.folders,
          ...source.folders.map((f) => ({
            ...f,
            id: folderIds.get(f.id)!,
            parentId: f.parentId ? folderIds.get(f.parentId) : undefined,
          })),
        ],
        boardFolders: {
          ...existing.boardFolders,
          ...Object.fromEntries(
            Object.entries(source.boardFolders).map(([id, folder]) => [
              boardIds.get(id)!,
              folderIds.get(folder)!,
            ]),
          ),
        },
        favoriteBoardIds: [
          ...existing.favoriteBoardIds,
          ...source.favoriteBoardIds.map((id) => boardIds.get(id)!),
        ],
        templates: [
          ...existing.templates,
          ...source.templates.map((t) => ({ ...t, id: uid(), board: copyBoard(t.board, true) })),
        ],
      };
      validateOrganization(organization, [...get().boards, ...boards], validateBoard);
      const snapshots = backup.snapshots.map((snapshot) => ({
        ...snapshot,
        id: uid(),
        board: copyBoard(snapshot.board, true),
      }));
      if (snapshots.length) writeSnapshots([...get().snapshots, ...snapshots]);
      protectSavedData = false;
      set((s) => ({
        boards: [...s.boards, ...boards],
        currentId: boards[backup.boards.findIndex((b) => b.id === backup.currentId)].id,
        snapshots: [...s.snapshots, ...snapshots],
        organization,
        past: [],
        future: [],
        historyTarget: null,
        storageError: '',
        toast: `${boards.length} canvases imported. Existing work was kept.`,
      }));
    },
    createSnapshot: (name) => {
      if (Object.values(get().streaming).some(Boolean))
        throw new Error('Stop active generations before taking a snapshot.');
      if (!name.trim() || name.length > 120)
        throw new Error('Enter a snapshot name (1–120 characters).');
      const snapshot: Snapshot = {
        id: uid(),
        name: name.trim(),
        createdAt: Date.now(),
        board: validateBoard(currentBoard(get())),
      };
      const snapshots = [...get().snapshots, snapshot];
      writeSnapshots(snapshots);
      set({ snapshots, snapshotError: '', toast: 'Snapshot saved on this device.' });
    },
    restoreSnapshot: (id) => {
      const snapshot = get().snapshots.find((s) => s.id === id);
      if (!snapshot) throw new Error('Snapshot no longer exists.');
      get().importBoard({ ...snapshot.board, name: `${snapshot.board.name} (restored)` });
      set({ toast: 'Snapshot restored as a new canvas. Existing work was kept.' });
    },
    deleteSnapshot: (id) => {
      const snapshots = get().snapshots.filter((s) => s.id !== id);
      writeSnapshots(snapshots);
      set({ snapshots, snapshotError: '' });
    },
    stop: (id) => controllers.get(id)?.abort(),
    generate: async (id, text, record = true) => {
      if (get().streaming[id]) return;
      const board = currentBoard(get()),
        node = board.nodes.find((n) => n.id === id);
      if (!node || node.type !== 'chat') return;
      const provider = node.data.provider || 'openai';
      const model = node.data.model || get().model;
      if (!get().providers.find((p) => p.id === provider)?.configured) {
        set({ modelsOpen: true, settingsProvider: provider });
        return;
      }
      let messages = [...node.data.messages];
      if (text !== undefined) {
        // One question per card: new questions branch, they never append to a used card.
        if (!text.trim() || isUsedConversation(node)) return;
        messages.push({ id: uid(), role: 'user', content: text.trim() });
      } else {
        if (messages.at(-1)?.role === 'assistant') messages.pop();
        if (!messages.length) return;
      }
      const requestMessages = contextFor(
        id,
        board.nodes.map((n) =>
          n.id === id
            ? {
                ...n,
                data: { ...n.data, messages },
              }
            : n,
        ),
        board.edges,
      ).map(({ role, content }) => ({ role, content }));
      const estimatedTokens = estimateTokens(requestMessages);
      if (node.data.contextTokenLimit && estimatedTokens > node.data.contextTokenLimit) {
        mutate((b) => ({
          ...b,
          nodes: b.nodes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    error: `Estimated input (${estimatedTokens.toLocaleString()} tokens) exceeds the context budget (${node.data.contextTokenLimit!.toLocaleString()}). Adjust context or raise the budget. Nothing was sent.`,
                  },
                }
              : n,
          ),
        }));
        return;
      }
      if (record) checkpoint();
      const assistantId = uid(),
        controller = new AbortController();
      controllers.set(id, controller);
      const update = (fn: (data: NodeData) => NodeData) =>
        mutate(
          (b) => ({
            ...b,
            nodes: b.nodes.map((n) => (n.id === id ? { ...n, data: fn(n.data) } : n)),
          }),
          board.id,
        );
      update((data) => ({ ...data, error: undefined, messages }));
      update((data) => ({
        ...data,
        messages: [...messages, { id: assistantId, role: 'assistant', content: '' }],
      }));
      set((s) => ({ streaming: { ...s.streaming, [id]: true } }));
      let usage: TokenUsage | null = null;
      let output = '';
      let completed = false;
      try {
        const response = await apiFetch('/api/chat', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider, model, messages: requestMessages }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || `Request failed (${response.status}).`);
        }
        if (!response.body) throw new Error('No response stream received.');
        let done = false;
        for await (const raw of sseData(response.body)) {
          const event = JSON.parse(raw);
          if (event.error) throw new Error(event.error);
          if (event.usage)
            usage =
              reportedUsage(
                event.usage.inputTokens,
                event.usage.outputTokens,
                event.usage.totalTokens,
              ) ?? usage;
          if (typeof event.token === 'string') {
            output += event.token;
            update((data) => ({
              ...data,
              messages: data.messages.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + event.token } : m,
              ),
            }));
          }
          if (event.done) {
            done = true;
            completed = true;
            break;
          }
        }
        if (!done && !controller.signal.aborted)
          throw new Error('Response interrupted. Retry to generate again.');
      } catch (error) {
        if (!controller.signal.aborted)
          update((data) => ({
            ...data,
            error: error instanceof Error ? error.message : 'Unable to contact AI provider.',
          }));
      } finally {
        update((data) => ({
          ...data,
          messages: data.messages.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  generation: {
                    provider,
                    model,
                    usage: usage ?? estimatedUsage(estimatedTokens, output),
                    status: completed
                      ? 'completed'
                      : controller.signal.aborted
                        ? 'cancelled'
                        : 'failed',
                  },
                }
              : m,
          ),
        }));
        controllers.delete(id);
        set((s) => ({ streaming: { ...s.streaming, [id]: false } }));
      }
    },
  };
});

export function saveWorkspace() {
  if (protectSavedData) return;
  try {
    const { boards, currentId, organization } = useStore.getState();
    localStorage.setItem(
      'branchboard.workspace.v1',
      JSON.stringify({
        boards: boards.map((b) => ({ ...b, name: b.name.trim() || 'Untitled canvas' })),
        currentId,
        organization,
      }),
    );
    if (useStore.getState().storageError) useStore.setState({ storageError: '' });
  } catch {
    useStore.setState({
      storageError:
        'Browser storage is full or unavailable. Export a JSON backup to keep your work safe.',
    });
  }
}
let timer: ReturnType<typeof setTimeout>;
useStore.subscribe((s, previous) => {
  if (
    s.boards !== previous.boards ||
    s.currentId !== previous.currentId ||
    s.organization !== previous.organization
  ) {
    clearTimeout(timer);
    if (s.boards.some((board) => board.nodes.some((node) => node.dragging))) return;
    timer = setTimeout(saveWorkspace, 350);
  }
});
if (typeof window !== 'undefined') window.addEventListener('pagehide', saveWorkspace);

/**
 * Drafts follow the person. Sending moves the selection to a new card, and the sent text must not
 * follow it there, so the send action switches carrying off while it runs.
 */
let suppressCarry = false;
const sendWithoutCarry = useStore.getState().sendComposerMessage;
useStore.setState({
  sendComposerMessage: (...args) => {
    suppressCarry = true;
    try {
      return sendWithoutCarry(...args);
    } finally {
      suppressCarry = false;
    }
  },
});
/** The last real destination per canvas. Choosing between several cards is neutral: it neither
 * receives a draft nor forgets where the text came from. */
const lastDestination = new Map<string, string | null>();
let draftTimer: ReturnType<typeof setTimeout>;
useStore.subscribe((s, previous) => {
  if (s.boards !== previous.boards || s.currentId !== previous.currentId) {
    const board = currentBoard(s);
    const target = composerTarget(board, s.streaming);
    if (target.kind !== 'choose') {
      const to = destinationId(target);
      const from = lastDestination.get(board.id);
      lastDestination.set(board.id, to);
      if (!suppressCarry && from !== undefined && from !== to) {
        const next = carryDraft(s.composerDrafts, board.id, from, to);
        if (next !== s.composerDrafts) useStore.setState({ composerDrafts: next });
      }
    }
    const ids = (b: Board) => b.nodes.length;
    const previousBoard = previous.boards.find((b) => b.id === board.id);
    if (!previousBoard || ids(previousBoard) !== ids(board)) {
      const pruned = pruneDrafts(useStore.getState().composerDrafts, s.boards);
      if (pruned !== useStore.getState().composerDrafts)
        useStore.setState({ composerDrafts: pruned });
    }
  }
  if (s.composerDrafts !== previous.composerDrafts) {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => saveDrafts(useStore.getState().composerDrafts), 400);
  }
});
if (typeof window !== 'undefined')
  window.addEventListener('pagehide', () => saveDrafts(useStore.getState().composerDrafts));

/** Sign-out: stop writing this workspace to the device before its local copy is removed. */
export function stopWorkspaceSaving() {
  protectSavedData = true;
  clearTimeout(timer);
}

/** True when two boards differ only in node positions (as on every drag frame). */
function sameContent(a: Board, b: Board) {
  return (
    a.id === b.id &&
    a.edges === b.edges &&
    a.nodes.length === b.nodes.length &&
    a.nodes.every((n, i) => {
      const m = b.nodes[i];
      return (
        n.id === m.id &&
        n.type === m.type &&
        n.data === m.data &&
        n.selected === m.selected &&
        n.style?.width === m.style?.width &&
        n.style?.height === m.style?.height
      );
    })
  );
}

/**
 * The current board for components that read content, selection, sizes and edges but not
 * positions: it keeps its identity while cards are only moved, so dragging a card does not
 * re-render (or re-estimate tokens in) the message bar and token island on every frame.
 */
export function useContentBoard() {
  const cache = useRef<Board | null>(null);
  return useStore((s) => {
    const board = currentBoard(s);
    if (cache.current && sameContent(cache.current, board)) return cache.current;
    cache.current = board;
    return board;
  });
}
