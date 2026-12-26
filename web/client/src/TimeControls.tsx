import { useContext, useEffect, useState, type CSSProperties } from 'react';
import type { TimeRange } from './api';
import { Dataset } from './estimate';
import { describeLength, endAfter, KINDS, LENGTHS, rangeError, recurrenceOf, recurrentRanges, shiftRange, STEPS, type Recurrence } from './time';

/** What to compare: a range and how far to move it each time, or separate periods. */
export type Exploration = { range: TimeRange; step: number } | { periods: TimeRange[] };

interface Props {
  ranges: TimeRange[]; // more than one for a recurrent selection
  years: number[]; // with data
  initialDay: string;
  recurrence: Recurrence | null; // of the ranges, when they come from one
  onChange: (ranges: TimeRange[], recurrence?: Recurrence) => void;
  onStep?: (minutes: number) => void; // after stepping, for whatever follows this view
  onExplore: (exploration: Exploration) => void;
}

const MOST_PERIODS = 5000; // the server's limit
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function TimeControls(props: Props) {
  const [recurrent, setRecurrent] = useState(props.recurrence !== null);
  const [recurrence, setRecurrence] = useState(() => props.recurrence ?? recurrenceOf(props.initialDay));
  // The last single range, to come back to it.
  const [single, setSingle] = useState(props.ranges[0]);
  useEffect(() => {
    if (props.ranges.length > 1) return;
    setSingle(props.ranges[0]);
  }, [props.ranges]);

  return (
    <section className="panel" aria-label="Time">
      <h2>
        Time
        <div className="seg" role="tablist" aria-label="Time selection">
          <button type="button" role="tab" aria-selected={!recurrent} title="One range of time" onClick={() => setRecurrent(false)}>Regular</button>
          <button type="button" role="tab" aria-selected={recurrent} title="Times that repeat, like every Monday morning" onClick={() => setRecurrent(true)}>Recurrent</button>
        </div>
      </h2>
      {recurrent
        ? <Recurrent {...props} value={recurrence} onValue={setRecurrence} />
        : <Regular {...props} range={single} />}
    </section>
  );
}

const BY_ZONE = 'Comparing times side by side draws a heat map of each, and these trips are known by zone, not by point';

function Regular({ range, onChange, onStep, onExplore }: Props & { range: TimeRange }) {
  const { zones } = useContext(Dataset);
  const [draft, setDraft] = useState(range);
  const [step, setStep] = useState(24 * 60);
  useEffect(() => setDraft(range), [range]);

  const error = rangeError(draft);
  const edited = draft.start !== range.start || draft.end !== range.end;
  const current = edited && !error ? draft : range;
  const move = (direction: number) => {
    onChange([shiftRange(current, direction * step)]);
    onStep?.(direction * step);
  };

  return (
    <form
      className="time"
      onSubmit={(event) => {
        event.preventDefault();
        if (!error) onChange([{ ...draft }]);
      }}
    >
      <div className="rows">
      <label className="row">
        Start
        <input type="datetime-local" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} />
      </label>
      <label className="row">
        End
        <input type="datetime-local" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} />
      </label>
      <div className="row" title="The range from its start, as long as chosen">
        Length
        <div role="group" aria-label="Length" className="cells" style={{ '--columns': LENGTHS.length } as CSSProperties}>
          {LENGTHS.map(({ label, minutes }) => {
            const end = Number.isNaN(Date.parse(`${draft.start}Z`)) ? null : endAfter(draft.start, minutes);
            return (
              <button key={label} type="button" disabled={!end} aria-pressed={end !== null && end.slice(0, 16) === draft.end.slice(0, 16)} onClick={() => end && onChange([{ start: draft.start, end }])}>
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="row">
        Step
        <div className="stepper">
          <button type="button" aria-label="Step back" title="Move the range back one step" onClick={() => move(-1)}>◄</button>
          <select aria-label="Step size" value={step} onChange={(e) => setStep(Number(e.target.value))}>
            {STEPS.map(({ label, minutes }) => <option key={minutes} value={minutes}>{label}</option>)}
          </select>
          <button type="button" aria-label="Step forward" title="Move the range forward one step" onClick={() => move(1)}>►</button>
        </div>
      </div>
      </div>
      <div className="go">
        <p className="summary">{error ? <span role="alert">{error}</span> : edited ? 'Not queried yet' : describeLength(range)}</p>
        <button type="submit" className="primary" disabled={!!error}>Query</button>
        <button type="button" disabled={!!error || !!zones} title={zones ? BY_ZONE : 'Compare this range with the next ones, a step apart'} onClick={() => onExplore({ range: current, step })}>Explore</button>
      </div>
    </form>
  );
}

function Recurrent({ years, onChange, onExplore, value, onValue }: Props & { value: Recurrence; onValue: (value: Recurrence) => void }) {
  const { days, weather, zones } = useContext(Dataset);
  const periods = recurrentRanges(value, days);
  const kinds = value.kinds ?? [];
  const problem = !value.years.length ? 'Choose a year' : !value.months.length ? 'Choose a month' : !periods.length ? 'No such days'
    : periods.length > MOST_PERIODS ? 'Too many periods' : null;
  // Rows of 6 and 12 cells line up: a month is two hours wide.
  const cells = (name: 'years' | 'months' | 'weekdays' | 'hours', label: string, columns: number, options: { value: number; label: string }[]) => (
    <div className="row">
      {label}
      <div role="group" aria-label={label} className="cells" style={{ '--columns': columns } as CSSProperties}>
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
    </div>
  );
  return (
    <form
      className="time recurrent"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem) onChange(periods, value);
      }}
    >
      <div className="rows">
        {cells('years', 'Years', 6, years.map((y) => ({ value: y, label: String(y) })))}
        {cells('months', 'Months', 6, MONTHS.map((label, i) => ({ value: i + 1, label })))}
        {cells('weekdays', 'Days', 7, WEEKDAYS.map((label, i) => ({ value: i, label })))}
        {cells('hours', 'Hours', 12, Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: String(hour) })))}
        <div className="row">
          Only
          <div role="group" aria-label="Kinds of day" className="cells" style={{ '--columns': 4 } as CSSProperties}>
            {KINDS.map(({ kind, label, title }) => {
              const on = kinds.includes(kind);
              const unknown = kind !== 'holiday' && !weather;
              return (
                <button
                  key={kind} type="button" aria-pressed={on} disabled={unknown}
                  title={unknown ? 'The server was started without the weather of the days' : title}
                  onClick={() => onValue({ ...value, kinds: on ? kinds.filter((each) => each !== kind) : [...kinds, kind] })}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="go">
        <p className="summary">
          {problem ? <span role="alert">{problem}</span>
            : `${periods.length} ${periods.length === 1 ? 'period' : 'periods'}${value.weekdays.length || kinds.length ? '' : ' · every day'}${value.hours.length ? '' : ' · all day'}`}
        </p>
        <button type="submit" className="primary" disabled={!!problem}>Query</button>
        <button type="button" disabled={!!problem || !!zones} title={zones ? BY_ZONE : 'Compare the periods with each other'} onClick={() => onExplore({ periods })}>Explore</button>
      </div>
    </form>
  );
}
