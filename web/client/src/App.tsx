import type { Map as MapLibre } from 'maplibre-gl';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { fetchHeatMap, fetchMeta, fetchTrips, type Filter, type HeatMap, type Meta, type TimeRange, type Trips } from './api';
import { Explore } from './Explore';
import { Filters } from './Filters';
import { HeatLegend } from './HeatLegend';
import { MapView } from './MapView';
import { Plots } from './Plots';
import { RegionEditor, type Selection, type Tool } from './RegionEditor';
import { RegionTools } from './RegionTools';
import { constraints, EMPTY, type Graph, type RegionType } from './regions';
import { dayRange, describePeriods } from './time';
import { TimeControls, type Exploration } from './TimeControls';

const count = new Intl.NumberFormat('en-US');

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [ranges, setRanges] = useState<TimeRange[] | null>(null); // several for a recurrent selection
  const [graph, setGraph] = useState<Graph>(EMPTY);
  const [selection, setSelection] = useState<Selection>(new Set());
  const [tool, setTool] = useState<Tool>('select');
  const [type, setType] = useState<RegionType>('pickup');
  const [filters, setFilters] = useState<Filter[]>([]);
  const [zoom, setZoom] = useState(12);
  const [showAll, setShowAll] = useState(false);
  const [trips, setTrips] = useState<Trips | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTrips, setShowTrips] = useState(true);
  const [showHeat, setShowHeat] = useState(false);
  const [heat, setHeat] = useState<HeatMap | null>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [exploration, setExploration] = useState<Exploration | null>(null);

  useEffect(() => {
    fetchMeta().then(
      (loaded) => {
        setMeta(loaded);
        setRanges([dayRange(loaded.initialDay)]);
      },
      (reason: Error) => setError(`Cannot load the dataset: ${reason.message}`),
    );
  }, []);

  // Zooming only matters while trips are hidden, or could become hidden.
  const detail = showAll ? undefined : zoom;
  // Text, so that changes which do not affect the query, like colours, do not repeat it.
  const what = useMemo(() => JSON.stringify([constraints(graph), filters]), [graph, filters]);
  // Before painting, so that new regions are never shown next to the old count.
  useLayoutEffect(() => {
    if (!ranges) return;
    const controller = new AbortController();
    setBusy(true);
    const [where, limits] = JSON.parse(what);
    fetchTrips(ranges, where, limits, detail, controller.signal).then(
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
  }, [ranges, what, detail]);

  // The previous heat map stays until the new one arrives.
  useEffect(() => {
    if (!ranges || !showHeat) return;
    const controller = new AbortController();
    const [where, limits] = JSON.parse(what);
    fetchHeatMap(ranges, where, limits, type, 1, controller.signal).then(setHeat, () => {
      if (!controller.signal.aborted) setHeat(null); // the trips report the error
    });
    return () => controller.abort();
  }, [ranges, what, type, showHeat]);

  const hidden = trips !== null && trips.drawn < trips.total;
  const editing = { graph, selection, tool, type, onGraph: setGraph, onSelection: setSelection, onTool: setTool };
  return (
    <div className="app">
      <header className="top">
        <h1>TaxiVis</h1>
        {ranges && <p data-testid="period">{describePeriods(ranges)}<small>New York time</small></p>}
        {meta && <span className="dataset">{count.format(meta.trips)} trips · {meta.years.join(', ')}</span>}
      </header>
      <aside className="side">
        {ranges && meta && (
          <TimeControls ranges={ranges} years={meta.years} initialDay={meta.initialDay} onChange={setRanges} onExplore={setExploration} />
        )}
        <RegionTools {...editing} onType={setType} />
        <Filters filters={filters} onChange={setFilters} />
        <section className="panel" aria-label="Layers">
          <h2>Layers</h2>
          <div className="layer" data-on={showTrips}>
            <label className="switch"><input type="checkbox" checked={showTrips} onChange={(e) => setShowTrips(e.target.checked)} />Trips</label>
            <span className="key"><i className="dot pickup" />Pickup<i className="dot dropoff" />Dropoff</span>
            <div className="status">
              {trips && (
                <span data-testid="status">
                  {hidden ? `Showing ${count.format(trips.drawn)} of ${count.format(trips.total)} trips` : `${count.format(trips.total)} trips`}
                </span>
              )}
              {(hidden || showAll) && (
                <button type="button" className="quiet" onClick={() => setShowAll(!showAll)}>{showAll ? 'Thin out' : 'Show all'}</button>
              )}
            </div>
          </div>
          <div className="layer" data-on={showHeat}>
            <label className="switch"><input type="checkbox" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} />Heat map</label>
            <HeatLegend ends={type} />
          </div>
        </section>
      </aside>
      <main aria-busy={busy}>
        <MapView trips={showTrips ? trips : null} heat={showHeat ? heat?.canvas ?? null : null} zoom={zoom} onZoom={setZoom} onMap={setMap}>
          {(ready) => <RegionEditor map={ready} {...editing} />}
        </MapView>
        {error && <div className="notice error" role="alert">{error}</div>}
        {!error && !busy && trips?.total === 0 && (
          <div className="notice">{graph.regions.length || filters.length ? 'No trips match this selection' : 'No trips in this time range'}</div>
        )}
      </main>
      {ranges && (
        <Plots
          ranges={ranges} graph={graph} filters={filters} onRange={(range) => setRanges([range])}
          onFilter={(filter) => setFilters([...filters.filter((f) => f.attribute !== filter.attribute), filter])}
        />
      )}
      {exploration && map && (
        <Explore
          exploration={exploration} graph={graph} filters={filters} ends={type} view={{ center: map.getCenter(), zoom: map.getZoom() }}
          onOpen={(range) => setRanges([range])} onClose={() => setExploration(null)}
        />
      )}
    </div>
  );
}
