import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  ClipboardPaste,
  Copy,
  CornerDownLeft,
  Crosshair,
  FileText,
  FolderOpen,
  Grid2X2,
  HelpCircle,
  History,
  ImageDown,
  LayoutDashboard,
  LayoutGrid,
  Map,
  Maximize,
  MessageCircle,
  MessageSquareText,
  Palette,
  Pencil,
  Plus,
  Redo2,
  Search,
  Settings,
  StickyNote,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
  GitMerge,
  Terminal,
} from 'lucide-react';
import { useStore } from '../store';
import { searchWorkspace, type SearchResult } from '../search';
import { Modal } from './ui';

export type LauncherAction = {
  label: string;
  key?: string;
  run: () => void;
  category?: string;
  available?: boolean;
};
export type LauncherScope = 'all' | 'content';

/** Typing this prefix narrows the launcher to commands, as in caelestia's shell launcher. */
export const COMMAND_PREFIX = '>';
const CONTENT_LIMIT = 8;

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl';
const shortcuts: Record<string, string> = {
  Undo: `${mod} Z`,
  Redo: `${mod} ⇧ Z`,
  'Duplicate selection': `${mod} D`,
  'Copy selected nodes': `${mod} C`,
  'Paste nodes': `${mod} V`,
  'Delete selection': 'Del',
  'Focus message composer': '/',
  'Toggle grid': 'G',
};
const icons: Record<string, ReactNode> = {
  'New conversation': <MessageCircle />,
  'New note': <StickyNote />,
  'Merge selected parents': <GitMerge />,
  'Drawing & annotations': <Pencil />,
  'New canvas': <Plus />,
  'Projects & folders': <FolderOpen />,
  'Search saved content': <History />,
  'Focus message composer': <MessageSquareText />,
  'Reset zoom': <Crosshair />,
  'Duplicate selection': <Copy />,
  'Copy selected nodes': <Copy />,
  'Paste nodes': <ClipboardPaste />,
  'Delete selection': <Trash2 />,
  Undo: <Undo2 />,
  Redo: <Redo2 />,
  'Auto-arrange nodes': <LayoutGrid />,
  'Fit canvas': <Maximize />,
  'Zoom in': <ZoomIn />,
  'Zoom out': <ZoomOut />,
  'Toggle minimap': <Map />,
  'Toggle grid': <Grid2X2 />,
  Models: <Bot />,
  Settings: <Settings />,
  'Keyboard shortcuts & help': <HelpCircle />,
  'Export board backup (JSON)': <ArrowDownToLine />,
  'Backups & snapshots': <History />,
  'Export Markdown': <FileText />,
  'Export canvas (PNG)': <ImageDown />,
  'Export canvas (PDF)': <ImageDown />,
  'Import board backup': <ArrowUpFromLine />,
  'Import conversations': <ArrowUpFromLine />,
  'Delete current canvas': <Trash2 />,
};

type Row =
  | { kind: 'action'; id: string; action: LauncherAction }
  | { kind: 'result'; id: string; result: SearchResult }
  | { kind: 'more'; id: string; count: number };
type Section = { title: string; rows: Row[] };

/** Lower is better: exact, then prefix, then word start, then anywhere. */
function rank(label: string, needle: string) {
  const text = label.toLowerCase();
  if (!needle) return 0;
  if (text === needle) return 0;
  if (text.startsWith(needle)) return 1;
  if (text.split(/[\s:·(&-]+/).some((word) => word.startsWith(needle))) return 2;
  return text.includes(needle) ? 3 : -1;
}

/** Splits "Switch canvas: Plans" into a headline and its kind for two-line rows. */
function describe(action: LauncherAction) {
  const [prefix, ...rest] = action.label.split(': ');
  if (rest.length && (action.category === 'Canvas' || action.category === 'Node'))
    return { headline: rest.join(': '), supporting: prefix };
  return { headline: action.label, supporting: action.category || 'Command' };
}

function leading(row: Row) {
  if (row.kind === 'result')
    return row.result.source === 'note' ? <StickyNote /> : <MessageSquareText />;
  if (row.kind === 'more') return <Search />;
  if (row.action.category === 'Canvas') return <LayoutDashboard />;
  if (row.action.category === 'Node') return <MessageCircle />;
  if (row.action.label.startsWith('Theme')) return <Palette />;
  return icons[row.action.label] ?? <Terminal />;
}

/** Selector for the header search bar the launcher expands out of. */
export const LAUNCHER_ANCHOR = '.header-search';
/** Width used only when the header bar has collapsed to an icon button. */
const COMPACT_VIEW_WIDTH = 480;
const COMPACT_BAR = 200;
const EDGE = 8;

/**
 * Where the launcher sits: an M3 docked search view grows out of the header search bar,
 * keeping the field exactly where the bar was and dropping results below it.
 */
function anchorStyle(): CSSProperties {
  const element = document.querySelector<HTMLElement>(LAUNCHER_ANCHOR);
  const box = element?.getBoundingClientRect();
  // Measure the bar's untransformed box: a click opens the launcher mid-press, while the
  // bar is briefly scaled down, and the view must still cover the bar exactly.
  const bar =
    element && box
      ? (() => {
          const width = element.offsetWidth;
          const height = element.offsetHeight;
          const left = box.left + (box.width - width) / 2;
          const top = box.top + (box.height - height) / 2;
          return { left, top, width, height, right: left + width };
        })()
      : undefined;
  const viewport = document.documentElement.clientWidth;
  // The view never grows wider than the bar it opens from, unless the bar is only an icon.
  const width = Math.min(
    bar && bar.width >= COMPACT_BAR ? bar.width : COMPACT_VIEW_WIDTH,
    viewport - EDGE * 2,
  );
  if (!bar || !bar.width) {
    return {
      '--launcher-left': `${(viewport - width) / 2}px`,
      '--launcher-width': `${width}px`,
    } as CSSProperties;
  }
  const centre = bar.left + bar.width / 2;
  const left = Math.min(Math.max(centre - width / 2, EDGE), viewport - width - EDGE);
  return {
    '--launcher-left': `${left}px`,
    '--launcher-top': `${bar.top}px`,
    '--launcher-width': `${width}px`,
    '--launcher-bar-height': `${bar.height}px`,
    // Insets of the bar inside the view, for the expand-from-bar morph.
    '--launcher-from-left': `${Math.max(bar.left - left, 0)}px`,
    '--launcher-from-right': `${Math.max(left + width - bar.right, 0)}px`,
  } as CSSProperties;
}

/**
 * One launcher for commands, navigation and saved content, opened from the header search
 * bar: the field stays in the bar's place and results drop below it. A leading ">"
 * narrows to commands.
 */
export function Launcher({
  actions,
  initialScope = 'all',
  onRun,
  onOpenResult,
  onClose,
}: {
  actions: LauncherAction[];
  initialScope?: LauncherScope;
  onRun: (action: LauncherAction) => void;
  onOpenResult: (result: SearchResult) => void;
  onClose: () => void;
}) {
  const boards = useStore((s) => s.boards);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState(initialScope);
  const [active, setActive] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<CSSProperties>(anchorStyle);

  useLayoutEffect(() => {
    const update = () => setAnchor(anchorStyle());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // A docked search view has no scrim: pressing anywhere outside it dismisses it.
  const dismiss = useRef(onClose);
  dismiss.current = onClose;
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const view = field.current?.closest('.launcher');
      if (view && !view.contains(event.target as Node)) dismiss.current();
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  }, []);

  const commandsOnly = query.startsWith(COMMAND_PREFIX);
  const needle = (commandsOnly ? query.slice(COMMAND_PREFIX.length) : query).trim().toLowerCase();
  const content = useMemo(
    () => (scope === 'content' || !commandsOnly ? searchWorkspace(boards, needle) : null),
    [boards, needle, scope, commandsOnly],
  );

  const sections = useMemo(() => {
    const found: Section[] = [];
    if (scope === 'all') {
      const matching = actions
        .filter((a) => a.available !== false)
        .map((action, index) => ({ action, index, score: rank(action.label, needle) }))
        .filter((item) => item.score >= 0)
        .sort((a, b) => a.score - b.score || a.index - b.index);
      const byCategory = (test: (a: LauncherAction) => boolean) =>
        matching
          .filter((item) => test(item.action))
          .map((item): Row => ({
            kind: 'action',
            id: item.action.key ?? item.action.label,
            action: item.action,
          }));
      const commands = byCategory((a) => a.category !== 'Canvas' && a.category !== 'Node');
      if (commands.length) found.push({ title: 'Actions', rows: commands });
      if (!commandsOnly) {
        const canvases = byCategory((a) => a.category === 'Canvas');
        const cards = byCategory((a) => a.category === 'Node');
        if (canvases.length) found.push({ title: 'Canvases', rows: canvases });
        if (cards.length) found.push({ title: 'Cards', rows: cards });
      }
    }
    if (content?.results.length) {
      const visible = showAll ? content.results : content.results.slice(0, CONTENT_LIMIT);
      const rows: Row[] = visible.map((result) => ({
        kind: 'result',
        id: `${result.boardId}:${result.nodeId}:${result.messageId ?? result.source}`,
        result,
      }));
      if (visible.length < content.results.length)
        rows.push({ kind: 'more', id: 'more', count: content.results.length });
      found.push({ title: 'Messages & notes', rows });
    }
    return found;
  }, [actions, needle, commandsOnly, scope, content, showAll]);

  const rows = sections.flatMap((section) => section.rows);
  const current = Math.min(active, Math.max(rows.length - 1, 0));
  useEffect(() => {
    list.current
      ?.querySelector(`#launcher-option-${current}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const choose = (row: Row | undefined) => {
    if (!row) return;
    if (row.kind === 'action') onRun(row.action);
    else if (row.kind === 'result') onOpenResult(row.result);
    else {
      setShowAll(true);
      setActive(CONTENT_LIMIT);
    }
  };
  const move = (delta: number) =>
    setActive((index) => Math.max(0, Math.min(rows.length - 1, index + delta)));

  const searchingContent = scope === 'content' || (!commandsOnly && needle);
  const status = !searchingContent
    ? commandsOnly
      ? `${rows.length} ${rows.length === 1 ? 'command' : 'commands'}`
      : ''
    : !needle
      ? 'Enter a phrase to search your saved history.'
      : content?.results.length
        ? `${content.hasMore ? 'First ' : ''}${content.results.length} ${content.results.length === 1 ? 'match' : 'matches'}${content.hasMore ? '. Refine your search for more.' : ''}`
        : 'No matching saved content.';

  let index = -1;
  return (
    <Modal
      kind="search"
      title="Command palette"
      transient
      placement="anchor"
      style={anchor}
      onClose={onClose}
      className="launcher command-palette"
    >
      <div className="launcher-field" ref={field}>
        <Search aria-hidden="true" />
        <input
          data-autofocus
          role="combobox"
          aria-label="Search commands and nodes"
          aria-expanded="true"
          aria-controls="launcher-results"
          aria-activedescendant={rows.length ? `launcher-option-${current}` : undefined}
          aria-describedby="launcher-status"
          placeholder={
            scope === 'content'
              ? 'Search messages and notes…'
              : `Search, or type "${COMMAND_PREFIX}" for commands`
          }
          value={query}
          maxLength={500}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setShowAll(false);
          }}
          onKeyDown={(e) => {
            const next =
              e.key === 'ArrowDown' ||
              (e.key === 'Tab' && !e.shiftKey) ||
              (e.ctrlKey && ['j', 'n'].includes(e.key.toLowerCase()));
            const previous =
              e.key === 'ArrowUp' ||
              (e.key === 'Tab' && e.shiftKey) ||
              (e.ctrlKey && e.key.toLowerCase() === 'p');
            if (next || previous) {
              e.preventDefault();
              move(next ? 1 : -1);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(rows[current]);
            } else if (e.key === 'Backspace' && !query && scope === 'content') setScope('all');
          }}
        />
        {query && (
          <button
            type="button"
            className="launcher-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              setActive(0);
              field.current?.querySelector('input')?.focus();
            }}
          >
            <X aria-hidden="true" />
          </button>
        )}
      </div>
      <p id="launcher-status" className="launcher-status" role="status">
        {status}
      </p>
      <div className="launcher-results" id="launcher-results" role="listbox" ref={list}>
        {sections.map((section) => (
          <div key={section.title} role="group" aria-label={section.title}>
            <p className="launcher-section" aria-hidden="true">
              {section.title}
            </p>
            {section.rows.map((row) => {
              index += 1;
              const position = index;
              const selected = position === current;
              const text =
                row.kind === 'action'
                  ? describe(row.action)
                  : row.kind === 'result'
                    ? {
                        headline: row.result.snippet,
                        supporting: `${row.result.boardName} · ${row.result.source} · ${row.result.nodeTitle}`,
                      }
                    : {
                        headline: `Show all ${row.count} matches`,
                        supporting: 'Messages & notes',
                      };
              const label =
                row.kind === 'action' ? row.action.label : `${text.headline} — ${text.supporting}`;
              return (
                <button
                  key={row.id}
                  type="button"
                  id={`launcher-option-${position}`}
                  role="option"
                  aria-label={label}
                  aria-selected={selected}
                  tabIndex={-1}
                  className="launcher-item"
                  onClick={() => choose(row)}
                  onPointerMove={() => setActive(position)}
                >
                  <span className="launcher-icon" aria-hidden="true">
                    {leading(row)}
                  </span>
                  <span className="launcher-text">
                    <span className="launcher-headline">{text.headline}</span>
                    <span className="launcher-supporting">{text.supporting}</span>
                  </span>
                  {row.kind === 'action' && shortcuts[row.action.label] ? (
                    <kbd className="launcher-trailing">{shortcuts[row.action.label]}</kbd>
                  ) : selected ? (
                    <CornerDownLeft className="launcher-trailing" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
        {!rows.length && (
          <p className="launcher-empty">
            {commandsOnly ? 'No matching commands.' : 'No matching commands, cards or content.'}
          </p>
        )}
      </div>
    </Modal>
  );
}
