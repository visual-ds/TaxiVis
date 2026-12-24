import { Map as MapLibre, type GeoJSONSource, type LngLatLike } from 'maplibre-gl';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { fetchHeatMap, type Filter, type HeatMap, type TimeRange } from './api';
import { approx, Dataset } from './estimate';
import { HeatLegend } from './HeatLegend';
import { showHeatMap } from './heat';
import { STYLE } from './MapView';
import { Plots, rangeColor } from './Plots';
import { centre, constraints, type Graph, type RegionType } from './regions';
import { nameRange, STEPS, steppedRanges } from './time';
import type { Exploration } from './TimeControls';

const MOST = 10; // colours to tell the ranges apart; browsers also limit how many maps can be drawn
const DEFAULT_STEPS: Record<number, number> = { 15: 4, 30: 2, 60: 2, 1440: 7, 10080: 4 }; // as on the desktop

interface Props {
  exploration: Exploration;
  graph: Graph;
  filters: Filter[];
  ends: RegionType; // of the trips, in the heat maps
  view: { center: LngLatLike; zoom: number };
  onOpen: (range: TimeRange) => void; // to query one of the ranges on the main map
  onClose: () => void;
}

/** The same query in several time ranges: a heat map of each, all with one scale and camera, and their plots together. */
export function Explore({ exploration, graph, filters, ends, view, onOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stepped = 'range' in exploration ? exploration : null;
  const [steps, setSteps] = useState(stepped ? DEFAULT_STEPS[stepped.step] : 0);
  const all = useMemo(
    () => ('range' in exploration ? steppedRanges(exploration.range, exploration.step, steps) : exploration.periods),
    [exploration, steps],
  );
  const ranges = useMemo(() => all.slice(0, MOST), [all]);
  useEffect(() => dialog.current!.showModal(), []);

  // Moving one map moves the others.
  const maps = useRef(new Set<MapLibre>());
  const camera = useRef(view);
  const following = useRef(false);
  const register = useCallback((map: MapLibre) => {
    maps.current.add(map);
    map.on('move', () => {
      if (following.current) return;
      camera.current = { center: map.getCenter(), zoom: map.getZoom() };
      following.current = true;
      for (const other of maps.current) if (other !== map) other.jumpTo(camera.current);
      following.current = false;
    });
    return () => { maps.current.delete(map); };
  }, []);

  // Hovering a map brings out its curve; the bars under the names compare the totals.
  const [hovered, setHovered] = useState<number | null>(null);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const report = useCallback((range: TimeRange, trips: number) => setTotals((old) => ({ ...old, [range.start + range.end]: trips })), []);
  const most = Math.max(1, ...ranges.map((r) => totals[r.start + r.end] ?? 0));
  const rows = ranges.length > 7 ? 2 : 1;
  const count = (n: number, noun: string) => (n ? [`${n} ${noun}${n > 1 ? 's' : ''}`] : []);
  const scope = [...count(graph.regions.length, 'region'), ...count(filters.length, 'filter')].join(', ') || 'All trips';

  return (
    <dialog ref={dialog} className="explore" aria-label="Time exploration" onClose={onClose}>
      <header className="top">
        <button type="button" onClick={() => dialog.current!.close()}>← Back to the map</button>
        <h2>Time exploration</h2>
        <p>
          {stepped ? `${ranges.length} × ${STEPS.find((s) => s.minutes === stepped.step)!.label}` : `${ranges.length} periods`}
          <small>{scope}</small>
        </p>
        {stepped && (
          <label>
            Steps
            <select aria-label="Steps" value={steps} onChange={(e) => setSteps(Number(e.target.value))}>
              {Array.from({ length: MOST - 1 }, (_, i) => <option key={i} value={i + 2}>{i + 2}</option>)}
            </select>
          </label>
        )}
        {all.length > MOST && <span role="status">Showing the first {MOST} of {all.length.toLocaleString('en-US')} periods</span>}
        <HeatLegend ends={ends} />
      </header>
      <div className="slices" style={{ '--columns': Math.ceil(ranges.length / rows) } as CSSProperties}>
        {ranges.map((range, i) => (
          <Slice
            key={i} range={range} color={rangeColor(i + 1)} graph={graph} filters={filters} ends={ends} camera={camera.current}
            register={register} share={(totals[range.start + range.end] ?? 0) / most} active={hovered === i}
            onTrips={report} onHover={(over) => setHovered(over ? i : null)} onOpen={() => { onOpen(range); dialog.current!.close(); }}
          />
        ))}
      </div>
      <Plots ranges={ranges} graph={graph} filters={filters} compare emphasis={hovered === null ? undefined : hovered + 1} />
      <small className="credit">Maps © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors</small>
    </dialog>
  );
}

interface SliceProps {
  range: TimeRange;
  color: string;
  graph: Graph;
  filters: Filter[];
  ends: RegionType;
  camera: Props['view'];
  register: (map: MapLibre) => () => void;
  share: number; // of the trips of the busiest range
  active: boolean;
  onTrips: (range: TimeRange, trips: number) => void;
  onHover: (over: boolean) => void;
  onOpen: () => void;
}

function Slice({ range, color, graph, filters, ends, camera, register, share, active, onTrips, onHover, onOpen }: SliceProps) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [heat, setHeat] = useState<HeatMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { sampleRate } = useContext(Dataset);

  useEffect(() => {
    const created = new MapLibre({
      container: container.current!, style: STYLE, center: camera.center, zoom: camera.zoom,
      dragRotate: false, pitchWithRotate: false, attributionControl: false,
    });
    created.touchZoomRotate.disableRotation();
    created.keyboard.disableRotation();
    const forget = register(created);
    setMap(created);
    return () => {
      forget();
      created.remove();
    };
  }, [register]); // the camera is only where it starts

  const { start, end } = range;
  useEffect(() => {
    const controller = new AbortController();
    setHeat(null);
    setError(null);
    fetchHeatMap([{ start, end }], constraints(graph), filters, ends, 2, false, controller.signal).then((loaded) => {
      setHeat(loaded);
      onTrips({ start, end }, loaded.trips);
    }, (reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [start, end, graph, filters, ends, onTrips]);

  useEffect(() => (map ? showHeatMap(map, heat?.canvas ?? null) : undefined), [map, heat]);
  useEffect(() => {
    if (!map || !graph.regions.length) return;
    const draw = () => {
      if (!map.getSource('regions')) {
        map.addSource('regions', { type: 'geojson', data: outlines(graph) });
        map.addLayer({ id: 'regions', type: 'line', source: 'regions', paint: { 'line-color': '#1d2329', 'line-width': 1.5 } });
      } else map.getSource<GeoJSONSource>('regions')!.setData(outlines(graph));
    };
    if (map.style?._loaded) draw();
    else map.once('style.load', draw);
    return () => { map.off('style.load', draw); };
  }, [map, graph]);

  return (
    <figure
      className="slice" aria-label={nameRange(range)} aria-busy={!heat && !error} data-active={active}
      style={{ '--color': color } as CSSProperties} onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}
    >
      <figcaption>
        <strong>{nameRange(range)}</strong>
        <button type="button" className="quiet" title="Query this time on the main map" onClick={onOpen}>Open</button>
        <span className="total"><i style={{ width: `${share * 100}%` }} /></span>
        <span>{error ?? (heat ? `${sampleRate > 1 ? approx(heat.estimate, heat.margin) : heat.trips.toLocaleString('en-US')} trips` : '…')}</span>
      </figcaption>
      <div ref={container} />
    </figure>
  );
}

/** Regions, and links as lines between their centres. */
function outlines(graph: Graph): GeoJSON.FeatureCollection {
  const line = (points: [number, number][]): GeoJSON.Feature => ({
    type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(([lat, lon]) => [lon, lat]) },
  });
  const middle = (id: number) => centre(graph.regions.find((r) => r.id === id)!.points);
  return {
    type: 'FeatureCollection',
    features: [
      ...graph.regions.map((r) => line([...r.points, r.points[0]])),
      ...graph.links.map((l) => line([middle(l.from), middle(l.to)])),
    ],
  };
}
