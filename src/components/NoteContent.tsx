import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Bold, Code, Eye, FileCode2, Heading2, Italic, List, ListChecks, Type } from 'lucide-react';
import remarkGfm from 'remark-gfm';
import { useStore } from '../store';
const RichNote = lazy(() => import('./RichNote').then((module) => ({ default: module.RichNote })));

/** Only offsets supplied by parsed Markdown list items may target a task marker. */
export function taskMarker(source: string, offset: number) {
  const match = /^(?:[-+*]|\d+[.)])\s+\[([ xX])\]/.exec(source.slice(offset));
  return match ? offset + match[0].length - 2 : undefined;
}

export function NoteContent({
  id,
  note,
  expanded,
}: {
  id: string;
  note: string;
  expanded: boolean;
}) {
  const [editing, setEditing] = useState(true);
  const [rich, setRich] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const editStarted = useRef(false);
  const write = expanded && editing && !rich;
  const state = useStore();
  useLayoutEffect(() => {
    if (!editor.current) return;
    editor.current.style.height = '0px';
    editor.current.style.height = `${Math.max(80, editor.current.scrollHeight)}px`;
  }, [note, write]);
  const format = (before: string, after = '', placeholder = 'text') => {
    const input = editor.current;
    if (!input) return;
    const start = input.selectionStart,
      end = input.selectionEnd;
    const text = note.slice(start, end) || placeholder;
    state.updateNode(
      id,
      { note: note.slice(0, start) + before + text + after + note.slice(end) },
      true,
    );
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + before.length, start + before.length + text.length);
    });
  };
  const line = (prefix: string) => {
    const input = editor.current;
    if (!input) return;
    const start = note.lastIndexOf('\n', input.selectionStart - 1) + 1;
    const nextLine = note.indexOf('\n', input.selectionEnd);
    input.setSelectionRange(start, nextLine < 0 ? note.length : nextLine);
    format(prefix);
  };
  return (
    <>
      {expanded && (
        <div className="note-toolbar nodrag nowheel" role="group" aria-label="Note formatting">
          <div className="note-modes" role="group" aria-label="Note mode">
            <button
              aria-label="Edit"
              title="Edit Markdown"
              aria-pressed={editing && !rich}
              onClick={() => {
                setEditing(true);
                setRich(false);
              }}
            >
              <FileCode2 size={16} aria-hidden />
            </button>
            <button
              aria-label="Rich text"
              title="Rich text"
              aria-pressed={editing && rich}
              onClick={() => {
                setEditing(true);
                setRich(true);
              }}
            >
              <Type size={16} aria-hidden />
            </button>
            <button
              aria-label="Preview"
              title="Preview"
              aria-pressed={!editing}
              onClick={() => setEditing(false)}
            >
              <Eye size={16} aria-hidden />
            </button>
          </div>
          {write &&
            (
              [
                ['Bold', Bold, () => format('**', '**')],
                ['Italic', Italic, () => format('*', '*')],
                ['Heading', Heading2, () => line('## ')],
                ['Bulleted list', List, () => line('- ')],
                ['Add checklist item', ListChecks, () => line('- [ ] ')],
                ['Inline code', Code, () => format('`', '`')],
              ] as const
            ).map(([label, Icon, run]) => (
              <button
                key={label}
                aria-label={label}
                title={label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={run}
              >
                <Icon size={16} aria-hidden />
              </button>
            ))}
        </div>
      )}
      <div className="note-body sizing-region nowheel">
        <div className="sizing-content">
          {expanded && editing && rich ? (
            <Suspense fallback={<p>Loading rich text editor…</p>}>
              <RichNote id={id} note={note} />
            </Suspense>
          ) : write ? (
            <textarea
              ref={editor}
              className="note-editor nodrag nopan"
              aria-label="Note content"
              value={note}
              placeholder="Write Markdown… headings, **bold**, lists, and - [ ] tasks"
              onBlur={() => {
                editStarted.current = false;
              }}
              onChange={(e) => {
                if (!editStarted.current) {
                  state.checkpoint();
                  editStarted.current = true;
                }
                state.updateNode(id, { note: e.target.value });
              }}
            />
          ) : (
            <div className="note-preview markdown nodrag nopan">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                skipHtml
                components={{
                  input: () => null,
                  a: (props) => (
                    <a
                      className="nodrag nopan"
                      href={props.href}
                      title={props.title}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {props.children}
                    </a>
                  ),
                  li: ({ node, children, className }) => {
                    const offset = node?.position?.start.offset;
                    const marker = offset === undefined ? undefined : taskMarker(note, offset);
                    return (
                      <li className={className}>
                        {marker !== undefined && (
                          <input
                            type="checkbox"
                            aria-label={`Task: ${
                              note
                                .slice(marker + 2)
                                .split(/\r?\n/)[0]
                                .trim() || 'Untitled'
                            }`}
                            checked={note[marker].toLowerCase() === 'x'}
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              state.updateNode(
                                id,
                                {
                                  note:
                                    note.slice(0, marker) +
                                    (e.target.checked ? 'x' : ' ') +
                                    note.slice(marker + 1),
                                },
                                true,
                              )
                            }
                          />
                        )}
                        {children}
                      </li>
                    );
                  },
                }}
              >
                {note || 'Select to write a thought…'}
              </ReactMarkdown>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
