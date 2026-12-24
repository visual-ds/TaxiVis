import { Map as MapLibre, type GeoJSONSource, type LngLatLike } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchHeatMap, type Filter, type HeatMap, type TimeRange } from './api';
import { HeatLegend } from './HeatLegend';
import { showHeatMap } from './heat';
import { STYLE } from './MapView';
import { plotColor, Plots } from './Plots';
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
  onClose: () => void;
}

/** The same query in several time ranges: a heat map of each, all with one scale and camera, and their plots together. */
export function Explore({ exploration, graph, filters, ends, view, onClose }: Props) {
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

  return (
    <dialog ref={dialog} className="explore" aria-label="Time exploration" onClose={onClose}>
      <header>
        <h2>Time exploration</h2>
        {stepped && (
          <label>
            Steps of {STEPS.find((s) => s.minutes === stepped.step)!.label}
            <select aria-label="Steps" value={steps} onChange={(e) => setSteps(Number(e.target.value))}>
              {Array.from({ length: MOST - 1 }, (_, i) => <option key={i} value={i + 2}>{i + 2}</option>)}
            </select>
          </label>
        )}
        {all.length > MOST && <span role="status">Showing the first {MOST} of {all.length.toLocaleString('en-US')} periods</span>}
        <HeatLegend ends={ends} />
        <small>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors</small>
        <button type="button" onClick={() => dialog.current!.close()}>Close</button>
      </header>
      <div className="slices" data-rows={ranges.length > 7 ? 2 : 1}>
        {ranges.map((range, i) => (
          <Slice key={i} range={range} color={plotColor(i + 1)} graph={graph} filters={filters} ends={ends} camera={camera.current} register={register} />
        ))}
      </div>
      <Plots ranges={ranges} graph={graph} filters={filters} compare />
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
}

function Slice({ range, color, graph, filters, ends, camera, register }: SliceProps) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [heat, setHeat] = useState<HeatMap | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    fetchHeatMap([{ start, end }], constraints(graph), filters, ends, 2, controller.signal).then(setHeat, (reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [start, end, graph, filters, ends]);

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
    <figure className="slice" aria-label={nameRange(range)} aria-busy={!heat && !error}>
      <figcaption>
        <i style={{ background: color }} />{nameRange(range)}
        <span>{error ?? (heat ? `${heat.trips.toLocaleString('en-US')} trips` : '…')}</span>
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
