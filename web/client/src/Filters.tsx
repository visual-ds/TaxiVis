import { useEffect, useState } from 'react';
import type { Filter } from './api';
import { HISTOGRAM } from './Plots';

interface Props {
  filters: Filter[];
  onChange: (filters: Filter[]) => void;
}

/** Limits on the attributes of the trips; all of them have to hold. */
export function Filters({ filters, onChange }: Props) {
  const free = HISTOGRAM.filter((a) => !filters.some((f) => f.attribute === a.name));
  const replace = (next: Filter) => onChange(filters.map((f) => (f.attribute === next.attribute ? next : f)));
  return (
    <section className="panel" aria-label="Filters">
      <h2>
        Filters
        <button type="button" className="quiet" disabled={!filters.length} onClick={() => onChange([])}>Remove all</button>
      </h2>
      {filters.length === 0 && <p className="empty">No filters. Drag across the histogram, or add one here.</p>}
      {filters.map((filter) => {
        const label = HISTOGRAM.find((a) => a.name === filter.attribute)!.axis;
        return (
          <div key={filter.attribute} className="filter" role="group" aria-label={label}>
            <span>{label}</span>
            <Bound label="Minimum" placeholder="min" value={filter.min} onChange={(min) => replace({ ...filter, min })} />
            –
            <Bound label="Maximum" placeholder="max" value={filter.max} onChange={(max) => replace({ ...filter, max })} />
            <button
              type="button" className="x" aria-label={`Remove the filter by ${label}`} title="Remove"
              onClick={() => onChange(filters.filter((f) => f !== filter))}
            >
              ×
            </button>
          </div>
        );
      })}
      {free.length > 0 && (
        <select aria-label="Add a filter" value="" onChange={(e) => onChange([...filters, { attribute: e.target.value }])}>
          <option value="" disabled>Add a filter…</option>
          {free.map((a) => <option key={a.name} value={a.name}>{a.label}</option>)}
        </select>
      )}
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
