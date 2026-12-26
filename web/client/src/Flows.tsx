import { useContext, useEffect, useMemo, useState } from 'react';
import { fetchFlows, type Filter, type Flows, type TimeRange } from './api';
import { approx, Dataset } from './estimate';
import { NEIGHBORHOOD_RAMP } from './Neighborhoods';
import { constraints, type Graph } from './regions';

const MOST_LISTED = 8;
const ELSE_RAMP = ['#eef0f2', '#c3c9ce', '#8a939b'];

interface Props {
  ranges: TimeRange[];
  graph: Graph; // the regions of the selection, without those a cell made
  filters: Filter[];
  ready: boolean; // the outlines of the neighborhoods are there, to make regions of two
  onOpen: (from: number, to: number) => void;
  onPoint: (place: number | null, to?: number) => void;
  onBusy: (busy: boolean) => void;
}

/** A colour between those of a ramp, from 0 to 1. */
function shade(ramp: string[], at: number): string {
  const position = Math.max(0, Math.min(1, at)) * (ramp.length - 1), low = Math.min(ramp.length - 2, Math.floor(position));
  const channel = (color: string, i: number) => parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mixed = [0, 1, 2].map((i) => Math.round(channel(ramp[low], i) + (channel(ramp[low + 1], i) - channel(ramp[low], i)) * (position - low)));
  return `rgb(${mixed.join(' ')})`;
}

/**
 * From where to where: the trips of the selection from each {place}, in rows, to each other, in columns, for
 * the ten with most of them, and beside it the largest flows. A cell queries the trips from the one to the other.
 */
export function FlowMatrix({ ranges, graph, filters, ready, onOpen, onPoint, onBusy }: Props) {
  const { sampleRate, zones } = useContext(Dataset);
  const place = zones ? 'zone' : 'neighborhood';
  const query = useMemo(() => JSON.stringify([ranges, constraints(graph), filters]), [ranges, graph, filters]);
  const [result, setResult] = useState<{ query: string; data: Flows } | null>(null);
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const [when, where, limits] = JSON.parse(query);
    fetchFlows(when, where, limits, controller.signal).then(
      (data) => setResult({ query, data }),
      (reason: Error) => {
        if (!controller.signal.aborted) setFailure({ query, message: reason.message });
      },
    );
    return () => controller.abort();
  }, [query]);
  const error = failure?.query === query ? failure.message : null;
  const busy = !error && result?.query !== query;
  useEffect(() => onBusy(busy), [onBusy, busy]);
  useEffect(() => () => onPoint(null), [onPoint]);

  if (error) return <div className="found"><p className="message error" role="alert">{error}</p></div>;
  if (!result) return <div className="found" />;
  const { places, counts, estimates, margins, trips } = result.data;
  if (!places.length) return <div className="found"><p className="message">{trips ? `None of these trips starts or ends in a ${place}.` : 'No trips to say where from and where to.'}</p></div>;

  const size = places.length; // the row and the column after them are everywhere else
  const names = [...places.map((each) => each.name), 'Elsewhere'];
  const most = Math.max(1, ...estimates.slice(0, size).flatMap((row) => row.slice(0, size)));
  const beyond = Math.max(1, ...estimates.flatMap((row, from) => row.filter((_, to) => from === size || to === size)));
  const say = (from: number, to: number) =>
    `${names[from]} → ${names[to]}: ${approx(estimates[from][to], sampleRate > 1 ? margins[from][to] : 0)} trips, ${((100 * counts[from][to]) / Math.max(1, trips)).toFixed(1)}% of the selection`;
  const largest = estimates.slice(0, size).flatMap((row, from) => row.slice(0, size).map((value, to) => ({ from, to, value })))
    .filter((each) => each.value > 0).sort((a, b) => b.value - a.value).slice(0, MOST_LISTED);
  // Regions add up: beside those drawn, a flow would bring trips that are not theirs. So a cell is only opened
  // when the selection has no regions of its own.
  const free = ready && graph.regions.length === 0;
  const open = (from: number, to: number) => free && from < size && to < size && onOpen(places[from].place, places[to].place);
  const over = (from: number, to: number) => (from < size && to < size ? onPoint(places[from].place, places[to].place) : onPoint(null));
  return (
    <div className="found flows" data-list="flows" data-stale={busy} data-free={free} onPointerLeave={() => onPoint(null)}>
      <p className="scope">
        <b>From where to where</b> · the trips of the selection from each neighborhood, in rows, to each other, in columns, for the {size} with most.
        {' '}{graph.regions.length ? 'With regions drawn the cells only show: clear them to query a flow.' : 'A cell queries that flow.'}
      </p>
      <table className="matrix" aria-label={`Trips from each ${place} to each other`}>
        <thead>
          <tr>
            <th className="corner">from ↓ to →</th>
            {names.map((name, to) => <th key={to} scope="col" data-else={to === size}><span>{name}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {names.map((name, from) => (
            <tr key={from} data-else={from === size}>
              <th scope="row">{name}</th>
              {names.map((_, to) => {
                const real = from < size && to < size;
                // Everywhere else has a scale of its own, in grey: its numbers are of another size.
                const tone = !counts[from][to] ? undefined : real ? shade(NEIGHBORHOOD_RAMP, estimates[from][to] / most) : shade(ELSE_RAMP, estimates[from][to] / beyond);
                return (
                  <td
                    key={to} data-else={!real} title={say(from, to)} style={tone ? { background: tone } : undefined}
                    onClick={() => open(from, to)} onPointerEnter={() => over(from, to)}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="largest">
        <b>Largest flows</b>
        <ol>
          {largest.map(({ from, to, value }) => (
            <li key={`${from} ${to}`} onPointerEnter={() => over(from, to)} onClick={() => open(from, to)}>
              <span className="what">
                <button type="button" disabled={!free} title="Query the trips from the one to the other, as two regions and their link" onClick={(event) => { event.stopPropagation(); open(from, to); }}>
                  {names[from]} → {names[to]}
                </button>
              </span>
              <span className="much">
                <b className="number">{approx(value, sampleRate > 1 ? margins[from][to] : 0)}</b>
                <span className="bar"><i style={{ width: `${(100 * value) / largest[0].value}%` }} /></span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
