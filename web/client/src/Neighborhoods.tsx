import type { ExpressionSpecification, GeoJSONSource, Map as MapLibre, MapLayerMouseEvent } from 'maplibre-gl';
import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NeighborhoodCounts } from './api';
import { approx, Dataset, describeUsual, versus } from './estimate';
import type { LatLon, RegionType } from './regions';

/** One hue, from few trips to many; neighborhoods without trips are not filled. */
export const NEIGHBORHOOD_RAMP = ['#efedf5', '#9e9ac8', '#4a1486'];
/** Against what is usual: from far fewer trips, through grey for the same, to far more. */
export const VERSUS_RAMP = ['#8c510a', '#d8b365', '#f0f0f0', '#5ab4ac', '#01665e'];
const SHARE: ExpressionSpecification = ['coalesce', ['feature-state', 'share'], 0];
const BY_TRIPS: ExpressionSpecification = ['case', ['>', SHARE, 0],
  ['interpolate', ['linear'], SHARE, 0, NEIGHBORHOOD_RAMP[0], 0.5, NEIGHBORHOOD_RAMP[1], 1, NEIGHBORHOOD_RAMP[2]], 'rgba(0, 0, 0, 0)'];
const CHANGE: ExpressionSpecification = ['coalesce', ['feature-state', 'change'], 0];
const BY_CHANGE: ExpressionSpecification = ['case', ['boolean', ['feature-state', 'known'], false],
  ['interpolate', ['linear'], CHANGE, -1, VERSUS_RAMP[0], -0.5, VERSUS_RAMP[1], 0, VERSUS_RAMP[2], 0.5, VERSUS_RAMP[3], 1, VERSUS_RAMP[4]], 'rgba(0, 0, 0, 0)'];
// A change that could be chance stays faint.
const CLEAR_CHANGE: ExpressionSpecification = ['case', ['boolean', ['feature-state', 'notable'], false], 0.85, 0.25];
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
export function outlineOf(feature: GeoJSON.Feature): LatLon[] {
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
      map.addLayer({ id: 'hoods-fill', type: 'fill', source: 'hoods', paint: { 'fill-opacity': 0.7, 'fill-color': BY_TRIPS } });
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
  // With a reference, each neighborhood against what it usually has.
  const compared = !destinations && counts?.usual ? counts : null;
  const usualOf = (each: number) => {
    const [median, low, high] = [compared?.usual?.median[each], compared?.usual?.low[each], compared?.usual?.high[each]];
    return median != null && low != null && high != null ? { median, low, high } : null;
  };
  // Where there is usually a handful of trips, a few more or fewer are a large share of them: those are not compared.
  const comparable = (each: number) => (usualOf(each)?.median ?? 0) >= FEW * sampleRate;
  useEffect(() => {
    const paint = () => {
      const most = Math.max(1, ...(shown ?? []));
      outlines.features.forEach((_, each) => {
        const usual = usualOf(each);
        const against = usual && compared && comparable(each) ? versus(compared.estimates[each], compared.margins[each], usual) : null;
        map.setFeatureState({ source: 'hoods', id: each }, {
          share: (shown?.[each] ?? 0) / most,
          known: !!against,
          change: Math.max(-1, Math.min(1, against?.change ?? 0)),
          notable: against?.notable ?? false,
        });
      });
      if (!map.getLayer('hoods-fill')) return;
      map.setPaintProperty('hoods-fill', 'fill-color', compared ? BY_CHANGE : BY_TRIPS);
      map.setPaintProperty('hoods-fill', 'fill-opacity', compared ? CLEAR_CHANGE : 0.7);
      // Hatched: with trips, but too few to tell. In a sample, a handful says little about a neighborhood.
      const few = (shown ?? []).flatMap((n, each) => {
        if (compared) return !comparable(each) && (n > 0 || (usualOf(each)?.median ?? 0) > 0) ? [each] : [];
        return sampleRate > 1 && n > 0 && n < FEW ? [each] : [];
      });
      map.setFilter('hoods-few', ['in', ['id'], ['literal', few]]);
    };
    if (map.getSource('hoods')) paint();
    else map.once('sourcedata', paint);
    return () => { map.off('sourcedata', paint); };
  }, [map, outlines, shown, compared, sampleRate]);

  useEffect(() => {
    if (id === undefined || !map.getSource('hoods')) return;
    map.setFeatureState({ source: 'hoods', id }, { over: true });
    return () => {
      if (map.style && map.getSource('hoods')) map.setFeatureState({ source: 'hoods', id }, { over: false });
    };
  }, [map, id]);

  if (!over) return null;
  const leaving = going?.from === over.id ? going.counts.reduce((sum, each) => sum + each, 0) : null;
  // Towards the middle of the map, so that it is never cut by its edge.
  const { clientWidth: wide, clientHeight: tall } = map.getContainer();
  const place = {
    ...(over.x > wide / 2 ? { right: wide - over.x + 14 } : { left: over.x + 14 }),
    ...(over.y > tall / 2 ? { bottom: tall - over.y + 14 } : { top: over.y + 14 }),
  };
  return createPortal(
    <div className="tip" role="tooltip" style={place}>
      <p>{String(outlines.features[over.id].properties?.name)}</p>
      {destinations
        ? <div><strong>{leaving === null ? '…' : approx(leaving * sampleRate, sampleRate > 1 ? undefined : 0)}</strong>pickups, dropped off in the coloured ones</div>
        : <div><strong>{approx(counts?.estimates[over.id] ?? 0, counts?.margins[over.id] ?? 0)}</strong>{NOUN[ends]}</div>}
      {compared && (() => {
        const usual = usualOf(over.id);
        if (!usual) return <p>No usual value: too few times to compare with</p>;
        if (!comparable(over.id)) return <p>Usually {describeUsual(usual)}: too few trips to compare</p>;
        return <p>{versus(compared.estimates[over.id], compared.margins[over.id], usual).text} · usually {describeUsual(usual)}</p>;
      })()}
      {sampleRate > 1 && !destinations && !compared && (counts?.counts[over.id] ?? 0) < FEW && <p>Only {counts?.counts[over.id] ?? 0} in the data: too few to compare</p>}
      <p>Double-click to make it a region</p>
    </div>,
    map.getContainer(),
  );
}

/** The outline of one neighborhood, brought out over the map and its trips while something points at it. */
export function PlaceOutline({ map, feature, tone = 'ink' }: { map: MapLibre; feature: GeoJSON.Feature; tone?: 'ink' | 'pickup' | 'dropoff' }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    map.on('move', again);
    return () => { map.off('move', again); };
  }, [map]);
  const rings = (feature.geometry as GeoJSON.MultiPolygon).coordinates.map((polygon) => polygon[0]);
  const path = rings.map((ring) => `M${ring.map(([lon, lat]) => {
    const point = map.project([lon, lat]);
    return `${point.x} ${point.y}`;
  }).join('L')}Z`).join('');
  return createPortal(<svg className="spot" data-tone={tone} aria-hidden="true"><path d={path} /></svg>, map.getContainer());
}
