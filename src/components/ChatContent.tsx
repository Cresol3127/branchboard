import { memo, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, GitBranch, Pencil, Trash2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Message } from '../types';
import { IconButton } from './ui';

/** Copy text and say so briefly on the button itself. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const pre = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const child = (Array.isArray(children) ? children[0] : children) as
    { props?: { className?: string } } | undefined;
  const language = /language-([\w+#.-]+)/.exec(child?.props?.className ?? '')?.[1];
  return (
    <div className="code-block nodrag">
      <div className="code-head">
        <span>{language ?? 'Code'}</span>
        <button
          type="button"
          className="code-copy"
          aria-label={copied ? 'Code copied' : 'Copy code'}
          onClick={async () => {
            if (await copyText(pre.current?.textContent ?? '')) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }
          }}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre ref={pre}>{children}</pre>
    </div>
  );
}

/** Assistant markdown, tuned for a narrow card: compact headings, copyable code, scrolling tables. */
export const MessageMarkdown = memo(function MessageMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: (props) => <a {...props} className="nodrag nopan" target="_blank" rel="noreferrer" />,
        pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
        table: (props) => (
          <div className="table-scroll nodrag">
            <table {...props} />
          </div>
        ),
      }}
    >
      {text}
    </ReactMarkdown>
  );
});

type ToolsProps = {
  message: Message;
  busy: boolean;
  onBranch: (messageId: string) => void;
  onEdit: (messageId: string, mode: 'edit' | 'delete') => void;
};

function MessageTools({
  message,
  busy,
  onBranch,
  onEdit,
  branch = true,
}: ToolsProps & { branch?: boolean }) {
  return (
    <div
      className="message-tools nodrag nopan"
      role="group"
      aria-label={`Actions for ${message.role} message`}
    >
      {branch && (
        <IconButton
          label="Branch from this message"
          title="Inherit messages through this turn only; later turns are excluded"
          disabled={busy}
          onClick={() => onBranch(message.id)}
        >
          <GitBranch size={16} />
        </IconButton>
      )}
      <IconButton label="Edit message" disabled={busy} onClick={() => onEdit(message.id, 'edit')}>
        <Pencil size={16} />
      </IconButton>
      <IconButton
        label="Delete message"
        disabled={busy}
        onClick={() => onEdit(message.id, 'delete')}
      >
        <Trash2 size={16} />
      </IconButton>
    </div>
  );
}

/**
 * One card holds one question: the question is the card's header and stays in view while the
 * answer scrolls; the answer follows with no chat-app labels. Older cards with several turns
 * keep a labelled thread.
 */
export function ChatContent({
  messages,
  streaming,
  busy,
  matchedMessage,
  onBranch,
  onEdit,
}: {
  messages: Message[];
  streaming: boolean;
  busy: boolean;
  matchedMessage?: string;
  onBranch: (messageId: string) => void;
  onEdit: (messageId: string, mode: 'edit' | 'delete') => void;
}) {
  const users = messages.filter((m) => m.role === 'user');
  const single = users.length === 1 && messages[0]?.role === 'user';
  const answerText = (m: Message) =>
    m.content || (streaming ? 'Thinking…' : 'No response received.');
  const cls = (m: Message) =>
    `message ${m.role} ${streaming && !m.content ? 'pending' : ''} ${matchedMessage === m.id ? 'search-match' : ''}`;
  if (single) {
    const [question, ...rest] = messages;
    return (
      <>
        <header
          className={`${cls(question)} card-question`}
          data-message-id={question.id}
          tabIndex={-1}
        >
          <div className="markdown question-text nodrag nopan">
            <MessageMarkdown text={question.content} />
          </div>
          <MessageTools message={question} busy={busy} onBranch={onBranch} onEdit={onEdit} />
        </header>
        {rest.map((m) => (
          <article
            key={m.id}
            className={`${cls(m)} card-answer`}
            data-message-id={m.id}
            tabIndex={-1}
          >
            <MessageTools message={m} busy={busy} onBranch={onBranch} onEdit={onEdit} />
            <div className="markdown nodrag nopan">
              <MessageMarkdown text={answerText(m)} />
            </div>
          </article>
        ))}
        {streaming && rest.length === 0 && (
          <p className="card-answer pending-line" role="status">
            Thinking…
          </p>
        )}
      </>
    );
  }
  return (
    <>
      {messages.map((m) => (
        <div key={m.id} data-message-id={m.id} tabIndex={-1} className={cls(m)}>
          <div className="message-heading">
            <span className="message-label">
              {m.role === 'user' ? 'You' : m.role === 'system' ? 'System' : 'Assistant'}
            </span>
            <MessageTools message={m} busy={busy} onBranch={onBranch} onEdit={onEdit} />
          </div>
          <div className="markdown nodrag nopan">
            <MessageMarkdown text={answerText(m)} />
          </div>
        </div>
      ))}
    </>
  );
}
