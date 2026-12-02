import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { composerTarget, destinationId, draftKey } from '../src/composer';
import { absolutePosition, contextFor, estimateTokens, isEdgeLocked } from '../src/graph';
import { providerDefinitions, providerIds } from '../src/providers';
import { emptyOrganization } from '../src/organization';
import type { Board } from '../src/types';

let store: typeof import('../src/store');
const memory = new Map<string, string>();
beforeAll(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) || null,
    setItem: (key: string, value: string) => memory.set(key, value),
  });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  store = await import('../src/store');
});
beforeEach(() => {
  store.useStore.getState().newBoard();
  store.useStore.setState({
    boards: [store.currentBoard(store.useStore.getState())],
    organization: emptyOrganization(),
    configured: true,
    streaming: {},
    composerDrafts: {},
    composerModels: {},
    modelPreferences: { version: 1, recent: [] },
    modelPreferenceError: '',
    modelDiscovery: { ollama: { loading: false, updatedAt: Date.now() } },
    settingsOpen: false,
    modelsOpen: false,
    snapshots: [],
    snapshotError: '',
    storageError: '',
    providers: providerIds.map((id) => ({
      id,
      name: providerDefinitions[id].name,
      configured: id === 'openai' || id === 'ollama',
      hasKey: id === 'openai',
      baseURL: providerDefinitions[id].baseURL,
      models: providerDefinitions[id].models,
      extraModels: [],
      defaultModel: providerDefinitions[id].models[0] || '',
    })),
  });
});
const selected = () =>
  store.currentBoard(store.useStore.getState()).nodes.filter((n) => n.selected);
const board = () => store.currentBoard(store.useStore.getState());
describe('canvas clipboard and drag persistence', () => {
  it('deletes an inactive canvas without changing the active graph, history, viewport or draft', () => {
    const s = store.useStore.getState(),
      inactive = board().id;
    const oldNode = s.addNode('chat', { x: 10, y: 20 });
    s.setComposerDraft(inactive, oldNode, 'Remove only this draft');
    s.newBoard();
    const active = board().id,
      node = s.addNode('note', { x: 40, y: 50 });
    s.updateNode(node, { note: 'Keep this undoable edit' }, true);
    s.setComposerDraft(active, null, 'Keep my active draft');
    const before = store.useStore.getState(),
      activeBoard = board();
    s.deleteBoard(inactive);
    const after = store.useStore.getState();
    expect(after.currentId).toBe(active);
    expect(board()).toBe(activeBoard);
    expect(after.past).toBe(before.past);
    expect(after.future).toBe(before.future);
    expect(after.composerDrafts[draftKey(active, null)]).toBe('Keep my active draft');
    expect(after.composerDrafts[draftKey(inactive, oldNode)]).toBeUndefined();
    s.undo();
    expect(board().nodes.find((n) => n.id === node)?.data.note).not.toBe('Keep this undoable edit');
  });
  it('keeps confirmed deletion pinned to its original nodes when selection changes', () => {
    const s = store.useStore.getState(),
      a = s.addNode('note', { x: 0, y: 0 }),
      b = s.addNode('note', { x: 500, y: 0 });
    s.removeSelected({ nodes: [a], edges: [] });
    expect(board().nodes.map((n) => n.id)).toEqual([b]);
    s.undo();
    expect(board().nodes.map((n) => n.id)).toEqual([a, b]);
  });
  it('preserves optional creation metadata without inventing legacy timestamps from edits', () => {
    const old = structuredClone(board());
    delete old.createdAt;
    old.updatedAt = 999999;
    expect(store.validateBoard(old).createdAt).toBeUndefined();
    expect(store.validateBoard({ ...old, createdAt: 10 }).createdAt).toBe(10);
    expect(board().createdAt).toBeTypeOf('number');
  });
  it('normalizes reset ports across validation, backup and snapshots', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { portPositions: { source: undefined, target: { x: 0, y: 0.5 } } });
    const validated = store.validateBoard(board());
    expect(validated.nodes[0].data.portPositions).toEqual({ target: { x: 0, y: 0.5 } });
    expect(() => store.workspaceBackup()).not.toThrow();
    s.createSnapshot('Reset ports');
    expect(store.useStore.getState().snapshots).toHaveLength(1);
    expect(store.useStore.getState().snapshotError).toBe('');
  });
  it('inherits an explicitly chosen provider and model when branching', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { provider: 'ollama', model: 'qwen3:8b' });
    const child = s.branch(id);
    expect(board().nodes.find((n) => n.id === child)?.data).toMatchObject({
      provider: 'ollama',
      model: 'qwen3:8b',
    });
  });
  it('copies an induced graph across canvases, remaps references, and pastes in one undo step', () => {
    const s = store.useStore.getState();
    const a = s.addNode('note', { x: 0, y: 0 });
    const b = s.addNode('chat', { x: 500, y: 0 });
    s.connect(a, b);
    s.updateNode(b, {
      contextInclude: [a],
      messages: [{ id: 'turn', role: 'user', content: 'Preserved turn' }],
    });
    s.nodesChange([{ type: 'select', id: a, selected: true }]);
    const past = store.useStore.getState().past.length;
    s.copySelection();
    expect(store.useStore.getState().past).toHaveLength(past);
    s.newBoard();
    s.pasteSelection({ x: 100, y: 120 });
    expect(board().nodes).toHaveLength(2);
    expect(board().nodes.every((n) => n.selected && n.id !== a && n.id !== b)).toBe(true);
    const note = board().nodes.find((n) => n.type === 'note')!;
    const chat = board().nodes.find((n) => n.type === 'chat')!;
    expect(note.position).toEqual({ x: 100, y: 120 });
    expect(chat.data.contextInclude).toEqual([note.id]);
    expect(chat.data.messages[0].content).toBe('Preserved turn');
    expect(board().edges[0]).toMatchObject({ source: note.id, target: chat.id });
    expect(store.useStore.getState().past).toHaveLength(1);
    s.undo();
    expect(board().nodes).toHaveLength(0);
    s.redo();
    expect(board().nodes).toHaveLength(2);
    expect(JSON.stringify(store.workspaceBackup())).not.toContain('nodeClipboard');
  });
  it('copies group descendants and detaches a copied child from an external parent', () => {
    const s = store.useStore.getState();
    const id = s.addNode('note', { x: 150, y: 200 });
    s.group();
    const group = board().nodes.find((n) => n.type === 'group')!;
    s.copySelection();
    s.newBoard();
    s.pasteSelection();
    const copiedGroup = board().nodes.find((n) => n.type === 'group')!;
    const child = board().nodes.find((n) => n.type === 'note')!;
    expect(copiedGroup.id).not.toBe(group.id);
    expect(child.parentId).toBe(copiedGroup.id);
    const world = absolutePosition(child, board().nodes);
    s.nodesChange(
      board().nodes.map((n) => ({ type: 'select', id: n.id, selected: n.id === child.id })),
    );
    s.copySelection();
    expect(store.useStore.getState().nodeClipboard?.nodes[0]).toMatchObject({
      parentId: undefined,
      position: world,
    });
    expect(child.id).not.toBe(id);
  });
  it('defers debounced autosave until a drag finishes and strips legacy header-only drag handles', async () => {
    vi.useFakeTimers();
    try {
      const s = store.useStore.getState();
      const id = s.addNode('note', { x: 0, y: 0 });
      store.saveWorkspace();
      const saved = memory.get('branchboard.workspace.v1');
      s.nodesChange([{ type: 'position', id, position: { x: 120, y: 140 }, dragging: true }]);
      await vi.advanceTimersByTimeAsync(600);
      expect(memory.get('branchboard.workspace.v1')).toBe(saved);
      s.nodesChange([{ type: 'position', id, position: { x: 120, y: 140 }, dragging: false }]);
      await vi.advanceTimersByTimeAsync(351);
      expect(memory.get('branchboard.workspace.v1')).not.toBe(saved);
      const migrated = store.validateBoard({
        ...board(),
        nodes: board().nodes.map((n) => ({ ...n, dragHandle: '.node-heading' })),
      });
      expect(migrated.nodes[0].dragHandle).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
describe('annotation persistence and history', () => {
  const ink = () => ({
    layers: [{ id: 'ink', name: 'Ink', visible: true, locked: false }],
    items: [
      {
        id: 'stroke',
        layerId: 'ink',
        kind: 'pen' as const,
        color: '#8064c3',
        width: 3,
        points: [
          { x: 10, y: 20 },
          { x: 90, y: 80 },
        ],
      },
    ],
  });
  it('commits each gesture/layer change once, undoes, redoes and preserves annotations through validation', () => {
    const s = store.useStore.getState();
    expect(s.setAnnotations(ink())).toBe(true);
    expect(store.useStore.getState().past).toHaveLength(1);
    expect(s.setAnnotations(ink())).toBe(true);
    expect(store.useStore.getState().past).toHaveLength(1);
    expect(store.validateBoard(board()).annotations).toEqual(ink());
    s.undo();
    expect(board().annotations).toBeUndefined();
    s.redo();
    expect(board().annotations).toEqual(ink());
    s.setAnnotations({ ...ink(), layers: [{ ...ink().layers[0], locked: true, visible: false }] });
    s.undo();
    expect(board().annotations?.layers[0].visible).toBe(true);
    expect(() => s.setAnnotations({ ...ink(), layers: [] })).toThrow();
    expect(board().annotations).toEqual(ink());
    store.useStore.setState({ streaming: { active: true } });
    expect(s.setAnnotations({ layers: [], items: [] })).toBe(false);
    expect(board().annotations).toEqual(ink());
  });
  it('remaps marks and layers through board/workspace imports and snapshot restoration', () => {
    const s = store.useStore.getState();
    s.setAnnotations(ink());
    const original = structuredClone(board());
    s.importBoard(original);
    expect(board().annotations?.layers[0].id).not.toBe('ink');
    expect(board().annotations?.items[0].id).not.toBe('stroke');
    expect(board().annotations?.items[0].layerId).toBe(board().annotations?.layers[0].id);
    s.createSnapshot('Drawing');
    const snapshot = store.useStore.getState().snapshots[0];
    const backup = store.workspaceBackup();
    s.setAnnotations({ layers: [], items: [] });
    s.restoreSnapshot(snapshot.id);
    expect(board().annotations?.items).toHaveLength(1);
    s.importWorkspace(backup);
    expect(board().annotations?.items).toHaveLength(1);
    expect(board().annotations?.items[0].layerId).toBe(board().annotations?.layers[0].id);
    expect(board().annotations?.items[0].id).not.toBe(original.annotations?.items[0].id);
  });
});
function select(...ids: string[]) {
  store.useStore
    .getState()
    .nodesChange(
      board().nodes.map((n) => ({ id: n.id, type: 'select', selected: ids.includes(n.id) })),
    );
}

describe('unified message bar routing and drafts', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response('data: {"token":"Test reply"}\n\ndata: {"done":true}\n\n'),
    );
  });
  afterEach(() => vi.restoreAllMocks());
  const settled = () =>
    vi.waitFor(() => {
      expect(Object.values(store.useStore.getState().streaming).some(Boolean)).toBe(false);
    });
  it('routes only an unambiguous chat and keeps board/node drafts out of history and backups', () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    const chat = s.addNode('chat', { x: 0, y: 0 });
    const note = s.addNode('note', { x: 400, y: 0 });
    expect(composerTarget(board()).kind).toBe('new');
    select(chat, note);
    expect(composerTarget(board()).kind).toBe('choose');
    select(chat);
    expect(composerTarget(board())).toMatchObject({ kind: 'chat', node: { id: chat } });
    const history = store.useStore.getState().past.length;
    s.setComposerDraft(boardId, chat, 'Chat draft');
    s.setComposerDraft(boardId, null, 'New draft');
    select(note);
    s.newBoard();
    s.setComposerDraft(board().id, null, 'Another canvas');
    s.switchBoard(boardId);
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, chat)]).toBe('Chat draft');
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, null)]).toBe('New draft');
    // Drafts neither mutate the saved graph nor become template/backup history.
    expect(history).toBe(2);
    expect(JSON.stringify(store.workspaceBackup())).not.toContain('Chat draft');
    store.saveWorkspace();
    expect(memory.get('branchboard.workspace.v1')).not.toContain('New draft');
  });
  it('creates a fresh chat and sends in one undo step, consuming only its new-chat draft', async () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    const other = s.addNode('chat', { x: 600, y: 0 });
    s.nodesChange([{ type: 'select', id: other, selected: false }]);
    store.useStore.setState({ past: [], future: [] });
    s.setComposerDraft(boardId, null, 'First question');
    s.setComposerDraft(boardId, other, 'Keep me');
    const id = s.sendComposerMessage(boardId, null, 'First question', { x: 40, y: 80 });
    expect(id).toBeTruthy();
    expect(board().nodes).toHaveLength(2);
    expect(board().nodes.find((n) => n.id === id)).toMatchObject({
      position: { x: 40, y: 80 },
      selected: true,
    });
    expect(board().edges).toHaveLength(0);
    expect(store.useStore.getState().past).toHaveLength(1);
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, null)]).toBeUndefined();
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, other)]).toBe('Keep me');
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, id!)]).toBeUndefined();
    await settled();
    expect(
      board()
        .nodes.find((n) => n.id === id)!
        .data.messages.map((m) => m.content),
    ).toEqual(['First question', 'Test reply']);
    s.undo();
    expect(board().nodes).toHaveLength(1);
    s.redo();
    expect(board().nodes.find((n) => n.id === id)!.data.messages).toHaveLength(2);
  });
  it('keeps new-chat model choices per canvas and sends with the exact chosen provider/model in one undo step', async () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    s.setComposerDraft(boardId, null, 'Use my chosen model');
    expect(s.setComposerModel(boardId, null, 'ollama', 'qwen3:8b')).toBe(true);
    expect(board().nodes).toHaveLength(0);
    expect(store.useStore.getState().past).toHaveLength(0);
    s.newBoard();
    expect(store.useStore.getState().composerModels[board().id]).toBeUndefined();
    s.switchBoard(boardId);
    expect(store.useStore.getState().composerModels[boardId]).toEqual({
      provider: 'ollama',
      model: 'qwen3:8b',
    });
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, null)]).toBe(
      'Use my chosen model',
    );
    expect(JSON.stringify(store.workspaceBackup())).not.toContain('composerModels');
    store.saveWorkspace();
    expect(JSON.parse(memory.get('branchboard.workspace.v1')!)).not.toHaveProperty(
      'composerModels',
    );
    const id = s.sendComposerMessage(boardId, null, 'Use my chosen model', { x: 0, y: 0 });
    await settled();
    expect(board().nodes[0].data).toMatchObject({ provider: 'ollama', model: 'qwen3:8b' });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toMatchObject({
      provider: 'ollama',
      model: 'qwen3:8b',
    });
    expect(store.useStore.getState().past).toHaveLength(1);
    s.undo();
    expect(board().nodes).toHaveLength(0);
    s.redo();
    expect(board().nodes[0]).toMatchObject({ id, data: { provider: 'ollama', model: 'qwen3:8b' } });
  });
  it('changes only the selected conversation model, keeps its draft, and supports undo/redo', async () => {
    const s = store.useStore.getState();
    const first = s.addNode('chat', { x: 0, y: 0 });
    const second = s.addNode('chat', { x: 450, y: 0 });
    select(first);
    s.setComposerDraft(board().id, first, 'Keep this draft');
    expect(s.setComposerModel(board().id, first, 'ollama', 'exact-local-model')).toBe(true);
    expect(board().nodes.find((n) => n.id === first)?.data).toMatchObject({
      provider: 'ollama',
      model: 'exact-local-model',
    });
    expect(board().nodes.find((n) => n.id === second)?.data.provider).toBeUndefined();
    expect(store.useStore.getState().composerDrafts[draftKey(board().id, first)]).toBe(
      'Keep this draft',
    );
    expect(fetch).not.toHaveBeenCalled();
    s.undo();
    expect(board().nodes.find((n) => n.id === first)?.data.provider).toBeUndefined();
    s.redo();
    expect(s.sendComposerMessage(board().id, first, 'Keep this draft', { x: 0, y: 0 })).toBe(first);
    await settled();
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toMatchObject({
      provider: 'ollama',
      model: 'exact-local-model',
    });
  });
  it('branches a follow-up from a used card instead of adding a second question', async () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    const parent = s.sendComposerMessage(boardId, null, 'First question', { x: 0, y: 0 })!;
    await settled();
    const history = store.useStore.getState().past.length;
    // The parent is still selected: its next message must become a linked child card.
    s.setComposerDraft(boardId, parent, 'Follow-up');
    const child = s.sendComposerMessage(boardId, parent, 'Follow-up', { x: 0, y: 0 });
    expect(child).toBeTruthy();
    expect(child).not.toBe(parent);
    expect(board().edges).toEqual([expect.objectContaining({ source: parent, target: child })]);
    expect(board().nodes.find((n) => n.id === child)?.selected).toBe(true);
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, parent)]).toBeUndefined();
    await settled();
    const byId = (id: string) => board().nodes.find((n) => n.id === id)!;
    expect(byId(parent).data.messages.map((m) => m.content)).toEqual([
      'First question',
      'Test reply',
    ]);
    expect(byId(child!).data.messages.map((m) => m.content)).toEqual(['Follow-up', 'Test reply']);
    // The child sends its parent's conversation as inherited context.
    const payload = JSON.parse(vi.mocked(fetch).mock.calls.at(-1)![1]!.body as string);
    expect(payload.messages.map((m: { content: string }) => m.content)).toEqual([
      'First question',
      'Test reply',
      'Follow-up',
    ]);
    // Creating the branch and its first turn is a single undo step.
    expect(store.useStore.getState().past).toHaveLength(history + 1);
    s.undo();
    expect(board().nodes.map((n) => n.id)).toEqual([parent]);
    expect(board().edges).toHaveLength(0);
  });
  it('applies a branch model choice to the new card without relabelling the parent', async () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    const parent = s.sendComposerMessage(boardId, null, 'Question', { x: 0, y: 0 })!;
    await settled();
    const before = structuredClone(board().nodes[0].data);
    expect(s.setComposerModel(boardId, parent, 'ollama', 'branch-model')).toBe(true);
    expect(board().nodes[0].data).toEqual(before);
    const child = s.sendComposerMessage(boardId, parent, 'Try another model', { x: 0, y: 0 })!;
    expect(board().nodes.find((n) => n.id === child)?.data).toMatchObject({
      provider: 'ollama',
      model: 'branch-model',
    });
    expect(store.useStore.getState().branchModels).toEqual({});
    await settled();
    expect(JSON.parse(vi.mocked(fetch).mock.calls.at(-1)![1]!.body as string)).toMatchObject({
      provider: 'ollama',
      model: 'branch-model',
    });
  });
  it('never appends a second question and waits for an unanswered one to be regenerated', async () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    const chat = s.sendComposerMessage(boardId, null, 'Only question', { x: 0, y: 0 })!;
    await settled();
    const calls = vi.mocked(fetch).mock.calls.length;
    await s.generate(chat, 'Sneaky second question');
    expect(board().nodes[0].data.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);
    // A failed request leaves an unanswered question: branching would stack two user turns.
    s.updateNode(chat, { messages: board().nodes[0].data.messages.slice(0, 1) });
    expect(s.sendComposerMessage(boardId, chat, 'Follow-up', { x: 0, y: 0 })).toBeNull();
    expect(board().nodes).toHaveLength(1);
    // Regenerating the card itself still works.
    await s.generate(chat);
    expect(board().nodes[0].data.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });
  it('merges two answered cards and asks in the merged card with one send and one undo', async () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    const left = s.sendComposerMessage(boardId, null, 'Left question', { x: 0, y: 0 })!;
    await settled();
    select(); // a new root card needs an empty selection
    const right = s.sendComposerMessage(boardId, null, 'Right question', { x: 600, y: 0 })!;
    await settled();
    select(left, right);
    const target = composerTarget(board());
    expect(target.kind).toBe('merge');
    const destination = destinationId(target)!;
    expect(destination).toBe(`merge:${[left, right].sort().join(',')}`);
    const history = store.useStore.getState().past.length;
    const child = s.sendComposerMessage(boardId, destination, 'Combine them', { x: 0, y: 0 })!;
    expect(
      board()
        .edges.filter((e) => e.target === child)
        .map((e) => e.source)
        .sort(),
    ).toEqual([left, right].sort());
    await settled();
    const merged = board().nodes.find((n) => n.id === child)!;
    expect(merged.data.messages.map((m) => m.content)).toEqual(['Combine them', 'Test reply']);
    const payload = JSON.parse(vi.mocked(fetch).mock.calls.at(-1)![1]!.body as string);
    expect(payload.messages.map((m: { content: string }) => m.content)).toEqual([
      'Left question',
      'Test reply',
      'Right question',
      'Test reply',
      'Combine them',
    ]);
    expect(store.useStore.getState().past).toHaveLength(history + 1);
    s.undo();
    expect(
      board()
        .nodes.map((n) => n.id)
        .sort(),
    ).toEqual([left, right].sort());
  });
  it('only merges cards that have something to say and are not waiting or streaming', async () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    const empty = s.addNode('chat', { x: 0, y: 0 });
    select();
    const answered = s.sendComposerMessage(boardId, null, 'Question', { x: 600, y: 0 })!;
    await settled();
    const note = s.addNode('note', { x: 0, y: 600 });
    select(empty, answered);
    // An empty card keeps the explicit-destination rule: no broadcast, no merge.
    expect(composerTarget(board()).kind).toBe('choose');
    select(note, answered);
    expect(composerTarget(board()).kind).toBe('choose'); // blank note
    s.updateNode(note, { note: 'Constraints' });
    select(note, answered);
    expect(composerTarget(board()).kind).toBe('merge');
    expect(composerTarget(board(), { [answered]: true }).kind).toBe('choose');
    s.updateNode(answered, {
      messages: board()
        .nodes.find((n) => n.id === answered)!
        .data.messages.slice(0, 1),
    });
    select(note, answered);
    expect(composerTarget(board()).kind).toBe('choose'); // unanswered question
  });
  it('rejects stale, ambiguous, streaming and invalid model changes without rerouting', () => {
    const s = store.useStore.getState();
    const first = s.addNode('chat', { x: 0, y: 0 });
    const second = s.addNode('chat', { x: 450, y: 0 });
    expect(s.setComposerModel(board().id, first, 'ollama', 'wrong-destination')).toBe(false);
    expect(s.setComposerModel('old-canvas', second, 'ollama', 'wrong-canvas')).toBe(false);
    expect(s.setComposerModel(board().id, null, 'ollama', 'not-a-new-chat')).toBe(false);
    select(first, second);
    expect(s.setComposerModel(board().id, first, 'ollama', 'ambiguous')).toBe(false);
    select(first);
    store.useStore.setState({ streaming: { [first]: true } });
    expect(s.setComposerModel(board().id, first, 'ollama', 'streaming')).toBe(false);
    store.useStore.setState({ streaming: {} });
    for (const model of ['', '  ', 'x\ny', 'x'.repeat(513)])
      expect(s.setComposerModel(board().id, first, 'ollama', model)).toBe(false);
    expect(board().nodes.every((n) => n.data.provider === undefined)).toBe(true);
    expect(store.useStore.getState().composerModels).toEqual({});
    expect(fetch).not.toHaveBeenCalled();
  });
  it('retains a previously chosen model and draft if its provider becomes unconfigured before sending', () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    s.setComposerDraft(boardId, null, 'Wait for setup');
    store.useStore.setState({
      providers: s.providers.map((p) =>
        p.id === 'anthropic' ? { ...p, configured: true, hasKey: true } : p,
      ),
    });
    expect(s.setComposerModel(boardId, null, 'anthropic', 'claude-exact-id')).toBe(true);
    store.useStore.setState({
      providers: s.providers.map((p) =>
        p.id === 'anthropic' ? { ...p, configured: false, hasKey: false } : p,
      ),
    });
    expect(s.sendComposerMessage(boardId, null, 'Wait for setup', { x: 0, y: 0 })).toBeNull();
    expect(store.useStore.getState()).toMatchObject({
      modelsOpen: true,
      settingsProvider: 'anthropic',
    });
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, null)]).toBe(
      'Wait for setup',
    );
    expect(store.useStore.getState().composerModels[boardId]).toEqual({
      provider: 'anthropic',
      model: 'claude-exact-id',
    });
    expect(board().nodes).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('continues the selected branch using inherited context and its own provider/model', async () => {
    const s = store.useStore.getState();
    const parent = s.addNode('note', { x: 0, y: 0 });
    s.updateNode(parent, { note: 'Use these constraints' });
    const child = s.branch(parent);
    s.updateNode(child, { provider: 'ollama', model: 'local-model' });
    const history = store.useStore.getState().past.length;
    expect(s.sendComposerMessage(board().id, child, 'Continue', { x: 0, y: 0 })).toBe(child);
    await settled();
    expect(store.useStore.getState().past).toHaveLength(history + 1);
    const payload = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    expect(payload).toMatchObject({ provider: 'ollama', model: 'local-model' });
    expect(payload.messages.map((m: { content: string }) => m.content)).toEqual([
      'Context note — Untitled note:\nUse these constraints',
      'Continue',
    ]);
    await s.generate(child);
    expect(
      board()
        .nodes.find((n) => n.id === child)!
        .data.messages.filter((m) => m.role === 'user'),
    ).toHaveLength(1);
  });
  it('rejects ambiguous, stale, missing, blank and oversized destinations without creating nodes or requests', () => {
    const s = store.useStore.getState();
    const chat = s.addNode('chat', { x: 0, y: 0 });
    const note = s.addNode('note', { x: 400, y: 0 });
    const submit = (boardId = board().id, nodeId: string | null = chat, text = 'Keep draft') =>
      s.sendComposerMessage(boardId, nodeId, text, { x: 0, y: 0 });
    select(chat, note);
    expect(submit()).toBeNull();
    expect(submit(board().id, null)).toBeNull();
    select(note);
    expect(submit()).toBeNull();
    select(chat);
    expect(submit('previous-board')).toBeNull();
    expect(submit(board().id, 'deleted-node')).toBeNull();
    expect(submit(board().id, chat, '  ')).toBeNull();
    expect(submit(board().id, chat, 'x'.repeat(100_001))).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(board().nodes).toHaveLength(2);
    expect(board().nodes[0].data.messages).toHaveLength(0);
  });
  it('keeps drafts when setup or budget blocks sending and never creates an unconfigured new chat', () => {
    const s = store.useStore.getState();
    const boardId = board().id;
    s.setComposerDraft(boardId, null, 'Keep new draft');
    store.useStore.setState({ providers: [] });
    expect(s.sendComposerMessage(boardId, null, 'Keep new draft', { x: 0, y: 0 })).toBeNull();
    expect(board().nodes).toHaveLength(0);
    expect(store.useStore.getState()).toMatchObject({
      modelsOpen: true,
      settingsProvider: 'openai',
    });
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, null)]).toBe(
      'Keep new draft',
    );
    store.useStore.setState({
      providers: [{ id: 'openai', configured: true } as (typeof s.providers)[number]],
    });
    const chat = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(chat, { contextTokenLimit: 1 });
    s.setComposerDraft(boardId, chat, 'Keep chat draft');
    expect(s.sendComposerMessage(boardId, chat, 'Keep chat draft', { x: 0, y: 0 })).toBeNull();
    expect(board().nodes[0].data.error).toContain('Nothing was sent');
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, chat)]).toBe(
      'Keep chat draft',
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it('does not double-send to a streaming target and binds concurrent sends to their originating canvases', async () => {
    const s = store.useStore.getState();
    const first = s.addNode('chat', { x: 0, y: 0 });
    const firstBoard = board().id;
    expect(s.sendComposerMessage(firstBoard, first, 'First', { x: 0, y: 0 })).toBe(first);
    s.setComposerDraft(firstBoard, first, 'Next');
    expect(s.sendComposerMessage(firstBoard, first, 'Next', { x: 0, y: 0 })).toBeNull();
    s.newBoard();
    const second = s.sendComposerMessage(board().id, null, 'Second', { x: 0, y: 0 });
    await settled();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(board().nodes[0].id).toBe(second);
    expect(board().nodes[0].data.messages[0].content).toBe('Second');
    s.switchBoard(firstBoard);
    expect(board().nodes[0].data.messages.map((m) => m.content)).toEqual(['First', 'Test reply']);
    expect(store.useStore.getState().composerDrafts[draftKey(firstBoard, first)]).toBe('Next');
  });
});

describe('node operations and undo', () => {
  it('sizes only opted-in expanded content, clamps it, settles collisions and keeps one undo step', () => {
    const s = store.useStore.getState();
    const id = s.addNode('note', { x: 0, y: 0 });
    const neighbor = s.addNode('note', { x: 0, y: 300 });
    s.sizeToContent(id, 600);
    expect(board().nodes[0].style?.height).toBe(260);
    s.updateNode(id, { autoSize: true }, true);
    s.sizeToContent(id, 600);
    expect(board().nodes[0].style?.height).toBe(600);
    expect(board().nodes[0].position).not.toEqual({ x: 0, y: 0 });
    expect(board().nodes.find((n) => n.id === neighbor)?.position).toEqual({ x: 0, y: 300 });
    s.sizeToContent(id, Infinity);
    expect(board().nodes[0].style?.height).toBe(600);
    s.sizeToContent(id, 2000);
    expect(board().nodes[0].style?.height).toBe(900);
    const copy = store.validateBoard(JSON.parse(JSON.stringify(board())));
    expect(copy.nodes[0].data.autoSize).toBe(true);
    s.undo();
    expect(board().nodes[0].data.autoSize).toBeUndefined();
    expect(board().nodes[0].style?.height).toBe(260);
    expect(board().nodes[0].position).toEqual({ x: 0, y: 0 });
    s.redo();
    s.updateNode(id, { collapsed: true }, true);
    s.sizeToContent(id, 400);
    expect(board().nodes[0].style?.height).toBe(50);
    expect(() =>
      store.validateBoard({
        ...copy,
        nodes: [{ ...copy.nodes[0], data: { ...copy.nodes[0].data, autoSize: 'yes' } }],
      }),
    ).toThrow('sizing');
  });
  it('settles a completed gesture without adding a second history entry', () => {
    const s = store.useStore.getState();
    const a = s.addNode('note', { x: 0, y: 0 });
    const b = s.addNode('note', { x: 500, y: 0 });
    s.checkpoint();
    s.nodesChange([{ id: b, type: 'position', position: { x: 320, y: 0 } }]);
    s.settleNodes([b]);
    expect(board().nodes[1].position.x).toBe(364);
    s.undo();
    expect(board().nodes[1].position.x).toBe(500);
    expect(board().nodes[0].id).toBe(a);
    s.redo();
    expect(board().nodes[1].position.x).toBe(364);
  });
  it('collapses to its heading and restores the custom node size', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.nodesChange([
      { id, type: 'dimensions', dimensions: { width: 450, height: 520 }, setAttributes: true },
    ]);
    s.updateNode(id, { collapsed: true }, true);
    expect(board().nodes[0].style?.height).toBe(50);
    const restored = store.validateBoard(JSON.parse(JSON.stringify(board())));
    expect(restored.nodes[0].data.expandedHeight).toBe(520);
    s.updateNode(id, { collapsed: false }, true);
    expect(board().nodes[0].style?.height).toBe(520);
    s.undo();
    expect(board().nodes[0].data.collapsed).toBe(true);
    expect(board().nodes[0].style?.height).toBe(50);
  });
  it('creates a fresh drop branch and restores the dragged node in one undo step', () => {
    const s = store.useStore.getState();
    const source = s.addNode('chat', { x: 0, y: 0 });
    const dragged = s.addNode('note', { x: 700, y: 0 });
    s.checkpoint();
    s.nodesChange([{ id: dragged, type: 'position', position: { x: 400, y: 100 } }]);
    s.branchOnDrop(source, dragged, { x: 700, y: 0 });
    expect(board().nodes.find((n) => n.id === dragged)?.position).toEqual({ x: 700, y: 0 });
    const child = board().nodes.at(-1)!;
    // Keep the new branch clear of the dragged card after it returns to its origin.
    expect(child.position).toEqual({ x: 400, y: 284 });
    expect(child.data.messages).toEqual([]);
    expect(board().edges).toEqual([expect.objectContaining({ source, target: child.id })]);
    s.undo();
    expect(board().nodes).toHaveLength(2);
    expect(board().edges).toHaveLength(0);
    s.redo();
    expect(board().nodes).toHaveLength(3);
  });
  it('creates, connects, rejects cycles, and restores undo/redo', () => {
    const s = store.useStore.getState();
    const a = s.addNode('chat', { x: 0, y: 0 }),
      b = s.addNode('chat', { x: 500, y: 0 });
    s.connect(a, b);
    s.connect(b, a);
    expect(board().edges).toHaveLength(1);
    s.undo();
    expect(board().edges).toHaveLength(0);
    s.redo();
    expect(board().edges).toHaveLength(1);
  });
  it('duplicates a group with its internal edges and remapped child IDs', () => {
    const s = store.useStore.getState();
    const a = s.addNode('chat', { x: 0, y: 0 }),
      b = s.addNode('note', { x: 500, y: 0 });
    s.connect(a, b);
    select(a, b);
    s.group();
    const original = board().nodes.find((n) => n.type === 'group')!;
    expect(board().nodes.find((n) => n.id === a)?.parentId).toBe(original.id);
    s.duplicate();
    const copy = selected().find((n) => n.type === 'group')!;
    const children = selected().filter((n) => n.parentId === copy.id);
    expect(children).toHaveLength(2);
    expect(board().edges).toHaveLength(2);
    expect(board().edges[1].source).not.toBe(a);
    expect(board().edges[1].target).not.toBe(b);
    s.removeSelected();
    expect(board().nodes).toHaveLength(3);
    expect(board().edges).toHaveLength(1);
    s.undo();
    expect(board().nodes).toHaveLength(6);
  });
  it('ungroups without moving children on the canvas', () => {
    const s = store.useStore.getState();
    const id = s.addNode('note', { x: 120, y: 260 });
    select(id);
    s.group();
    const group = board().nodes.find((n) => n.type === 'group')!;
    expect(
      absolutePosition(
        board().nodes.find((n) => n.id === id)!,
        board().nodes,
      ),
    ).toEqual({ x: 120, y: 260 });
    s.ungroup(group.id);
    expect(board().nodes[0].position).toEqual({ x: 120, y: 260 });
    expect(board().nodes[0].parentId).toBeUndefined();
  });
  it('branches with inherited history and undoes the branch in one step', () => {
    const s = store.useStore.getState();
    const parent = s.addNode('chat', { x: 0, y: 0 });
    const child = s.branch(parent);
    expect(board().edges[0]).toMatchObject({ source: parent, target: child });
    s.undo();
    expect(board().nodes).toHaveLength(1);
    expect(board().edges).toHaveLength(0);
  });
  it('places a branch in the next free slot of its row instead of behind another card', () => {
    const s = store.useStore.getState();
    const parent = s.addNode('chat', { x: 0, y: 0 });
    // A note already occupies the slot directly below the parent.
    s.addNode('note', { x: 0, y: store.CHAT_HEIGHT + 80 });
    const child = s.branch(parent);
    const placed = board().nodes.find((n) => n.id === child)!;
    expect(placed.position.y).toBe(store.CHAT_HEIGHT + 80);
    expect(placed.position.x).toBeGreaterThanOrEqual(340 + 24);
  });
  it('merges two selected parents into one shared child with combined context and undo', () => {
    const s = store.useStore.getState();
    const root = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(root, {
      provider: 'openai',
      model: 'gpt-4o-mini',
      messages: [{ id: 'root-message', role: 'user', content: 'Shared ancestor' }],
    });
    const first = s.branch(root);
    const second = s.branch(root);
    s.updateNode(first, {
      messages: [{ id: 'first-message', role: 'user', content: 'First parent' }],
    });
    s.updateNode(second, {
      messages: [{ id: 'second-message', role: 'user', content: 'Second parent' }],
    });
    select(first, second);
    const history = store.useStore.getState().past.length;
    const child = s.mergeParents();
    expect(child).toBeTruthy();
    expect(store.useStore.getState().past).toHaveLength(history + 1);
    const merged = board().nodes.find((node) => node.id === child)!;
    expect(merged.type).toBe('chat');
    expect(merged.data.title).toBe('Merge · Untitled conversation + Untitled conversation');
    expect(merged.data.provider).toBe('openai');
    expect(merged.data.model).toBe('gpt-4o-mini');
    expect(merged.data.familyId).toBe(root);
    expect(merged.data.familyColor).toBeTruthy();
    expect(merged.data.color).toBe(merged.data.familyColor);
    expect(merged.selected).toBe(true);
    expect(selected()).toEqual([merged]);
    expect(board().edges.filter((edge) => edge.target === child)).toEqual([
      expect.objectContaining({ source: first, target: child }),
      expect.objectContaining({ source: second, target: child }),
    ]);
    // The shared child sits below both parents, centred between them.
    const parentBoxes = [first, second].map((id) => board().nodes.find((n) => n.id === id)!);
    const lowest = Math.max(
      ...parentBoxes.map((n) => n.position.y + (Number(n.style?.height) || 380)),
    );
    expect(merged.position.y).toBeGreaterThan(lowest);
    const middle =
      parentBoxes.reduce((sum, n) => sum + n.position.x + (Number(n.style?.width) || 340) / 2, 0) /
      2;
    expect(merged.position.x + 170).toBeCloseTo(middle, 0);
    expect(
      contextFor(child, board().nodes, board().edges).map((message) => message.content),
    ).toEqual(['Shared ancestor', 'First parent', 'Second parent']);
    s.undo();
    expect(board().nodes).toHaveLength(3);
    expect(board().edges).toHaveLength(2);
    s.redo();
    expect(board().nodes).toHaveLength(4);
    expect(board().edges).toHaveLength(4);
  });
  it('merges note and chat parents and rejects invalid, group and busy selections', () => {
    const s = store.useStore.getState();
    const note = s.addNode('note', { x: 0, y: 0 });
    s.updateNode(note, { note: 'Shared note context' });
    const chat = s.addNode('chat', { x: 500, y: 0 });
    select(note, chat);
    const child = s.mergeParents();
    expect(child).toBeTruthy();
    expect(contextFor(child, board().nodes, board().edges)[0].content).toContain(
      'Shared note context',
    );
    s.undo();
    select(note);
    expect(s.mergeParents()).toBe('');
    const group = s.addNode('group', { x: 0, y: 400 });
    select(chat, group);
    expect(s.mergeParents()).toBe('');
    select(note, chat);
    store.useStore.setState({ streaming: { [chat]: true } });
    expect(s.mergeParents()).toBe('');
    expect(board().nodes).toHaveLength(3);
    expect(board().edges).toHaveLength(0);
  });
});
describe('persistence and imports', () => {
  it('takes durable independent snapshots, restores copies after deletion, and never drops existing work', () => {
    const s = store.useStore.getState();
    const id = s.addNode('note', { x: 0, y: 0 });
    s.updateNode(id, { note: 'Keep this version' });
    s.createSnapshot('Before changes');
    const snapshot = store.useStore.getState().snapshots[0];
    expect(JSON.parse(memory.get('branchboard.snapshots.v1')!)[0].name).toBe('Before changes');
    s.updateNode(id, { note: 'Changed' });
    expect(snapshot.board.nodes[0].data.note).toBe('Keep this version');
    const originalId = board().id;
    s.deleteBoard();
    s.restoreSnapshot(snapshot.id);
    expect(board().id).not.toBe(originalId);
    expect(board().nodes[0].id).not.toBe(id);
    expect(board().nodes[0].data.note).toBe('Keep this version');
    s.deleteSnapshot(snapshot.id);
    expect(store.useStore.getState().snapshots).toEqual([]);
    expect(JSON.parse(memory.get('branchboard.snapshots.v1')!)).toEqual([]);
  });
  it('reports quota failures atomically and blocks inconsistent or oversized snapshot sets', () => {
    const s = store.useStore.getState();
    store.useStore.setState({ streaming: { other: true } });
    expect(() => s.createSnapshot('Busy')).toThrow('Stop active');
    store.useStore.setState({ streaming: {} });
    expect(() => s.createSnapshot(' ')).toThrow('name');
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => s.createSnapshot('Failure')).toThrow('storage is full');
    expect(store.useStore.getState().snapshots).toEqual([]);
    spy.mockRestore();
    for (let i = 0; i < 30; i++) s.createSnapshot(`Version ${i}`);
    expect(() => s.createSnapshot('Overflow')).toThrow('30 snapshots');
    expect(store.useStore.getState().snapshots).toHaveLength(30);
  });
  it('round trips all canvases, active selection, historical edges, groups and snapshots with fresh IDs', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { messages: [{ id: 'turn', role: 'user', content: 'Question' }] });
    s.branchFromMessage(id, 'turn');
    s.group();
    s.createSnapshot('Original');
    s.newBoard();
    const backup = store.workspaceBackup();
    const count = store.useStore.getState().boards.length;
    s.importWorkspace(backup);
    const after = store.useStore.getState();
    expect(after.boards).toHaveLength(count * 2);
    expect(board().id).not.toBe(backup.currentId);
    expect(board().name).toBe(backup.boards.find((b) => b.id === backup.currentId)!.name);
    const imported =
      after.boards[count + backup.boards.findIndex((b) => b.nodes.some((n) => n.id === id))];
    expect(imported.nodes.some((n) => n.id === id)).toBe(false);
    expect(imported.edges[0].data?.historyMessageIds).toEqual(['turn']);
    expect(after.snapshots).toHaveLength(2);
    expect(after.snapshots[1].id).not.toBe(backup.snapshots[0].id);
    expect(after.snapshots[1].board.nodes[0].id).not.toBe(backup.snapshots[0].board.nodes[0].id);
    const original = after.boards;
    for (const invalid of [
      { ...backup, version: 2 },
      { ...backup, boards: [] },
      { ...backup, currentId: 'missing' },
      { ...backup, boards: [backup.boards[0], backup.boards[0]] },
      { ...backup, snapshots: [{ ...backup.snapshots[0], board: {} }] },
    ]) {
      expect(() => s.importWorkspace(invalid)).toThrow();
      expect(store.useStore.getState().boards).toBe(original);
    }
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => s.importWorkspace(backup)).toThrow('storage is full');
    expect(store.useStore.getState().boards).toBe(original);
    spy.mockRestore();
  });
  it('sanitizes backup data and remaps historical branches through board import and duplication', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { messages: [{ id: 'turn', role: 'user', content: 'Saved turn' }] });
    const child = s.branchFromMessage(id, 'turn');
    s.updateNode(child, { contextInclude: [id] });
    s.nodesChange(board().nodes.map((n) => ({ type: 'select', id: n.id, selected: true })));
    s.duplicate();
    const duplicated = board().nodes.find((n) => n.selected && n.data.contextInclude?.length)!;
    expect(duplicated.data.contextInclude).not.toEqual([id]);
    expect(contextFor(duplicated.id, board().nodes, board().edges).map((m) => m.content)).toEqual([
      'Saved turn',
    ]);
    const input = JSON.parse(JSON.stringify(store.workspaceBackup()));
    const exported = input.boards.find((b: Board) => b.id === input.currentId);
    input.credentials = { apiKey: 'must-not-export' };
    exported.apiKey = 'must-not-export';
    exported.nodes[0].data.apiKey = 'must-not-export';
    const clean = store.validateWorkspaceBackup(input);
    expect(JSON.stringify(clean)).not.toContain('must-not-export');
    s.importBoard(clean.boards.find((b) => b.id === clean.currentId)!);
    const importedChild = board().nodes.find((n) => n.data.contextInclude?.length)!;
    expect(importedChild.data.contextInclude).not.toEqual([id]);
    expect(
      contextFor(importedChild.id, board().nodes, board().edges).map((m) => m.content),
    ).toEqual(['Saved turn']);
  });
  it('persists context policies and budgets, remaps references for import/duplication, and cleans deletion', () => {
    const s = store.useStore.getState();
    const a = s.addNode('note', { x: 0, y: 0 });
    const b = s.addNode('chat', { x: 500, y: 0 });
    s.setContextSource(b, a, 'include');
    s.updateNode(b, { contextTokenLimit: 1000 }, true);
    s.undo();
    expect(board().nodes[1].data.contextTokenLimit).toBeUndefined();
    s.redo();
    s.setContextSource(b, a, 'exclude');
    expect(board().nodes[1].data.contextInclude).toEqual([]);
    s.undo();
    expect(board().nodes[1].data.contextInclude).toEqual([a]);
    const snapshot = store.validateBoard(board());
    store.saveWorkspace();
    expect(memory.get('branchboard.workspace.v1')).toContain('contextTokenLimit');
    select(a, b);
    s.duplicate();
    const copiedNote = selected().find((n) => n.type === 'note')!;
    const copiedChat = selected().find((n) => n.type === 'chat')!;
    expect(copiedChat.data.contextInclude).toEqual([copiedNote.id]);
    select(copiedNote.id);
    s.removeSelected();
    expect(board().nodes.find((n) => n.id === copiedChat.id)!.data.contextInclude).toEqual([]);
    expect(() => store.validateBoard(board())).not.toThrow();
    s.importBoard(snapshot);
    expect(board().nodes[1].data.contextInclude).toEqual([board().nodes[0].id]);
    expect(board().nodes[1].data.contextTokenLimit).toBe(1000);
    s.setContextSource(board().nodes[1].id, board().nodes[0].id, 'auto');
    expect(board().nodes[1].data.contextInclude).toEqual([]);
  });
  it('rejects malformed policies, dangling/self/group/overlapping references, and invalid budgets atomically', () => {
    const s = store.useStore.getState();
    const a = s.addNode('note', { x: 0, y: 0 });
    const b = s.addNode('chat', { x: 500, y: 0 });
    for (const data of [
      { contextInclude: 'bad' },
      { contextInclude: [null] },
      { contextInclude: [a, a] },
      { contextInclude: ['missing'] },
      { contextInclude: [b] },
      { contextInclude: [a], contextExclude: [a] },
      ...[0, -1, 1.5, NaN, Infinity, 10_000_001, '123'].map((contextTokenLimit) => ({
        contextTokenLimit,
      })),
    ]) {
      const invalid = structuredClone(board());
      Object.assign(invalid.nodes[1].data, data);
      expect(() => s.importBoard(invalid)).toThrow('context');
      expect(board().nodes).toHaveLength(2);
    }
    const invalid = structuredClone(board());
    invalid.nodes[0].type = 'group';
    invalid.nodes[1].data.contextExclude = [a];
    expect(() => store.validateBoard(invalid)).toThrow('context');
  });
  it('retains independent custom ports through validation, import, and undo', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    const portPositions = { source: { x: 0.8, y: 1 }, target: { x: 0, y: 0.2 } };
    s.updateNode(id, { portPositions }, true);
    expect(store.validateBoard(board()).nodes[0].data.portPositions).toEqual(portPositions);
    s.undo();
    expect(board().nodes[0].data.portPositions).toBeUndefined();
    s.redo();
    s.importBoard(board());
    expect(board().nodes[0].data.portPositions).toEqual(portPositions);
    for (const value of [NaN, Infinity, -0.1, 1.1]) {
      const invalid = structuredClone(board());
      invalid.nodes[0].data.portPositions!.source!.x = value;
      expect(() => store.validateBoard(invalid)).toThrow('port positions');
    }
  });
  it('exports valid groups and imports with collision-free IDs', () => {
    const s = store.useStore.getState();
    const a = s.addNode('chat', { x: 0, y: 0 }),
      b = s.addNode('note', { x: 500, y: 0 });
    s.connect(a, b);
    select(a, b);
    s.group();
    const original = structuredClone(board());
    s.importBoard(original);
    expect(board().id).not.toBe(original.id);
    expect(board().nodes).toHaveLength(3);
    expect(board().nodes.every((n) => !original.nodes.some((o) => o.id === n.id))).toBe(true);
    expect(
      board()
        .nodes.filter((n) => n.parentId)
        .every((n) => board().nodes.some((p) => p.id === n.parentId)),
    ).toBe(true);
    store.saveWorkspace();
    expect(memory.get('branchboard.workspace.v1')).toContain(board().id);
  });
  it('rejects malformed boards, cyclic edges, and circular groups', () => {
    expect(() => store.validateBoard({ name: 'bad', nodes: [{}], edges: [] })).toThrow();
    const s = store.useStore.getState();
    const a = s.addNode('chat', { x: 0, y: 0 }),
      b = s.addNode('chat', { x: 500, y: 0 });
    const bad = structuredClone(board());
    bad.edges = [
      { id: '1', source: a, target: b },
      { id: '2', source: b, target: a },
    ];
    expect(() => store.validateBoard(bad)).toThrow('cyclic');
    bad.edges = [];
    bad.nodes.forEach((n, i) => {
      n.type = 'group';
      n.parentId = bad.nodes[1 - i].id;
    });
    expect(() => store.validateBoard(bad)).toThrow('hierarchy');
  });
  it('does not save invalid blank names or silently lose quota errors', () => {
    store.useStore.setState((s) => ({
      boards: s.boards.map((b) => (b.id === s.currentId ? { ...b, name: '' } : b)),
    }));
    store.saveWorkspace();
    expect(JSON.parse(memory.get('branchboard.workspace.v1')!).boards.at(-1).name).toBe(
      'Untitled canvas',
    );
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Quota');
    });
    store.saveWorkspace();
    expect(store.useStore.getState().storageError).toContain('storage is full');
    spy.mockRestore();
  });
});
describe('conversation state', () => {
  it('branches through any chosen turn, retaining live edits but never later/deleted/replacement turns', async () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, {
      messages: [
        { id: 'system', role: 'system', content: 'Instructions' },
        { id: 'user', role: 'user', content: 'Early question' },
        { id: 'reply', role: 'assistant', content: 'Early answer' },
        { id: 'later', role: 'user', content: 'Later question' },
      ],
    });
    const child = s.branchFromMessage(id, 'reply');
    expect(board().nodes.at(-1)!.data.messages).toEqual([]);
    s.undo();
    expect(board().nodes).toHaveLength(1);
    s.redo();
    s.editMessage(id, 'user', 'Edited question');
    s.deleteMessage(id, 'reply');
    s.updateNode(id, {
      messages: [
        ...board().nodes[0].data.messages,
        { id: 'new', role: 'assistant', content: 'New reply' },
      ],
    });
    expect(contextFor(child, board().nodes, board().edges).map((m) => m.content)).toEqual([
      'Instructions',
      'Edited question',
    ]);
    const saved = store.validateBoard(JSON.parse(JSON.stringify(board())));
    expect(saved.edges[0].data?.historyMessageIds).toEqual(['system', 'user', 'reply']);
    const mock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('data: {"done":true}\n\n'));
    try {
      await s.generate(child, 'Continue here');
      expect(JSON.parse(mock.mock.calls[0][1]!.body as string).messages).toEqual([
        { role: 'system', content: 'Instructions' },
        { role: 'user', content: 'Edited question' },
        { role: 'user', content: 'Continue here' },
      ]);
    } finally {
      mock.mockRestore();
    }
    expect(s.branchFromMessage(id, 'missing')).toBe('');
    store.useStore.setState({ streaming: { other: true } });
    expect(s.branchFromMessage(id, 'user')).toBe('');
    store.useStore.setState({ streaming: {} });
    for (const history of ['bad', [1], ['same', 'same']]) {
      const invalid = structuredClone(saved);
      invalid.edges[0].data = { historyMessageIds: history };
      expect(() => s.importBoard(invalid)).toThrow('historical branch');
    }
  });
  it('rejects imported duplicate message IDs so history actions cannot target multiple turns', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, {
      messages: [
        { id: 'same', role: 'user', content: 'First' },
        { id: 'same', role: 'assistant', content: 'Second' },
      ],
    });
    expect(() => store.validateBoard(board())).toThrow('Duplicate message IDs');
  });
  it('edits and deletes individual messages with single-step undo, persistence and live branch context', async () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, {
      messages: [
        { id: 'u', role: 'user', content: 'Original question' },
        { id: 'a', role: 'assistant', content: 'Original reply' },
        { id: 's', role: 'system', content: 'Instructions' },
      ],
      error: 'Old provider failure',
    });
    const child = s.branch(id);
    const history = store.useStore.getState().past.length;
    expect(s.editMessage(id, 'u', 'Edited question')).toBe(true);
    expect(store.useStore.getState().past).toHaveLength(history + 1);
    expect(board().nodes[0].data.messages.map((m) => m.content)).toEqual([
      'Edited question',
      'Original reply',
      'Instructions',
    ]);
    expect(board().nodes[0].data.error).toBeUndefined();
    expect(contextFor(child, board().nodes, board().edges)[0].content).toBe('Edited question');
    s.undo();
    expect(board().nodes[0].data.messages[0].content).toBe('Original question');
    s.redo();
    expect(s.editMessage(id, 'a', '**Corrected reply**')).toBe(true);
    expect(s.editMessage(id, 's', 'Corrected instructions')).toBe(true);
    expect(s.deleteMessage(id, 'a')).toBe(true);
    expect(board().nodes[0].data.messages.map((m) => m.id)).toEqual(['u', 's']);
    expect(contextFor(child, board().nodes, board().edges).map((m) => m.content)).toEqual([
      'Edited question',
      'Corrected instructions',
    ]);
    s.undo();
    expect(board().nodes[0].data.messages[1].content).toBe('**Corrected reply**');
    s.redo();
    store.saveWorkspace();
    const saved = JSON.parse(memory.get('branchboard.workspace.v1')!);
    expect(
      store.validateBoard(saved.boards.find((b: { id: string }) => b.id === board().id)).nodes[0]
        .data.messages,
    ).toHaveLength(2);
    const mock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('data: {"done":true}\n\n'));
    try {
      await s.generate(child, 'Continue');
      expect(JSON.parse(mock.mock.calls[0][1]!.body as string).messages).toEqual([
        { role: 'user', content: 'Edited question' },
        { role: 'system', content: 'Corrected instructions' },
        { role: 'user', content: 'Continue' },
      ]);
    } finally {
      mock.mockRestore();
    }
  });
  it('rejects empty/oversized/missing edits and blocks all history changes during generation', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { messages: [{ id: 'u', role: 'user', content: 'Keep me' }] });
    const before = structuredClone(board());
    const history = store.useStore.getState().past.length;
    expect(s.editMessage(id, 'u', 'Keep me')).toBe(true);
    for (const value of ['', '  ', 'x'.repeat(100_001)])
      expect(s.editMessage(id, 'u', value)).toBe(false);
    expect(s.editMessage(id, 'missing', 'Changed')).toBe(false);
    expect(s.deleteMessage('missing', 'u')).toBe(false);
    store.useStore.setState({ streaming: { other: true } });
    expect(s.editMessage(id, 'u', 'Changed')).toBe(false);
    expect(s.deleteMessage(id, 'u')).toBe(false);
    expect(board()).toEqual(before);
    expect(store.useStore.getState().past).toHaveLength(history);
    store.useStore.setState({ streaming: {} });
    expect(s.deleteMessage(id, 'u')).toBe(true);
    expect(board().nodes[0].data.messages).toEqual([]);
    s.undo();
    expect(board().nodes[0].data.messages[0].content).toBe('Keep me');
  });
  it('uses the same overridden context for preview and the real request, without changing graph edges', async () => {
    const s = store.useStore.getState();
    const a = s.addNode('note', { x: 0, y: 0 });
    const b = s.addNode('note', { x: 0, y: 400 });
    const chat = s.branch(a);
    s.updateNode(a, { note: 'Excluded secret' });
    s.updateNode(b, { note: 'Included instructions' });
    s.setContextSource(chat, a, 'exclude');
    s.setContextSource(chat, b, 'include');
    const mock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('data: {"done":true}\n\n'));
    try {
      await s.generate(chat, 'Hello');
      const sent = JSON.parse(mock.mock.calls[0][1]!.body as string).messages;
      expect(sent).toEqual(
        contextFor(chat, board().nodes, board().edges).map(({ role, content }) => ({
          role,
          content,
        })),
      );
      expect(JSON.stringify(sent)).toContain('Included instructions');
      expect(JSON.stringify(sent)).not.toContain('Excluded secret');
      expect(board().edges).toHaveLength(1);
    } finally {
      mock.mockRestore();
    }
  });
  it('blocks oversized sends and regeneration before fetch or history mutation, then allows an exact-budget retry', async () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { contextTokenLimit: 1 });
    const mock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('data: {"token":"Reply"}\n\ndata: {"done":true}\n\n'));
    try {
      await s.generate(id, 'Hello');
      expect(mock).not.toHaveBeenCalled();
      expect(board().nodes[0].data.messages).toEqual([]);
      expect(board().nodes[0].data.error).toContain('Nothing was sent');
      s.updateNode(id, { contextTokenLimit: estimateTokens([{ content: 'Hello' }]) });
      await s.generate(id, 'Hello');
      expect(mock).toHaveBeenCalledTimes(1);
      expect(board().nodes[0].data.error).toBeUndefined();
      const history = structuredClone(board().nodes[0].data.messages);
      s.updateNode(id, { contextTokenLimit: 1 });
      await s.generate(id);
      expect(mock).toHaveBeenCalledTimes(1);
      expect(board().nodes[0].data.messages).toEqual(history);
      s.updateNode(id, { contextTokenLimit: undefined });
      mock.mockResolvedValue(new Response('data: {"done":true}\n\n'));
      await s.generate(id);
      expect(mock).toHaveBeenCalledTimes(2);
      expect(board().nodes[0].data.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    } finally {
      mock.mockRestore();
    }
  });
  it('routes node-specific models, including keyless Ollama, without falling back on failure', async () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { provider: 'ollama', model: 'local-model' }, true);
    const mock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"error":"Ollama is offline"}', { status: 502 }));
    try {
      await s.generate(id, 'Hello');
      expect(mock).toHaveBeenCalledTimes(1);
      expect(JSON.parse(mock.mock.calls[0][1]!.body as string)).toMatchObject({
        provider: 'ollama',
        model: 'local-model',
      });
      expect(board().nodes[0].data.error).toBe('Ollama is offline');
      expect(board().nodes[0].data.provider).toBe('ollama');
      s.updateNode(id, { provider: 'anthropic', model: 'claude-test' }, true);
      await s.generate(id, 'No key');
      expect(mock).toHaveBeenCalledTimes(1);
      expect(store.useStore.getState().modelsOpen).toBe(true);
      store.useStore.setState({ modelsOpen: false });
    } finally {
      mock.mockRestore();
    }
  });
  it('preserves model choices through undo, import and persistence while validating imports', () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(id, { provider: 'google', model: 'gemini-2.5-pro' }, true);
    const snapshot = structuredClone(board());
    expect(store.validateBoard(snapshot).nodes[0].data).toMatchObject({
      provider: 'google',
      model: 'gemini-2.5-pro',
    });
    store.saveWorkspace();
    const saved = JSON.parse(memory.get('branchboard.workspace.v1')!);
    expect(saved.boards.find((b: { id: string }) => b.id === board().id).nodes[0].data.model).toBe(
      'gemini-2.5-pro',
    );
    s.undo();
    expect(board().nodes[0].data.provider).toBeUndefined();
    s.redo();
    expect(board().nodes[0].data.provider).toBe('google');
    s.importBoard(snapshot);
    expect(board().nodes[0].id).not.toBe(id);
    expect(board().nodes[0].data.model).toBe('gemini-2.5-pro');
    snapshot.nodes[0].data.model = '';
    expect(() => store.validateBoard(snapshot)).toThrow('Invalid provider or model');
  });
  it('streams tokens, sends parent context and saves history on the originating board', async () => {
    const s = store.useStore.getState();
    const a = s.addNode('note', { x: 0, y: 0 });
    s.updateNode(a, { note: 'Be concise' });
    const child = s.branch(a);
    const originalId = board().id;
    let captured: { messages: { role: string; content: string }[] } | undefined;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, options) => {
      captured = JSON.parse(options!.body as string);
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(
              new TextEncoder().encode(
                'data: {"token":"Hello"}\n\ndata: {"token":" there"}\n\ndata: {"usage":{"inputTokens":100,"outputTokens":3,"totalTokens":103}}\n\ndata: {"done":true}\n\n',
              ),
            );
            c.close();
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    });
    const promise = s.generate(child, 'Hi');
    s.newBoard();
    await promise;
    const n = store.useStore
      .getState()
      .boards.find((b) => b.id === originalId)!
      .nodes.find((n) => n.id === child)!;
    expect(n.data.messages.map((m) => m.content)).toEqual(['Hi', 'Hello there']);
    expect(n.data.messages.at(-1)?.generation).toMatchObject({
      provider: 'openai',
      status: 'completed',
      usage: { inputTokens: 100, outputTokens: 3, totalTokens: 103, source: 'provider' },
    });
    const original = store.useStore.getState().boards.find((b) => b.id === originalId)!;
    expect(
      store
        .validateBoard(original)
        .nodes.find((node) => node.id === child)
        ?.data.messages.at(-1)?.generation,
    ).toEqual(n.data.messages.at(-1)?.generation);
    expect(captured!.messages[0].content).toContain('Be concise');
    expect(board().nodes).toHaveLength(0);
    expect(store.useStore.getState().streaming[child]).toBe(false);
    fetchMock.mockRestore();
  });
  it('retains errors and retries without duplicating the user prompt', async () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    const mock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Quota exceeded' }), { status: 429 }),
      )
      .mockResolvedValueOnce(
        new Response('data: {"token":"Recovered"}\n\ndata: {"done":true}\n\n'),
      );
    await s.generate(id, 'Hi');
    expect(board().nodes[0].data.error).toBe('Quota exceeded');
    await s.generate(id);
    expect(board().nodes[0].data.messages.map((m) => m.content)).toEqual(['Hi', 'Recovered']);
    expect(board().nodes[0].data.error).toBeUndefined();
    mock.mockRestore();
  });
  it('requires a real key rather than generating placeholder answers', async () => {
    store.useStore.setState((s) => ({
      configured: false,
      providers: s.providers.map((p) => ({ ...p, configured: false })),
    }));
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    await s.generate(id, 'Hi');
    expect(board().nodes[0].data.messages).toHaveLength(0);
    expect(store.useStore.getState().modelsOpen).toBe(true);
    store.useStore.setState({ modelsOpen: false });
  });
  it('stops a stream without discarding partial content and blocks undo while active', async () => {
    const s = store.useStore.getState();
    const id = s.addNode('chat', { x: 0, y: 0 });
    const mock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"token":"Partial reply"}\n\n'));
            init?.signal?.addEventListener('abort', () =>
              controller.error(new DOMException('Aborted', 'AbortError')),
            );
          },
        }),
      );
    });
    try {
      const generation = s.generate(id, 'Hello');
      await vi.waitFor(() =>
        expect(board().nodes[0].data.messages.at(-1)?.content).toBe('Partial reply'),
      );
      s.undo();
      expect(board().nodes[0].data.messages).toHaveLength(2);
      s.stop(id);
      await generation;
      expect(board().nodes[0].data.messages.at(-1)?.content).toBe('Partial reply');
      expect(board().nodes[0].data.messages.at(-1)?.generation).toMatchObject({
        status: 'cancelled',
        usage: { source: 'estimated', outputTokens: 4 },
      });
      expect(board().nodes[0].data.error).toBeUndefined();
      expect(store.useStore.getState().streaming[id]).toBe(false);
    } finally {
      mock.mockRestore();
    }
  });
});

describe('connecting a provider', () => {
  const config = (connected: string[]) => ({
    configured: connected.length > 0,
    model: 'gpt-4o-mini',
    providers: providerIds.map((id) => ({
      id,
      name: providerDefinitions[id].name,
      configured: connected.includes(id),
      hasKey: connected.includes(id),
      baseURL: providerDefinitions[id].baseURL,
      models: providerDefinitions[id].models,
      extraModels: [],
      defaultModel: providerDefinitions[id].models[0] || '',
    })),
  });

  it('switches unusable choices and empty cards to the newly connected provider', () => {
    const s = store.useStore.getState();
    s.applyConfig(config([]));
    const empty = s.addNode('chat', { x: 0, y: 0 });
    const used = s.addNode('chat', { x: 400, y: 0 });
    s.updateNode(used, {
      provider: 'openai',
      model: 'gpt-4o-mini',
      messages: [{ id: 'm', role: 'user', content: 'Keep my model' }],
    });
    s.applyConfig(config(['google']), 'google');
    const after = store.useStore.getState();
    const google = providerDefinitions.google.models[0];
    expect(after.modelPreferences.recent[0]).toEqual({ provider: 'google', model: google });
    expect(board().nodes.find((n) => n.id === empty)?.data).toMatchObject({
      provider: 'google',
      model: google,
    });
    expect(board().nodes.find((n) => n.id === used)?.data).toMatchObject({ provider: 'openai' });
    expect(after.toast).toContain('Google is connected');
  });

  it('leaves a usable choice alone', () => {
    const s = store.useStore.getState();
    s.applyConfig(config(['openai']));
    const card = s.addNode('chat', { x: 0, y: 0 });
    s.updateNode(card, { provider: 'openai', model: 'gpt-4o-mini' });
    store.useStore.setState({ toast: '' });
    s.applyConfig(config(['openai', 'google']), 'google');
    expect(store.useStore.getState().modelPreferences.recent).toEqual([]);
    expect(board().nodes.find((n) => n.id === card)?.data).toMatchObject({ provider: 'openai' });
    expect(store.useStore.getState().toast).toBe('');
  });
});

describe('branch placement (balanced fan)', () => {
  it('fans siblings 0, +1, -1, +2, -2 lanes around the parent', () => {
    expect([0, 1, 2, 3, 4, 5].map(store.fanLane)).toEqual([0, 1, -1, 2, -2, 3]);
  });

  it('puts the first child under its parent and alternates the rest to both sides', () => {
    const s = store.useStore.getState();
    const parent = s.addNode('chat', { x: 1000, y: 0 });
    const ids = [1, 2, 3, 4].map(() => s.branch(parent));
    const p = board().nodes.find((n) => n.id === parent)!;
    const [first, second, third, fourth] = ids.map(
      (id) => board().nodes.find((n) => n.id === id)!.position,
    );
    expect(first.x).toBe(p.position.x);
    expect(first.y).toBeGreaterThan(p.position.y);
    expect(second.x).toBeGreaterThan(p.position.x);
    expect(third.x).toBeLessThan(p.position.x);
    expect(fourth.x).toBeGreaterThan(second.x);
    expect(new Set(ids.map((id) => board().nodes.find((n) => n.id === id)!.position.y)).size).toBe(
      1,
    );
  });
});

describe('merging marked cards', () => {
  it('makes one empty child under any number of cards, in a single undo step', () => {
    const s = store.useStore.getState();
    const [a, b, c] = [
      s.addNode('chat', { x: 0, y: 0 }),
      s.addNode('chat', { x: 600, y: 0 }),
      s.addNode('note', { x: 1200, y: 0 }),
    ];
    s.updateNode(a, { title: 'Alpha' });
    s.updateNode(b, { title: 'Beta' });
    s.updateNode(c, { title: 'Gamma' });
    const before = board().nodes.length;
    const pastBefore = store.useStore.getState().past.length;
    const child = s.mergeCards([a, b, c]);
    expect(child).toBeTruthy();
    expect(board().nodes).toHaveLength(before + 1);
    const node = board().nodes.find((n) => n.id === child)!;
    expect(node.type).toBe('chat');
    expect(node.data.messages).toEqual([]);
    expect(node.data.title).toBe('Merge · Alpha + Beta + Gamma');
    expect(
      board()
        .edges.filter((e) => e.target === child)
        .map((e) => e.source)
        .sort(),
    ).toEqual([a, b, c].sort());
    // Centred below all three parents.
    expect(node.position.x).toBeGreaterThan(0);
    expect(node.position.x).toBeLessThan(1200);
    expect(store.useStore.getState().past.length).toBe(pastBefore + 1);
    store.useStore.getState().undo();
    expect(board().nodes.some((n) => n.id === child)).toBe(false);
    expect(board().edges.some((e) => e.target === child)).toBe(false);
  });

  it('summarises long titles and refuses fewer than two distinct cards', () => {
    const s = store.useStore.getState();
    const ids = [0, 1, 2, 3, 4].map((i) => s.addNode('chat', { x: i * 400, y: 0 }));
    ids.forEach((id, i) => s.updateNode(id, { title: `Card ${i + 1}` }));
    expect(s.mergeCards([ids[0]])).toBe('');
    expect(s.mergeCards([ids[0], ids[0]])).toBe('');
    expect(s.mergeCards([ids[0], 'missing'])).toBe('');
    const child = s.mergeCards(ids);
    expect(board().nodes.find((n) => n.id === child)!.data.title).toBe(
      'Merge · Card 1 + Card 2 + Card 3 + 2 more',
    );
  });

  it('does not merge while an answer is streaming', () => {
    const s = store.useStore.getState();
    const [a, b] = [s.addNode('chat', { x: 0, y: 0 }), s.addNode('chat', { x: 500, y: 0 })];
    store.useStore.setState({ streaming: { [a]: true } });
    expect(s.mergeCards([a, b])).toBe('');
  });
});

describe('disconnecting', () => {
  const answered = (text = 'Answer') => [
    { id: 'q', role: 'user' as const, content: 'Question' },
    { id: 'a', role: 'assistant' as const, content: text },
  ];

  it('removes a connection into a card that has no answer, in one undo step', () => {
    const s = store.useStore.getState();
    const [note, chat] = [s.addNode('note', { x: 0, y: 0 }), s.addNode('chat', { x: 500, y: 0 })];
    s.connect(note, chat);
    const edge = board().edges.find((e) => e.target === chat)!;
    expect(s.disconnect(edge.id)).toBe(true);
    expect(board().edges.some((e) => e.id === edge.id)).toBe(false);
    store.useStore.getState().undo();
    expect(board().edges.some((e) => e.id === edge.id)).toBe(true);
  });

  it('locks connections into answered cards everywhere a removal can come from', () => {
    const s = store.useStore.getState();
    const [note, chat] = [s.addNode('note', { x: 0, y: 0 }), s.addNode('chat', { x: 500, y: 0 })];
    s.connect(note, chat);
    s.updateNode(chat, { messages: answered() });
    const edge = board().edges.find((e) => e.target === chat)!;
    expect(isEdgeLocked(edge, board().nodes)).toBe(true);
    expect(s.disconnect(edge.id)).toBe(false);
    s.edgesChange([{ type: 'remove', id: edge.id }]);
    expect(board().edges.some((e) => e.id === edge.id)).toBe(true);
    store.useStore.getState().removeSelected({ nodes: [], edges: [edge.id] });
    expect(board().edges.some((e) => e.id === edge.id)).toBe(true);
  });

  it('a question still waiting for its answer can be disconnected', () => {
    const s = store.useStore.getState();
    const [note, chat] = [s.addNode('note', { x: 0, y: 0 }), s.addNode('chat', { x: 500, y: 0 })];
    s.connect(note, chat);
    s.updateNode(chat, { messages: [{ id: 'q', role: 'user', content: 'Question' }] });
    const edge = board().edges.find((e) => e.target === chat)!;
    expect(isEdgeLocked(edge, board().nodes)).toBe(false);
    expect(s.disconnect(edge.id)).toBe(true);
  });
});

describe('drafts follow the person', () => {
  it('moves a draft when Branch changes the destination, but never over another draft', () => {
    const s0 = store.useStore.getState();
    const boardId = board().id;
    const a = s0.addNode('chat', { x: 0, y: 0 });
    store.useStore.getState().updateNode(a, {
      messages: [
        { id: 'q', role: 'user', content: 'Q' },
        { id: 'r', role: 'assistant', content: 'R' },
      ],
    });
    store.useStore.getState().setComposerDraft(boardId, a, 'follow-up');
    const child = store.useStore.getState().branch(a);
    const drafts = () => store.useStore.getState().composerDrafts;
    expect(drafts()[draftKey(boardId, child!)]).toBe('follow-up');
    expect(drafts()[draftKey(boardId, a)]).toBeUndefined();
    // Going back to a card that has its own draft leaves both texts where they are.
    store.useStore.getState().setComposerDraft(boardId, a, 'parent draft');
    store.useStore.getState().nodesChange([
      { type: 'select', id: child!, selected: false },
      { type: 'select', id: a, selected: true },
    ]);
    expect(drafts()[draftKey(boardId, a)]).toBe('parent draft');
    expect(drafts()[draftKey(boardId, child!)]).toBe('follow-up');
  });
  it('drops drafts of deleted cards and saves the rest on this device only', () => {
    const boardId = board().id;
    const a = store.useStore.getState().addNode('chat', { x: 0, y: 0 });
    store.useStore.getState().setComposerDraft(boardId, a, 'doomed');
    store.useStore.getState().removeSelected();
    expect(store.useStore.getState().composerDrafts[draftKey(boardId, a)]).toBeUndefined();
    expect(JSON.stringify(store.workspaceBackup())).not.toContain('doomed');
  });
});

describe('importing cards into the open canvas', () => {
  const backupBoard = () => ({
    id: 'src',
    name: 'Exported',
    updatedAt: 1,
    nodes: [
      {
        id: 'p',
        type: 'chat',
        position: { x: 0, y: 0 },
        data: { title: 'P', note: '', color: 'sage', messages: [] },
      },
      {
        id: 'q',
        type: 'chat',
        position: { x: 0, y: 400 },
        data: { title: 'Q', note: '', color: 'sage', messages: [] },
      },
    ],
    edges: [{ id: 'pq', source: 'p', target: 'q' }],
  });
  it('adds them beside the existing cards with fresh ids, selected, as one undo step', () => {
    const s = store.useStore.getState();
    const existing = s.addNode('chat', { x: 0, y: 0 });
    store.useStore.setState({ past: [], future: [] });
    const added = store.useStore.getState().importIntoBoard(backupBoard());
    expect(added).toBe(2);
    const nodes = board().nodes;
    expect(nodes).toHaveLength(3);
    expect(nodes.find((n) => n.id === 'p')).toBeUndefined();
    const fresh = nodes.filter((n) => n.id !== existing);
    expect(fresh.every((n) => n.selected)).toBe(true);
    expect(nodes.find((n) => n.id === existing)!.selected).toBe(false);
    expect(Math.min(...fresh.map((n) => n.position.x))).toBeGreaterThan(
      nodes.find((n) => n.id === existing)!.position.x + 300,
    );
    expect(board().edges).toHaveLength(1);
    expect(store.useStore.getState().past).toHaveLength(1);
    store.useStore.getState().undo();
    expect(board().nodes).toHaveLength(1);
    expect(board().edges).toHaveLength(0);
  });
  it('rejects an invalid backup without changing the canvas', () => {
    expect(() => store.useStore.getState().importIntoBoard({ nodes: 'nope' })).toThrow();
    expect(board().nodes).toHaveLength(0);
  });
});
