import { useContext, useEffect, useState } from 'react';
import type { Filter } from './api';
import { Dataset } from './estimate';
import { HISTOGRAM } from './Plots';

// What a filter can be about: what the histogram shows, and the passengers.
const ABOUT = [...HISTOGRAM, { name: 'passengers', label: 'Passengers', axis: 'Passengers' }];
// How the trip was paid is told by whether its payment records tips: `card` is 1 or 0.
const PAID = [
  { label: 'Any', filter: null },
  { label: 'Card', filter: { attribute: 'card', min: 1 } },
  { label: 'Cash', filter: { attribute: 'card', max: 0 } },
];

interface Props {
  filters: Filter[];
  onChange: (filters: Filter[]) => void;
}

/** Limits on the attributes of the trips: within any range of each attribute that has some. */
export function Filters({ filters, onChange }: Props) {
  const replace = (index: number, next: Filter) => onChange(filters.map((f, i) => (i === index ? next : f)));
  // The ranges of an attribute go together, in the order they were added.
  const { cardTips } = useContext(Dataset);
  const paid = filters.find((f) => f.attribute === 'card');
  const rows = filters.map((filter, index) => ({ filter, index })).filter((row) => row.filter !== paid)
    .sort((a, b) => filters.findIndex((f) => f.attribute === a.filter.attribute) - filters.findIndex((f) => f.attribute === b.filter.attribute));
  return (
    <section className="panel" aria-label="Filters">
      <h2>
        Filters
        <button type="button" className="quiet" disabled={!filters.length} onClick={() => onChange([])}>Remove all</button>
      </h2>
      {cardTips && (
        <div className="filter paid" role="group" aria-label="Payment">
          <span>Payment</span>
          <div className="seg">
            {PAID.map((choice) => (
              <button
                key={choice.label} type="button" aria-pressed={choice.filter ? paid?.min === choice.filter.min && paid?.max === choice.filter.max : !paid}
                title={choice.filter ? `Trips whose payment ${choice.filter.min ? 'records' : 'does not record'} tips` : undefined}
                onClick={() => onChange([...filters.filter((f) => f !== paid), ...(choice.filter ? [choice.filter] : [])])}
              >
                {choice.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {rows.length === 0 && <p className="empty">Drag across the histogram to filter by what it shows, or add a filter here.</p>}
      {rows.map(({ filter, index }, row) => {
        const label = ABOUT.find((a) => a.name === filter.attribute)?.axis ?? filter.attribute;
        const again = row > 0 && rows[row - 1].filter.attribute === filter.attribute;
        return (
          <div key={index} className="filter" role="group" aria-label={label}>
            <span>{again ? <small>or</small> : label}</span>
            <Bound label="Minimum" placeholder="min" value={filter.min} onChange={(min) => replace(index, { ...filter, min })} />
            –
            <Bound label="Maximum" placeholder="max" value={filter.max} onChange={(max) => replace(index, { ...filter, max })} />
            <button
              type="button" className="x" aria-label={`Remove the filter by ${label}`} title="Remove"
              onClick={() => onChange(filters.filter((_, i) => i !== index))}
            >
              ×
            </button>
          </div>
        );
      })}
      <select aria-label="Add a filter" value="" onChange={(e) => onChange([...filters, { attribute: e.target.value }])}>
        <option value="" disabled>Add a filter…</option>
        {ABOUT.map((a) => <option key={a.name} value={a.name}>{a.label}{filters.some((f) => f.attribute === a.name) ? ', another range' : ''}</option>)}
      </select>
    </section>
  );
}

/** Applies on Enter or when leaving the field; empty means no limit. */
function Bound({ label, placeholder, value, onChange }: {
  label: string; placeholder: string; value: number | undefined; onChange: (value: number | undefined) => void;
}) {
  const text = value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const apply = () => {
    const next = draft.trim() === '' || Number.isNaN(Number(draft)) ? undefined : Number(draft);
    setDraft(next === undefined ? '' : String(next));
    if (next !== value) onChange(next);
  };
  return (
    <input
      type="number" step="any" aria-label={label} placeholder={placeholder} value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={apply}
      onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
    />
  );
}
