import type { Constraint, GroupedConstraint, RegionType } from './regions';

export interface Meta {
  trips: number;
  initialDay: string; // yyyy-mm-dd
  firstDay: string;
  lastDay: string;
  years: number[];
  neighborhoods: boolean; // whether the server has their outlines
  streets: boolean; // and the street map, for the animation
}

/** New York wall-clock times, "yyyy-mm-ddThh:mm". */
export interface TimeRange {
  start: string;
  end: string;
}

/** A limit on an attribute of the histogram; without `min` or `max`, open on that side. */
export interface Filter {
  attribute: string;
  min?: number;
  max?: number;
}

export interface Trips {
  total: number;
  drawn: number;
  pickups: Float32Array; // longitude, latitude pairs
  dropoffs: Float32Array;
}

async function checked(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new Error(body?.error ?? `The server answered ${response.status}`);
}

export async function fetchMeta(): Promise<Meta> {
  return (await checked(await fetch('/api/meta'))).json();
}

/** `zoom` thins out large selections; leave it out to get every trip. */
export async function fetchTrips(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], zoom: number | undefined, signal: AbortSignal,
): Promise<Trips> {
  const response = await checked(
    await fetch('/api/trips', { method: 'POST', body: JSON.stringify({ ranges, zoom, constraints, filters }), signal }),
  );
  const buffer = await response.arrayBuffer();
  const [total, drawn] = new Uint32Array(buffer, 0, 2);
  return {
    total,
    drawn,
    pickups: new Float32Array(buffer, 8, drawn * 2),
    dropoffs: new Float32Array(buffer, 8 + drawn * 8, drawn * 2),
  };
}

/** What to plot; attributes are named as in the server. */
export type PlotRequest =
  | { plot: 'series' | 'histogram'; attribute: string; bins: number }
  | { plot: 'scatter'; x: string; y: string };

/** Group -1 holds every trip, when there are no regions; with `compare`, 1 is the first range. */
export type PlotData =
  | { plot: 'series'; start: number; end: number; width: number; groups: { group: number; values: number[] }[] } // seconds
  | { plot: 'histogram'; low: number; high: number; groups: { group: number; values: number[] }[] }
  | {
      plot: 'scatter'; total: number; drawn: number; xRange: [number, number]; yRange: [number, number];
      groups: { group: number; x: number[]; y: number[] }[];
    };

export async function fetchPlot(
  ranges: TimeRange[], constraints: GroupedConstraint[], filters: Filter[], compare: boolean, request: PlotRequest, signal: AbortSignal,
): Promise<PlotData> {
  const body = JSON.stringify({ ranges, constraints, filters, compare, ...request });
  return (await checked(await fetch('/api/aggregate', { method: 'POST', body, signal }))).json();
}

export interface HeatMap {
  trips: number;
  canvas: HTMLCanvasElement;
}

/** `step` skips pixels, for small maps. With `relative`, colours compare each place with the busiest instead of counting trips per hour. */
export async function fetchHeatMap(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], ends: RegionType, step: number, relative: boolean, signal: AbortSignal,
): Promise<HeatMap> {
  const body = JSON.stringify({ ranges, constraints, filters, ends, step, relative });
  const buffer = await (await checked(await fetch('/api/heatmap', { method: 'POST', body, signal }))).arrayBuffer();
  const [trips, side] = new Uint32Array(buffer, 0, 2);
  const palette = new Uint32Array(buffer, 8, 256);
  const positions = new Uint8Array(buffer, 8 + 1024);
  const image = new ImageData(side, side);
  const pixels = new Uint32Array(image.data.buffer);
  positions.forEach((position, i) => { pixels[i] = palette[position]; });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return { trips, canvas };
}

/** The selected trips as a CSV file, like the desktop application's. */
export async function fetchExport(ranges: TimeRange[], constraints: Constraint[], filters: Filter[]): Promise<Blob> {
  const body = JSON.stringify({ ranges, constraints, filters });
  return (await checked(await fetch('/api/export', { method: 'POST', body }))).blob();
}

export async function fetchNeighborhoods(): Promise<GeoJSON.FeatureCollection> {
  return (await checked(await fetch('/api/neighborhoods'))).json();
}

/** Trips of each neighborhood, in the order of the outlines; with `either`, those that start and end in it. */
export async function fetchNeighborhoodCounts(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], ends: RegionType, signal: AbortSignal,
): Promise<number[]> {
  const body = JSON.stringify({ ranges, constraints, filters, ends });
  return (await (await checked(await fetch('/api/neighborhoods', { method: 'POST', body, signal }))).json()).counts;
}

/** The ways of the trips along the streets, for deck.gl's trips layer. */
export interface Routes {
  selected: number; // trips in the selection
  count: number; // those with a route here
  straight: number; // of them, those drawn straight, off the street map
  startIndices: Uint32Array; // the first point of each route, and the end of the last
  positions: Float32Array; // longitude, latitude of every point
  times: Float32Array; // seconds since the start of the first range
  colors: Uint8Array; // of every point: from the pickup's blue to the dropoff's red
  start: number; // first and last time
  end: number;
}

const FROM = [26, 77, 128];
const TO = [255, 51, 26];

/** With `straight`, trips off the street map go in a straight line; without it, they are left out. */
export async function fetchRoutes(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], straight: boolean, signal: AbortSignal,
): Promise<Routes> {
  const body = JSON.stringify({ ranges, constraints, filters, straight, limit: 20000 });
  const buffer = await (await checked(await fetch('/api/routes', { method: 'POST', body, signal }))).arrayBuffer();
  const [selected, , count, alongStreets, points] = new Uint32Array(buffer, 0, 5);
  const sizes = new Uint32Array(buffer, 20, count);
  const times = new Float32Array(buffer, 20 + count * 4 + points * 8, points);
  const startIndices = new Uint32Array(count + 1);
  const colors = new Uint8Array(points * 4);
  let [start, end] = [Infinity, -Infinity];
  sizes.forEach((size, route) => {
    const first = startIndices[route];
    const last = (startIndices[route + 1] = first + size) - 1;
    start = Math.min(start, times[first]);
    end = Math.max(end, times[last]);
    for (let i = first; i <= last; ++i) {
      const progress = (times[i] - times[first]) / (times[last] - times[first]);
      for (let c = 0; c < 3; ++c) colors[i * 4 + c] = FROM[c] + (TO[c] - FROM[c]) * progress;
      colors[i * 4 + 3] = 255;
    }
  });
  if (!count) [start, end] = [0, 0];
  const positions = new Float32Array(buffer, 20 + count * 4, points * 2);
  return { selected, count, straight: count - alongStreets, startIndices, positions, times, colors, start, end };
}

/** Where the pickups of a neighborhood are dropped off: trips by neighborhood, in the order of the outlines. */
export async function fetchDestinations(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], origin: number, signal: AbortSignal,
): Promise<number[]> {
  const body = JSON.stringify({ ranges, constraints, filters, origin });
  return (await (await checked(await fetch('/api/neighborhoods', { method: 'POST', body, signal }))).json()).counts;
}
