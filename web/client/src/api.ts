import type { Constraint, GroupedConstraint, RegionType } from './regions';

export interface Meta {
  trips: number;
  initialDay: string; // yyyy-mm-dd
  firstDay: string;
  lastDay: string;
  years: number[];
  neighborhoods: boolean; // whether the server has their outlines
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

/** `step` skips pixels, for small maps. */
export async function fetchHeatMap(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], ends: RegionType, step: number, signal: AbortSignal,
): Promise<HeatMap> {
  const body = JSON.stringify({ ranges, constraints, filters, ends, step });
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
