import type { Map as MapLibre } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchDays, fetchExport, fetchMeta, fetchNeighborhoods, type DayInfo, type Meta, type TimeRange } from './api';
import { Explore } from './Explore';
import { Dataset } from './estimate';
import { Filters } from './Filters';
import { readLink, writeLink } from './link';
import { MapPane, type Summary } from './MapPane';
import { RegionTools } from './RegionTools';
import { constraints } from './regions';
import { dayRange, describeDay, describePeriods, shiftRange, wholeDays, type Recurrence } from './time';
import { TimeControls, type Exploration } from './TimeControls';
import { newView, restoreView, saveView, type ViewState } from './view';

const count = new Intl.NumberFormat('en-US');
const MOST_VIEWS = 3;

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [calendar, setCalendar] = useState<{ weather: boolean; days: ReadonlyMap<string, DayInfo> }>({ weather: false, days: new Map() });
  const [views, setViews] = useState<ViewState[] | null>(null);
  const [activeId, setActiveId] = useState(1);
  const [linked, setLinked] = useState(true); // the maps move and zoom together
  const [timeLinked, setTimeLinked] = useState(false); // a step in time moves every map
  const [plotsLinked, setPlotsLinked] = useState(false); // the plots show the same, with one vertical scale
  const [extents, setExtents] = useState<Record<number, [number, number] | null>>({});
  const [summaries, setSummaries] = useState<Record<number, Summary>>({});
  const [outlines, setOutlines] = useState<GeoJSON.FeatureCollection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exploration, setExploration] = useState<Exploration | null>(null);
  // What was found goes beside the maps, and can be put away to give them the room.
  const [showFindings, setShowFindings] = useState(true);
  const [findings, setFindings] = useState<HTMLElement | null>(null);

  useEffect(() => {
    // What each day was like comes with the data set: a link may choose days by it.
    Promise.all([fetchMeta(), fetchDays().catch(() => ({ weather: false, days: [] as DayInfo[] }))]).then(
      ([loaded, known]) => {
        // A link brings back the views it was copied from.
        const saved = readLink(location.hash);
        const day = dayRange(loaded.initialDay);
        const days = new Map(known.days.map((each) => [each.day, each]));
        setMeta(loaded);
        setCalendar({ weather: known.weather, days });
        setViews(saved ? saved.views.map((view, i) => restoreView(view, i + 1, day, days)) : [newView(1, day)]);
        setActiveId((saved?.active ?? 0) + 1);
        setLinked(saved?.linked ?? true);
        setTimeLinked(saved?.timeLinked ?? false);
        setPlotsLinked(saved?.plotsLinked ?? false);
        setShowFindings(saved?.findings ?? true);
      },
      (reason: Error) => setError(`Cannot load the dataset: ${reason.message}`),
    );
  }, []);

  const change = useCallback((id: number, patch: Partial<ViewState>) => {
    setViews((all) => all && all.map((view) => (view.id === id ? { ...view, ...patch } : view)));
  }, []);
  const query = useCallback((id: number, ranges: TimeRange[], from?: Recurrence) => change(id, { ranges, recurrence: from ?? null }), [change]);
  const linkedPlots = useRef(plotsLinked);
  linkedPlots.current = plotsLinked;
  const plot = useCallback((id: number, plots: ViewState['plots']) => {
    setViews((all) => all && all.map((view) => (view.id === id || linkedPlots.current ? { ...view, plots } : view)));
  }, []);
  const measure = useCallback((id: number, extent: [number, number] | null) => setExtents((all) => ({ ...all, [id]: extent })), []);
  const summarize = useCallback((id: number, summary: Summary) => setSummaries((all) => ({ ...all, [id]: summary })), []);

  // Linked maps follow the one that moves.
  const maps = useRef(new Map<number, MapLibre>());
  const moving = useRef({ linked, following: false });
  moving.current.linked = linked;
  const follow = (leader: MapLibre) => {
    moving.current.following = true;
    for (const map of maps.current.values()) if (map !== leader) map.jumpTo({ center: leader.getCenter(), zoom: leader.getZoom() });
    moving.current.following = false;
  };
  const register = useCallback((id: number, map: MapLibre | null) => {
    if (!map) maps.current.delete(id);
    else {
      maps.current.set(id, map);
      map.on('move', () => {
        if (moving.current.linked && !moving.current.following) follow(map);
      });
    }
  }, []);

  // The outlines of the neighborhoods, for their layer and for what is found by neighborhood.
  const hoods = !!meta?.neighborhoods;
  useEffect(() => {
    if (!hoods || outlines) return;
    fetchNeighborhoods().then(setOutlines, (reason: Error) => setError(`Cannot load the neighborhoods: ${reason.message}`));
  }, [hoods, outlines]);

  // The address always leads back to what is on screen.
  useEffect(() => {
    if (!views) return;
    const link = {
      views: views.map(saveView), active: Math.max(0, views.findIndex((view) => view.id === activeId)), linked, timeLinked, plotsLinked,
      ...(!showFindings && { findings: false }),
    };
    history.replaceState(null, '', `#${writeLink(link)}`);
    setCopied(false);
  }, [views, activeId, linked, timeLinked, plotsLinked, showFindings]);

  const dataset = useMemo(() => (meta ? { ...meta, ...calendar } : null), [meta, calendar]);
  if (!views || !meta || !dataset) return <div className="app">{error && <div className="notice error" role="alert">{error}</div>}</div>;

  const view = views.find((v) => v.id === activeId) ?? views[0];
  const summary = summaries[view.id];
  const number = views.indexOf(view) + 1;
  const set = (patch: Partial<ViewState>) => change(view.id, patch);
  const { ranges, graph, filters, type } = view;

  const add = () => {
    const id = Math.max(...views.map((v) => v.id)) + 1;
    const camera = maps.current.get(view.id);
    // A copy of the active one, to change from there.
    const center = camera?.getCenter();
    setViews([...views, { ...view, id, selection: new Set(), tool: 'select', camera: camera && center ? { center: [center.lng, center.lat], zoom: camera.getZoom() } : view.camera }]);
    setActiveId(id);
  };
  const close = (id: number) => {
    setExtents(({ [id]: gone, ...others }) => others);
    setViews(views.filter((v) => v.id !== id));
    if (id === activeId) setActiveId(views.find((v) => v.id !== id)!.id);
  };
  const link = () => {
    const leader = maps.current.get(view.id);
    if (!linked && leader) follow(leader);
    setLinked(!linked);
  };
  // Linked plots show what the active map's do, on a vertical scale that fits them all.
  const linkPlots = () => {
    if (!plotsLinked && view.plots) setViews(views.map((v) => ({ ...v, plots: view.plots })));
    setPlotsLinked(!plotsLinked);
  };
  const known = views.map((v) => extents[v.id]).filter((extent) => !!extent) as [number, number][];
  const yRange: [number, number] | undefined = plotsLinked && views.length > 1 && known.length
    ? [Math.min(...known.map((e) => e[0])), Math.max(...known.map((e) => e[1]))] : undefined;
  // With the time linked, a step moves all the maps.
  const step = (minutes: number) => {
    if (!timeLinked) return;
    // On top of the change of the active one, which is on its way.
    setViews((all) => all && all.map((v) => (v.id === view.id || v.recurrence ? v : { ...v, ranges: [shiftRange(v.ranges[0], minutes)] })));
  };
  const download = async () => {
    setExporting(true);
    try {
      const file = document.createElement('a');
      file.href = URL.createObjectURL(await fetchExport(ranges, constraints(graph), filters));
      file.download = `taxivis-${ranges[0].start.slice(0, 10)}.csv`;
      file.click();
      URL.revokeObjectURL(file.href);
    } catch (reason) {
      setError(`Cannot export: ${(reason as Error).message}`);
    } finally {
      setExporting(false);
    }
  };

  const editing = {
    graph, selection: view.selection, tool: view.tool, type,
    onGraph: (next: ViewState['graph']) => set({ graph: next }),
    onSelection: (selection: ViewState['selection']) => set({ selection }),
    onTool: (tool: ViewState['tool']) => set({ tool }),
  };
  const explored = maps.current.get(view.id);
  // A single day in view is said to be what it was: a holiday, its weather.
  const today = ranges.length === 1 && wholeDays(ranges[0]).count === 1 ? calendar.days.get(ranges[0].start.slice(0, 10)) : undefined;
  const like = describeDay(today);
  const temperature = today?.high !== undefined && today.low !== undefined ? `From ${Math.round(today.low)} to ${Math.round(today.high)} °C in Central Park` : null;
  return (
    <Dataset.Provider value={dataset}>
    <div className="app" data-findings={showFindings}>
      <header className="top">
        <h1>TaxiVis</h1>
        <p data-testid="period" title={`${describePeriods(ranges)}, New York time`}>
          {views.length > 1 && <b className="badge">{number}</b>}{describePeriods(ranges)}<small>New York time</small>
          {like && <small data-testid="day" title={temperature ?? undefined}>{like}</small>}
        </p>
        <span className="dataset">{count.format(meta.trips)} trips · {meta.years.join(', ')}</span>
        {views.length > 1 && (
          <div className="seg" role="group" aria-label="Link the maps">
            <button type="button" aria-pressed={linked} title="The maps move and zoom together" onClick={link}>Link position</button>
            <button type="button" aria-pressed={timeLinked} title="The step buttons ◄ ► move the time of every map" onClick={() => setTimeLinked(!timeLinked)}>
              Link time
            </button>
            <button type="button" aria-pressed={plotsLinked} title="The plots of every map show the same attribute, on the same vertical scale" onClick={linkPlots}>
              Link plots
            </button>
          </div>
        )}
        <button type="button" disabled={views.length >= MOST_VIEWS} title="Open another map beside this one, to compare" onClick={add}>Add map</button>
        <button
          type="button" aria-pressed={showFindings} title="What the selection amounts to and where to look, beside the maps"
          onClick={() => setShowFindings(!showFindings)}
        >
          Findings
        </button>
        <button
          type="button" title="Copy a link that opens this view: time, regions, filters, maps and plots"
          onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => setError('Cannot copy: copy the address instead'))}
        >
          {copied ? 'Link copied' : 'Copy link'}
        </button>
        <button type="button" disabled={exporting || !summary?.total} title="Download the selected trips as a CSV file" onClick={download}>
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </header>
      <aside className="side">
        {views.length > 1 && <p className="target">Controls of map <b>{number}</b><small>click a map to choose it</small></p>}
        <TimeControls
          key={view.id} ranges={ranges} recurrence={view.recurrence} years={meta.years} initialDay={meta.initialDay}
          onChange={(next, from) => query(view.id, next, from)} onStep={step} onExplore={setExploration}
        />
        <RegionTools {...editing} onType={(next) => set({ type: next })} />
        <Filters filters={filters} onChange={(next) => set({ filters: next })} />
        <section className="panel" aria-label="Layers">
          <h2>Layers</h2>
          <div className="layers">
            <label className="switch"><input type="checkbox" checked={view.showTrips} onChange={(e) => set({ showTrips: e.target.checked })} />Trips</label>
            <label className="switch"><input type="checkbox" checked={view.showHeat} onChange={(e) => set({ showHeat: e.target.checked })} />Heat map</label>
            <label className="switch" title={meta.neighborhoods ? undefined : 'The server was started without the outlines of the neighborhoods'}>
              <input type="checkbox" checked={view.showHoods} disabled={!meta.neighborhoods} onChange={(e) => set({ showHoods: e.target.checked })} />
              Neighborhoods
            </label>
            <label className="switch" title={meta.streets ? 'Taxis along Manhattan’s streets' : 'The server was started without the street map'}>
              <input type="checkbox" checked={view.showRoutes} disabled={!meta.streets} onChange={(e) => set({ showRoutes: e.target.checked })} />
              Animation
            </label>
            <label className="switch"><input type="checkbox" checked={view.showBase} onChange={(e) => set({ showBase: e.target.checked })} />Base map</label>
          </div>
        </section>
      </aside>
      <div className="panes">
        {views.map((each, i) => (
          <MapPane
            key={each.id} view={each} number={i + 1} active={each.id === view.id} alone={views.length === 1} outlines={outlines} alert={error}
            findings={showFindings ? findings : null}
            yRange={yRange} onPlots={plot} onExtent={measure}
            onChange={change} onQuery={query} onSummary={summarize} onMap={register} onActivate={setActiveId} onClose={close} onExplore={setExploration}
          />
        ))}
      </div>
      {showFindings && <aside className="findings" aria-label="Findings" ref={setFindings} />}
      {exploration && explored && (
        <Explore
          exploration={exploration} graph={graph} filters={filters} ends={type} view={{ center: explored.getCenter(), zoom: explored.getZoom() }}
          onOpen={(range) => query(view.id, [range])} onClose={() => setExploration(null)}
        />
      )}
    </div>
    </Dataset.Provider>
  );
}
