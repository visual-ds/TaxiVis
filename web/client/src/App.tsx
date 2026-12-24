import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { fetchMeta, fetchTrips, type Meta, type TimeRange, type Trips } from './api';
import { MapView } from './MapView';
import { Plots } from './Plots';
import { RegionEditor, type Selection, type Tool } from './RegionEditor';
import { RegionTools } from './RegionTools';
import { constraints, EMPTY, type Graph, type RegionType } from './regions';
import { dayRange, describe } from './time';
import { TimeControls } from './TimeControls';

const count = new Intl.NumberFormat('en-US');

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [range, setRange] = useState<TimeRange | null>(null);
  const [graph, setGraph] = useState<Graph>(EMPTY);
  const [selection, setSelection] = useState<Selection>(new Set());
  const [tool, setTool] = useState<Tool>('select');
  const [type, setType] = useState<RegionType>('pickup');
  const [zoom, setZoom] = useState(12);
  const [showAll, setShowAll] = useState(false);
  const [trips, setTrips] = useState<Trips | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchMeta().then(
      (loaded) => {
        setMeta(loaded);
        setRange(dayRange(loaded.initialDay));
      },
      (reason: Error) => setError(`Cannot load the dataset: ${reason.message}`),
    );
  }, []);

  // Zooming only matters while trips are hidden, or could become hidden.
  const detail = showAll ? undefined : zoom;
  // Text, so that changes which do not affect the query, like colours, do not repeat it.
  const filter = useMemo(() => JSON.stringify(constraints(graph)), [graph]);
  // Before painting, so that new regions are never shown next to the old count.
  useLayoutEffect(() => {
    if (!range) return;
    const controller = new AbortController();
    setBusy(true);
    fetchTrips(range, JSON.parse(filter), detail, controller.signal).then(
      (loaded) => {
        setTrips(loaded);
        setError(null);
        setBusy(false);
      },
      (reason: Error) => {
        if (controller.signal.aborted) return; // a newer query replaced this one
        setTrips(null);
        setError(reason.message);
        setBusy(false);
      },
    );
    return () => controller.abort();
  }, [range, filter, detail]);

  const hidden = trips !== null && trips.drawn < trips.total;
  const editing = { graph, selection, tool, type, onGraph: setGraph, onSelection: setSelection, onTool: setTool };
  return (
    <div className="app">
      <header>
        <h1>TaxiVis</h1>
        {range && <TimeControls range={range} onChange={setRange} />}
        {meta && <span className="dataset">{count.format(meta.trips)} trips · {meta.years.join(', ')}</span>}
      </header>
      <main aria-busy={busy}>
        <MapView trips={trips} zoom={zoom} onZoom={setZoom}>
          {(map) => <RegionEditor map={map} {...editing} />}
        </MapView>
        {error && <div className="notice error" role="alert">{error}</div>}
        {!error && !busy && trips?.total === 0 && (
          <div className="notice">{graph.regions.length ? 'No trips match these regions and times' : 'No trips in this time range'}</div>
        )}
        <RegionTools {...editing} onType={setType} />
        <div className="legend"><i className="pickup" /> Pickup <i className="dropoff" /> Dropoff</div>
        {trips && (
          <div className="status" data-testid="status">
            {hidden ? `Showing ${count.format(trips.drawn)} of ${count.format(trips.total)} trips` : `${count.format(trips.total)} trips`}
            {(hidden || showAll) && (
              <button type="button" onClick={() => setShowAll(!showAll)}>{showAll ? 'Thin out' : 'Show all'}</button>
            )}
          </div>
        )}
      </main>
      {range && <Plots range={range} graph={graph} onRange={setRange} />}
      {range && <footer>{describe(range)} · New York time</footer>}
    </div>
  );
}
