import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Background,
  BackgroundVariant,
  MiniMap,
  MarkerType,
  SelectionMode,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useNodesInitialized,
  getViewportForBounds,
  NodeToolbar,
  Position,
  type Edge,
  type XYPosition,
} from '@xyflow/react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronLeft,
  Bot,
  FolderOpen,
  GitBranch,
  GitMerge,
  MessageCircle,
  Trash2,
  Grid2X2,
  ImageDown,
  HelpCircle,
  LayoutGrid,
  Map,
  LocateFixed,
  Maximize,
  Moon,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings as SettingsIcon,
  StickyNote,
  Star,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  MoreHorizontal,
  Type,
  Unlink,
  Link2,
  Menu as MenuIcon,
  ArrowRight,
  AlertTriangle,
  MessageSquarePlus,
  Scan,
} from 'lucide-react';
import { absolutePosition, canConnect } from './graph';
import { edgeFamilyColors, nodeFamilyColors } from './families';
import { nodeLabel } from './nodeLabel';
import { closeWorkspacePanel, useWorkspacePanels, type PanelKind } from './workspacePanels';
import { WorkspacePanelHost } from './components/WorkspacePanelHost';
import { CanvasListItem } from './components/CanvasListItem';
import { CanvasActionsMenu } from './components/CanvasActionsMenu';
import { MessageHistory } from './components/MessageHistory';
import { CHAT_HEIGHT, currentBoard, saveWorkspace, useStore, workspaceBackup } from './store';
import { CanvasNode } from './components/Nodes';
import { MessageBar } from './components/MessageBar';
import { TokenComparison } from './components/TokenComparison';
import { edgeTypes } from './components/CenterEdge';
import { composerTarget } from './composer';
import { useModelDiscovery } from './components/useModelDiscovery';
import { Help, ModelsPanel, SettingsPanel } from './components/Settings';
import { Tour } from './components/Tour';
import { markTourSeen, tourSeen } from './tour';
import { useCanvasLayout } from './components/useCanvasLayout';
import { useHeaderSearchLayout } from './components/useHeaderSearchLayout';
import { IconButton, Menu, Modal } from './components/ui';
import { MotionReveal, Presence } from './components/Motion';
import { motion } from './motion';
import { applyAppearance, useAppearance } from './appearance';
import type { BoardNode } from './types';
import type { SearchResult } from './search';
import { Launcher, type LauncherScope } from './components/Launcher';
import { Backups } from './components/Backups';
import { Annotations } from './components/Annotations';
import { annotationBounds } from './annotations';
import { CanvasExport } from './components/CanvasExport';
import { ConversationImport } from './components/ConversationImport';
import { WorkspaceLibrary } from './components/WorkspaceLibrary';
import { folderPath, folderSubtree } from './organization';
import { apiFetch } from './api';
import { requestPaletteEditor } from './components/PaletteSettings';
import { initAuth, useAuth, useIsGuest } from './auth';
import { AccountPanel, useAccountPanel } from './components/AccountPanel';
import { CrashTestHook, NotFound } from './components/ErrorPages';
import { AccountMenu } from './components/AccountMenu';
import { AuthSplash, SignIn } from './components/SignIn';
import { hostedMode } from './hostedMode';
import { decideMerge, startGuest, startSync, stopSync, useSync } from './sync';

const nodeTypes = { chat: CanvasNode, note: CanvasNode, group: CanvasNode };
type Theme = 'light' | 'dark' | 'system';
type Action = {
  label: string;
  /** Stable React key when labels can repeat (e.g. two cards with the same title). */
  key?: string;
  run: () => void;
  category?: string;
  available?: boolean;
};

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Stable on purpose: React Flow copies this prop into its store whenever its identity
 * changes, which would overwrite the options of a queued `flow.fitView(...)` call.
 */
const DEFAULT_FIT_VIEW = { padding: 0.2, maxZoom: 0.9 };

function Workspace() {
  useModelDiscovery();
  const state = useStore(),
    board = currentBoard(state),
    flow = useReactFlow<BoardNode>();
  const nodesInitialized = useNodesInitialized();
  const initiallyFitted = useRef(new Set<string>());
  const hasSelection = board.nodes.some((n) => n.selected);
  const panelState = useWorkspacePanels();
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const hasDeletion = hasSelection || board.edges.some((e) => e.selected);
  const generating = Object.values(state.streaming).some(Boolean);
  const canUndo = Boolean(state.past.length) && !generating;
  const canRedo = Boolean(state.future.length) && !generating;
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  // One launcher for commands, navigation and saved-content search (null when closed).
  const [launcher, setLauncher] = useState<LauncherScope | null>(null);
  const [help, setHelp] = useState(false),
    [grid, setGrid] = useState(false),
    [minimap, setMinimap] = useState(false);
  const [textSelection, setTextSelection] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [utilities, setUtilities] = useState<{ x: number; y: number } | null>(null);
  const [canvasMenu, setCanvasMenu] = useState<{ boardId: string; x: number; y: number } | null>(
    null,
  );
  const [backups, setBackups] = useState(false);
  const [conversationImport, setConversationImport] = useState(false);
  const [library, setLibrary] = useState<'projects' | null>(null);
  const [folderFilter, setFolderFilter] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const { folders, boardFolders, favoriteBoardIds } = state.organization;
  const activeFolderFilter = folders.some((f) => f.id === folderFilter)
    ? folderFilter
    : folderFilter === 'unfiled'
      ? 'unfiled'
      : 'all';
  const visibleFolders = folderSubtree(activeFolderFilter, folders);
  const visibleBoards = state.boards.filter(
    (b) =>
      (!favoritesOnly || favoriteBoardIds.includes(b.id)) &&
      (activeFolderFilter === 'all' ||
        (activeFolderFilter === 'unfiled'
          ? !boardFolders[b.id]
          : visibleFolders.has(boardFolders[b.id]))),
  );
  const [exportFormat, setExportFormat] = useState<'png' | 'pdf' | null>(null);
  const [annotationsOpen, setAnnotationsOpen] = useState(false);
  const [readyBoardId, setReadyBoardId] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('branchboard.theme');
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch {
      return 'system';
    }
  });
  const [dark, setDark] = useState(false);
  /**
   * Theme changes sweep across the screen: a View Transition snapshots the old theme and
   * wipes the new one in from the left. Without the API, or with reduced motion, it is
   * an instant switch.
   */
  const changeTheme = (next: Theme) => {
    if (next === theme) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduced) {
      setTheme(next);
      return;
    }
    document.documentElement.dataset.themeSwipe = 'true';
    const transition = document.startViewTransition(() => flushSync(() => setTheme(next)));
    void transition.finished.finally(() => delete document.documentElement.dataset.themeSwipe);
  };
  const appearance = useAppearance();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('branchboard.sidebarCollapsed') === 'true';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('branchboard.sidebarCollapsed', String(sidebarCollapsed));
    } catch {
      // The toggle still works when browser storage is unavailable.
    }
  }, [sidebarCollapsed]);
  // Phones use a modal navigation drawer instead of a rail; it always starts closed.
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 700px)').matches);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // First launch shows the spotlight tour; it can be replayed from Help or search.
  const [tourOpen, setTourOpen] = useState(() => !tourSeen());
  const closeTour = () => {
    markTourSeen();
    setTourOpen(false);
  };
  useEffect(() => {
    const media = window.matchMedia('(max-width: 700px)');
    const sync = () => {
      setPhone(media.matches);
      if (!media.matches) setDrawerOpen(false);
    };
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    const open = () => setDrawerOpen(true);
    window.addEventListener('branchboard:open-navigation', open);
    return () => window.removeEventListener('branchboard:open-navigation', open);
  }, []);
  // Choosing a canvas or opening a panel closes the phone drawer.
  useEffect(() => setDrawerOpen(false), [board.id, panelState.activeId]);
  useEffect(() => {
    if (!drawerOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[role="menu"]')) return;
      event.stopPropagation();
      setDrawerOpen(false);
      document.querySelector<HTMLElement>('.drawer-toggle:not([inert] *)')?.focus();
    };
    window.addEventListener('keydown', close, true);
    // The tour opens the drawer to show it; keep focus on the tour card then.
    requestAnimationFrame(() => {
      if (document.querySelector('.tour')) return;
      document.querySelector<HTMLElement>('#workspace-sidebar .board-link.active')?.focus();
    });
    return () => window.removeEventListener('keydown', close, true);
  }, [drawerOpen]);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const dragStart = useRef<XYPosition | null>(null);
  const file = useRef<HTMLInputElement>(null),
    canvas = useRef<HTMLElement>(null);
  const header = useRef<HTMLElement>(null);
  useHeaderSearchLayout(header);
  useCanvasLayout(canvas, minimap, board.id, annotationsOpen);
  const fitPadding = useCallback(
    () => ({
      top: `${parseFloat(canvas.current?.style.getPropertyValue('--canvas-top-reserved') || '') || 88}px` as const,
      bottom:
        `${Number.parseFloat(canvas.current?.style.getPropertyValue('--canvas-bottom-reserved') || '') || (canvas.current?.querySelector<HTMLElement>('.message-bar')?.offsetHeight || 90) + 104}px` as `${number}px`,
      left: '32px' as const,
      right: '32px' as const,
    }),
    [],
  );
  const focusComposer = () =>
    document.querySelector<HTMLTextAreaElement>('.unified-composer textarea')?.focus();
  const selectedParents = board.nodes.filter((n) => n.selected);
  const mergeable =
    !generating &&
    selectedParents.length === 2 &&
    selectedParents.every((node) => node.type !== 'group');
  const canConnectFirst =
    !generating &&
    selectedParents.length === 2 &&
    selectedParents.every((n) => n.type !== 'group') &&
    canConnect(selectedParents[0].id, selectedParents[1].id, board.edges);
  const canConnectSecond =
    !generating &&
    selectedParents.length === 2 &&
    selectedParents.every((n) => n.type !== 'group') &&
    canConnect(selectedParents[1].id, selectedParents[0].id, board.edges);
  const connectable = canConnectFirst || canConnectSecond;
  const mergeSelectedParents = () => {
    const id = state.mergeParents();
    if (!id) return;
    useStore.setState({
      historyTarget: { boardId: board.id, nodeId: id, focus: false, reveal: true },
    });
    requestAnimationFrame(() => requestAnimationFrame(focusComposer));
  };
  /** Selection bar Merge: ask straight away when both cards have content, else merge blank. */
  const mergeFromSelectionBar = () => {
    if (composerTarget(board, state.streaming).kind === 'merge') focusComposer();
    else mergeSelectedParents();
  };
  const related = useMemo(() => {
    const ids = new Set(board.nodes.filter((n) => n.selected).map((n) => n.id));
    for (const edge of board.edges) {
      if (board.nodes.some((n) => n.selected && (n.id === edge.source || n.id === edge.target))) {
        ids.add(edge.source);
        ids.add(edge.target);
      }
    }
    return ids;
  }, [board.nodes, board.edges]);
  const nodeFamilies = useMemo(
    () => nodeFamilyColors(board.nodes, board.edges),
    [board.nodes, board.edges],
  );
  const edgeFamilies = useMemo(
    () => edgeFamilyColors(board.nodes, board.edges, nodeFamilies),
    [board.nodes, board.edges, nodeFamilies],
  );
  // React Flow re-renders a card or edge whenever its object identity changes. Reuse the
  // render objects of everything that did not change, so a drag frame re-renders only the
  // moved card and its edges instead of the whole canvas.
  const flowNodeCache = useRef(new WeakMap<BoardNode, BoardNode>());
  const flowNodes = useMemo(
    () =>
      board.nodes.map((n) => {
        const className = [
          textSelection ? 'nopan' : '',
          related.has(n.id) && !n.selected ? 'related-node' : '',
          nodeFamilies.has(n.id) ? `family-${nodeFamilies.get(n.id)}` : '',
        ].join(' ');
        const cached = flowNodeCache.current.get(n);
        if (cached?.className === className) return cached;
        const node = { ...n, dragHandle: undefined, className };
        flowNodeCache.current.set(n, node);
        return node;
      }),
    [board.nodes, related, textSelection, nodeFamilies],
  );
  const flowEdgeCache = useRef(new WeakMap<Edge, Edge>());
  const flowEdges = useMemo(
    () =>
      board.edges.map((edge) => {
        const family = edgeFamilies.get(edge.id) || 'sage';
        const className = [
          `family-${family}`,
          related.has(edge.source) && related.has(edge.target) ? 'related-edge' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const cached = flowEdgeCache.current.get(edge);
        if (cached?.className === className) return cached;
        const rendered: Edge = {
          ...edge,
          // Render-only: stored edges and backups keep their original schema.
          type: 'center',
          className,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 12,
            height: 12,
            color: `var(--branch-${family})`,
          },
        };
        flowEdgeCache.current.set(edge, rendered);
        return rendered;
      }),
    [board.edges, edgeFamilies, related],
  );
  const selectedEdge = board.edges.find((edge) => edge.selected);
  const fit = useCallback(() => {
    const b = currentBoard(useStore.getState());
    const saveViewport = () => {
      if (useStore.getState().currentId === b.id)
        useStore.getState().setViewport(flow.getViewport());
    };
    const bounds = annotationBounds(b.annotations);
    if (bounds) {
      let { x, y } = bounds;
      let right = x + bounds.width,
        bottom = y + bounds.height;
      for (const n of b.nodes) {
        const p = absolutePosition(n, b.nodes);
        x = Math.min(x, p.x);
        y = Math.min(y, p.y);
        right = Math.max(right, p.x + (Number(n.style?.width) || 340));
        bottom = Math.max(bottom, p.y + (Number(n.style?.height) || CHAT_HEIGHT));
      }
      const rect = canvas.current!.getBoundingClientRect();
      void flow
        .setViewport(
          getViewportForBounds(
            { x, y, width: right - x, height: bottom - y },
            rect.width,
            rect.height,
            0.15,
            1,
            fitPadding(),
          ),
          { duration: 250 },
        )
        .then(saveViewport);
      return;
    }
    void flow.fitView({ padding: fitPadding(), duration: 250, maxZoom: 1 }).then(() => {
      // Fit can be a no-op after undo even though its saved viewport is older.
      saveViewport();
    });
  }, [flow, fitPadding]);
  useEffect(() => {
    // An empty canvas has nothing to frame. Mark it fitted now so its first card never
    // triggers a late whole-canvas fit (new cards are revealed by panning instead).
    if (!board.nodes.length && !board.annotations?.items.length) {
      if (!initiallyFitted.current.has(board.id)) initiallyFitted.current.add(board.id);
      return;
    }
    if (
      (!nodesInitialized && board.nodes.length > 0) ||
      readyBoardId !== board.id ||
      !flow.viewportInitialized ||
      initiallyFitted.current.has(board.id)
    )
      return;
    initiallyFitted.current.add(board.id);
    if (!board.viewport) {
      // On phones, start with one readable card rather than a miniature whole board.
      if (window.matchMedia('(max-width: 700px)').matches && board.nodes.length) {
        const first = board.nodes.find((n) => n.type === 'chat') || board.nodes[0];
        void flow.fitView({
          nodes: [{ id: first.id }],
          padding: fitPadding(),
          minZoom: 0.75,
          maxZoom: 1,
        });
      } else if (board.annotations?.items.length) fit();
      else void flow.fitView({ padding: fitPadding(), maxZoom: 1 });
    }
  }, [
    board.id,
    board.nodes.length,
    board.annotations,
    board.viewport,
    fit,
    fitPadding,
    flow,
    nodesInitialized,
    readyBoardId,
  ]);
  const historyTarget = state.historyTarget;
  useEffect(() => {
    if (!nodesInitialized || !historyTarget || historyTarget.boardId !== board.id) return;
    let cancelled = false;
    if (historyTarget.reveal) {
      // New cards: pan only if the card is outside the usable area; never change the zoom.
      const frame = requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const node = flow.getInternalNode(historyTarget.nodeId);
          const pane = canvas.current?.querySelector('.react-flow')?.getBoundingClientRect();
          if (cancelled || !node || !pane) return;
          const { x, y, zoom } = flow.getViewport();
          const padding = fitPadding();
          // A new card can grow to its declared size once content arrives: reveal that size.
          const width = Math.max(node.measured.width ?? 0, Number(node.style?.width) || 340) * zoom;
          const height =
            Math.max(node.measured.height ?? 0, Number(node.style?.height) || CHAT_HEIGHT) * zoom;
          const left = node.internals.positionAbsolute.x * zoom + x;
          const top = node.internals.positionAbsolute.y * zoom + y;
          const area = {
            left: parseFloat(padding.left),
            right: pane.width - parseFloat(padding.right),
            top: parseFloat(padding.top),
            bottom: pane.height - parseFloat(padding.bottom),
          };
          const shift = (start: number, size: number, min: number, max: number) =>
            start < min
              ? min - start
              : start + size > max
                ? Math.max(min - start, max - start - size)
                : 0;
          const dx = shift(left, width, area.left, area.right);
          const dy = shift(top, height, area.top, area.bottom);
          if (!dx && !dy) return;
          // Linear interpolation pans straight; the default 'smooth' fly-to dips the zoom mid-pan.
          void flow
            .setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 250, interpolate: 'linear' })
            .then(() => {
              if (useStore.getState().currentId === board.id)
                useStore.getState().setViewport(flow.getViewport());
            });
        }),
      );
      return () => {
        cancelled = true;
        cancelAnimationFrame(frame);
      };
    }
    void flow
      .fitView({
        nodes: [{ id: historyTarget.nodeId }],
        padding: fitPadding(),
        maxZoom: 1,
        duration: 200,
      })
      .then(() => {
        if (cancelled || historyTarget.focus === false) return;
        const node = [...document.querySelectorAll<HTMLElement>('.react-flow__node')].find(
          (el) => el.dataset.id === historyTarget.nodeId,
        );
        const message = [...(node?.querySelectorAll<HTMLElement>('[data-message-id]') || [])].find(
          (el) => el.dataset.messageId === historyTarget.messageId,
        );
        const container = message?.closest<HTMLElement>('.messages');
        if (message && container) {
          // DOM rectangles are zoomed by React Flow, but scrollTop is in local CSS pixels.
          container.scrollTop +=
            (message.getBoundingClientRect().top - container.getBoundingClientRect().top) /
              flow.getZoom() -
            8;
          message.focus({ preventScroll: true });
        } else
          node
            ?.querySelector<HTMLElement>('.note-editor, .node-title')
            ?.focus({ preventScroll: true });
      });
    return () => {
      cancelled = true;
    };
  }, [board.id, flow, fitPadding, historyTarget, nodesInitialized]);
  const openSearchResult = (result: SearchResult) => {
    setLauncher(null);
    if (state.currentId !== result.boardId) state.switchBoard(result.boardId);
    const target = currentBoard(useStore.getState());
    useStore
      .getState()
      .nodesChange(
        target.nodes.map((n) => ({ type: 'select', id: n.id, selected: n.id === result.nodeId })),
      );
    if (target.nodes.find((n) => n.id === result.nodeId)?.data.collapsed)
      useStore.getState().updateNode(result.nodeId, { collapsed: false }, true);
    // A new object also permits navigating to the same result more than once.
    useStore.setState({
      historyTarget: {
        boardId: result.boardId,
        nodeId: result.nodeId,
        messageId: result.messageId,
      },
    });
  };
  const positionFor = (type: BoardNode['type'], point?: XYPosition) => {
    const rect = canvas.current!.querySelector('.react-flow')!.getBoundingClientRect();
    const center = flow.screenToFlowPosition({
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    });
    const height = type === 'note' ? 260 : CHAT_HEIGHT;
    const position = point || { x: center.x - 170, y: center.y - height / 2 };
    {
      // Place beside existing content, never on top of it.
      const obstacles = board.nodes.filter((n) => n.type !== 'group');
      while (
        obstacles.some((n) => {
          const p = absolutePosition(n, board.nodes);
          return (
            position.x < p.x + Number(n.style?.width || 340) + 32 &&
            position.x + 340 + 32 > p.x &&
            position.y < p.y + Number(n.style?.height || CHAT_HEIGHT) + 32 &&
            position.y + height + 32 > p.y
          );
        })
      )
        position.x += 388;
    }
    return position;
  };
  const add = (type: BoardNode['type'], point?: XYPosition) => {
    const id = state.addNode(type, positionFor(type, point));
    // Never refit the whole canvas for one new card: pan to it only when it is out of view.
    if (!point)
      useStore.setState({
        historyTarget: { boardId: board.id, nodeId: id, focus: false, reveal: true },
      });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (type === 'chat') focusComposer();
        else
          document
            .querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"] .note-editor`)
            ?.focus();
      }),
    );
  };
  const exportJSON = () => {
    saveWorkspace();
    download(
      `${board.name || 'Untitled canvas'}.json`,
      JSON.stringify({ version: 1, board }, null, 2),
      'application/json',
    );
  };
  const exportMarkdown = () =>
    download(
      `${board.name || 'Untitled canvas'}.md`,
      `# ${board.name}\n\n` +
        board.nodes
          .filter((n) => n.type !== 'group')
          .map(
            (n) =>
              `## ${n.data.title}\n\n${n.type === 'note' ? n.data.note : n.data.messages.map((m) => `### ${m.role}\n\n${m.content}`).join('\n\n')}`,
          )
          .join('\n\n'),
      'text/markdown',
    );
  const exportWorkspace = () => {
    const content = JSON.stringify(workspaceBackup(), null, 2);
    if (new Blob([content]).size > 20_000_000)
      throw new Error(
        'Workspace backup exceeds the 20 MB import limit. Export individual canvases and remove older snapshots first.',
      );
    download('branchboard-workspace.json', content, 'application/json');
  };

  // Snackbars centre on the canvas (like the composer), not on the whole window.
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const publish = () => {
      const rect = el.getBoundingClientRect();
      document.documentElement.style.setProperty(
        '--canvas-center-x',
        `${Math.round(rect.left + rect.width / 2)}px`,
      );
    };
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    window.addEventListener('resize', publish);
    publish();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', publish);
    };
  }, []);
  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      setDark(applyAppearance(theme, appearance));
    };
    apply();
    media.addEventListener('change', apply);
    try {
      localStorage.setItem('branchboard.theme', theme);
    } catch {
      /* Workspace saving reports unavailable storage. */
    }
    return () => media.removeEventListener('change', apply);
  }, [theme, appearance]);
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch('/api/config', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('API unavailable');
        const config = await res.json();
        useStore.getState().applyConfig(config);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          useStore.setState({
            toast: hostedMode
              ? "Can't reach BranchBoard's server. Check your connection and reload."
              : `Local AI server unavailable: ${error.message}`,
          });
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!state.toast) return;
    const timer = setTimeout(() => useStore.setState({ toast: '' }), 5000);
    return () => clearTimeout(timer);
  }, [state.toast]);

  const focusPanel = (kind: PanelKind) =>
    requestAnimationFrame(() => useWorkspacePanels.getState().raiseKind(kind));
  const openPanel = (kind: PanelKind, open: () => void) => {
    open();
    focusPanel(kind);
  };
  /** Sidebar buttons toggle: pressing one again closes its open panel (drafts still guarded). */
  const togglePanel = (kind: PanelKind, open: () => void) => {
    const entry = Object.values(useWorkspacePanels.getState().entries).find(
      (candidate) => candidate.kind === kind && !candidate.closing,
    );
    if (entry) closeWorkspacePanel(entry.id);
    else open();
  };
  const openModels = () => {
    useStore.setState({ modelsOpen: true });
    focusPanel('models');
  };
  const openSettings = () => {
    useStore.setState({ settingsOpen: true });
    focusPanel('settings');
  };
  /** Settings → Appearance with a new palette already started. */
  const createPalette = () => {
    openSettings();
    requestAnimationFrame(requestPaletteEditor);
  };
  const actions: Action[] = [
    { label: 'New conversation', run: () => add('chat') },
    { label: 'New note', run: () => add('note') },
    {
      label: 'Merge selected parents',
      run: mergeSelectedParents,
      available: mergeable,
    },
    ...(canConnectFirst
      ? [
          {
            label: `Connect: “${nodeLabel(selectedParents[0])}” → “${nodeLabel(selectedParents[1])}”`,
            run: () => state.connect(selectedParents[0].id, selectedParents[1].id),
          },
        ]
      : []),
    ...(canConnectSecond
      ? [
          {
            label: `Connect: “${nodeLabel(selectedParents[1])}” → “${nodeLabel(selectedParents[0])}”`,
            run: () => state.connect(selectedParents[1].id, selectedParents[0].id),
          },
        ]
      : []),
    {
      label: 'Drawing & annotations',
      run: () => openPanel('layers', () => setAnnotationsOpen(true)),
    },
    { label: 'New canvas', run: state.newBoard },
    { label: 'Projects & folders', run: () => openPanel('library', () => setLibrary('projects')) },
    {
      label: favoriteBoardIds.includes(board.id)
        ? 'Unfavorite current canvas'
        : 'Favorite current canvas',
      run: () => state.toggleFavorite(board.id),
    },
    {
      label: 'Search saved content',
      // Reopens the launcher scoped to saved messages and notes.
      run: () => setLauncher('content'),
    },
    { label: 'Focus message composer', run: focusComposer },
    {
      label: textSelection ? 'Disable text selection mode' : 'Enable text selection mode',
      run: () => setTextSelection((value) => !value),
    },
    { label: 'Reset zoom', run: () => void flow.zoomTo(1, { duration: 180 }) },
    { label: 'Duplicate selection', run: state.duplicate, available: hasSelection },
    { label: 'Copy selected nodes', run: state.copySelection, available: hasSelection },
    {
      label: 'Paste nodes',
      run: () => state.pasteSelection(positionFor('chat')),
      available: Boolean(state.nodeClipboard),
    },
    { label: 'Delete selection', run: removeSelection, available: hasDeletion },
    { label: 'Undo', run: state.undo, available: canUndo },
    { label: 'Redo', run: state.redo, available: canRedo },
    {
      label: 'Auto-arrange nodes',
      available: board.nodes.length > 1,
      run: () => {
        state.layout();
        setTimeout(fit, 50);
      },
    },
    {
      label: 'Fit canvas',
      run: fit,
      available: board.nodes.length > 0 || !!board.annotations?.items.length,
    },
    { label: 'Zoom in', run: () => void flow.zoomIn(), available: (board.viewport?.zoom || 1) < 2 },
    {
      label: 'Zoom out',
      run: () => void flow.zoomOut(),
      available: (board.viewport?.zoom || 1) > 0.15,
    },
    { label: 'Toggle minimap', run: () => setMinimap((v) => !v) },
    { label: 'Toggle grid', run: () => setGrid((v) => !v) },
    phone
      ? { label: 'Open navigation', run: () => setDrawerOpen(true) }
      : {
          label: sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar',
          run: () => setSidebarCollapsed((value) => !value),
        },
    { label: 'Models', run: openModels },
    { label: 'Settings', run: openSettings },
    { label: 'Create a color palette', run: createPalette },
    { label: 'Keyboard shortcuts & help', run: () => openPanel('help', () => setHelp(true)) },
    { label: 'Take the tour', run: () => setTourOpen(true) },
    { label: 'Export board backup (JSON)', run: exportJSON },
    {
      label: 'Backups & snapshots',
      run: () => openPanel('backups', () => setBackups(true)),
    },
    { label: 'Export Markdown', run: exportMarkdown },
    {
      label: 'Export canvas (PNG)',
      run: () => openPanel('export', () => setExportFormat('png')),
    },
    {
      label: 'Export canvas (PDF)',
      run: () => openPanel('export', () => setExportFormat('pdf')),
    },
    { label: 'Import board backup', run: () => file.current?.click() },
    {
      label: 'Import conversations',
      run: () => openPanel('import', () => setConversationImport(true)),
    },
    ...(['light', 'dark', 'system'] as const).map((value) => ({
      label: `Theme: ${value}`,
      run: () => changeTheme(value),
      available: value !== theme,
    })),
    {
      label: 'Delete current canvas',
      run: () => deleteCanvas(board.id),
    },
    ...state.boards
      .filter((b) => b.id !== board.id)
      .map((b) => ({
        label: `Switch canvas: ${b.name}`,
        key: `board:${b.id}`,
        run: () => state.switchBoard(b.id),
        category: 'Canvas',
      })),
    ...board.nodes.map((n) => ({
      label: `Find node: ${nodeLabel(n)}`,
      key: `node:${n.id}`,
      category: 'Node',
      run: () => {
        state.nodesChange(
          board.nodes.map((node) => ({ type: 'select', id: node.id, selected: node.id === n.id })),
        );
        void flow.fitView({
          nodes: [{ id: n.id }],
          padding: fitPadding(),
          maxZoom: 1,
          duration: 200,
        });
      },
    })),
  ];
  const openPalette = () => setLauncher('all');
  const execute = (action: Action) => {
    setLauncher(null);
    // Execute on the logical action, never after another input or an exit frame.
    action.run();
  };
  function removeSelection() {
    const selected = board.nodes.filter((n) => n.selected);
    if (selected.length < 5 && !selected.some((n) => n.type === 'group')) state.removeSelected();
    else {
      const selection = {
        nodes: selected.map((n) => n.id),
        edges: board.edges.filter((e) => e.selected).map((e) => e.id),
      };
      useWorkspacePanels.setState({
        confirmation: {
          title: 'Delete selection',
          description:
            'Delete the selected nodes and their connected content? You can undo this change.',
          run: () => {
            if (useStore.getState().currentId === board.id)
              useStore.getState().removeSelected(selection);
          },
        },
      });
    }
  }
  /** Deletes immediately; snapshots and workspace backups remain the recovery path. */
  function deleteCanvas(id: string) {
    if (!state.boards.some((b) => b.id === id)) return;
    const name = state.boards.find((b) => b.id === id)?.name || 'Untitled canvas';
    useStore.getState().deleteBoard(id);
    useStore.setState({ toast: `Deleted “${name}”.` });
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!document.querySelector('[role="dialog"]')) {
          e.preventDefault();
          // The shortcut toggles, like pressing the search bar's own control again.
          setLauncher((open) => (open ? null : 'all'));
        }
        return;
      }
      if (
        (e.target as HTMLElement).closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], .workspace-panel-host',
        )
      )
        return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) state.redo();
        else state.undo();
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        state.duplicate();
      } else if (
        mod &&
        e.key.toLowerCase() === 'c' &&
        hasSelection &&
        !window.getSelection()?.toString()
      ) {
        e.preventDefault();
        state.copySelection();
      } else if (mod && e.key.toLowerCase() === 'v' && state.nodeClipboard) {
        e.preventDefault();
        state.pasteSelection(positionFor('chat'));
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeSelection();
      } else if (!mod && e.key === '/') {
        e.preventDefault();
        focusComposer();
      } else if (!mod && e.key.toLowerCase() === 't') {
        setTextSelection((value) => !value);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      } else if (!mod && e.key.toLowerCase() === 'g') setGrid((v) => !v);
    };
    const release = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    const blur = () => setSpacePressed(false);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', release);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', release);
      window.removeEventListener('blur', blur);
    };
  });

  return (
    <div
      className={`workspace ${textSelection ? 'text-selection-mode' : ''} ${spacePressed ? 'space-panning' : ''}`}
      data-panel-open={Boolean(panelState.activeId)}
    >
      {phone && drawerOpen && (
        <div className="drawer-scrim" aria-hidden onClick={() => setDrawerOpen(false)} />
      )}
      <div
        className="sidebar-shell"
        data-collapsed={phone ? false : sidebarCollapsed}
        data-drawer={phone ? (drawerOpen ? 'open' : 'closed') : undefined}
        inert={phone && !drawerOpen}
      >
        <aside
          id="workspace-sidebar"
          className="workspace-sidebar"
          aria-label="Projects and boards"
          role={phone && drawerOpen ? 'dialog' : undefined}
        >
          <a href="/" className="brand" aria-label="Branchboard home">
            <span className="brand-mark">
              <GitBranch size={22} />
            </span>
            <span>
              branchboard<span className="brand-dot">.</span>
            </span>
          </a>
          <button
            className="board-link new-board"
            aria-label="New board"
            title="New canvas"
            onClick={() => {
              state.newBoard();
              if (folders.some((f) => f.id === activeFolderFilter))
                state.moveBoard(useStore.getState().currentId, activeFolderFilter);
              setFavoritesOnly(false);
            }}
          >
            <Plus size={24} />
            <span>New canvas</span>
          </button>
          <div className="workspace-section">
            <button
              className="nav-row"
              onClick={() =>
                togglePanel('library', () => openPanel('library', () => setLibrary('projects')))
              }
            >
              <FolderOpen size={18} aria-hidden />
              <span>Projects & folders</span>
            </button>
            <div className="filter-chips" role="group" aria-label="Show canvases">
              <button
                aria-pressed={activeFolderFilter === 'all'}
                onClick={() => setFolderFilter('all')}
              >
                All
              </button>
              <button
                aria-pressed={activeFolderFilter === 'unfiled'}
                onClick={() => setFolderFilter('unfiled')}
              >
                Unfiled
              </button>
              <button
                aria-label="Favorites"
                title="Favorites"
                aria-pressed={favoritesOnly}
                onClick={() => setFavoritesOnly((value) => !value)}
              >
                <Star size={16} aria-hidden fill={favoritesOnly ? 'currentColor' : 'none'} />
              </button>
            </div>
            {folders.length > 0 && (
              <select
                aria-label="Filter canvases by project or folder"
                className="folder-filter"
                value={activeFolderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
              >
                <option value="all">All projects</option>
                <option value="unfiled">Unfiled</option>
                {[...folders]
                  .sort((a, b) =>
                    folderPath(a.id, folders).localeCompare(folderPath(b.id, folders)),
                  )
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {folderPath(f.id, folders)}
                    </option>
                  ))}
              </select>
            )}
          </div>
          <nav aria-label="Boards">
            <p className="section-label">Your canvases</p>
            {visibleBoards.map((b) => (
              <CanvasListItem
                key={b.id}
                name={b.name || 'Untitled canvas'}
                number={state.boards.findIndex((item) => item.id === b.id) + 1}
                active={b.id === board.id}
                menuOpen={canvasMenu?.boardId === b.id}
                onSelect={() => state.switchBoard(b.id)}
                onMenu={(x, y) => setCanvasMenu({ boardId: b.id, x, y })}
              />
            ))}
            {!visibleBoards.length && (
              <p className="muted empty-boards">No canvases match these filters.</p>
            )}
          </nav>
          <div className="sidebar-bottom">
            <button
              aria-label="Models"
              title="Models"
              onClick={() => togglePanel('models', openModels)}
            >
              <Bot size={18} />
              <span>Models</span>
            </button>
            <button
              aria-label="Workspace utilities"
              title="Workspace utilities"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                // Open upwards from the button, measured by the menu itself, with an 8px gap.
                setUtilities({ x: rect.left, y: rect.top - 8 });
              }}
            >
              <MoreHorizontal size={17} />
              <span>Workspace tools</span>
            </button>
            <button
              aria-label="Tips & shortcuts"
              title="Tips & shortcuts"
              onClick={() => togglePanel('help', () => openPanel('help', () => setHelp(true)))}
            >
              <HelpCircle size={17} />
              <span>Tips & shortcuts</span>
            </button>
            <button
              aria-label="Settings"
              title="Settings"
              onClick={() => togglePanel('settings', openSettings)}
            >
              <SettingsIcon size={17} />
              <span>Settings</span>
            </button>
          </div>
        </aside>
      </div>
      <WorkspacePanelHost />
      <main className="workspace-main">
        <header ref={header} className="workspace-header">
          <div className="header-left">
            <IconButton
              label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!sidebarCollapsed}
              aria-controls="workspace-sidebar"
              className="sidebar-toggle"
              onClick={() => setSidebarCollapsed((value) => !value)}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </IconButton>
            <IconButton
              label="Open navigation"
              aria-expanded={drawerOpen}
              aria-controls="workspace-sidebar"
              className="drawer-toggle"
              onClick={() => setDrawerOpen(true)}
            >
              <MenuIcon size={20} />
            </IconButton>
            <div className="breadcrumbs">
              <input
                aria-label="Canvas name"
                value={board.name}
                onChange={(e) => state.renameBoard(e.target.value)}
                onBlur={() => {
                  if (!board.name.trim()) state.renameBoard('Untitled canvas');
                }}
              />
            </div>
          </div>
          <button className="search-button header-search" aria-label="Search" onClick={openPalette}>
            <Search size={20} />
            <span>Search your workspace</span>
            <kbd>{shortcut}</kbd>
          </button>
          <div className="header-right">
            <IconButton
              label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => changeTheme(dark ? 'light' : 'dark')}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
            {hostedMode && <AccountMenu />}
          </div>
        </header>
        {state.storageError && (
          <div className="storage-warning" role="alert">
            <AlertTriangle size={20} aria-hidden />
            <span>{state.storageError}</span>
            <button onClick={exportJSON}>Export backup</button>
          </div>
        )}
        <section ref={canvas} className="canvas-area" aria-label="Infinite canvas">
          <div
            className="board-tools"
            role="toolbar"
            aria-label="Board tools"
            data-expanded={toolsExpanded}
          >
            <button
              className="add-conversation"
              aria-label="Add conversation"
              onClick={() => add('chat')}
            >
              <Plus size={18} />
              <span>New conversation</span>
            </button>
            {mergeable && (
              <IconButton
                label="Merge selected parents"
                title="Create a shared conversation from two selected cards"
                onClick={mergeSelectedParents}
              >
                <GitMerge size={18} />
              </IconButton>
            )}
            {connectable && (
              <IconButton
                label={
                  canConnectFirst
                    ? `Connect: “${nodeLabel(selectedParents[0])}” → “${nodeLabel(selectedParents[1])}”`
                    : `Connect: “${nodeLabel(selectedParents[1])}” → “${nodeLabel(selectedParents[0])}”`
                }
                title="Connect selected cards so context flows between them"
                onClick={() => {
                  if (canConnectFirst) {
                    state.connect(selectedParents[0].id, selectedParents[1].id);
                  } else if (canConnectSecond) {
                    state.connect(selectedParents[1].id, selectedParents[0].id);
                  }
                }}
              >
                <Link2 size={18} />
              </IconButton>
            )}
            <IconButton
              label={toolsExpanded ? 'Collapse creation tools' : 'Expand creation tools'}
              className="creation-toggle"
              aria-expanded={toolsExpanded}
              onClick={() => setToolsExpanded((value) => !value)}
            >
              <ChevronLeft size={17} />
            </IconButton>
            <MotionReveal open={toolsExpanded}>
              <IconButton label="Add note" onClick={() => add('note')}>
                <StickyNote size={19} />
              </IconButton>
              <IconButton
                label="Drawing & annotations"
                aria-pressed={annotationsOpen}
                onClick={() => setAnnotationsOpen((v) => !v)}
              >
                <Pencil size={19} />
              </IconButton>
              <IconButton
                label="Text selection mode"
                title="Select and copy card text (T)"
                aria-pressed={textSelection}
                onClick={() => setTextSelection((value) => !value)}
              >
                <Type size={17} />
              </IconButton>
              {board.nodes.length > 1 && (
                <IconButton
                  label="Auto-arrange nodes"
                  onClick={() => {
                    state.layout();
                    setTimeout(fit, 50);
                  }}
                >
                  <LayoutGrid size={19} />
                </IconButton>
              )}
              <IconButton
                label="Toggle minimap"
                onClick={() => setMinimap((v) => !v)}
                aria-pressed={minimap}
              >
                <Map size={19} />
              </IconButton>
            </MotionReveal>
          </div>
          <div className="flow-viewport">
            <ReactFlow<BoardNode>
              key={board.id}
              onInit={() => setReadyBoardId(board.id)}
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={state.nodesChange}
              onEdgesChange={state.edgesChange}
              nodesConnectable={false}
              defaultViewport={board.viewport}
              fitViewOptions={DEFAULT_FIT_VIEW}
              minZoom={0.15}
              maxZoom={2}
              snapToGrid={grid}
              snapGrid={[20, 20]}
              panActivationKeyCode="Space"
              nodeDragThreshold={5}
              nodesDraggable={!textSelection && !spacePressed}
              noPanClassName={spacePressed ? 'pan-lock' : 'nopan'}
              panOnDrag
              selectionKeyCode={['Control', 'Meta']}
              selectionMode={SelectionMode.Partial}
              multiSelectionKeyCode="Shift"
              deleteKeyCode={null}
              zoomOnDoubleClick={false}
              onMoveEnd={(_e, viewport) => state.setViewport(viewport)}
              onNodeDragStart={(_e, node) => {
                state.checkpoint();
                dragStart.current = { ...node.position };
              }}
              onNodeDragStop={(event, node, draggedNodes) => {
                if (!dragStart.current) return;
                let branched = false;
                const pointer = 'changedTouches' in event ? event.changedTouches[0] : event;
                if (!event.shiftKey && draggedNodes.length === 1 && node.type !== 'group') {
                  const current = currentBoard(useStore.getState());
                  for (const source of current.nodes) {
                    if (source.id === node.id || source.type === 'group') continue;
                    if (!canConnect(source.id, node.id, current.edges)) continue;
                    const position = absolutePosition(source, current.nodes);
                    const point = flow.flowToScreenPosition({
                      x: position.x + (Number(source.style?.width) || 340),
                      y: position.y + (Number(source.style?.height) || CHAT_HEIGHT) / 2,
                    });
                    if (Math.hypot(pointer.clientX - point.x, pointer.clientY - point.y) <= 35) {
                      state.branchOnDrop(source.id, node.id, dragStart.current!);
                      branched = true;
                      break;
                    }
                  }
                }
                if (!branched) state.settleNodes(draggedNodes.map((n) => n.id));
                else requestAnimationFrame(() => requestAnimationFrame(focusComposer));
                dragStart.current = null;
              }}
              onPaneClick={() => setMenu(null)}
              onDoubleClick={(e) => {
                if ((e.target as HTMLElement).closest('.react-flow__pane'))
                  setMenu({ x: e.clientX, y: e.clientY });
              }}
              onPaneContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY });
              }}
              proOptions={{ hideAttribution: true }}
            >
              <Annotations
                key={board.id}
                open={annotationsOpen}
                onClose={() => setAnnotationsOpen(false)}
              />
              <NodeToolbar
                nodeId={selectedParents.map((n) => n.id)}
                isVisible={selectedParents.length >= 2}
                // Below the selection: the top edge is shared with the token island and header.
                position={Position.Bottom}
                offset={12}
                className="selection-bar nodrag nopan"
              >
                <div role="toolbar" aria-label="Selection actions">
                  {mergeable && (
                    <button
                      type="button"
                      className="primary-action"
                      onClick={mergeFromSelectionBar}
                    >
                      <GitMerge size={16} aria-hidden="true" />
                      Merge
                    </button>
                  )}
                  <button type="button" onClick={removeSelection}>
                    <Trash2 size={16} aria-hidden="true" />
                    Delete {selectedParents.length} cards
                  </button>
                </div>
              </NodeToolbar>
              {grid && (
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={20}
                  size={1.3}
                  color="var(--grid)"
                />
              )}
              {minimap && (
                <MiniMap
                  pannable
                  zoomable
                  nodeColor={(n) =>
                    n.type === 'note' ? '#a9b69b' : n.type === 'group' ? '#34483a' : '#8db89a'
                  }
                />
              )}
            </ReactFlow>
          </div>
          <div className="canvas-bottom">
            {minimap && (
              <span className="minimap-space-notice" role="status">
                Minimap paused in this short viewport.
              </span>
            )}
            <div className="view-controls">
              {canUndo && (
                <IconButton label="Undo" onClick={state.undo}>
                  <Undo2 size={16} />
                </IconButton>
              )}
              {canRedo && (
                <IconButton label="Redo" onClick={state.redo}>
                  <Redo2 size={16} />
                </IconButton>
              )}
              {(canUndo || canRedo) && <span className="tool-divider" />}
              <IconButton
                label="Toggle grid"
                aria-pressed={grid}
                onClick={() => setGrid((v) => !v)}
              >
                <Grid2X2 size={16} />
              </IconButton>
              {(board.viewport?.zoom || 1) > 0.15 && (
                <IconButton label="Zoom out" onClick={() => void flow.zoomOut()}>
                  <ZoomOut size={16} />
                </IconButton>
              )}
              <button
                className="zoom-label"
                aria-label="Reset zoom"
                title="Reset zoom to 100%"
                onClick={() => void flow.zoomTo(1, { duration: 180 })}
              >
                {Math.round((board.viewport?.zoom || 1) * 100)}%
              </button>
              {(board.viewport?.zoom || 1) < 2 && (
                <IconButton label="Zoom in" onClick={() => void flow.zoomIn()}>
                  <ZoomIn size={16} />
                </IconButton>
              )}
              {(board.nodes.length > 0 || !!board.annotations?.items.length) && (
                <IconButton label="Fit canvas" onClick={fit}>
                  <Maximize size={16} />
                </IconButton>
              )}
              {board.nodes.some((n) => n.type !== 'group') && (
                <IconButton
                  label="Focus conversation"
                  title="Bring one card into reading view"
                  onClick={() => {
                    const node =
                      board.nodes.find((n) => n.selected && n.type !== 'group') ||
                      board.nodes.find((n) => n.type === 'chat') ||
                      board.nodes.find((n) => n.type !== 'group');
                    if (node) {
                      state.nodesChange(
                        board.nodes.map((n) => ({
                          type: 'select',
                          id: n.id,
                          selected: n.id === node.id,
                        })),
                      );
                      void flow.fitView({
                        nodes: [{ id: node.id }],
                        padding: fitPadding(),
                        minZoom: 0.75,
                        maxZoom: 1,
                        duration: 200,
                      });
                    }
                  }}
                >
                  <LocateFixed size={16} />
                </IconButton>
              )}
            </div>
          </div>
          {!board.nodes.length && !board.annotations?.items.length && (
            <section className="canvas-greeting" aria-label="Get started">
              <h2>Where should your ideas branch?</h2>
              <p>
                Ask below to start a card. Every answer can branch, be compared, or merge with
                another.
              </p>
              <div className="greeting-chips">
                <button type="button" onClick={focusComposer}>
                  <MessageCircle size={18} aria-hidden="true" />
                  Ask a question
                </button>
                <button type="button" onClick={() => add('note')}>
                  <StickyNote size={18} aria-hidden="true" />
                  Write a note
                </button>
                <button
                  type="button"
                  onClick={() => actions.find((a) => a.label === 'Import conversations')?.run()}
                >
                  <ArrowUpFromLine size={18} aria-hidden="true" />
                  Import conversations
                </button>
              </div>
            </section>
          )}
          <MessageBar
            positionForConversation={() => positionFor('chat')}
            onCreate={(id) =>
              useStore.setState({
                historyTarget: { boardId: board.id, nodeId: id, focus: false, reveal: true },
              })
            }
          />
          <TokenComparison />
          {selectedEdge && (
            <div
              className="edge-preview nodrag nopan"
              role="region"
              aria-label="Connection context"
            >
              <GitBranch size={15} />
              {(() => {
                const from = board.nodes.find((n) => n.id === selectedEdge.source);
                const to = board.nodes.find((n) => n.id === selectedEdge.target);
                return (
                  <span>
                    <span className="edge-preview-cards">
                      <strong>{from ? nodeLabel(from) : 'Missing card'}</strong>
                      <ArrowRight size={14} aria-label="to" />
                      <strong>{to ? nodeLabel(to) : 'Missing card'}</strong>
                    </span>
                    <small>
                      {selectedEdge.data?.historyMessageIds
                        ? 'Shares context up to the branched turn'
                        : 'Shares all context from the parent'}
                    </small>
                  </span>
                );
              })()}
              <IconButton
                label="Disconnect nodes"
                onClick={() => {
                  state.checkpoint();
                  state.edgesChange([{ type: 'remove', id: selectedEdge.id }]);
                }}
              >
                <Unlink size={16} />
              </IconButton>
            </div>
          )}
        </section>
      </main>
      <Presence duration={motion.spatial.fast.duration}>
        {canvasMenu && (
          <CanvasActionsMenu
            key={canvasMenu.boardId}
            {...canvasMenu}
            onClose={() => setCanvasMenu(null)}
            onDelete={() => deleteCanvas(canvasMenu.boardId)}
          />
        )}
      </Presence>
      <Presence>
        {panelState.messageEditor && (
          <MessageHistory
            key={`${panelState.messageEditor.boardId}:${panelState.messageEditor.nodeId}:${panelState.messageEditor.messageId}`}
            {...panelState.messageEditor}
            onClose={() => useWorkspacePanels.setState({ messageEditor: null })}
          />
        )}
      </Presence>
      <Presence>
        {panelState.confirmation && (
          <Modal
            title={panelState.confirmation.title}
            kind="confirmation"
            transient
            onClose={() => useWorkspacePanels.setState({ confirmation: null })}
          >
            <p>{panelState.confirmation.description}</p>
            <div className="provider-actions">
              <button
                data-autofocus
                onClick={() => useWorkspacePanels.setState({ confirmation: null })}
              >
                Cancel
              </button>
              <button
                className="danger"
                onClick={() => {
                  panelState.confirmation?.run();
                  useWorkspacePanels.setState({ confirmation: null });
                }}
              >
                Delete
              </button>
            </div>
          </Modal>
        )}
      </Presence>
      {state.toast && (
        <div className="toast" role="status">
          {state.toast}
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const chosen = e.target.files?.[0];
          if (!chosen) return;
          try {
            if (chosen.size > 20_000_000) throw new Error('Backup is too large (maximum 20 MB).');
            const value = JSON.parse(await chosen.text());
            if (value.version !== 1) throw new Error('Unsupported backup version.');
            if (value.kind === 'workspace') state.importWorkspace(value);
            else state.importBoard(value.board);
          } catch (error) {
            useStore.setState({ toast: error instanceof Error ? error.message : 'Import failed.' });
          }
          e.target.value = '';
        }}
      />
      <Presence>{state.modelsOpen && <ModelsPanel />}</Presence>
      <Presence>
        {state.settingsOpen && <SettingsPanel theme={theme} onThemeChange={changeTheme} />}
      </Presence>
      <Presence>
        {conversationImport && <ConversationImport onClose={() => setConversationImport(false)} />}
      </Presence>
      <Presence>
        {exportFormat && (
          <CanvasExport
            key={board.id}
            format={exportFormat}
            onClose={() => setExportFormat(null)}
          />
        )}
      </Presence>
      <Presence>{library && <WorkspaceLibrary onClose={() => setLibrary(null)} />}</Presence>
      <Presence>
        {backups && (
          <Backups
            onClose={() => setBackups(false)}
            onExport={exportWorkspace}
            onImport={() => file.current?.click()}
          />
        )}
      </Presence>
      <Presence>
        {help && (
          <Help
            onClose={() => setHelp(false)}
            onTour={() => {
              setHelp(false);
              setTourOpen(true);
            }}
            onPalette={() => {
              setHelp(false);
              createPalette();
            }}
          />
        )}
      </Presence>
      <Presence>
        {tourOpen && (
          <Tour
            hasProvider={state.providers.some((p) => p.configured)}
            onArea={(area) => {
              if (phone) setDrawerOpen(area === 'sidebar');
            }}
            onConnect={openModels}
            onClose={closeTour}
          />
        )}
      </Presence>
      <Presence>
        {launcher && (
          <Launcher
            key={launcher}
            actions={actions}
            initialScope={launcher}
            onRun={execute}
            onOpenResult={openSearchResult}
            onClose={() => setLauncher(null)}
          />
        )}
      </Presence>
      <Presence duration={motion.spatial.fast.duration}>
        {menu && (
          <Menu x={menu.x} y={menu.y} label="Canvas actions" onClose={() => setMenu(null)}>
            <button role="menuitem" onClick={() => add('chat', flow.screenToFlowPosition(menu))}>
              <MessageSquarePlus size={18} /> New conversation
            </button>
            <button role="menuitem" onClick={() => add('note', flow.screenToFlowPosition(menu))}>
              <StickyNote size={18} /> New note
            </button>
            <button role="menuitem" onClick={() => file.current?.click()}>
              <FolderOpen size={18} /> Import board backup
            </button>
            {board.nodes.length > 0 && (
              <button role="menuitem" onClick={fit}>
                <Scan size={18} /> Fit canvas
              </button>
            )}
          </Menu>
        )}
      </Presence>
      <Presence duration={motion.spatial.fast.duration}>
        {utilities && (
          <Menu
            x={utilities.x}
            y={utilities.y}
            above
            label="Workspace utilities"
            onClose={() => setUtilities(null)}
          >
            <button
              role="menuitem"
              onClick={() => openPanel('import', () => setConversationImport(true))}
            >
              <ArrowUpFromLine size={15} /> Import conversations
            </button>
            <button role="menuitem" onClick={() => file.current?.click()}>
              <FolderOpen size={15} /> Import board backup
            </button>
            <button
              role="menuitem"
              onClick={() => openPanel('export', () => setExportFormat('png'))}
            >
              <ImageDown size={15} /> Export image / PDF
            </button>
            <button role="menuitem" onClick={exportJSON}>
              <ArrowDownToLine size={15} /> Back up your canvas
            </button>
            <button role="menuitem" onClick={() => openPanel('backups', () => setBackups(true))}>
              <FolderOpen size={15} /> Backups & snapshots
            </button>
          </Menu>
        )}
      </Presence>
    </div>
  );
}

function WorkspaceRoot() {
  return (
    <ReactFlowProvider>
      <Workspace />
    </ReactFlowProvider>
  );
}

/** Hosted mode: sign in, load the account's canvases, then open the workspace. */
/** Paths the app answers; the server sends every path here, so others get the 404 page. */
const knownPaths = new Set(['/', '/index.html']);
function usePath() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);
  const navigate = useCallback((to: string) => {
    window.history.replaceState(null, '', to);
    setPath(to);
  }, []);
  return [path, navigate] as const;
}

/** Hosted mode: sign in (or continue as a guest), load the account's canvases, then open. */
function HostedApp() {
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id);
  const guest = useIsGuest();
  const signInOpen = useAuth((s) => s.signInOpen);
  const accountOpen = useAccountPanel((s) => s.open);
  const sync = useSync();
  const [path] = usePath();
  const [attempt, setAttempt] = useState(0);
  useEffect(initAuth, []);
  useEffect(() => {
    if (status !== 'signedIn' || !userId) return;
    if (guest) {
      startGuest(userId);
      return;
    }
    void startSync(userId).catch(() => {});
    return stopSync;
  }, [status, userId, guest, attempt]);
  if (!knownPaths.has(path)) return <NotFound />;
  if (status === 'loading') return <AuthSplash message="Checking your session…" />;
  if (status !== 'signedIn' || signInOpen) return <SignIn />;
  if (sync.merge)
    return (
      <AuthSplash
        message={`You signed in to your account. Add the ${sync.merge.count === 1 ? 'canvas' : `${sync.merge.count} canvases`} from this device to it?`}
      >
        <div className="auth-row">
          <button type="button" className="auth-primary" onClick={() => decideMerge(true)}>
            Add to my account
          </button>
          <button type="button" className="auth-text-button" onClick={() => decideMerge(false)}>
            Leave them
          </button>
        </div>
        <p className="auth-note">
          Canvases you leave stay set aside on this device. API keys saved as a guest are not moved;
          add them again under Models.
        </p>
      </AuthSplash>
    );
  if (!sync.ready) {
    const failed = sync.status === 'error' || sync.status === 'offline';
    return (
      <AuthSplash
        message={failed ? sync.message : 'Loading your canvases…'}
        error={failed}
        onRetry={failed ? () => setAttempt((n) => n + 1) : undefined}
      />
    );
  }
  return (
    <>
      <WorkspaceRoot />
      <Presence>{accountOpen && <AccountPanel />}</Presence>
    </>
  );
}

function LocalApp() {
  const [path] = usePath();
  return knownPaths.has(path) ? <WorkspaceRoot /> : <NotFound />;
}

export default function App() {
  return (
    <>
      <CrashTestHook />
      {hostedMode ? <HostedApp /> : <LocalApp />}
    </>
  );
}
