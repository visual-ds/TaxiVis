import type { Map as MapLibre } from 'maplibre-gl';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fetchDestinations, fetchHeatMap, fetchNeighborhoodCounts, fetchPlot, fetchRoutes, fetchTrips, type HeatMap, type NeighborhoodCounts, type References, type Routes, type TimeRange, type Trips } from './api';
import { Dataset, type UsualValue } from './estimate';
import { MapView, ZOOM_OFFSET, type Camera, type MapHandle } from './MapView';
import { Playback } from './Playback';
import { NeighborhoodLayer } from './Neighborhoods';
import { Plots, type PlotState } from './Plots';
import { RegionEditor } from './RegionEditor';
import { addRegion, constraints, type LatLon } from './regions';
import { describePeriods, referenceRanges, type Recurrence } from './time';
import type { ViewState } from './view';

/** What the side bar says of a view's results. */
export interface Summary {
  total: number | null; // trips selected, in the data
  estimate: number | null; // of the real trips, and half its 95% interval
  margin: number | null;
  drawn: number | null;
  busy: boolean;
  most: number | null; // trips of the busiest neighborhood
  routed: number | null; // trips in the animation
  straight: number | null; // of them, those off the street map
  usual: UsualValue | null; // the trips of the selection in the times it is compared with
  references: References | null; // those times: asked for, and with trips
}

interface Props {
  view: ViewState;
  number: number; // from 1
  active: boolean;
  alone: boolean; // the only view
  outlines: GeoJSON.FeatureCollection | null; // of the neighborhoods
  alert: string | null; // an error from outside the view
  plotsLinked: boolean; // its plots follow those of the other views
  yRange: [number, number] | undefined; // their common vertical scale
  onChange: (id: number, patch: Partial<ViewState>) => void;
  onPlots: (id: number, plots: PlotState) => void;
  onExtent: (id: number, extent: [number, number] | null) => void;
  onQuery: (id: number, ranges: TimeRange[], from?: Recurrence) => void;
  onSummary: (id: number, summary: Summary) => void;
  onMap: (id: number, map: MapLibre | null) => void;
  onActivate: (id: number) => void;
  onClose: (id: number) => void;
}

/** A view: its map with the layers it asks the server for, and its plots. */
export function MapPane({ view, number, active, alone, outlines, alert, plotsLinked, yRange, onChange, onPlots, onExtent, onQuery, onSummary, onMap, onActivate, onClose }: Props) {
  const { id, ranges, graph, filters, type, showAll, showTrips, showHeat, showHoods, showRoutes, straightRoutes, heatRelative, hoodFlows } = view;
  const [zoom, setZoom] = useState(view.camera ? Math.floor(view.camera.zoom + ZOOM_OFFSET + 1e-6) : 12);
  const [trips, setTrips] = useState<Trips | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heat, setHeat] = useState<HeatMap | null>(null);
  const [hoodCounts, setHoodCounts] = useState<NeighborhoodCounts | null>(null);
  const [routes, setRoutes] = useState<Routes | null>(null);
  const [trail, setTrail] = useState(120);
  const handle = useRef<MapHandle>(null);
  const [versus, setVersus] = useState<{ usual: UsualValue | null; references: References } | null>(null);
  const [start] = useState(() => ({ camera: view.camera, plots: view.plots })); // as the view was made

  const change = useCallback((patch: Partial<ViewState>) => onChange(id, patch), [onChange, id]);
  const register = useCallback((map: MapLibre | null) => onMap(id, map), [onMap, id]);
  const moved = useCallback((camera: Camera) => change({ camera }), [change]);
  const plotted = useCallback((plots: PlotState) => onPlots(id, plots), [onPlots, id]);
  const measured = useCallback((extent: [number, number] | null) => onExtent(id, extent), [onExtent, id]);

  // Zooming only matters while trips are hidden, or could become hidden.
  const detail = showAll ? undefined : zoom;
  // Text, so that changes which do not affect the query, like colours, do not repeat it.
  const what = useMemo(() => JSON.stringify([constraints(graph), filters]), [graph, filters]);
  // Before painting, so that new regions are never shown next to the old count.
  useLayoutEffect(() => {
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

  // The times this one is compared with, each as a selection of its own. A recurrent selection has none.
  const { years } = useContext(Dataset);
  const reference = useMemo(
    () => (view.reference === 'none' || view.recurrence || ranges.length !== 1 ? null : referenceRanges(ranges[0], view.reference, years).map((range) => [range])),
    [view.reference, view.recurrence, ranges, years],
  );
  // What the whole selection usually has: one number, from a series of a single slot.
  useEffect(() => {
    if (!reference) return setVersus(null);
    const controller = new AbortController();
    const [where, limits] = JSON.parse(what) as [ReturnType<typeof constraints>, typeof filters];
    fetchPlot(ranges, where.map((each) => ({ ...each, group: 0 })), limits, false, { plot: 'series', attribute: 'trips', bins: 1, reference }, controller.signal)
      .then((data) => {
        if (data.plot !== 'series' || !data.references) return;
        const [median, low, high] = [data.groups[0]?.usual?.median[0], data.groups[0]?.usual?.low[0], data.groups[0]?.usual?.high[0]];
        setVersus({ usual: median != null && low != null && high != null ? { median, low, high } : null, references: data.references });
      }, () => {
        if (!controller.signal.aborted) setVersus(null);
      });
    return () => controller.abort();
  }, [ranges, what, reference]);

  // The previous heat map stays until the new one arrives.
  useEffect(() => {
    if (!showHeat) return;
    const controller = new AbortController();
    const [where, limits] = JSON.parse(what);
    fetchHeatMap(ranges, where, limits, type, 1, heatRelative, controller.signal).then(setHeat, () => {
      if (!controller.signal.aborted) setHeat(null); // the trips report the error
    });
    return () => controller.abort();
  }, [ranges, what, type, showHeat, heatRelative]);

  useEffect(() => {
    if (!showHoods) return;
    const controller = new AbortController();
    const [where, limits] = JSON.parse(what);
    fetchNeighborhoodCounts(ranges, where, limits, type, reference, controller.signal).then(setHoodCounts, () => {
      if (!controller.signal.aborted) setHoodCounts(null);
    });
    return () => controller.abort();
  }, [ranges, what, type, showHoods, reference]);

  useEffect(() => {
    if (!showRoutes) return setRoutes(null);
    const controller = new AbortController();
    const [where, limits] = JSON.parse(what);
    fetchRoutes(ranges, where, limits, straightRoutes, controller.signal).then(setRoutes, () => {
      if (!controller.signal.aborted) setRoutes(null);
    });
    return () => controller.abort();
  }, [ranges, what, showRoutes, straightRoutes]);

  const most = showHoods && !hoodFlows && hoodCounts ? Math.max(...hoodCounts.estimates) : null;
  const destinations = useMemo(() => {
    const [where, limits] = JSON.parse(what);
    return (origin: number, signal: AbortSignal) => fetchDestinations(ranges, where, limits, origin, signal);
  }, [ranges, what]);
  // A neighborhood becomes a region of the current type, selected like one just drawn.
  const latest = useRef(view);
  latest.current = view;
  const fromNeighborhood = useCallback((outline: LatLon[]) => {
    const { graph: before, type: kind } = latest.current;
    change({ graph: addRegion(before, kind, outline), selection: new Set([before.nextId]) });
  }, [change]);
  useEffect(
    () => onSummary(id, { total: trips?.total ?? null, estimate: trips?.estimate ?? null, margin: trips?.margin ?? null, drawn: trips?.drawn ?? null, busy, most, routed: routes?.count ?? null, straight: routes?.straight ?? null,
      usual: versus?.usual ?? null, references: versus?.references ?? null }),
    [onSummary, id, trips, busy, most, routes, versus],
  );

  const shown = error ?? (active ? alert : null);
  return (
    <section className="pane" aria-label={`Map ${number}`} data-active={active} onPointerDownCapture={() => onActivate(id)}>
      {!alone && (
        <header>
          <b>{number}</b>
          <span>{describePeriods(ranges)}</span>
          <button type="button" className="x" aria-label={`Close map ${number}`} title="Close this map" onClick={() => onClose(id)}>×</button>
        </header>
      )}
      <div className="stage" aria-busy={busy}>
        <MapView
          ref={handle} routes={routes} trail={trail} base={view.showBase}
          trips={showTrips ? trips : null} heat={showHeat ? heat?.canvas ?? null : null}
          zoom={zoom} onZoom={setZoom} onMap={register} view={start.camera} onView={moved}
        >
          {(ready) => (
            <>
              {showHoods && outlines && <NeighborhoodLayer
                  map={ready} outlines={outlines} counts={hoodCounts} ends={type}
                  destinations={hoodFlows ? destinations : undefined} onRegion={fromNeighborhood}
                />}
              <RegionEditor
                map={ready} active={active} graph={graph} selection={view.selection} tool={view.tool} type={type}
                onGraph={(next) => change({ graph: next })} onSelection={(selection) => change({ selection })} onTool={(tool) => change({ tool })}
              />
            </>
          )}
        </MapView>
        {routes && routes.count > 0 && (
          <Playback routes={routes} start={ranges.map((r) => r.start).sort()[0]} map={handle} trail={trail} onTrail={setTrail} />
        )}
        {!shown && !busy && routes?.count === 0 && !!trips?.total && (
          <div className="notice">
            {straightRoutes ? 'None of these trips can be animated' : 'None of these trips is on Manhattan’s streets: turn on “Outside Manhattan” under Animation'}
          </div>
        )}
        {shown && <div className="notice error" role="alert">{shown}</div>}
        {!shown && !busy && trips?.total === 0 && (
          <div className="notice">{graph.regions.length || filters.length ? 'No trips match this selection' : 'No trips in this time range'}</div>
        )}
      </div>
      <Plots
        ranges={ranges} graph={graph} filters={filters} reference={reference} onRange={(range) => onQuery(id, [range])} initial={start.plots} onState={plotted}
        state={plotsLinked ? view.plots : undefined} yRange={yRange} onExtent={measured}
        onFilter={(filter, add) => change({ filters: [...filters.filter((f) => add || f.attribute !== filter.attribute), filter] })}
      />
    </section>
  );
}
