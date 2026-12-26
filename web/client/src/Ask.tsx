import { useEffect, useRef, useState } from 'react';
import type { Reading } from './reading';

const EXAMPLES = [
  'Trips from JFK to Midtown on rainy Fridays of 2012, from 5 to 8 PM',
  'Was October 29, 2012 unusual? Show me why',
  'Only trips paid by card, of 10 miles or more',
];

/** What became of the last question. */
export interface Answered {
  question: string;
  reading: Reading;
  problems: string[]; // what of the reading could not be drawn
  changed: boolean; // the query on screen is another now
}

interface Props {
  available: boolean; // the server has a language model to read questions with
  busy: boolean; // a question is being read
  answered: Answered | null;
  error: string | null;
  undoable: boolean; // the query on screen is still the one the answer drew
  onAsk: (question: string) => void;
  onBack: () => void; // to the query before the answer
}

/**
 * A question in words, read into a query. The answer is never a number or a sentence about the trips: it is the
 * query drawn on the page, with how the words were read, for the analyst to check and to change.
 */
export function Ask({ available, busy, answered, error, undoable, onAsk, onBack }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  const submit = () => {
    const question = draft.trim();
    if (question && !busy) onAsk(question);
  };
  const notes = answered ? [...answered.problems, ...(answered.reading.cannot ? [answered.reading.cannot] : [])] : [];
  return (
    <div className="ask" onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      <button
        type="button" aria-expanded={open} disabled={!available}
        title={available ? 'Ask in words: the question becomes a query you can see and change'
          : 'The server was started without a language model to read questions with: see “Asking in words” in web/README.md'}
        onClick={() => setOpen(!open)}
      >
        Ask
      </button>
      {open && (
        <div className="asking" role="dialog" aria-label="Ask in words">
          <form onSubmit={(event) => { event.preventDefault(); submit(); }}>
            <input
              ref={field} type="text" aria-label="Question" maxLength={600} value={draft} placeholder="What do you want to see?"
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" className="primary" disabled={busy || !draft.trim()}>{busy ? 'Reading…' : 'Ask'}</button>
            <button type="button" className="x" aria-label="Close" title="Close" onClick={() => setOpen(false)}>×</button>
          </form>
          <p className="hint">
            The words become a query, drawn on the page for you to check and change. Only the question and the names of the neighborhoods go to
            the language model, never the trips.
          </p>
          {error && <p className="message error" role="alert">{error}</p>}
          {!error && !answered && (
            <ul className="examples" aria-label="Examples">
              {EXAMPLES.map((example) => <li key={example}><button type="button" className="quiet" onClick={() => { setDraft(example); field.current?.focus(); }}>{example}</button></li>)}
            </ul>
          )}
          {!error && answered && (
            <div className="read" data-stale={busy}>
              <h3>Read as</h3>
              <p data-testid="understood">{answered.reading.understood}</p>
              {answered.reading.assumptions.length > 0 && (
                <ul aria-label="How the words were read">
                  {answered.reading.assumptions.map((each) => <li key={each.said}><q>{each.said}</q><span>{each.taken}</span></li>)}
                </ul>
              )}
              {notes.length > 0 && <p className="cannot" data-testid="cannot"><b>Not in the query</b>{notes.join('. ')}</p>}
              <p className="done">
                <span>{answered.changed ? 'The query on the page is this one: change it there as you would any other.' : 'The query on the page already says this.'}</span>
                {answered.changed && <button type="button" disabled={!undoable} title="The query as it was before this question" onClick={onBack}>Back</button>}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
