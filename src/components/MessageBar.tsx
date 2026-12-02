import { ErrorNotice } from './ErrorNotice';
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { XYPosition } from '@xyflow/react';
import { ArrowUp, GitBranch, GitMerge, MessageCircle, Square } from 'lucide-react';
import {
  awaitsReply,
  composerTarget,
  destinationId,
  draftKey,
  isUsedConversation,
} from '../composer';
import { contextCardCount, contextFor, estimateTokens } from '../graph';
import { useContentBoard, useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { nodeLabel } from '../nodeLabel';
import { ModelSelector } from './ModelSelector';
import { IconButton } from './ui';

export function MessageBar({
  positionForConversation,
  onCreate,
}: {
  positionForConversation: () => XYPosition;
  onCreate: (id: string) => void;
}) {
  const board = useContentBoard();
  const state = {
    ...useStore.getState(),
    ...useStore(
      useShallow((s) => ({
        streaming: s.streaming,
        composerDrafts: s.composerDrafts,
        composerModels: s.composerModels,
        branchModels: s.branchModels,
        modelPreferences: s.modelPreferences,
        providers: s.providers,
      })),
    ),
  };
  const target = composerTarget(board, state.streaming);
  const node = target.kind === 'chat' ? target.node : null;
  const ambiguous = target.kind === 'choose';
  // Two cards with content: one message creates their merged child and asks there.
  const merging = target.kind === 'merge';
  const destination = destinationId(target);
  const draft = ambiguous ? '' : state.composerDrafts[draftKey(board.id, destination)] || '';
  const streaming = Boolean(node && state.streaming[node.id]);
  const activeCount = board.nodes.filter((n) => state.streaming[n.id]).length;
  // A used card never takes a second question: the message becomes a branch from it.
  const branching = Boolean(node && isUsedConversation(node));
  const unanswered = Boolean(node && branching && !streaming && awaitsReply(node));
  const mergeModel =
    merging &&
    [...target.nodes]
      .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)
      .find((n) => n.type === 'chat' && n.data.provider && n.data.model)?.data;
  const selection =
    ((branching || merging) && state.branchModels[draftKey(board.id, destination)]) ||
    mergeModel ||
    node?.data ||
    state.composerModels[board.id] ||
    state.modelPreferences.recent[0];
  const provider = state.providers.find((p) => p.id === (selection?.provider || 'openai'));
  const limit = branching ? undefined : node?.data.contextTokenLimit;
  // `board` keeps its identity while cards only move, so this skips drag frames.
  const tokens = useMemo(() => {
    const messages = node && limit ? contextFor(node.id, board.nodes, board.edges) : [];
    if (draft.trim()) messages.push({ id: 'draft', role: 'user', content: draft.trim() });
    return estimateTokens(messages);
  }, [board, node, limit, draft]);
  const overBudget = Boolean(limit && tokens > limit);
  // What the next question will see: cards with content that feed the destination.
  const seen = useMemo(
    () =>
      contextCardCount(
        merging ? target.nodes.map((n) => n.id) : node ? [node.id] : [],
        board.nodes,
        board.edges,
      ),
    [board, node, merging, target],
  );
  const input = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const resize = () => {
      el.style.height = '0px';
      el.style.height = `${Math.min(160, Math.max(32, el.scrollHeight))}px`;
    };
    let width = el.clientWidth;
    resize();
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      resize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [draft, board.id, node?.id]);
  useLayoutEffect(() => {
    const el = bar.current;
    const parent = el?.closest<HTMLElement>('.canvas-area');
    if (!el || !parent) return;
    const measure = () => parent.style.setProperty('--composer-height', `${el.offsetHeight}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  const send = () => {
    const id = state.sendComposerMessage(board.id, destination, draft, positionForConversation());
    if (id && id !== node?.id) onCreate(id);
  };
  return (
    <section ref={bar} className="message-bar" aria-label="Message bar">
      <div className="message-bar-inner">
        <div className="composer-routing" data-branching={branching}>
          {merging ? (
            <span key="merging" className="composer-branching">
              <GitMerge size={15} aria-hidden="true" />
              Merging 2 cards
            </span>
          ) : branching ? (
            <span key="branching" className="composer-branching">
              <GitBranch size={15} aria-hidden="true" />
              Branching from
            </span>
          ) : (
            <MessageCircle key="message" size={15} aria-hidden="true" />
          )}
          <label className="sr-only" htmlFor="message-destination">
            Send to
          </label>
          <select
            id="message-destination"
            aria-label="Message destination"
            value={ambiguous ? 'choose' : merging ? 'merge' : node?.id || ''}
            onChange={(e) =>
              state.nodesChange(
                board.nodes.map((n) => ({
                  type: 'select',
                  id: n.id,
                  selected: n.id === e.target.value,
                })),
              )
            }
          >
            {ambiguous && (
              <option value="choose" disabled>
                Choose a conversation…
              </option>
            )}
            {merging && (
              <option value="merge" disabled>
                {target.nodes.map((n) => nodeLabel(n)).join(' + ')}
              </option>
            )}
            <option value="">New conversation</option>
            {board.nodes
              .filter((n) => n.type === 'chat')
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {nodeLabel(n)}
                  {state.streaming[n.id] ? ' (generating)' : ''}
                </option>
              ))}
          </select>
          {!ambiguous && (
            <ModelSelector
              key={`${board.id}:${destination || 'new'}`}
              id={`composer-${board.id}-${(destination || 'new').replace(/[^\w-]/g, '-')}`}
              data={selection || {}}
              streaming={streaming}
              className="composer-model"
              label="Message model"
              onSelect={(provider, model) =>
                state.setComposerModel(board.id, destination, provider, model)
              }
            />
          )}
          {!ambiguous && (
            <span
              className="composer-context"
              title="Cards whose messages and notes are sent with your question, including cards that feed it from elsewhere on the canvas"
            >
              {seen === 0 ? 'No earlier context' : `Sees ${seen} ${seen === 1 ? 'card' : 'cards'}`}
            </span>
          )}
          {activeCount > 0 && <span className="composer-active">{activeCount} generating</span>}
        </div>
        <form
          className="composer unified-composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={input}
            aria-label="Message"
            aria-describedby="composer-status"
            placeholder={
              ambiguous
                ? 'Choose a destination above to write a message.'
                : merging
                  ? 'Ask across both cards…'
                  : branching
                    ? 'Take this branch somewhere new…'
                    : 'Ask anything or explore an idea...'
            }
            value={draft}
            maxLength={100_000}
            disabled={ambiguous}
            onChange={(e) => state.setComposerDraft(board.id, destination, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          {streaming ? (
            <IconButton
              key="stop"
              label="Stop generating"
              onClick={(e) => {
                // Aborting can replace this control with a submit button during this click.
                // Never let the same click send the draft intended for the next turn.
                e.preventDefault();
                state.stop(node!.id);
              }}
            >
              <Square size={16} />
            </IconButton>
          ) : (
            <IconButton
              key="send"
              label="Send message"
              title="Send message (Enter). Shift+Enter adds a line."
              type="submit"
              disabled={ambiguous || !draft.trim() || overBudget || unanswered}
            >
              <ArrowUp size={18} />
            </IconButton>
          )}
        </form>
        <span
          id="composer-status"
          className={
            ambiguous || overBudget || streaming || unanswered || !provider?.configured
              ? 'composer-status-visible'
              : 'sr-only'
          }
          aria-live="polite"
        >
          {ambiguous
            ? 'Pick one card to reply to.'
            : overBudget
              ? 'An old input limit blocks this message. Your draft is kept.'
              : streaming
                ? 'Generating… Draft your next message or stop.'
                : unanswered
                  ? 'This card’s question has no answer yet. Regenerate it on the card first.'
                  : !provider?.configured
                    ? 'Provider setup required. Your draft will be kept.'
                    : merging
                      ? 'Creates one card that inherits both, then asks there'
                      : !node
                        ? 'Starts a new chat with no earlier context'
                        : branching
                          ? 'Sends to a new card that inherits this conversation'
                          : 'Enter to send, Shift+Enter for a new line'}
        </span>
        {node && overBudget && (
          <button
            className="text-button"
            onClick={() =>
              state.updateNode(node.id, { contextTokenLimit: undefined, error: undefined }, true)
            }
          >
            Remove old input limit
          </button>
        )}
        {node?.data.error && (
          <ErrorNotice
            className="composer-error"
            error={node.data.error}
            onRetry={streaming ? undefined : () => void state.generate(node.id)}
          />
        )}
      </div>
    </section>
  );
}
