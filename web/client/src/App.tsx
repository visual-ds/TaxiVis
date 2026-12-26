import type { Map as MapLibre } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchDays, fetchExport, fetchMeta, fetchNeighborhoods, type DayInfo, type Meta, type TimeRange } from './api';
import { Ask, type Answered } from './Ask';
import { applyReading, askQuestion, boundsOf, describeCurrent, nameOf, type Asked } from './asking';
import { Explore } from './Explore';
import { Dataset } from './estimate';
import { Filters } from './Filters';
import { History } from './History';
import { readLink, writeLink, type Link } from './link';
import { MapPane, type Summary } from './MapPane';
import { outlineOf } from './Neighborhoods';
import { AT_FIRST } from './Plots';
import { RegionTools } from './RegionTools';
import { constraints, type LatLon } from './regions';
import { dayRange, describeDay, describePeriods, shiftRange, wholeDays, type Recurrence } from './time';
import { TimeControls, type Exploration } from './TimeControls';
import { asks, back, loadTrail, look, LOOKED_AT, merge, NO_TRAIL, readTrail, storeTrail, trailKey, visit, withFound, withNote, type Step, type Trail } from './trail';
import { asked, byZone, newView, restoreView, saveView, type ViewState } from './view';

const count = new Intl.NumberFormat('en-US');
const MOST_VIEWS = 3;
const BY_ZONE = 'These trips are known by the zone they start and end in, not by point: there is nothing to draw within a zone';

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
  // Beside the maps: what was found, or the history of the analysis. It can be put away to give them the room.
  const [column, setColumn] = useState<'findings' | 'history' | null>('findings');
  const [findings, setFindings] = useState<HTMLElement | null>(null);
  // The queries the analysis stopped at, kept by the browser for this data.
  const [trail, setTrail] = useState<Trail>(NO_TRAIL);
  const [kept, setKept] = useState<string | null>(null); // where
  const [writing, setWriting] = useState<number | null>(null); // the step whose note is being written
  const [restored, setRestored] = useState(0); // times a step was brought back
  // A question in words and the query it was read into, with the one before it to go back to.
  const [inquiry, setInquiry] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [answered, setAnswered] = useState<(Answered & { view: number; before: Asked; after: string }) | null>(null);

  useEffect(() => {
    // What each day was like comes with the data set: a link may choose days by it.
    Promise.all([fetchMeta(), fetchDays().catch(() => ({ weather: false, days: [] as DayInfo[] }))]).then(
      ([loaded, known]) => {
        // A link brings back the views it was copied from.
        const saved = readLink(location.hash);
        const day = dayRange(loaded.initialDay);
        const days = new Map(known.days.map((each) => [each.day, each]));
        // Trips known by zone are shown by zone from the start.
        const shown = (view: ViewState) => (loaded.zones ? byZone(view) : view);
        const first = saved ? saved.views.map((view, i) => shown(restoreView(view, i + 1, day, days))) : [shown({ ...newView(1, day), showHoods: !!loaded.zones })];
        setMeta(loaded);
        setCalendar({ weather: known.weather, days });
        setViews(first);
        setActiveId((saved?.active ?? 0) + 1);
        setLinked(saved?.linked ?? true);
        setTimeLinked(saved?.timeLinked ?? false);
        setPlotsLinked(saved?.plotsLinked ?? false);
        setColumn(saved?.findings === false ? null : 'findings');
        // The history goes on from where it was: a page that asks what a step asked is at that step.
        const where = trailKey(loaded);
        setTrail(back(loadTrail(where), { views: first.map(saveView), active: saved?.active ?? 0, linked: saved?.linked ?? true }));
        setKept(where);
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
  const link = useMemo((): Link | null => views && {
    views: views.map(saveView), active: Math.max(0, views.findIndex((view) => view.id === activeId)), linked, timeLinked, plotsLinked,
    ...(column === null && { findings: false }),
  }, [views, activeId, linked, timeLinked, plotsLinked, column]);
  useEffect(() => {
    if (!link) return;
    history.replaceState(null, '', `#${writeLink(link)}`);
    setCopied(false);
  }, [link]);

  // The history of the analysis. A query that stays on screen becomes a step of it, reached from the step
  // there was; one the analysis has been at before is that step again.
  const page = useRef(link);
  page.current = link;
  const here = trail.steps.find((step) => step.id === trail.current);
  const asking = useMemo(() => link && asks(link), [link]);
  const stepAsks = useMemo(() => (here ? asks(here.link) : null), [here?.link]);
  useEffect(() => {
    if (!asking || !kept || asking === stepAsks) return;
    const timer = setTimeout(() => setTrail((all) => visit(all, page.current!, Date.now())), LOOKED_AT);
    return () => clearTimeout(timer);
  }, [asking, stepAsks, kept]);
  // The step keeps how the page looks while it is on screen, and what its maps find once their queries answer.
  useEffect(() => {
    if (link && asking === stepAsks) setTrail((all) => look(all, link));
  }, [link, asking, stepAsks]);
  useEffect(() => {
    if (!views || !asking || asking !== stepAsks) return;
    const found = views.map((view) => {
      const said = summaries[view.id]?.said;
      return said && said.of === asked(view) ? said.found : null;
    });
    if (found.some(Boolean)) setTrail((all) => withFound(all, found));
  }, [views, summaries, asking, stepAsks]);
  // Kept at every change, and taken from another window of the same data when that one changes it.
  useEffect(() => {
    if (kept) storeTrail(kept, trail);
  }, [kept, trail]);
  useEffect(() => {
    if (!kept) return;
    const adopt = (event: StorageEvent) => {
      if (event.key !== kept) return;
      const theirs = readTrail(event.newValue);
      setTrail((mine) => ({ ...theirs, current: theirs.steps.some((step) => step.id === mine.current) ? mine.current : null }));
    };
    window.addEventListener('storage', adopt);
    return () => window.removeEventListener('storage', adopt);
  }, [kept]);

  const dataset = useMemo(() => (meta ? { ...meta, ...calendar } : null), [meta, calendar]);
  // The neighborhoods by name: what a question can speak of, and what is said of the query when one is asked.
  const places = useMemo(
    () => new Map((outlines?.features ?? []).map((feature): [string, LatLon[]] => [String(feature.properties?.name), outlineOf(feature)])), [outlines],
  );
  const latest = useRef(views);
  latest.current = views;
  if (!views || !meta || !dataset || !link) return <div className="app">{error && <div className="notice error" role="alert">{error}</div>}</div>;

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
  const linkPosition = () => {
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
  // Back to a step: its page, in the maps there are, so that they do not start again.
  const go = (step: Step) => {
    let next = Math.max(...views.map((v) => v.id)) + 1;
    const day = dayRange(meta.initialDay);
    const pages = step.link.views.map((saved, i) => restoreView(saved, views[i]?.id ?? next++, day, calendar.days)).map((each) => (meta.zones ? byZone(each) : each));
    setViews(pages);
    setActiveId(pages[Math.min(step.link.active, pages.length - 1)].id);
    setLinked(step.link.linked);
    setTimeLinked(step.link.timeLinked ?? false);
    setPlotsLinked(step.link.plotsLinked ?? false);
    setExploration(null);
    setRestored(restored + 1);
    setTrail({ ...trail, current: step.id });
    // Each map where the step left it, without the others following.
    moving.current.following = true;
    for (const each of pages) if (each.camera) maps.current.get(each.id)?.jumpTo(each.camera);
    moving.current.following = false;
  };
  // What the analyst writes is of the query on screen: it is a step from now, however long it has been there.
  const write = () => {
    const now = visit(trail, link, Date.now());
    setTrail(now);
    setWriting(now.current);
    setColumn('history');
  };
  // A question in words: read by the server's language model into a query, checked here and drawn in the map
  // in hand. The step of that query says what was asked.
  const ask = async (question: string) => {
    const id = view.id;
    setInquiry({ busy: true, error: null });
    try {
      const reading = await askQuestion(question, describeCurrent(view, places));
      const target = latest.current?.find((each) => each.id === id);
      if (!target) return setInquiry({ busy: false, error: null }); // its map was closed meanwhile
      const known = {
        outlines: places, years: meta.years, days: calendar.days, weather: calendar.weather, cardTips: meta.cardTips,
        zones: !!meta.zones, services: !!meta.services?.length,
      };
      const { patch, problems } = applyReading(reading, target, known, target.plots ?? AT_FIRST);
      const changed = Object.keys(patch).length > 0;
      const next = { ...target, ...patch };
      const before = Object.fromEntries(Object.keys(patch).map((key) => [key, target[key as keyof Asked]])) as unknown as Asked;
      setAnswered({ question, reading, problems, changed, view: id, before, after: asked(next) });
      setInquiry({ busy: false, error: null });
      if (!changed) return;
      const pages = latest.current!.map((each) => (each.id === id ? next : each));
      setViews(pages);
      if (patch.ranges) setRestored((times) => times + 1); // the controls of the time start again from it
      const bounds = patch.graph && boundsOf(patch.graph);
      if (bounds) maps.current.get(id)?.fitBounds(bounds, { padding: 80, maxZoom: 13, duration: 0 });
      setTrail((all) => {
        const now = visit(all, { ...link, views: pages.map(saveView) }, Date.now());
        const step = now.steps.find((each) => each.id === now.current);
        return step && !step.note ? withNote(now, step.id, `Asked: “${question}”`) : now;
      });
    } catch (reason) {
      setInquiry({ busy: false, error: (reason as Error).message });
    }
  };
  const answeredHere = answered && views.find((each) => each.id === answered.view);
  const unask = () => {
    if (!answered || !answeredHere) return;
    change(answered.view, answered.before);
    setRestored(restored + 1);
    setAnswered(null);
  };
  const explored = maps.current.get(view.id);
  // A single day in view is said to be what it was: a holiday, its weather.
  const today = ranges.length === 1 && wholeDays(ranges[0]).count === 1 ? calendar.days.get(ranges[0].start.slice(0, 10)) : undefined;
  const like = describeDay(today);
  const temperature = today?.high !== undefined && today.low !== undefined ? `From ${Math.round(today.low)} to ${Math.round(today.high)} °C in Central Park` : null;
  return (
    <Dataset.Provider value={dataset}>
    <div className="app" data-findings={column !== null}>
      <header className="top">
        <h1>TaxiVis</h1>
        <p data-testid="period" title={`${describePeriods(ranges)}, New York time`}>
          {views.length > 1 && <b className="badge">{number}</b>}{describePeriods(ranges)}<small>New York time</small>
          {like && <small data-testid="day" title={temperature ?? undefined}>{like}</small>}
        </p>
        {/* Beside other maps the bar has no room for it. */}
        {views.length === 1 && <span className="dataset">{count.format(meta.trips)} trips · {meta.years.join(', ')}</span>}
        {views.length > 1 && (
          <div className="seg" role="group" aria-label="Link the maps">
            <button type="button" aria-pressed={linked} title="The maps move and zoom together" onClick={linkPosition}>Link position</button>
            <button type="button" aria-pressed={timeLinked} title="The step buttons ◄ ► move the time of every map" onClick={() => setTimeLinked(!timeLinked)}>
              Link time
            </button>
            <button type="button" aria-pressed={plotsLinked} title="The plots of every map show the same attribute, on the same vertical scale" onClick={linkPlots}>
              Link plots
            </button>
          </div>
        )}
        <Ask
          available={!!meta.ask} busy={inquiry.busy} error={inquiry.error} answered={answered}
          undoable={!!answered && !!answeredHere && asked(answeredHere) === answered.after} onAsk={ask} onBack={unask}
        />
        <button type="button" disabled={views.length >= MOST_VIEWS} title="Open another map beside this one, to compare" onClick={add}>Add map</button>
        <button
          type="button" aria-pressed={column === 'findings'} title="What the selection amounts to and where to look, beside the maps"
          onClick={() => setColumn(column === 'findings' ? null : 'findings')}
        >
          Findings
        </button>
        <button
          type="button" aria-pressed={column === 'history'}
          title="The queries this analysis stopped at, with what each found and your notes: go back to one, or take them away"
          onClick={() => setColumn(column === 'history' ? null : 'history')}
        >
          History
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
          key={`${view.id} ${restored}`} ranges={ranges} recurrence={view.recurrence} years={meta.years} initialDay={meta.initialDay}
          onChange={(next, from) => query(view.id, next, from)} onStep={step} onExplore={setExploration}
        />
        <RegionTools {...editing} onType={(next) => set({ type: next })} zoned={!!meta.zones} nameOf={meta.zones ? (region) => nameOf(region.points, places) : undefined} />
        <Filters filters={filters} onChange={(next) => set({ filters: next })} />
        <section className="panel" aria-label="Layers">
          <h2>Layers</h2>
          <div className="layers">
            <label className="switch" title={meta.zones ? BY_ZONE : undefined}>
              <input type="checkbox" checked={view.showTrips} disabled={!!meta.zones} onChange={(e) => set({ showTrips: e.target.checked })} />Trips
            </label>
            <label className="switch" title={meta.zones ? BY_ZONE : undefined}>
              <input type="checkbox" checked={view.showHeat} disabled={!!meta.zones} onChange={(e) => set({ showHeat: e.target.checked })} />Heat map
            </label>
            <label className="switch" title={meta.neighborhoods ? undefined : 'The server was started without the outlines of the neighborhoods'}>
              <input type="checkbox" checked={view.showHoods} disabled={!meta.neighborhoods} onChange={(e) => set({ showHoods: e.target.checked })} />
              {meta.zones ? 'Zones' : 'Neighborhoods'}
            </label>
            <label className="switch" title={meta.zones ? BY_ZONE : meta.streets ? 'Taxis along Manhattan’s streets' : 'The server was started without the street map'}>
              <input type="checkbox" checked={view.showRoutes} disabled={!meta.streets || !!meta.zones} onChange={(e) => set({ showRoutes: e.target.checked })} />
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
            findings={column === 'findings' ? findings : null} note={asking === stepAsks && here ? here.note : null} onNote={write}
            yRange={yRange} onPlots={plot} onExtent={measure}
            onChange={change} onQuery={query} onSummary={summarize} onMap={register} onActivate={setActiveId} onClose={close} onExplore={setExploration}
          />
        ))}
      </div>
      {column === 'findings' && <aside className="findings" aria-label="Findings" ref={setFindings} />}
      {column === 'history' && (
        <aside className="findings" aria-label="History">
          <History
            trail={trail} writing={writing} onWriting={setWriting} onGo={go}
            onNote={(id, note) => setTrail((all) => withNote(all, id, note))} onOpen={(steps) => setTrail((all) => merge(all, steps))}
            onClear={() => setTrail(NO_TRAIL)}
          />
        </aside>
      )}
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
