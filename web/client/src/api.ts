import type { Constraint, GroupedConstraint, RegionType } from './regions';

export interface Meta {
  trips: number;
  initialDay: string; // yyyy-mm-dd
  firstDay: string;
  lastDay: string;
  years: number[];
  neighborhoods: boolean; // whether the server has their outlines
  streets: boolean; // and the street map, for the animation
  sampleRate: number; // the data keeps one trip in so many; 1 when it has them all
  cardTips: boolean; // tips are only recorded for card trips
  ask?: boolean; // the server has a language model to read questions in words with
  zones?: boolean; // the trips are known by the zone they start and end in, not by point
  services?: { id: number; name: string }[]; // of those trips: yellow taxis, Uber, Lyft; none when they are all of one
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
  total: number; // in the data
  drawn: number;
  estimate: number; // of the real trips, when the data is a sample
  margin: number; // half its 95% interval
  pickups: Float32Array; // longitude, latitude pairs
  dropoffs: Float32Array;
}

export async function checked(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new Error(body?.error ?? `The server answered ${response.status}`);
}

export async function fetchMeta(): Promise<Meta> {
  return (await checked(await fetch('/api/meta'))).json();
}

/** A day is of one kind: a holiday, whatever its weather; else of snow, of rain or dry. */
export type DayKind = 'dry' | 'rain' | 'snow' | 'holiday';

/** What a day was like. */
export interface DayInfo {
  day: string; // 2012-10-29
  kind?: DayKind; // not known without its weather, unless it is a holiday
  holiday?: string; // its name
  rain?: number; // millimeters of precipitation
  snow?: number; // millimeters of snow that fell
  high?: number; // degrees Celsius
  low?: number;
}

/** Every day of the data, and whether the server has their weather. */
export async function fetchDays(): Promise<{ weather: boolean; days: DayInfo[] }> {
  return (await checked(await fetch('/api/days'))).json();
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
  const [estimate, margin] = new Float64Array(buffer, 8, 2);
  return {
    total,
    drawn,
    estimate,
    margin,
    pickups: new Float32Array(buffer, 24, drawn * 2),
    dropoffs: new Float32Array(buffer, 24 + drawn * 8, drawn * 2),
  };
}

/** What to plot; attributes are named as in the server. */
export type PlotRequest =
  | { plot: 'series' | 'histogram'; attribute: string; bins: number; tips?: 'card' | 'all'; reference?: TimeRange[][] }
  | { plot: 'scatter'; x: string; y: string; tips?: 'card' | 'all' };

/** Values are estimates of the real trips; `margins` are half their 95% intervals, null when the trips are too few to tell. */
/** What each value usually is, from the reference of the request: null where too few periods tell. */
export interface UsualSeries {
  median: (number | null)[];
  low: (number | null)[];
  high: (number | null)[];
}

/** How many periods of the reference were asked for, and how many have trips. */
export interface References {
  asked: number;
  used: number; // those with trips
  needed: number; // fewer do not say what is usual
}

interface Series {
  group: number;
  values: number[];
  margins?: (number | null)[];
  usual?: UsualSeries;
}

/** Group -1 holds every trip, when there are no regions; with `compare`, 1 is the first range. */
export type PlotData =
  | { plot: 'series'; start: number; end: number; width: number; groups: Series[]; tips?: 'card' | 'all'; references?: References } // seconds
  | { plot: 'histogram'; low: number; high: number; groups: Series[]; tips?: 'card' | 'all' }
  | {
      plot: 'scatter'; total: number; drawn: number; xRange: [number, number]; yRange: [number, number]; tips?: 'card' | 'all';
      groups: { group: number; x: number[]; y: number[] }[];
    };

export async function fetchPlot(
  ranges: TimeRange[], constraints: GroupedConstraint[], filters: Filter[], compare: boolean, request: PlotRequest, signal: AbortSignal,
): Promise<PlotData> {
  const body = JSON.stringify({ ranges, constraints, filters, compare, ...request });
  return (await checked(await fetch('/api/aggregate', { method: 'POST', body, signal }))).json();
}

export interface HeatMap {
  trips: number; // in the data
  estimate: number; // of the real trips
  margin: number;
  busiest: number; // real trips of the busiest spot, a square of about 15 m: the top of the relative scale
  canvas: HTMLCanvasElement;
}

/** `step` skips pixels, for small maps. With `relative`, colours compare each place with the busiest instead of counting trips per hour. */
export async function fetchHeatMap(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], ends: RegionType, step: number, relative: boolean, signal: AbortSignal,
): Promise<HeatMap> {
  const body = JSON.stringify({ ranges, constraints, filters, ends, step, relative });
  const buffer = await (await checked(await fetch('/api/heatmap', { method: 'POST', body, signal }))).arrayBuffer();
  const [trips, side] = new Uint32Array(buffer, 0, 2);
  const [estimate, margin, busiest] = new Float64Array(buffer, 8, 3);
  const palette = new Uint32Array(buffer, 32, 256);
  const positions = new Uint8Array(buffer, 32 + 1024);
  const image = new ImageData(side, side);
  const pixels = new Uint32Array(image.data.buffer);
  positions.forEach((position, i) => { pixels[i] = palette[position]; });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return { trips, estimate, margin, busiest, canvas };
}

/** The selected trips as a CSV file, like the desktop application's. */
export async function fetchExport(ranges: TimeRange[], constraints: Constraint[], filters: Filter[]): Promise<Blob> {
  const body = JSON.stringify({ ranges, constraints, filters });
  return (await checked(await fetch('/api/export', { method: 'POST', body }))).blob();
}

export async function fetchNeighborhoods(): Promise<GeoJSON.FeatureCollection> {
  return (await checked(await fetch('/api/neighborhoods'))).json();
}

/** Trips of each neighborhood, in the order of the outlines: those in the data, and the estimates of the real ones with their margins. */
export interface NeighborhoodCounts {
  counts: number[];
  estimates: number[];
  margins: number[];
  usual?: UsualSeries; // with a reference
  references?: References;
}

/** With `either`, the trips that start and end in the neighborhood. */
export async function fetchNeighborhoodCounts(
  ranges: TimeRange[], constraints: Constraint[], filters: Filter[], ends: RegionType, reference: TimeRange[][] | null, signal: AbortSignal,
): Promise<NeighborhoodCounts> {
  const body = JSON.stringify({ ranges, constraints, filters, ends, ...(reference && { reference }) });
  return (await checked(await fetch('/api/neighborhoods', { method: 'POST', body, signal }))).json();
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

/** A neighborhood during some hours whose trips are far from what is usual there. */
export interface UnusualStretch {
  place: number; // its position among the neighborhoods
  name: string;
  ends: 'pickup' | 'dropoff'; // which end of the trips is counted
  start: number; // seconds since the epoch
  end: number;
  trips: number; // the real trips, and half their 95% interval
  margin: number | null;
  usual: { median: number; low: number; high: number };
  beyond: number; // ordinary deviations from the usual median
  // The neighborhood hour by hour over the whole range, with what is usual in each.
  series: { values: number[]; median: (number | null)[]; low: (number | null)[]; high: (number | null)[] };
}

export interface Unusual {
  start: number; // of the range looked at, in seconds since the epoch
  hours: number;
  clock: boolean; // the clock changes in the range, so its hours are not compared
  found: number; // stretches in all; `stretches` has the largest differences
  stretches: UnusualStretch[];
  references: References;
}

/**
 * Where and when a range of whole hours is far from what is usual in the comparable times of `reference`: of every
 * trip, by neighborhood, whatever the regions and filters.
 */
export async function fetchUnusual(range: TimeRange, ends: RegionType, reference: TimeRange[][], signal: AbortSignal): Promise<Unusual> {
  const body = JSON.stringify({ ...range, ends, reference });
  return (await checked(await fetch('/api/unusual', { method: 'POST', body, signal }))).json();
}

/** A day of the data, by how much it is like the one asked about. */
export interface SimilarDay {
  start: number; // seconds since the epoch
  alike: number; // the share of trips the two have in common, neighborhood by neighborhood and hour by hour
  trips: number; // the real trips
  series: number[]; // of the whole city, hour by hour
}

export interface Similar {
  start: number; // of the day asked about, in seconds since the epoch
  hours: number;
  trips: number;
  ceiling: number; // what two samples of that same day would have in common: no day can be more alike
  looked: number; // days compared
  series: number[];
  days: SimilarDay[]; // the most alike first
}

/** The days of the data most like a range of whole days of up to a week: of every trip, whatever the regions and filters. */
export async function fetchSimilar(range: TimeRange, ends: RegionType, signal: AbortSignal): Promise<Similar> {
  const body = JSON.stringify({ ...range, ends });
  return (await checked(await fetch('/api/similar', { method: 'POST', body, signal }))).json();
}

/** The trips of a selection from each neighborhood to each other, for those with most of them. */
export interface Flows {
  trips: number; // of the selection, in the data
  places: { place: number; name: string }[]; // the busiest first
  // By rows from each origin, in the order of `places`; one more row, and one more in each row, for everywhere else.
  counts: number[][]; // in the data
  estimates: number[][]; // the real trips, and half their 95% intervals
  margins: number[][];
}

export async function fetchFlows(ranges: TimeRange[], constraints: Constraint[], filters: Filter[], signal: AbortSignal): Promise<Flows> {
  const body = JSON.stringify({ ranges, constraints, filters });
  return (await checked(await fetch('/api/flows', { method: 'POST', body, signal }))).json();
}

/** What tells the trips of a selection apart: where they start or end, when, how they were paid, or an attribute of them. */
export type WhyBy = 'pickup' | 'dropoff' | 'time' | 'service' | 'card' | 'distance' | 'fare' | 'duration' | 'passengers';

/** A part of a selection whose share of its trips is far from the usual one, with what to add to the query to have it. */
export interface WhyPart {
  trips: number; // its real trips, and half their 95% interval
  margin: number | null;
  usual: { median: number; low: number; high: number }; // what they usually are
  share: number; // of the trips of the selection
  usualShare: { median: number; low: number; high: number };
  excess: number; // real trips over what its usual share of the selection would be; negative when under
  beyond: number; // ordinary deviations of its share from the usual one
  place?: number; // a neighborhood, by its position among them
  name?: string;
  start?: number; // a time within the range, in seconds since the epoch
  end?: number;
  filter?: Filter; // limits on an attribute
}

export interface WhyDimension {
  by: WhyBy;
  looked: number; // parts with trips enough to say anything of them
  found: number; // those that stand apart; `parts` has the largest
  times: number; // comparable times they were counted in
  width?: number; // of the slots a range is cut into to tell its hours apart, in seconds; 0 when it is too short or too long for any
  parts: WhyPart[];
}

export interface Why {
  trips: { value: number; margin: number | null; data: number }; // of the whole selection: real, and those in the data
  usual: { median: number; low: number; high: number } | null;
  references: References;
  dimensions: WhyDimension[];
}

/**
 * Why a selection of one time range is far from what is usual in the comparable times of `reference`: the parts of
 * it that changed more, or less, than the whole, by each way of telling its trips apart in `by`.
 */
export async function fetchWhy(
  range: TimeRange, constraints: Constraint[], filters: Filter[], reference: TimeRange[][], by: WhyBy[], signal: AbortSignal,
): Promise<Why> {
  const body = JSON.stringify({ ...range, constraints, filters, reference, by });
  return (await checked(await fetch('/api/why', { method: 'POST', body, signal }))).json();
}
