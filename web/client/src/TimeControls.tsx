import { useEffect, useState } from 'react';
import type { TimeRange } from './api';
import { rangeError, recurrenceOf, recurrentRanges, shiftRange, STEPS, type Recurrence } from './time';

/** What to compare: a range and how far to move it each time, or separate periods. */
export type Exploration = { range: TimeRange; step: number } | { periods: TimeRange[] };

interface Props {
  ranges: TimeRange[]; // more than one for a recurrent selection
  years: number[]; // with data
  initialDay: string;
  onChange: (ranges: TimeRange[]) => void;
  onExplore: (exploration: Exploration) => void;
}

const MOST_PERIODS = 5000; // the server's limit
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function TimeControls(props: Props) {
  const [recurrent, setRecurrent] = useState(false);
  const [recurrence, setRecurrence] = useState(() => recurrenceOf(props.initialDay));
  // The last single range, to come back to it.
  const [single, setSingle] = useState(props.ranges[0]);
  useEffect(() => {
    if (props.ranges.length > 1) return;
    setSingle(props.ranges[0]);
  }, [props.ranges]);

  return (
    <div className="when">
      <div className="tabs" role="tablist" aria-label="Time selection">
        <button type="button" role="tab" aria-selected={!recurrent} onClick={() => setRecurrent(false)}>Regular</button>
        <button type="button" role="tab" aria-selected={recurrent} onClick={() => setRecurrent(true)}>Recurrent</button>
      </div>
      {recurrent
        ? <Recurrent {...props} value={recurrence} onValue={setRecurrence} />
        : <Regular {...props} range={single} />}
    </div>
  );
}

function Regular({ range, onChange, onExplore }: Props & { range: TimeRange }) {
  const [draft, setDraft] = useState(range);
  const [step, setStep] = useState(24 * 60);
  useEffect(() => setDraft(range), [range]);

  const error = rangeError(draft);
  const edited = draft.start !== range.start || draft.end !== range.end;
  const current = edited && !error ? draft : range;
  const move = (direction: number) => onChange([shiftRange(current, direction * step)]);

  return (
    <form
      className="time"
      onSubmit={(event) => {
        event.preventDefault();
        if (!error) onChange([{ ...draft }]);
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
      <button type="button" disabled={!!error} title="Compare this range with the next ones" onClick={() => onExplore({ range: current, step })}>Explore</button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}

function Recurrent({ years, onChange, onExplore, value, onValue }: Props & { value: Recurrence; onValue: (value: Recurrence) => void }) {
  const periods = recurrentRanges(value);
  const problem = !value.years.length ? 'Choose a year' : !value.months.length ? 'Choose a month' : !periods.length ? 'No such days'
    : periods.length > MOST_PERIODS ? 'Too many periods' : null;
  const chips = (name: keyof Recurrence, label: string, options: { value: number; label: string }[]) => (
    <div role="group" aria-label={label} className="chips">
      {options.map((option) => {
        const on = value[name].includes(option.value);
        return (
          <button
            key={option.value} type="button" aria-pressed={on}
            onClick={() => onValue({ ...value, [name]: on ? value[name].filter((v) => v !== option.value) : [...value[name], option.value] })}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
  return (
    <form
      className="recurrent"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem) onChange(periods);
      }}
    >
      <div>
        {chips('years', 'Years', years.map((y) => ({ value: y, label: String(y) })))}
        {chips('months', 'Months', MONTHS.map((label, i) => ({ value: i + 1, label })))}
        {chips('weekdays', 'Weekdays', WEEKDAYS.map((label, i) => ({ value: i, label })))}
        {chips('hours', 'Hours', Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: String(hour) })))}
      </div>
      <button type="submit" className="primary" disabled={!!problem}>Query</button>
      <button type="button" disabled={!!problem} title="Compare the periods with each other" onClick={() => onExplore({ periods })}>Explore</button>
      {problem ? <span role="alert">{problem}</span> : (
        <span className="count">{periods.length} {periods.length === 1 ? 'period' : 'periods'}</span>
      )}
    </form>
  );
}
