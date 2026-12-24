import { ScatterplotLayer } from '@deck.gl/layers';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { AttributionControl, Map as MapLibre, NavigationControl, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Trips } from './api';
import { showHeatMap } from './heat';

setWorkerUrl(workerUrl);

export const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#e4e3df' } },
    // Grey and light, so the trips stand out.
    { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -1, 'raster-brightness-min': 0.3, 'raster-opacity': 0.6 } },
  ],
};

// MapLibre counts zoom levels for 512-pixel tiles, one below OpenStreetMap's.
export const ZOOM_OFFSET = 1;

const PICKUP: [number, number, number, number] = [26, 77, 128, 204];
const DROPOFF: [number, number, number, number] = [255, 51, 26, 204];

function pointLayer(id: string, positions: Float32Array, color: typeof PICKUP, zoom: number) {
  return new ScatterplotLayer({
    id,
    data: { length: positions.length / 2, attributes: { getPosition: { value: positions, size: 2 } } },
    getFillColor: color,
    getRadius: Math.min(5, Math.max(1.3, 3 * 2 ** (zoom - 15))),
    radiusUnits: 'pixels',
    updateTriggers: { getRadius: zoom },
  });
}

/** MapLibre's zoom, one below OpenStreetMap's. */
export interface Camera {
  center: [lon: number, lat: number];
  zoom: number;
}

interface Props {
  trips: Trips | null;
  heat: HTMLCanvasElement | null; // below the trips
  zoom: number;
  onZoom: (zoom: number) => void; // whole OpenStreetMap level
  onMap: (map: MapLibre | null) => void;
  view?: Camera; // where to start
  onView: (view: Camera) => void;
  children?: (map: MapLibre) => ReactNode; // drawn once the map exists
}

export function MapView({ trips, heat, zoom, onZoom, onMap, view, onView, children }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const overlay = useRef<MapboxOverlay>(null);
  const [ready, setReady] = useState<MapLibre | null>(null);
  const start = useRef(view);

  useEffect(() => {
    const map = new MapLibre({
      container: container.current!,
      style: STYLE,
      center: start.current?.center ?? [-73.978, 40.757], // most of Manhattan, as in the desktop application
      zoom: start.current?.zoom ?? 12 - ZOOM_OFFSET,
      dragRotate: false,
      pitchWithRotate: false,
      boxZoom: false, // Shift selects several regions
      attributionControl: false,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'top-left');
    map.addControl(new AttributionControl({ compact: false }), 'bottom-left');
    const deck = new MapboxOverlay({ layers: [] });
    map.addControl(deck);
    overlay.current = deck;
    setReady(map);
    onMap(map);
    map.on('zoomend', () => onZoom(Math.floor(map.getZoom() + ZOOM_OFFSET + 1e-6)));
    map.on('moveend', () => {
      const { lng, lat } = map.getCenter();
      onView({ center: [Number(lng.toFixed(5)), Number(lat.toFixed(5))], zoom: Number(map.getZoom().toFixed(2)) });
    });
    return () => {
      overlay.current = null;
      setReady(null);
      onMap(null);
      map.remove();
    };
  }, [onZoom, onMap, onView]);

  useEffect(() => (ready ? showHeatMap(ready, heat) : undefined), [ready, heat]);

  useEffect(() => {
    overlay.current?.setProps({
      layers: trips
        ? [pointLayer('pickups', trips.pickups, PICKUP, zoom), pointLayer('dropoffs', trips.dropoffs, DROPOFF, zoom)]
        : [],
    });
  }, [trips, zoom]);

  return (
    <>
      <div ref={container} className="map" data-testid="map" />
      {ready && children?.(ready)}
    </>
  );
}
