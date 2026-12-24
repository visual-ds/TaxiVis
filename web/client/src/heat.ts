import type { CanvasSource, Map as MapLibre } from 'maplibre-gl';

// The area of the server's heat maps, as in the desktop application.
const [SOUTH, WEST, HEIGHT, WIDTH] = [40.5641, -74.0591, 0.293033, 0.335083];

/** Draws a heat map just above the base map, or removes it. Returns what cancels it if the map is not ready yet. */
export function showHeatMap(map: MapLibre, canvas: HTMLCanvasElement | null): (() => void) | undefined {
  const update = () => {
    if (map.getLayer('heat')) map.removeLayer('heat');
    if (map.getSource<CanvasSource>('heat')) map.removeSource('heat');
    if (!canvas) return;
    const [north, east] = [SOUTH + HEIGHT, WEST + WIDTH];
    map.addSource('heat', {
      type: 'canvas', canvas, animate: false,
      coordinates: [[WEST, north], [east, north], [east, SOUTH], [WEST, SOUTH]],
    });
    // Under the neighborhoods, when they are shown.
    map.addLayer({ id: 'heat', type: 'raster', source: 'heat', paint: { 'raster-fade-duration': 0 } }, map.getLayer('hoods-fill') ? 'hoods-fill' : undefined);
  };
  if (map.style?._loaded) {
    update();
    return undefined;
  }
  map.once('style.load', update);
  return () => { map.off('style.load', update); };
}
