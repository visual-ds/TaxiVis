import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dataset } from './estimate';
import { describeFound, describeView, fromFile, pathTo, toFile, toReport, type Step, type Trail } from './trail';

interface Props {
  trail: Trail;
  writing: number | null; // the step whose note is being written
  onWriting: (id: number | null) => void;
  onGo: (step: Step) => void; // back to a step
  onNote: (id: number, note: string) => void;
  onOpen: (steps: Step[]) => void; // steps from a file, to add
  onClear: () => void;
}

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const dated = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function download(name: string, text: string, type: string) {
  const file = document.createElement('a');
  file.href = URL.createObjectURL(new Blob([text], { type }));
  file.download = name;
  file.click();
  URL.revokeObjectURL(file.href);
}

/**
 * The analysis so far: each query it stopped at, with what it found and what the analyst wrote of it. A step
 * brings its page back; the steps can be taken away as a text to read or as a file that brings them back.
 */
export function History({ trail, writing, onWriting, onGo, onNote, onOpen, onClear }: Props) {
  const data = useContext(Dataset);
  const [noted, setNoted] = useState(false); // only the steps with a note
  const [said, setSaid] = useState<{ text: string; wrong: boolean } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);

  const withNote = trail.steps.filter((step) => step.note.trim());
  const listed = noted && withNote.length ? withNote : trail.steps;
  const path = pathTo(trail);
  // The step on screen is kept in sight.
  useEffect(() => {
    list.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [trail.current, listed.length]);
  useEffect(() => {
    if (!said || said.wrong) return;
    const timer = setTimeout(() => setSaid(null), 3000);
    return () => clearTimeout(timer);
  }, [said]);

  const today = new Date().toDateString();
  const stamp = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const open = async (file: File | undefined) => {
    if (!file) return;
    try {
      const steps = fromFile(await file.text(), data);
      onOpen(steps);
      setSaid({ text: `${steps.length} ${steps.length === 1 ? 'step' : 'steps'} of ${file.name} added to the history`, wrong: false });
    } catch (reason) {
      setSaid({ text: (reason as Error).message, wrong: true });
    }
  };
  return (
    <>
      <section className="panel history">
        <h2>
          History
          <span className="of" data-testid="steps">
            {trail.steps.length} {trail.steps.length === 1 ? 'step' : 'steps'} · {withNote.length} with a note
          </span>
        </h2>
        <div className="tools">
          <div className="seg" role="group" aria-label="Steps listed">
            <button type="button" aria-pressed={listed === trail.steps} onClick={() => setNoted(false)}>All</button>
            <button type="button" aria-pressed={listed !== trail.steps} disabled={!withNote.length} title="Only the steps you wrote a note of" onClick={() => setNoted(true)}>
              With notes
            </button>
          </div>
          <button
            type="button" disabled={!listed.length}
            title="Download the steps listed as a text to read: each with its note, its whole query, what it found and the address that opens it"
            onClick={() => download(`taxivis-history-${stamp()}.md`, toReport(listed, trail, data, `${location.origin}${location.pathname}`, Date.now()), 'text/markdown')}
          >
            Report
          </button>
          <button
            type="button" disabled={!trail.steps.length}
            title="Download the whole history as a file that Open brings back. Each step has its queries as the server takes them, to ask them again from a script"
            onClick={() => download(`taxivis-history-${stamp()}.json`, toFile(trail, data, data.days, Date.now()), 'application/json')}
          >
            Save
          </button>
          <button type="button" title="Add the steps of a saved history to this one" onClick={() => picker.current?.click()}>Open</button>
          <input
            ref={picker} type="file" accept=".json,application/json" hidden aria-label="A saved history"
            onChange={(event) => {
              open(event.target.files?.[0]);
              event.target.value = ''; // the same file can be opened again
            }}
          />
          <button
            type="button" className="clear" disabled={!trail.steps.length} title="Double-click to forget every step and its note"
            onClick={() => setSaid({ text: 'Double-click Clear to forget every step and its note', wrong: false })}
            onDoubleClick={() => {
              onClear();
              setNoted(false);
              setSaid(null);
            }}
          >
            Clear
          </button>
        </div>
        {said && <p className="said" role={said.wrong ? 'alert' : 'status'}>{said.text}</p>}
      </section>
      <div className="trail">
        {!trail.steps.length && (
          <p className="message">Each query you stop at becomes a step here, with what it found. A step brings it back, and keeps what you write of it.</p>
        )}
        <ol ref={list} aria-label="Steps">
          {listed.map((step) => {
            const current = step.id === trail.current;
            const made = new Date(step.at);
            const several = step.link.views.length > 1;
            const query = step.link.views.flatMap((view, i) => [...(several ? [`Map ${i + 1}`] : []), ...describeView(view)]).join('\n');
            const holds = step.found.map((found) => found?.holds).filter(Boolean);
            return (
              <li key={step.id} data-current={current} data-path={path.has(step.id)}>
                <button
                  type="button" className="step" aria-current={current ? 'step' : undefined}
                  title={`${current ? 'On screen' : 'Go back to this step'}\n${query}`} onClick={() => !current && onGo(step)}
                >
                  <b>{step.id}</b>
                  <span className="what">{step.change}</span>
                  {describeFound(step).map((line) => <span key={line} className="got">{line}</span>)}
                  {holds.map((line) => <span key={line} className="got">{line}</span>)}
                </button>
                <span className="when">
                  <time dateTime={made.toISOString()} title={made.toLocaleString('en-US')}>{(made.toDateString() === today ? clock : dated).format(made)}</time>
                  {step.from !== null && step.from !== step.id - 1 && <small title={`Reached from step ${step.from}, not from the one before it`}>from {step.from}</small>}
                  {!step.note && writing !== step.id && (
                    <button type="button" className="quiet" title="Write what this step shows" onClick={() => onWriting(step.id)}>Add a note</button>
                  )}
                </span>
                {(step.note || writing === step.id) && (
                  <Note
                    step={step.id} note={step.note} writing={writing === step.id} onNote={(note) => onNote(step.id, note)}
                    onDone={() => writing === step.id && onWriting(null)}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );
}

/** The note of a step: as tall as its text, and kept a moment after each key, so that the page is not drawn again at every one. */
function Note({ step, note, writing, onNote, onDone }: { step: number; note: string; writing: boolean; onNote: (note: string) => void; onDone: () => void }) {
  const [draft, setDraft] = useState(note);
  const field = useRef<HTMLTextAreaElement>(null);
  const keep = useRef(onNote);
  keep.current = onNote;
  const latest = useRef(draft);
  latest.current = draft;
  // Changed from outside, by another window or a file: not while it is being written here.
  useEffect(() => {
    if (document.activeElement !== field.current) setDraft(note);
  }, [note]);
  useEffect(() => {
    if (draft === note) return;
    const timer = setTimeout(() => keep.current(draft), 300);
    return () => clearTimeout(timer);
  }, [draft, note]);
  useEffect(() => () => keep.current(latest.current), []); // nothing typed is lost when the list changes
  useLayoutEffect(() => {
    const area = field.current!;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight + 2}px`;
  }, [draft]);
  useEffect(() => {
    if (writing) field.current?.focus();
  }, [writing]);
  return (
    <textarea
      ref={field} rows={1} aria-label={`Note of step ${step}`} placeholder="What does this show?" value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        onNote(draft);
        onDone();
      }}
    />
  );
}
