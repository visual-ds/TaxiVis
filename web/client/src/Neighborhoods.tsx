import type { ExpressionSpecification, GeoJSONSource, Map as MapLibre, MapLayerMouseEvent } from 'maplibre-gl';
import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NeighborhoodCounts } from './api';
import { approx, Dataset } from './estimate';
import type { LatLon, RegionType } from './regions';

/** One hue, from few trips to many; neighborhoods without trips are not filled. */
export const NEIGHBORHOOD_RAMP = ['#efedf5', '#9e9ac8', '#4a1486'];
const NOUN: Record<RegionType, string> = { pickup: 'pickups', dropoff: 'dropoffs', either: 'trips inside' };

interface Props {
  map: MapLibre;
  outlines: GeoJSON.FeatureCollection;
  counts: NeighborhoodCounts | null; // in the order of the outlines
  ends: RegionType;
  /** With it, the neighborhood under the pointer colours the others by where its pickups are dropped off. */
  destinations?: (origin: number, signal: AbortSignal) => Promise<number[]>;
  onRegion: (outline: LatLon[]) => void; // a double click makes a region of a neighborhood
}

/** The largest outline of a neighborhood, as the points of a region. */
function outlineOf(feature: GeoJSON.Feature): LatLon[] {
  const rings = (feature.geometry as GeoJSON.MultiPolygon).coordinates.map((polygon) => polygon[0]);
  const ring = rings.reduce((longest, each) => (each.length > longest.length ? each : longest));
  const [first, last] = [ring[0], ring[ring.length - 1]];
  const open = first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring;
  return open.map(([lon, lat]) => [lat, lon]);
}

// Under this many trips in the data, a neighborhood is hatched: its colour says little.
const FEW = 10;

/** Diagonal lines, for the neighborhoods with too few trips to tell. */
function hatch(): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  const context = canvas.getContext('2d')!;
  context.strokeStyle = 'rgb(22 25 29 / 55%)';
  context.lineWidth = 1;
  for (const offset of [-8, 0, 8]) {
    context.beginPath();
    context.moveTo(offset, 8);
    context.lineTo(offset + 8, 0);
    context.stroke();
  }
  return context.getImageData(0, 0, 8, 8);
}

/** Colours each neighborhood by its trips, under the trips themselves, and names the one under the pointer. */
export function NeighborhoodLayer({ map, outlines, counts, ends, destinations, onRegion }: Props) {
  const [over, setOver] = useState<{ id: number; x: number; y: number } | null>(null);
  const [going, setGoing] = useState<{ from: number; counts: number[] } | null>(null);
  const id = over?.id;
  const { sampleRate } = useContext(Dataset);

  useEffect(() => {
    const add = () => {
      map.addSource('hoods', { type: 'geojson', data: outlines });
      const share: ExpressionSpecification = ['coalesce', ['feature-state', 'share'], 0];
      map.addLayer({
        id: 'hoods-fill', type: 'fill', source: 'hoods',
        paint: {
          'fill-opacity': 0.7,
          'fill-color': ['case', ['>', share, 0],
            ['interpolate', ['linear'], share, 0, NEIGHBORHOOD_RAMP[0], 0.5, NEIGHBORHOOD_RAMP[1], 1, NEIGHBORHOOD_RAMP[2]], 'rgba(0, 0, 0, 0)'],
        },
      });
      if (!map.hasImage('hatch')) map.addImage('hatch', hatch());
      map.addLayer({ id: 'hoods-few', type: 'fill', source: 'hoods', filter: ['==', ['id'], -1], paint: { 'fill-pattern': 'hatch' } });
      map.addLayer({
        id: 'hoods-line', type: 'line', source: 'hoods',
        paint: {
          'line-color': '#16191d',
          'line-opacity': ['case', ['boolean', ['feature-state', 'over'], false], 1, 0.3],
          'line-width': ['case', ['boolean', ['feature-state', 'over'], false], 2, 0.6],
        },
      });
    };
    if (map.style?._loaded) add();
    else map.once('style.load', add);
    const found = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]?.id;
      return typeof feature === 'number' ? feature : null;
    };
    const move = (event: MapLayerMouseEvent) => {
      const feature = found(event);
      setOver(feature === null ? null : { id: feature, x: event.point.x, y: event.point.y });
    };
    const leave = () => setOver(null);
    const twice = (event: MapLayerMouseEvent) => {
      const feature = found(event);
      if (feature === null) return;
      event.preventDefault(); // no zoom
      onRegion(outlineOf(outlines.features[feature]));
    };
    map.on('mousemove', 'hoods-fill', move);
    map.on('mouseleave', 'hoods-fill', leave);
    map.on('dblclick', 'hoods-fill', twice);
    return () => {
      map.off('style.load', add);
      map.off('mousemove', 'hoods-fill', move);
      map.off('mouseleave', 'hoods-fill', leave);
      map.off('dblclick', 'hoods-fill', twice);
      if (!map.style) return; // the map went first
      for (const layer of ['hoods-line', 'hoods-few', 'hoods-fill']) if (map.getLayer(layer)) map.removeLayer(layer);
      if (map.getSource<GeoJSONSource>('hoods')) map.removeSource('hoods');
    };
  }, [map, outlines, onRegion]);

  // Where the trips of the one under the pointer go. The last answer stays until the next one.
  useEffect(() => {
    if (!destinations || id === undefined) return;
    const controller = new AbortController();
    destinations(id, controller.signal).then((answer) => setGoing({ from: id, counts: answer }), () => {});
    return () => controller.abort();
  }, [destinations, id]);

  const flows = destinations ? (going && id !== undefined ? going.counts : []) : null;
  const shown = flows ?? counts?.counts ?? null;
  useEffect(() => {
    const paint = () => {
      const most = Math.max(1, ...(shown ?? []));
      outlines.features.forEach((_, each) => map.setFeatureState({ source: 'hoods', id: each }, { share: (shown?.[each] ?? 0) / most }));
      // In a sample, a handful of trips says little about a neighborhood.
      const few = sampleRate > 1 && shown ? shown.flatMap((n, each) => (n > 0 && n < FEW ? [each] : [])) : [];
      if (map.getLayer('hoods-few')) map.setFilter('hoods-few', ['in', ['id'], ['literal', few]]);
    };
    if (map.getSource('hoods')) paint();
    else map.once('sourcedata', paint);
    return () => { map.off('sourcedata', paint); };
  }, [map, outlines, shown, sampleRate]);

  useEffect(() => {
    if (id === undefined || !map.getSource('hoods')) return;
    map.setFeatureState({ source: 'hoods', id }, { over: true });
    return () => {
      if (map.style && map.getSource('hoods')) map.setFeatureState({ source: 'hoods', id }, { over: false });
    };
  }, [map, id]);

  if (!over) return null;
  const leaving = going?.from === over.id ? going.counts.reduce((sum, each) => sum + each, 0) : null;
  return createPortal(
    <div className="tip" role="tooltip" style={{ left: over.x + 14, top: over.y + 14 }}>
      <p>{String(outlines.features[over.id].properties?.name)}</p>
      {destinations
        ? <div><strong>{leaving === null ? '…' : approx(leaving * sampleRate, sampleRate > 1 ? undefined : 0)}</strong>pickups, dropped off in the coloured ones</div>
        : <div><strong>{approx(counts?.estimates[over.id] ?? 0, counts?.margins[over.id] ?? 0)}</strong>{NOUN[ends]}</div>}
      {sampleRate > 1 && !destinations && (counts?.counts[over.id] ?? 0) < FEW && <p>Only {counts?.counts[over.id] ?? 0} in the data: too few to compare</p>}
      <p>Double-click to make it a region</p>
    </div>,
    map.getContainer(),
  );
}
