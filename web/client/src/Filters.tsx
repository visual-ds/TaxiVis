import { useEffect, useState } from 'react';
import type { Filter } from './api';
import { HISTOGRAM } from './Plots';

interface Props {
  filters: Filter[];
  onChange: (filters: Filter[]) => void;
}

/** Limits on the attributes of the trips: within any range of each attribute that has some. */
export function Filters({ filters, onChange }: Props) {
  const replace = (index: number, next: Filter) => onChange(filters.map((f, i) => (i === index ? next : f)));
  // The ranges of an attribute go together, in the order they were added.
  const rows = filters.map((filter, index) => ({ filter, index }))
    .sort((a, b) => filters.findIndex((f) => f.attribute === a.filter.attribute) - filters.findIndex((f) => f.attribute === b.filter.attribute));
  return (
    <section className="panel" aria-label="Filters">
      <h2>
        Filters
        <button type="button" className="quiet" disabled={!filters.length} onClick={() => onChange([])}>Remove all</button>
      </h2>
      {filters.length === 0 && <p className="empty">No filters. Drag across the histogram, or add one here.</p>}
      {rows.map(({ filter, index }, row) => {
        const label = HISTOGRAM.find((a) => a.name === filter.attribute)!.axis;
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
        {HISTOGRAM.map((a) => <option key={a.name} value={a.name}>{a.label}{filters.some((f) => f.attribute === a.name) ? ', another range' : ''}</option>)}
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
