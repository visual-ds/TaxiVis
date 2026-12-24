import type { ExpressionSpecification, GeoJSONSource, Map as MapLibre, MapLayerMouseEvent } from 'maplibre-gl';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RegionType } from './regions';

/** One hue, from few trips to many; neighborhoods without trips are not filled. */
export const NEIGHBORHOOD_RAMP = ['#efedf5', '#9e9ac8', '#4a1486'];
const NOUN: Record<RegionType, string> = { pickup: 'pickups', dropoff: 'dropoffs', either: 'trips inside' };

interface Props {
  map: MapLibre;
  outlines: GeoJSON.FeatureCollection;
  counts: number[] | null; // in the order of the outlines
  ends: RegionType;
}

/** Colours each neighborhood by its trips, under the trips themselves, and names the one under the pointer. */
export function NeighborhoodLayer({ map, outlines, counts, ends }: Props) {
  const [over, setOver] = useState<{ id: number; x: number; y: number } | null>(null);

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
    const move = (event: MapLayerMouseEvent) => {
      const id = event.features?.[0]?.id;
      setOver(typeof id === 'number' ? { id, x: event.point.x, y: event.point.y } : null);
    };
    const leave = () => setOver(null);
    map.on('mousemove', 'hoods-fill', move);
    map.on('mouseleave', 'hoods-fill', leave);
    return () => {
      map.off('style.load', add);
      map.off('mousemove', 'hoods-fill', move);
      map.off('mouseleave', 'hoods-fill', leave);
      if (!map.style) return; // the map went first
      for (const layer of ['hoods-line', 'hoods-fill']) if (map.getLayer(layer)) map.removeLayer(layer);
      if (map.getSource<GeoJSONSource>('hoods')) map.removeSource('hoods');
    };
  }, [map, outlines]);

  useEffect(() => {
    const paint = () => {
      const most = Math.max(1, ...(counts ?? []));
      outlines.features.forEach((_, id) => map.setFeatureState({ source: 'hoods', id }, { share: (counts?.[id] ?? 0) / most }));
    };
    if (map.getSource('hoods')) paint();
    else map.once('sourcedata', paint);
    return () => { map.off('sourcedata', paint); };
  }, [map, outlines, counts]);

  const id = over?.id;
  useEffect(() => {
    if (id === undefined || !map.getSource('hoods')) return;
    map.setFeatureState({ source: 'hoods', id }, { over: true });
    return () => {
      if (map.style && map.getSource('hoods')) map.setFeatureState({ source: 'hoods', id }, { over: false });
    };
  }, [map, id]);

  if (!over) return null;
  return createPortal(
    <div className="tip" role="tooltip" style={{ left: over.x + 14, top: over.y + 14 }}>
      <p>{String(outlines.features[over.id].properties?.name)}</p>
      <strong>{(counts?.[over.id] ?? 0).toLocaleString('en-US')}</strong>{NOUN[ends]}
    </div>,
    map.getContainer(),
  );
}
