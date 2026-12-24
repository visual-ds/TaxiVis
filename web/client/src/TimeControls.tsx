import { useEffect, useState } from 'react';
import type { TimeRange } from './api';
import { rangeError, shiftRange, STEPS } from './time';

interface Props {
  range: TimeRange;
  onChange: (range: TimeRange) => void;
}

export function TimeControls({ range, onChange }: Props) {
  const [draft, setDraft] = useState(range);
  const [step, setStep] = useState(24 * 60);
  useEffect(() => setDraft(range), [range]);

  const error = rangeError(draft);
  const edited = draft.start !== range.start || draft.end !== range.end;
  const move = (direction: number) => onChange(shiftRange(edited && !error ? draft : range, direction * step));

  return (
    <form
      className="time"
      onSubmit={(event) => {
        event.preventDefault();
        if (!error) onChange({ ...draft });
      }}
    >
      <button type="button" aria-label="Step back" onClick={() => move(-1)}>◄</button>
      <label>
        Start
        <input type="datetime-local" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} />
      </label>
      <label>
        Step
        <select aria-label="Step size" value={step} onChange={(e) => setStep(Number(e.target.value))}>
          {STEPS.map(({ label, minutes }) => <option key={minutes} value={minutes}>{label}</option>)}
        </select>
      </label>
      <label>
        End
        <input type="datetime-local" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} />
      </label>
      <button type="button" aria-label="Step forward" onClick={() => move(1)}>►</button>
      <button type="submit" className={edited ? 'primary' : ''} disabled={!!error}>Query</button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
