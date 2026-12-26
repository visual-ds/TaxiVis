import type { Map as MapLibre } from 'maplibre-gl';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  fetchDestinations, fetchHeatMap, fetchNeighborhoodCounts, fetchPlot, fetchRoutes, fetchTrips, type HeatMap, type NeighborhoodCounts, type References,
  type Filter, type Routes, type TimeRange, type Trips, type UnusualStretch, type WhyBy, type WhyPart,
} from './api';
import { approx, Dataset, describeUsual, versus as stands, type UsualValue } from './estimate';
import { Legend } from './Legend';
import { MapView, ZOOM_OFFSET, type Camera, type MapHandle } from './MapView';
import type { Exploration } from './TimeControls';
import { Playback } from './Playback';
import { NeighborhoodLayer, outlineOf, PlaceOutline } from './Neighborhoods';
import { AT_FIRST, findingsOf, Plots, type PlotState } from './Plots';
import { RegionEditor } from './RegionEditor';
import { TOOL_HINT } from './RegionTools';
import { judge, variants, type Checked } from './robust';
import { Summary as SummaryCard } from './Summary';
import { addLink, addRegion, constraints, remove, type LatLon } from './regions';
import { describePeriods, referenceRanges, textAt, type Recurrence, type ReferenceKind } from './time';
import type { Found } from './trail';
import { asked, type ViewState } from './view';
import { narrowed } from './apart';
import { snapToZones, zonesOf } from './zones';

/** What the rest of the page needs of a view's results. */
export interface Summary {
  total: number | null; // trips selected, in the data
  said: { of: string; found: Found } | null; // what its summary says and of which query, once that one has answered
}

interface Props {
  view: ViewState;
  number: number; // from 1
  active: boolean;
  alone: boolean; // the only view
  findings: HTMLElement | null; // where the active view says what it found, beside the maps; none when that is hidden
  outlines: GeoJSON.FeatureCollection | null; // of the neighborhoods
  alert: string | null; // an error from outside the view
  note: string | null; // what the analyst wrote of the step on screen, in the history
  onNote: () => void; // to write it
  yRange: [number, number] | undefined; // their common vertical scale
  onChange: (id: number, patch: Partial<ViewState>) => void;
  onPlots: (id: number, plots: PlotState) => void;
  onExtent: (id: number, extent: [number, number] | null) => void;
  onQuery: (id: number, ranges: TimeRange[], from?: Recurrence) => void;
  onSummary: (id: number, summary: Summary) => void;
  onMap: (id: number, map: MapLibre | null) => void;
  onActivate: (id: number) => void;
  onClose: (id: number) => void;
  onExplore: (exploration: Exploration) => void; // times to compare side by side
}

/** A view: its map with the layers it asks the server for, and its plots. */
export function MapPane({ view, number, active, alone, findings, outlines, alert, note, onNote, yRange, onChange, onPlots, onExtent, onQuery, onSummary, onMap, onActivate, onClose, onExplore }: Props) {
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
  const [answered, setAnswered] = useState<string | null>(null); // the query the trips are of
  const [versus, setVersus] = useState<{ key: string; usual: UsualValue | null; references: References } | null>(null);
  const [start] = useState(() => ({ camera: view.camera })); // as the view was made
  const plots = view.plots ?? AT_FIRST; // the time series under the map and the findings beside it share it

  const change = useCallback((patch: Partial<ViewState>) => onChange(id, patch), [onChange, id]);
  const shown = useRef<MapLibre | null>(null);
  const register = useCallback((map: MapLibre | null) => {
    shown.current = map;
    onMap(id, map);
  }, [onMap, id]);
  const moved = useCallback((camera: Camera) => change({ camera }), [change]);
  const plotted = useCallback((plots: PlotState) => onPlots(id, plots), [onPlots, id]);
  const measured = useCallback((extent: [number, number] | null) => onExtent(id, extent), [onExtent, id]);

  // Zooming only matters while trips are hidden, or could become hidden.
  const detail = showAll ? undefined : zoom;
  // Text, so that changes which do not affect the query, like colours, do not repeat it.
  const what = useMemo(() => JSON.stringify([constraints(graph), filters]), [graph, filters]);
  const tripsOf = useMemo(() => JSON.stringify([ranges, what]), [ranges, what]);
  // All that the view asks: what it is told of it, against what is usual and nearby, belongs to this.
  const key = useMemo(() => asked({ ranges, graph, filters, reference: view.reference }), [ranges, graph, filters, view.reference]);
  // Before painting, so that new regions are never shown next to the old count.
  useLayoutEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    const [where, limits] = JSON.parse(what);
    fetchTrips(ranges, where, limits, detail, controller.signal).then(
      (loaded) => {
        setTrips(loaded);
        setAnswered(tripsOf);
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
  }, [ranges, what, detail, tripsOf]);

  // The times this one is compared with, each as a selection of its own. A recurrent selection has none.
  const { years, sampleRate, neighborhoods: listable, days, zones: zoned, firstDay, lastDay } = useContext(Dataset);
  const reference = useMemo(
    () => (view.reference === 'none' || view.recurrence || ranges.length !== 1 ? null : referenceRanges(ranges[0], view.reference, years, days).map((range) => [range])),
    [view.reference, view.recurrence, ranges, years, days],
  );
  // What the whole selection usually has: one number, from a series of a single slot.
  useEffect(() => {
    if (!reference) return setVersus(null);
    // With no time of that kind to compare with, there is nothing to ask.
    if (!reference.length) return setVersus({ key, usual: null, references: { asked: 0, used: 0, needed: 4 } });
    const controller = new AbortController();
    const [where, limits] = JSON.parse(what) as [ReturnType<typeof constraints>, typeof filters];
    fetchPlot(ranges, where.map((each) => ({ ...each, group: 0 })), limits, false, { plot: 'series', attribute: 'trips', bins: 1, reference }, controller.signal)
      .then((data) => {
        if (data.plot !== 'series' || !data.references) return;
        const [median, low, high] = [data.groups[0]?.usual?.median[0], data.groups[0]?.usual?.low[0], data.groups[0]?.usual?.high[0]];
        setVersus({ key, usual: median != null && low != null && high != null ? { median, low, high } : null, references: data.references });
      }, () => {
        if (!controller.signal.aborted) setVersus(null);
      });
    return () => controller.abort();
  }, [ranges, what, reference, key]);
  const compared = versus?.key === key ? versus : null; // not what was usual for the query before this one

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
  const total = trips?.total ?? null;

  // Whether what the legend says against usual holds a little way from the query: asked of queries that differ
  // by a tenth, when the analyst wants to know, and forgotten with the query.
  const [nearby, setNearby] = useState<{ key: string; results: Checked[] | null } | null>(null);
  const checking = useRef<AbortController | null>(null);
  useEffect(() => () => checking.current?.abort(), [key]);
  const check = useCallback(() => {
    const { ranges: when, graph: where, filters: limits, reference: kind } = latest.current;
    if (when.length !== 1 || kind === 'none') return;
    checking.current?.abort();
    const controller = new AbortController();
    checking.current = controller;
    setNearby({ key, results: null });
    Promise.all(variants(when[0], where, kind, years, days).map(async (variant): Promise<Checked> => {
      const others = referenceRanges(variant.range, variant.kind, years, days).map((range) => [range]);
      const ungrouped = constraints(variant.graph).map((each) => ({ ...each, group: 0 }));
      const data = await fetchPlot([variant.range], ungrouped, limits, false, { plot: 'series', attribute: 'trips', bins: 1, reference: others }, controller.signal);
      const group = data.plot === 'series' ? data.groups[0] : undefined;
      const [median, low, high] = [group?.usual?.median[0], group?.usual?.low[0], group?.usual?.high[0]];
      return {
        variant, value: group?.values[0] ?? 0, margin: group?.margins?.[0] ?? null,
        usual: median != null && low != null && high != null ? { median, low, high } : null,
      };
    })).then((results) => setNearby({ key, results }), () => {
      if (!controller.signal.aborted) setNearby(null);
    });
  }, [key, years, days]);

  // Beside other maps, each says its trips in its title: the summary is of the active one only.
  const counted = !trips ? '…' : sampleRate > 1 ? `${approx(trips.estimate, trips.margin)} trips` : `${trips.total.toLocaleString('en-US')} trips`;
  // What the summary says, for the history of the analysis: only once all of it is of the query on screen.
  const said = useMemo(() => {
    if (!trips || answered !== tripsOf || (reference && !compared)) return null;
    const usual = compared?.usual ?? null;
    const found: Found = {
      trips: counted, against: !reference ? null : usual ? stands(trips.estimate, trips.margin, usual).text : 'No usual value',
      usual: usual && describeUsual(usual), holds: nearby?.key === key && nearby.results ? judge(nearby.results).text : null,
      total: trips.total, estimate: trips.estimate, margin: sampleRate > 1 ? trips.margin : null,
    };
    return { of: key, found };
  }, [trips, answered, tripsOf, reference, compared, counted, nearby, key, sampleRate]);
  useEffect(() => onSummary(id, { total, said }), [onSummary, id, total, said]);

  // What stands out: the neighborhood under the pointer in the list is brought out on the map, and a row
  // becomes the query of that neighborhood in its hours, compared as the list compared it.
  // A flow has two: where it starts and where it ends.
  const [spot, setSpot] = useState<{ place: number; to?: number } | null>(null);
  const point = useCallback((place: number | null, to?: number) => setSpot(place === null ? null : { place, to }), []);
  // The regions a list made, which the next row replaces; the lists themselves look at the selection without them.
  const [made, setMade] = useState<number[]>([]);
  const own = useMemo(() => (made.some((each) => graph.regions.some((region) => region.id === each)) ? remove(graph, new Set(made)) : graph), [graph, made]);
  const mine = useRef(own);
  mine.current = own;
  // Into view, when it is somewhere else.
  const reveal = (outline: LatLon[]) => {
    const lat = outline.reduce((sum, each) => sum + each[0], 0) / outline.length, lon = outline.reduce((sum, each) => sum + each[1], 0) / outline.length;
    if (shown.current && !shown.current.getBounds().contains([lon, lat])) shown.current.easeTo({ center: [lon, lat] });
  };
  const openStretch = useCallback((found: UnusualStretch, kind: ReferenceKind) => {
    if (!outlines) return;
    const cleared = mine.current;
    const outline = outlineOf(outlines.features[found.place]);
    setMade([cleared.nextId]);
    change({
      ranges: [{ start: textAt(found.start), end: textAt(found.end) }], recurrence: null, reference: kind,
      graph: addRegion(cleared, found.ends, outline), selection: new Set([cleared.nextId]),
    });
    setSpot(null);
    reveal(outline);
  }, [outlines, change]);
  // A flow becomes two regions and the link between them: the trips from the one to the other.
  const openFlow = useCallback((from: number, to: number) => {
    if (!outlines) return;
    const cleared = mine.current;
    const [origin, destination] = [cleared.nextId, cleared.nextId + 1];
    const start = outlineOf(outlines.features[from]);
    const regions = addRegion(addRegion(cleared, 'pickup', start), 'dropoff', outlineOf(outlines.features[to]));
    setMade([origin, destination]);
    change({ graph: addLink(regions, origin, destination), selection: new Set() });
    reveal(start);
  }, [outlines, change]);
  // Why the selection is as it is: a part of it that stands apart is added to the query, which stays the
  // analyst's to change. The queries such parts were added to are kept, to go back to and try another part.
  const [wider, setWider] = useState<{ after: string; before: Partial<ViewState> }[]>([]);
  const cameFrom = wider.at(-1)?.after === key ? wider.at(-1)! : null;
  const openPart = useCallback((by: WhyBy, part: WhyPart, kind: ReferenceKind) => {
    const before = latest.current;
    const outline = part.place !== undefined && outlines ? outlineOf(outlines.features[part.place]) : null;
    const added = narrowed(before, by, part, outline);
    if (!added) return;
    const patch = { ...added, reference: kind };
    const after = asked({ ...before, ...patch });
    setWider((list) => [
      ...(list.at(-1)?.after === asked(before) ? list : []),
      { after, before: { ranges: before.ranges, recurrence: before.recurrence, graph: before.graph, filters: before.filters, selection: before.selection, reference: before.reference } },
    ]);
    change(patch);
    setSpot(null);
    if (outline) reveal(outline);
  }, [outlines, change]);
  const goBack = useCallback(() => {
    if (!cameFrom) return;
    setWider((list) => list.slice(0, -1));
    change(cameFrom.before);
  }, [cameFrom, change]);
  const listing = useMemo(
    () => ({
      type, reference: view.reference, ready: !!outlines, own, onOpen: openStretch, onPoint: point, onFlow: openFlow,
      onDay: (range: TimeRange) => onQuery(id, [range]), onExplore: (periods: TimeRange[]) => onExplore({ periods }),
      narrowed: !!cameFrom, onBack: goBack, onPart: openPart, onReference: (kind: ReferenceKind) => change({ reference: kind }),
    }),
    [type, view.reference, outlines, own, openStretch, point, openFlow, onQuery, id, onExplore, cameFrom, goBack, openPart, change],
  );

  // With trips known by zone, a region is zones: what is drawn or moved becomes the zones under it.
  const zones = useMemo(() => (zoned ? zonesOf(outlines, outlineOf) : []), [zoned, outlines]);
  const snapped = useRef<{ from: Set<number>; to: number[] }>({ from: new Set(), to: [] });
  const draw = (next: typeof graph) => {
    if (!zones.length) return change({ graph: next });
    const { graph: asZones, made } = snapToZones(graph, next, zones);
    snapped.current = { from: new Set(next.regions.filter((region) => !asZones.regions.some((each) => each.id === region.id)).map((region) => region.id)), to: made };
    change(made.length ? { graph: asZones, selection: new Set(made) } : { graph: asZones });
  };
  // The editor selects what it drew, which is now those zones.
  const select = (selection: ViewState['selection']) =>
    change({ selection: [...selection].some((each) => snapped.current.from.has(each)) ? new Set(snapped.current.to) : selection });
  const queryRange = useCallback((range: TimeRange) => onQuery(id, [range]), [onQuery, id]);
  const filter = (next: Filter, add: boolean) => change({ filters: [...filters.filter((f) => add || f.attribute !== next.attribute), next] });

  // A time before or after all the data has no trips for that reason alone: say what the data has.
  const dayName = (day: string) => new Date(`${day}T00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  const outside = !!firstDay && !!lastDay && ranges.every((range) => range.end.slice(0, 10) < firstDay || (range.end.slice(0, 10) === firstDay && range.end.slice(11, 16) === '00:00') || range.start.slice(0, 10) > lastDay);
  const beyond = outside ? `: the data has those of ${firstDay === lastDay ? dayName(firstDay!) : `${dayName(firstDay!)} to ${dayName(lastDay!)}`}` : '';
  const wrong = error ?? (active ? alert : null);
  // One thing at a time over the map: what went wrong, what the selection lacks, or how the tool in hand draws.
  const notice = wrong ? null
    : !busy && routes?.count === 0 && !!trips?.total
      ? (straightRoutes ? 'None of these trips can be animated' : 'None of these trips is on Manhattan’s streets: turn on “Outside Manhattan” in the legend')
      : !busy && trips?.total === 0 ? (graph.regions.length || filters.length ? 'No trips match this selection' : `No trips in this time range${beyond}`)
        : null;
  return (
    <section className="pane" aria-label={`Map ${number}`} data-active={active} onPointerDownCapture={() => onActivate(id)}>
      {(!alone || !findings) && (
        <header>
          {!alone && <b>{number}</b>}
          <span>{describePeriods(ranges)}</span>
          <em data-testid="count">{counted}</em>
          {!alone && <button type="button" className="x" aria-label={`Close map ${number}`} title="Close this map" onClick={() => onClose(id)}>×</button>}
        </header>
      )}
      <div className="stage" aria-busy={busy} data-playback={!!routes && routes.count > 0}>
        <MapView
          ref={handle} routes={routes} trail={trail} base={view.showBase}
          trips={showTrips && !zoned ? trips : null} heat={showHeat && !zoned ? heat?.canvas ?? null : null}
          zoom={zoom} onZoom={setZoom} onMap={register} view={start.camera} onView={moved}
        >
          {(ready) => (
            <>
              {showHoods && outlines && <NeighborhoodLayer
                  map={ready} outlines={outlines} counts={hoodCounts} ends={type}
                  destinations={hoodFlows ? destinations : undefined} onRegion={fromNeighborhood}
                />}
              {spot && outlines?.features[spot.place] && <PlaceOutline map={ready} feature={outlines.features[spot.place]} tone={spot.to === undefined ? 'ink' : 'pickup'} />}
              {spot?.to !== undefined && outlines?.features[spot.to] && <PlaceOutline map={ready} feature={outlines.features[spot.to]} tone="dropoff" />}
              <RegionEditor
                map={ready} active={active} graph={graph} selection={view.selection} tool={view.tool} type={type}
                onGraph={draw} onSelection={select} onTool={(tool) => change({ tool })}
              />
            </>
          )}
        </MapView>
        <Legend view={view} heat={heat} most={most} routes={routes} comparing={reference !== null} onChange={change} />
        {routes && routes.count > 0 && (
          <Playback routes={routes} start={ranges.map((r) => r.start).sort()[0]} map={handle} trail={trail} onTrail={setTrail} />
        )}
        {wrong && <div className="notice error" role="alert">{wrong}</div>}
        {notice && <div className="notice">{notice}</div>}
        {!wrong && !notice && active && view.tool !== 'select' && <div className="notice hint">{TOOL_HINT[view.tool]}</div>}
      </div>
      <Plots
        kinds={['series']} label="Time series" ranges={ranges} graph={graph} filters={filters} reference={reference} state={plots} onState={plotted}
        yRange={yRange} onExtent={measured} onRange={queryRange} onFilter={filter}
      />
      {active && findings && createPortal(
        <>
          <SummaryCard
            view={view} number={alone ? null : number} trips={trips} compared={compared} comparing={reference !== null}
            nearby={nearby?.key === key ? nearby.results ?? 'asking' : null} onCheck={check} onChange={change} note={note} onNote={onNote}
            onWhy={() => plotted({ ...plots, tab: 'why' })}
          />
          <Plots
            kinds={findingsOf(!!listable)} variant="column" label="Findings" ranges={ranges} graph={graph} filters={filters}
            state={plots} onState={plotted} unusual={listing} onRange={queryRange} onFilter={filter}
          />
        </>,
        findings,
      )}
    </section>
  );
}
