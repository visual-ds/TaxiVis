import type { Constraint } from './regions';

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
