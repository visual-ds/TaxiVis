import type { Constraint, GroupedConstraint } from './regions';

export interface Meta {
  trips: number;
  initialDay: string; // yyyy-mm-dd
  firstDay: string;
  lastDay: string;
  years: number[];
}

/** New York wall-clock times, "yyyy-mm-ddThh:mm". */
export interface TimeRange {
  start: string;
  end: string;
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
  range: TimeRange, constraints: Constraint[], zoom: number | undefined, signal: AbortSignal,
): Promise<Trips> {
  const response = await checked(
    await fetch('/api/trips', { method: 'POST', body: JSON.stringify({ ...range, zoom, constraints }), signal }),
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

/** Group -1 holds every trip, when there are no regions. */
export type PlotData =
  | { plot: 'series'; start: number; end: number; width: number; groups: { group: number; values: number[] }[] } // seconds
  | { plot: 'histogram'; low: number; high: number; groups: { group: number; values: number[] }[] }
  | {
      plot: 'scatter'; total: number; drawn: number; xRange: [number, number]; yRange: [number, number];
      groups: { group: number; x: number[]; y: number[] }[];
    };

export async function fetchPlot(
  range: TimeRange, constraints: GroupedConstraint[], request: PlotRequest, signal: AbortSignal,
): Promise<PlotData> {
  const body = JSON.stringify({ ...range, constraints, ...request });
  return (await checked(await fetch('/api/aggregate', { method: 'POST', body, signal }))).json();
}
