import { useEffect, useRef, useState } from 'react';
import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react';
import {
  GitBranch,
  MoreHorizontal,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  Check,
  Copy,
  GitMerge,
  Link2,
  Move,
  MoveVertical,
  Ungroup,
  MessageCircle,
  StickyNote,
  Folder,
  Network,
  Trash2,
} from 'lucide-react';
import { currentBoard, useStore } from '../store';
import { ErrorNotice } from './ErrorNotice';
import { canConnect, cardPosition, treeNodeIds } from '../graph';
import { nodeLabel } from '../nodeLabel';
import type { BoardNode } from '../types';
import { IconButton, Menu } from './ui';
import { Presence } from './Motion';
import { motion } from '../motion';
import { ModelSelector } from './ModelSelector';
import { useWorkspacePanels } from '../workspacePanels';
import { NoteContent } from './NoteContent';
import { useCanvasTextSelection } from './useCanvasTextSelection';
import { ConnectModal } from './ConnectModal';
import { ChatContent, copyText } from './ChatContent';
import { useMergeBasket } from '../mergeBasket';

const statusLabel = {
  empty: 'Empty',
  asked: 'Waiting for an answer',
  generating: 'Generating',
  answered: 'Answered',
  error: 'Failed',
} as const;

function Anchors() {
  return (
    <div className="node-anchors" aria-hidden="true">
      <Handle
        type="target"
        position={Position.Left}
        className="node-target-anchor"
        isConnectable={false}
        style={{
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
        }}
      />
      <Handle
        type="source"
        position={Position.Right}
        className="node-source-anchor"
        isConnectable={false}
        style={{
          left: '50%',
          top: '50%',
          right: 'auto',
          transform: 'translate(-50%, -50%)',
        }}
      />
    </div>
  );
}

export function CanvasNode({ id, data, selected, type }: NodeProps<BoardNode>) {
  const selectText = useCanvasTextSelection();
  // Narrow subscriptions: a card re-renders for its own changes, never on every drag frame
  // of another card. Store actions are stable, so they are read without subscribing.
  const state = useStore.getState();
  useStore((s) => s.currentId);
  const streaming = useStore((s) => Boolean(s.streaming[id]));
  const historyBusy = useStore((s) => Object.values(s.streaming).some(Boolean));
  const marked = useMergeBasket((s) => s.marked.includes(id));
  // "depth:parents" as one string, so a card re-renders only when its own place changes.
  const place = useStore((s) => {
    const b = currentBoard(s);
    const p = cardPosition(id, b.nodes, b.edges);
    return `${p.depth}:${p.parents}`;
  });
  const [depth, parents] = place.split(':').map(Number);
  const toggleMarked = () => useMergeBasket.getState().toggle(useStore.getState().currentId, id);
  const matchedMessage = useStore((s) =>
    s.historyTarget?.boardId === s.currentId && s.historyTarget.nodeId === id
      ? s.historyTarget.messageId
      : undefined,
  );
  useStore((s) => {
    const b = currentBoard(s);
    const chosen = b.nodes.filter((node) => node.selected);
    const pair = chosen.length === 2 && chosen.every((node) => node.type !== 'group');
    return [
      chosen.map((node) => node.id).join(','),
      pair && canConnect(chosen[0].id, chosen[1].id, b.edges),
      pair && canConnect(chosen[1].id, chosen[0].id, b.edges),
    ].join('|');
  });
  const board = currentBoard(state);
  const currentNode = board.nodes.find((n) => n.id === id);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const editHistory = (messageId: string, mode: 'edit' | 'delete') =>
    useWorkspacePanels.setState({
      messageEditor: { boardId: board.id, nodeId: id, messageId, mode },
    });
  const selectedNodes = board.nodes.filter((node) => node.selected);
  const mergeable =
    !historyBusy &&
    selectedNodes.length === 2 &&
    selectedNodes.every((node) => node.type !== 'group');
  const canConnectFirstToSecond =
    !historyBusy &&
    selectedNodes.length === 2 &&
    selectedNodes.every((n) => n.type !== 'group') &&
    canConnect(selectedNodes[0].id, selectedNodes[1].id, board.edges);
  const canConnectSecondToFirst =
    !historyBusy &&
    selectedNodes.length === 2 &&
    selectedNodes.every((n) => n.type !== 'group') &&
    canConnect(selectedNodes[1].id, selectedNodes[0].id, board.edges);
  const [connectOpen, setConnectOpen] = useState(false);
  /** Keep a newly created card in view without changing the zoom. */
  const revealNew = (child: string) => {
    if (child)
      useStore.setState({
        historyTarget: { boardId: board.id, nodeId: child, focus: false, reveal: true },
      });
  };
  const mergeSelectedParents = () => {
    const id = state.mergeParents();
    revealNew(id);
    if (id)
      requestAnimationFrame(() =>
        document.querySelector<HTMLTextAreaElement>('.unified-composer textarea')?.focus(),
      );
  };
  const expanded = selected && !data.collapsed;
  const contentRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !data.autoSize || data.collapsed || type === 'group') return;
    let timer: ReturnType<typeof setTimeout>;
    const measure = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const region = root.querySelector<HTMLElement>('.sizing-region');
        const content = root.querySelector<HTMLElement>('.sizing-content');
        if (region && content) {
          const padding = getComputedStyle(region);
          state.sizeToContent(
            id,
            root.clientHeight -
              region.clientHeight +
              content.offsetHeight +
              parseFloat(padding.paddingTop) +
              parseFloat(padding.paddingBottom) +
              2,
          );
        }
      }, 120);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    const content = root.querySelector('.sizing-content');
    if (content) observer.observe(content);
    measure();
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [id, data.autoSize, data.collapsed, expanded, type, state.sizeToContent]);
  // Follow a streaming answer only while the reader is at the bottom; scrolling up to read
  // stops the follow. The question stays visible as the card's sticky header either way.
  const follow = useRef(true);
  useEffect(() => {
    const el = contentRef.current;
    if (streaming && el && follow.current) el.scrollTo({ top: el.scrollHeight });
  }, [data.messages, streaming]);
  // When an answer finishes and the reader never took over the scroll, show its beginning:
  // on the canvas a card should read from the top of the answer, not from its last line.
  const wasStreaming = useRef(streaming);
  useEffect(() => {
    const el = contentRef.current;
    if (streaming) follow.current = true;
    else if (wasStreaming.current && follow.current && el)
      el.scrollTo({
        top: 0,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    wasStreaming.current = streaming;
  }, [streaming]);
  const [copied, setCopied] = useState(false);
  const lastAnswer = [...data.messages].reverse().find((m) => m.role === 'assistant')?.content;
  const status = streaming
    ? 'generating'
    : data.error
      ? 'error'
      : !data.messages.length
        ? 'empty'
        : data.messages[data.messages.length - 1].role === 'user'
          ? 'asked'
          : 'answered';
  const update = (values: Partial<BoardNode['data']>, record = false) =>
    state.updateNode(id, values, record);
  const choose = () =>
    state.nodesChange(
      board.nodes.map((n) => ({ type: 'select', id: n.id, selected: n.id === id })),
    );
  const Icon = type === 'note' ? StickyNote : type === 'group' ? Folder : MessageCircle;
  return (
    <div
      ref={rootRef}
      aria-label={nodeLabel({ type, data })}
      // React Flow's nokey exempts card gestures from its Shift-rectangle capture handler.
      data-autosize={Boolean(data.autoSize)}
      className={`board-node nokey ${type}-node ${expanded ? 'expanded' : ''} ${streaming ? 'streaming' : ''} ${marked ? 'marked' : ''} color-${data.color}`}
      onPointerDownCapture={(e) => {
        // Mouse drags work on content; touch gestures inside scroll regions remain native scrolling.
        const region = (e.target as HTMLElement).closest('.messages, .note-body');
        region?.classList.toggle('nodrag', e.pointerType === 'touch');
        const control = (e.target as HTMLElement).closest(
          'button, input, select, textarea, a, [contenteditable="true"], .react-flow__handle',
        );
        if (control && !control.closest('.nodrag')) control.classList.add('nodrag', 'pan-lock');
        selectText(e);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!selected) choose();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <NodeResizer
        isVisible={!data.collapsed && (type === 'group' ? selected : true)}
        minWidth={260}
        minHeight={type === 'group' ? 200 : type === 'chat' ? 320 : 180}
        onResizeStart={() => {
          state.checkpoint();
          if (data.autoSize) state.updateNode(id, { autoSize: false });
        }}
        onResizeEnd={() => state.settleNodes([id])}
      />
      {(type === 'group' || data.collapsed) && (
        <div className="node-heading">
          <span className="node-type-dot">
            <Icon size={16} />
          </span>
          <span className="node-preview">{nodeLabel({ type, data })}</span>
          <div className="node-heading-actions nodrag">
            {type === 'chat' && data.error && (
              <span className="generation-error-dot" role="img" aria-label="Generation failed" />
            )}
            {type !== 'group' && (
              <IconButton
                label={data.collapsed ? 'Expand node' : 'Collapse node'}
                onClick={() => {
                  if (data.collapsed && !selected) choose();
                  update({ collapsed: !data.collapsed }, true);
                }}
              >
                {data.collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </IconButton>
            )}
            <IconButton
              label="Node actions"
              onClick={(e) => {
                if (!selected) choose();
                setMenu({ x: e.clientX, y: e.clientY });
              }}
            >
              <MoreHorizontal size={16} />
            </IconButton>
          </div>
        </div>
      )}
      {type !== 'group' && !data.collapsed && (
        <>
          {type === 'note' ? (
            <NoteContent id={id} note={data.note} expanded={expanded} />
          ) : (
            <>
              {type === 'chat' && (
                <div className="card-strip">
                  <span className="card-depth">
                    {parents > 1 ? `Merge of ${parents}` : depth === 0 ? 'Root' : `Depth ${depth}`}
                  </span>
                  <span className="card-status" data-status={status} role="status">
                    <span className="status-dot" aria-hidden="true" />
                    {statusLabel[status]}
                  </span>
                  <span className="node-bottom-spacer" />
                  <div className="card-structure nodrag" role="group" aria-label="Card structure">
                    <button
                      type="button"
                      className="card-merge"
                      disabled={streaming}
                      title="Start a new card that continues from this one"
                      onClick={() => revealNew(state.branch(id))}
                    >
                      <GitBranch size={15} aria-hidden="true" />
                      Branch
                    </button>
                    <button
                      type="button"
                      className="card-merge"
                      aria-pressed={marked}
                      title={
                        marked
                          ? 'Marked for merge. Press to unmark.'
                          : 'Mark this card to merge it with others into one new card'
                      }
                      onClick={toggleMarked}
                    >
                      <GitMerge size={15} aria-hidden="true" />
                      {marked ? 'Marked' : 'Merge'}
                    </button>
                  </div>
                </div>
              )}
              <div
                ref={contentRef}
                className="messages sizing-region nowheel"
                onScroll={(event) => {
                  const el = event.currentTarget;
                  el.dataset.scrolled = String(el.scrollTop > 4);
                  follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                }}
              >
                <div className="sizing-content">
                  {!data.messages.length && (
                    <div className="empty-conversation">
                      <span className="empty-icon">
                        <MessageCircle size={24} />
                      </span>
                      <h3>Start a conversation</h3>
                      <p>
                        {expanded
                          ? 'Write in the message bar below the canvas to begin.'
                          : 'Select this node to write a message.'}
                      </p>
                    </div>
                  )}
                  <ChatContent
                    messages={data.messages}
                    streaming={streaming}
                    busy={historyBusy}
                    matchedMessage={matchedMessage}
                    onEdit={editHistory}
                    onBranch={(messageId) => {
                      const child = state.branchFromMessage(id, messageId);
                      if (child)
                        useStore.setState({
                          historyTarget: {
                            boardId: board.id,
                            nodeId: child,
                            focus: false,
                            reveal: true,
                          },
                        });
                    }}
                  />
                  {data.error && (
                    <ErrorNotice
                      error={data.error}
                      onRetry={streaming ? undefined : () => void state.generate(id)}
                    />
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
      {type !== 'group' && !data.collapsed && (
        <div className="node-bottom-actions">
          {type === 'chat' && <ModelSelector id={id} data={data} streaming={streaming} />}
          <span className="node-bottom-spacer" />
          {type === 'note' && (
            <button
              type="button"
              className="card-merge nodrag"
              aria-pressed={marked}
              title={
                marked
                  ? 'Marked for merge. Press to unmark.'
                  : 'Mark this card to merge it with others into one new card'
              }
              onClick={toggleMarked}
            >
              <GitMerge size={15} aria-hidden="true" />
              {marked ? 'Marked' : 'Merge'}
            </button>
          )}
          {type === 'chat' && data.messages.length > 0 && (
            <div className="card-actions" role="group" aria-label="Answer actions">
              {lastAnswer && (
                <IconButton
                  label={copied ? 'Answer copied' : 'Copy answer'}
                  onClick={async () => {
                    if (await copyText(lastAnswer)) {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }
                  }}
                >
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                </IconButton>
              )}
              {!streaming && (
                <IconButton
                  label={data.error ? 'Retry' : 'Regenerate'}
                  disabled={historyBusy}
                  onClick={() => void state.generate(id)}
                >
                  <RotateCcw size={16} />
                </IconButton>
              )}
            </div>
          )}
          <IconButton label="Collapse node" onClick={() => update({ collapsed: true }, true)}>
            <ChevronsDownUp size={16} />
          </IconButton>
          <IconButton
            label="Node actions"
            onClick={(e) => {
              if (!selected) choose();
              setMenu({ x: e.clientX, y: e.clientY });
            }}
          >
            <MoreHorizontal size={16} />
          </IconButton>
          <span
            className="card-grip"
            role="img"
            aria-label="Drag to move this card"
            title="Drag to move this card"
          >
            <Move size={16} aria-hidden="true" />
          </span>
        </div>
      )}
      {type !== 'group' && <Anchors />}
      <Presence duration={motion.spatial.fast.duration}>
        {menu && (
          <Menu x={menu.x} y={menu.y} label="Node actions" onClose={() => setMenu(null)}>
            {type !== 'group' && (
              <button role="menuitem" onClick={() => revealNew(state.branch(id))}>
                <GitBranch size={18} /> Branch conversation
              </button>
            )}
            {type !== 'group' && (
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  setConnectOpen(true);
                }}
              >
                <Link2 size={18} /> Connect to another card…
              </button>
            )}
            {canConnectFirstToSecond && (
              <button
                role="menuitem"
                onClick={() => {
                  state.connect(selectedNodes[0].id, selectedNodes[1].id);
                  setMenu(null);
                }}
              >
                <Link2 size={18} /> Connect: “{nodeLabel(selectedNodes[0])}” → “
                {nodeLabel(selectedNodes[1])}”
              </button>
            )}
            {canConnectSecondToFirst && (
              <button
                role="menuitem"
                onClick={() => {
                  state.connect(selectedNodes[1].id, selectedNodes[0].id);
                  setMenu(null);
                }}
              >
                <Link2 size={18} /> Connect: “{nodeLabel(selectedNodes[1])}” → “
                {nodeLabel(selectedNodes[0])}”
              </button>
            )}
            {type !== 'group' && (
              <button
                role="menuitem"
                onClick={() => {
                  toggleMarked();
                  setMenu(null);
                }}
              >
                <GitMerge size={18} /> {marked ? 'Unmark for merge' : 'Mark for merge'}
              </button>
            )}
            <button
              role="menuitem"
              onClick={() => {
                const board = currentBoard(useStore.getState());
                const ids = treeNodeIds(board.nodes, board.edges, id);
                useStore.getState().nodesChange(
                  board.nodes.map((n) => ({
                    type: 'select' as const,
                    id: n.id,
                    selected: ids.has(n.id),
                  })),
                );
                setMenu(null);
              }}
            >
              <Network size={18} /> Select whole tree
            </button>
            {mergeable && (
              <button role="menuitem" onClick={mergeSelectedParents}>
                <GitMerge size={18} /> Merge selected parents
              </button>
            )}
            <button role="menuitem" onClick={state.duplicate}>
              <Copy size={18} /> Duplicate selection
            </button>
            {type !== 'group' && (
              <button
                role="menuitemcheckbox"
                aria-checked={Boolean(data.autoSize)}
                onClick={() => update({ autoSize: !data.autoSize }, true)}
              >
                <MoveVertical size={18} /> Automatic content sizing
              </button>
            )}
            {type === 'group' && (
              <button role="menuitem" onClick={() => state.ungroup(id)}>
                <Ungroup size={18} /> Ungroup
              </button>
            )}
            {type === 'note' && (
              <div className="color-options" role="group" aria-label="Note color">
                {['purple', 'amber', 'sage', 'blue', 'rose'].map((color) => (
                  <button
                    key={color}
                    aria-label={`Color ${color}`}
                    title={`Color ${color}`}
                    aria-pressed={data.color === color}
                    className={`swatch color-${color}`}
                    onClick={() => update({ color }, true)}
                  />
                ))}
              </div>
            )}
            <button
              role="menuitem"
              className="danger"
              onClick={() => {
                const selected = board.nodes.filter((n) => n.selected);
                if (selected.length < 5 && !selected.some((n) => n.type === 'group'))
                  state.removeSelected();
                else {
                  const selection = {
                    nodes: selected.map((n) => n.id),
                    edges: board.edges.filter((e) => e.selected).map((e) => e.id),
                  };
                  useWorkspacePanels.setState({
                    confirmation: {
                      title: 'Delete selection',
                      description:
                        'Delete these nodes and their connected content? You can undo this change.',
                      run: () => {
                        if (useStore.getState().currentId === board.id)
                          useStore.getState().removeSelected(selection);
                      },
                    },
                  });
                }
              }}
            >
              <Trash2 size={18} /> Delete selection
            </button>
          </Menu>
        )}
      </Presence>
      <Presence duration={motion.effects.default.duration}>
        {connectOpen && currentNode && (
          <ConnectModal sourceNode={currentNode} onClose={() => setConnectOpen(false)} />
        )}
      </Presence>
    </div>
  );
}
