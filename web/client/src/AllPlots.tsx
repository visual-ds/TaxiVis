import { useEffect, useRef, useState } from 'react';
import { fetchPlot, type Filter, type PlotData, type PlotRequest, type TimeRange } from './api';
import { HISTOGRAM, Plot, SERIES } from './Plots';
import { groupedConstraints, type Graph } from './regions';
import { describePeriods } from './time';

interface Props {
  plot: 'series' | 'histogram';
  bins: number;
  ranges: TimeRange[];
  graph: Graph;
  filters: Filter[];
  reference?: TimeRange[][] | null;
  onRange: (range: TimeRange) => void;
  onFilter: (filter: Filter, add: boolean) => void;
  onClose: () => void;
}

/** Every attribute of the selection at once: a small plot of each, like the desktop's attribute exploration. */
export function AllPlots({ plot, bins, ranges, graph, filters, reference, onRange, onFilter, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  const attributes = plot === 'series' ? SERIES : HISTOGRAM;
  return (
    <dialog ref={dialog} className="explore" aria-label="All attributes" onClose={onClose}>
      <header className="top">
        <button type="button" onClick={() => dialog.current!.close()}>← Back to the map</button>
        <h2>{plot === 'series' ? 'Every attribute over time' : 'Histogram of every attribute'}</h2>
        <p>{describePeriods(ranges)}</p>
        <small>{plot === 'series' ? 'Drag across a plot to query that time' : 'Drag across a plot to filter the trips; with Shift, to add a range'}</small>
      </header>
      <div className="multiples" data-plot={plot}>
        {attributes.map((attribute) => (
          <Small
            key={attribute.name} label={attribute.label}
            request={{ plot, attribute: attribute.name, bins, ...(plot === 'series' && reference && { reference }) }}
            ranges={ranges} graph={graph} filters={filters} onRange={onRange} onFilter={onFilter}
          />
        ))}
      </div>
    </dialog>
  );
}

function Small({ label, request, ranges, graph, filters, onRange, onFilter }: Omit<Props, 'plot' | 'bins' | 'onClose' | 'reference'> & {
  label: string; request: PlotRequest & { attribute: string };
}) {
  const [result, setResult] = useState<{ query: string; data: PlotData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // As in the panel, a histogram shows all the values of its attribute, with its filter marked.
  const own = request.plot === 'histogram' ? filters.filter((f) => f.attribute === request.attribute) : [];
  const query = JSON.stringify([ranges, groupedConstraints(graph), filters.filter((f) => !own.includes(f)), request]);
  useEffect(() => {
    const controller = new AbortController();
    const [when, constraints, limits, what] = JSON.parse(query);
    fetchPlot(when, constraints, limits, false, what, controller.signal).then(
      (data) => {
        setResult({ query, data });
        setError(null);
      },
      (reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      },
    );
    return () => controller.abort();
  }, [query]);

  return (
    <figure aria-label={label} aria-busy={result?.query !== query && !error}>
      <figcaption>{label}</figcaption>
      <div className="chart" data-stale={!!result && result.query !== query}>
        {result && !error && <Plot request={request} data={result.data} compared={null} bands={own} emphasis={undefined} onRange={onRange} onFilter={onFilter} />}
        {error && <div className="message error" role="alert">{error}</div>}
      </div>
    </figure>
  );
}
