import { TripsLayer } from '@deck.gl/geo-layers';
import { ScatterplotLayer } from '@deck.gl/layers';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { AttributionControl, Map as MapLibre, NavigationControl, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import type { Routes, Trips } from './api';
import { showHeatMap } from './heat';
import { taxisAt } from './taxis';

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

function pointLayer(id: string, positions: Float32Array, color: typeof PICKUP, zoom: number, opacity: number) {
  return new ScatterplotLayer({
    id,
    data: { length: positions.length / 2, attributes: { getPosition: { value: positions, size: 2 } } },
    getFillColor: color,
    opacity,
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

/** What the animation asks of the map: the moment to draw. */
export interface MapHandle {
  setTime: (seconds: number) => void;
}

interface Props {
  ref?: Ref<MapHandle>;
  trips: Trips | null;
  routes: Routes | null; // of the animation, above the trips
  trail: number; // seconds of the way behind each taxi
  base: boolean; // whether streets and names are drawn
  heat: HTMLCanvasElement | null; // below the trips
  zoom: number;
  onZoom: (zoom: number) => void; // whole OpenStreetMap level
  onMap: (map: MapLibre | null) => void;
  view?: Camera; // where to start
  onView: (view: Camera) => void;
  children?: (map: MapLibre) => ReactNode; // drawn once the map exists
}

export function MapView({ ref, trips, routes, trail, base, heat, zoom, onZoom, onMap, view, onView, children }: Props) {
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
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right'); // the legend takes the top left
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
    if (!ready) return;
    const show = () => ready.setLayoutProperty('osm', 'visibility', base ? 'visible' : 'none');
    if (ready.style?._loaded) show();
    else ready.once('style.load', show);
    return () => { ready.off('style.load', show); };
  }, [ready, base]);

  // The animation redraws many times a second, so its clock is not React state.
  const shown = useRef({ trips, routes, trail, zoom, time: 0 });
  Object.assign(shown.current, { trips, routes, trail, zoom });
  const draw = useCallback(() => {
    const now = shown.current;
    const quiet = now.routes ? 0.12 : 1; // where the trips start and end stays behind the taxis that move
    const taxis = now.routes && taxisAt(now.routes, now.time);
    overlay.current?.setProps({
      layers: [
        ...(now.trips ? [
          pointLayer('pickups', now.trips.pickups, PICKUP, now.zoom, quiet),
          pointLayer('dropoffs', now.trips.dropoffs, DROPOFF, now.zoom, quiet),
        ] : []),
        ...(now.routes ? [new TripsLayer({
          id: 'routes',
          data: {
            length: now.routes.count,
            startIndices: now.routes.startIndices,
            attributes: {
              getPath: { value: now.routes.positions, size: 2 },
              getTimestamps: { value: now.routes.times, size: 1 },
              getColor: { value: now.routes.colors, size: 4 },
            },
          },
          _pathType: 'open',
          currentTime: now.time,
          trailLength: now.trail,
          fadeTrail: true,
          widthUnits: 'pixels',
          getWidth: 3,
          capRounded: true,
          jointRounded: true,
        })] : []),
        // Each taxi, at the head of its trail.
        ...(taxis ? [new ScatterplotLayer({
          id: 'taxis',
          data: { length: taxis.length, attributes: { getPosition: { value: taxis.positions, size: 2 }, getFillColor: { value: taxis.colors, size: 4 } } },
          getRadius: 4,
          radiusUnits: 'pixels',
          stroked: true,
          getLineColor: [255, 255, 255],
          getLineWidth: 1,
          lineWidthUnits: 'pixels',
        })] : []),
      ],
    });
  }, []);
  useEffect(draw, [draw, ready, trips, routes, trail, zoom]);
  useImperativeHandle(ref, () => ({
    setTime(seconds) {
      shown.current.time = seconds;
      draw();
    },
  }), [draw]);

  return (
    <>
      <div ref={container} className="map" data-testid="map" />
      {ready && children?.(ready)}
    </>
  );
}
