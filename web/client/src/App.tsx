import type { Map as MapLibre } from 'maplibre-gl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchExport, fetchMeta, fetchNeighborhoods, type Meta, type TimeRange } from './api';
import { Explore } from './Explore';
import { approx, Dataset, describeUsual, versus } from './estimate';
import { Filters } from './Filters';
import { HeatLegend } from './HeatLegend';
import { readLink, writeLink } from './link';
import { MapPane, type Summary } from './MapPane';
import { NEIGHBORHOOD_RAMP, VERSUS_RAMP } from './Neighborhoods';
import { RegionTools } from './RegionTools';
import { constraints } from './regions';
import { dayRange, describePeriods, shiftRange, type Recurrence } from './time';
import { TimeControls, type Exploration } from './TimeControls';
import { newView, restoreView, saveView, type ViewState } from './view';

const count = new Intl.NumberFormat('en-US');
const MOST_VIEWS = 3;

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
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

  useEffect(() => {
    fetchMeta().then(
      (loaded) => {
        // A link brings back the views it was copied from.
        const saved = readLink(location.hash);
        const day = dayRange(loaded.initialDay);
        setMeta(loaded);
        setViews(saved ? saved.views.map((view, i) => restoreView(view, i + 1, day)) : [newView(1, day)]);
        setActiveId((saved?.active ?? 0) + 1);
        setLinked(saved?.linked ?? true);
        setTimeLinked(saved?.timeLinked ?? false);
        setPlotsLinked(saved?.plotsLinked ?? false);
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

  const hoods = views?.some((view) => view.showHoods) ?? false;
  useEffect(() => {
    if (!hoods || outlines) return;
    fetchNeighborhoods().then(setOutlines, (reason: Error) => setError(`Cannot load the neighborhoods: ${reason.message}`));
  }, [hoods, outlines]);

  // The address always leads back to what is on screen.
  useEffect(() => {
    if (!views) return;
    const link = { views: views.map(saveView), active: Math.max(0, views.findIndex((view) => view.id === activeId)), linked, timeLinked, plotsLinked };
    history.replaceState(null, '', `#${writeLink(link)}`);
    setCopied(false);
  }, [views, activeId, linked, timeLinked, plotsLinked]);

  if (!views || !meta) return <div className="app">{error && <div className="notice error" role="alert">{error}</div>}</div>;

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

  const hidden = summary?.total != null && summary.drawn != null && summary.drawn < summary.total;
  const sampled = meta.sampleRate > 1; // then what is shown are estimates of the real trips
  const comparing = view.reference !== 'none' && !view.recurrence && ranges.length === 1; // against what is usual
  const editing = {
    graph, selection: view.selection, tool: view.tool, type,
    onGraph: (next: ViewState['graph']) => set({ graph: next }),
    onSelection: (selection: ViewState['selection']) => set({ selection }),
    onTool: (tool: ViewState['tool']) => set({ tool }),
  };
  const explored = maps.current.get(view.id);
  return (
    <Dataset.Provider value={meta}>
    <div className="app">
      <header className="top">
        <h1>TaxiVis</h1>
        <p data-testid="period">{describePeriods(ranges)}<small>New York time</small></p>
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
          reference={view.reference} onReference={(reference) => set({ reference })}
          onChange={(next, from) => query(view.id, next, from)} onStep={step} onExplore={setExploration}
        />
        <RegionTools {...editing} onType={(next) => set({ type: next })} />
        <Filters filters={filters} onChange={(next) => set({ filters: next })} />
        <section className="panel" aria-label="Layers">
          <h2>Layers</h2>
          <div className="layer" data-on={view.showTrips}>
            <label className="switch"><input type="checkbox" checked={view.showTrips} onChange={(e) => set({ showTrips: e.target.checked })} />Trips</label>
            <span className="key"><i className="dot pickup" />Pickup<i className="dot dropoff" />Dropoff</span>
            <div className="status">
              {summary?.total != null && (
                <span data-testid="status">
                  {sampled ? `${approx(summary.estimate ?? 0, summary.margin)} trips`
                    : hidden ? `Showing ${count.format(summary.drawn!)} of ${count.format(summary.total)} trips` : `${count.format(summary.total)} trips`}
                </span>
              )}
              {!sampled && (hidden || view.showAll) && (
                <button type="button" className="quiet" onClick={() => set({ showAll: !view.showAll })}>{view.showAll ? 'Thin out' : 'Show all'}</button>
              )}
            </div>
            {sampled && (
              <div className="status" title={`The data keeps one trip in ${meta.sampleRate}, taken in order of pickup. Counts are estimates of all the trips, with the range that holds the real number 95 times in 100.`}>
                {summary?.total != null && (
                  <span data-testid="sampled">
                    {hidden ? `${count.format(summary.drawn!)} of ${count.format(summary.total)} in the data drawn` : `${count.format(summary.total)} in the data, 1 in ${meta.sampleRate}`}
                  </span>
                )}
                {(hidden || view.showAll) && (
                  <button type="button" className="quiet" onClick={() => set({ showAll: !view.showAll })}>{view.showAll ? 'Thin out' : 'Show all'}</button>
                )}
              </div>
            )}
            <div className="status versus" data-testid="usual" data-on={comparing}
              title="Against the same selection in the times chosen under Versus. Their usual range is the median and 3.5 robust deviations to each side, so that an odd one among them does not widen it. Above or below is only said when the whole margin is outside that range.">
              {!comparing ? 'Not compared with other times'
                : !summary?.references ? '…'
                  : !summary.usual ? `No usual value: ${summary.references.used} of ${summary.references.asked} times to compare with have trips`
                    : `${versus(summary.estimate ?? summary.total ?? 0, summary.margin, summary.usual).text} · usually ${describeUsual(summary.usual)}`}
            </div>
          </div>
          <div className="layer" data-on={view.showHeat}>
            <label className="switch"><input type="checkbox" checked={view.showHeat} onChange={(e) => set({ showHeat: e.target.checked })} />Heat map</label>
            <HeatLegend ends={type} relative={view.heatRelative} />
            <label className="option" title="Colours compare each place with the busiest one, instead of counting trips per hour">
              <input type="checkbox" checked={view.heatRelative} disabled={!view.showHeat} onChange={(e) => set({ heatRelative: e.target.checked })} />
              Relative to the busiest place
            </label>
          </div>
          <div className="layer" data-on={view.showHoods}>
            <label className="switch" title={meta.neighborhoods ? undefined : 'The server was started without the outlines of the neighborhoods'}>
              <input type="checkbox" checked={view.showHoods} disabled={!meta.neighborhoods} onChange={(e) => set({ showHoods: e.target.checked })} />
              Neighborhoods
            </label>
            {comparing && !view.hoodFlows ? (
              <span className="heat-legend" title="Strong colour: outside its usual range. Faint: within it, the difference could be chance. Hatched: usually too few trips to compare.">
                <span>{{ pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Trips inside' }[type]} against usual</span>
                <span>fewer<i style={{ background: `linear-gradient(90deg, ${VERSUS_RAMP.join(', ')})` }} />more</span>
              </span>
            ) : (
              <span className="heat-legend">
                <span>{view.hoodFlows ? 'Dropoffs of its pickups' : `${{ pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Trips inside' }[type]} in each`}</span>
                <span>
                  0<i style={{ background: `linear-gradient(90deg, ${NEIGHBORHOOD_RAMP.join(', ')})` }} />
                  <span data-testid="most">{summary?.most != null ? approx(summary.most, sampled ? undefined : 0) : 'most'}</span>
                </span>
              </span>
            )}
            <label className="option" title="Point at a neighborhood: the others are coloured by how many of its pickups they receive">
              <input type="checkbox" checked={view.hoodFlows} disabled={!view.showHoods} onChange={(e) => set({ hoodFlows: e.target.checked })} />
              Destinations of the one pointed at
            </label>
          </div>
          <div className="layer" data-on={view.showRoutes}>
            <label className="switch" title={meta.streets ? undefined : 'The server was started without the street map'}>
              <input type="checkbox" checked={view.showRoutes} disabled={!meta.streets} onChange={(e) => set({ showRoutes: e.target.checked })} />
              Animation
            </label>
            <span className="heat-legend">
              <span>Taxis along Manhattan's streets</span>
              <span>pickup<i style={{ background: 'linear-gradient(90deg, var(--pickup), var(--dropoff))' }} />dropoff</span>
            </span>
            <label className="option" title="Trips with an end off the street map, like those of the airports, in a straight line">
              <input
                type="checkbox" checked={view.straightRoutes} disabled={!view.showRoutes}
                onChange={(e) => set({ straightRoutes: e.target.checked })}
              />
              Outside Manhattan, in a straight line
            </label>
            <div className="status">
              {view.showRoutes && summary?.routed != null && summary.total != null && (
                <span data-testid="routed">
                  Animating {count.format(summary.routed)} of {count.format(summary.total)} trips
                  {!!summary.straight && `, ${count.format(summary.straight)} in a straight line`}
                </span>
              )}
            </div>
          </div>
          <div className="layer" data-on={view.showBase}>
            <label className="switch"><input type="checkbox" checked={view.showBase} onChange={(e) => set({ showBase: e.target.checked })} />Base map</label>
          </div>
        </section>
      </aside>
      <div className="panes">
        {views.map((each, i) => (
          <MapPane
            key={each.id} view={each} number={i + 1} active={each.id === view.id} alone={views.length === 1} outlines={outlines} alert={error}
            plotsLinked={plotsLinked && views.length > 1} yRange={yRange} onPlots={plot} onExtent={measure}
            onChange={change} onQuery={query} onSummary={summarize} onMap={register} onActivate={setActiveId} onClose={close}
          />
        ))}
      </div>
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
