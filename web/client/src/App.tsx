import type { Map as MapLibre } from 'maplibre-gl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { fetchExport, fetchHeatMap, fetchMeta, fetchNeighborhoodCounts, fetchNeighborhoods, fetchTrips, type Filter, type HeatMap, type Meta, type TimeRange, type Trips } from './api';
import { Explore } from './Explore';
import { Filters } from './Filters';
import { HeatLegend } from './HeatLegend';
import { readLink, writeLink } from './link';
import { NEIGHBORHOOD_RAMP, NeighborhoodLayer } from './Neighborhoods';
import { MapView, ZOOM_OFFSET, type Camera } from './MapView';
import { Plots, type PlotState } from './Plots';
import { RegionEditor, type Selection, type Tool } from './RegionEditor';
import { RegionTools } from './RegionTools';
import { constraints, EMPTY, type Graph, type RegionType } from './regions';
import { dayRange, describePeriods, recurrentRanges, type Recurrence } from './time';
import { TimeControls, type Exploration } from './TimeControls';

const count = new Intl.NumberFormat('en-US');

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  // A link brings back the view it was copied from.
  const [saved] = useState(() => readLink(location.hash));
  const [ranges, setRanges] = useState<TimeRange[] | null>( // several for a recurrent selection
    () => (saved?.recurrence ? recurrentRanges(saved.recurrence) : saved?.range ? [saved.range] : null),
  );
  const [recurrence, setRecurrence] = useState<Recurrence | null>(saved?.recurrence ?? null);
  const [graph, setGraph] = useState<Graph>(saved?.graph ?? EMPTY);
  const [selection, setSelection] = useState<Selection>(new Set());
  const [tool, setTool] = useState<Tool>('select');
  const [type, setType] = useState<RegionType>(saved?.type ?? 'pickup');
  const [filters, setFilters] = useState<Filter[]>(saved?.filters ?? []);
  const [zoom, setZoom] = useState(saved?.map ? Math.floor(saved.map.zoom + ZOOM_OFFSET + 1e-6) : 12);
  const [showAll, setShowAll] = useState(saved?.all ?? false);
  const [trips, setTrips] = useState<Trips | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTrips, setShowTrips] = useState(saved?.trips ?? true);
  const [showHeat, setShowHeat] = useState(saved?.heat ?? false);
  const [showHoods, setShowHoods] = useState(saved?.hoods ?? false);
  const [outlines, setOutlines] = useState<GeoJSON.FeatureCollection | null>(null);
  const [hoodCounts, setHoodCounts] = useState<number[] | null>(null);
  const [camera, setCamera] = useState<Camera | undefined>(saved?.map);
  const [plots, setPlots] = useState<PlotState | undefined>(saved?.plots);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [heat, setHeat] = useState<HeatMap | null>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [exploration, setExploration] = useState<Exploration | null>(null);

  useEffect(() => {
    fetchMeta().then(
      (loaded) => {
        setMeta(loaded);
        setRanges((current) => current ?? [dayRange(loaded.initialDay)]);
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

  useEffect(() => {
    if (!showHoods || outlines) return;
    fetchNeighborhoods().then(setOutlines, (reason: Error) => setError(`Cannot load the neighborhoods: ${reason.message}`));
  }, [showHoods, outlines]);
  useEffect(() => {
    if (!ranges || !showHoods) return;
    const controller = new AbortController();
    const [where, limits] = JSON.parse(what);
    fetchNeighborhoodCounts(ranges, where, limits, type, controller.signal).then(setHoodCounts, () => {
      if (!controller.signal.aborted) setHoodCounts(null); // the trips report the error
    });
    return () => controller.abort();
  }, [ranges, what, type, showHoods]);

  const query = useCallback((next: TimeRange[], from?: Recurrence) => {
    setRanges(next);
    setRecurrence(from ?? null);
  }, []);

  // The address always leads back to what is on screen.
  useEffect(() => {
    if (!ranges) return;
    const view = {
      ...(recurrence ? { recurrence } : { range: ranges[0] }),
      graph, filters, type, trips: showTrips, heat: showHeat, hoods: showHoods, all: showAll, map: camera, plots,
    };
    history.replaceState(null, '', `#${writeLink(view)}`);
    setCopied(false);
  }, [ranges, recurrence, graph, filters, type, showTrips, showHeat, showHoods, showAll, camera, plots]);

  const download = async () => {
    if (!ranges) return;
    setExporting(true);
    try {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await fetchExport(ranges, constraints(graph), filters));
      link.download = `taxivis-${ranges[0].start.slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (reason) {
      setError(`Cannot export: ${(reason as Error).message}`);
    } finally {
      setExporting(false);
    }
  };

  const hidden = trips !== null && trips.drawn < trips.total;
  const editing = { graph, selection, tool, type, onGraph: setGraph, onSelection: setSelection, onTool: setTool };
  return (
    <div className="app">
      <header className="top">
        <h1>TaxiVis</h1>
        {ranges && <p data-testid="period">{describePeriods(ranges)}<small>New York time</small></p>}
        {meta && <span className="dataset">{count.format(meta.trips)} trips · {meta.years.join(', ')}</span>}
        <button
          type="button" title="Copy a link that opens this view: time, regions, filters, map and plots"
          onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => setError('Cannot copy: copy the address instead'))}
        >
          {copied ? 'Link copied' : 'Copy link'}
        </button>
        <button type="button" disabled={exporting || !trips?.total} title="Download the selected trips as a CSV file" onClick={download}>
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </header>
      <aside className="side">
        {ranges && meta && (
          <TimeControls
            ranges={ranges} recurrence={recurrence} years={meta.years} initialDay={meta.initialDay}
            onChange={query} onExplore={setExploration}
          />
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
          <div className="layer" data-on={showHoods}>
            <label className="switch" title={meta && !meta.neighborhoods ? 'The server was started without the outlines of the neighborhoods' : undefined}>
              <input type="checkbox" checked={showHoods} disabled={!meta?.neighborhoods} onChange={(e) => setShowHoods(e.target.checked)} />
              Neighborhoods
            </label>
            <span className="heat-legend">
              <span>{{ pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Trips inside' }[type]} in each</span>
              <span>
                0<i style={{ background: `linear-gradient(90deg, ${NEIGHBORHOOD_RAMP.join(', ')})` }} />
                <span data-testid="most">{showHoods && hoodCounts ? count.format(Math.max(...hoodCounts)) : 'most'}</span>
              </span>
            </span>
          </div>
        </section>
      </aside>
      <main aria-busy={busy}>
        <MapView trips={showTrips ? trips : null} heat={showHeat ? heat?.canvas ?? null : null} zoom={zoom} onZoom={setZoom} onMap={setMap} view={saved?.map} onView={setCamera}>
          {(ready) => (
            <>
              {showHoods && outlines && <NeighborhoodLayer map={ready} outlines={outlines} counts={hoodCounts} ends={type} />}
              <RegionEditor map={ready} {...editing} />
            </>
          )}
        </MapView>
        {error && <div className="notice error" role="alert">{error}</div>}
        {!error && !busy && trips?.total === 0 && (
          <div className="notice">{graph.regions.length || filters.length ? 'No trips match this selection' : 'No trips in this time range'}</div>
        )}
      </main>
      {ranges && (
        <Plots
          ranges={ranges} graph={graph} filters={filters} onRange={(range) => query([range])} initial={saved?.plots} onState={setPlots}
          onFilter={(filter) => setFilters([...filters.filter((f) => f.attribute !== filter.attribute), filter])}
        />
      )}
      {exploration && map && (
        <Explore
          exploration={exploration} graph={graph} filters={filters} ends={type} view={{ center: map.getCenter(), zoom: map.getZoom() }}
          onOpen={(range) => query([range])} onClose={() => setExploration(null)}
        />
      )}
    </div>
  );
}
