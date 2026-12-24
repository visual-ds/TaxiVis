import type { Filter, TimeRange } from './api';
import type { PlotState } from './Plots';
import type { Graph, RegionType } from './regions';
import type { Recurrence } from './time';

/** What a link brings back: the query, and how it is shown. */
export interface View {
  range?: TimeRange;
  recurrence?: Recurrence; // instead of the range
  graph: Graph;
  filters: Filter[];
  type: RegionType;
  trips: boolean;
  heat: boolean;
  hoods?: boolean; // the neighborhoods layer
  all: boolean; // draw every trip
  map?: { center: [lon: number, lat: number]; zoom: number };
  plots?: PlotState;
}

const VERSION = 1;

/** The part of the address after the #. */
export function writeLink(view: View): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: VERSION, ...view }));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/;
const TYPES = ['pickup', 'dropoff', 'either'];
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numbers = (value: unknown, length?: number): value is number[] =>
  Array.isArray(value) && value.every(number) && (length === undefined || value.length === length);
const text = (value: unknown): value is string => typeof value === 'string';

/** Null unless the text is a whole view: links are typed and pasted by people. */
export function readLink(hash: string): View | null {
  try {
    const binary = atob(hash.replace(/^#/, '').replaceAll('-', '+').replaceAll('_', '/'));
    const view = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    const { range, recurrence, graph, filters, map, plots } = view;
    const ids = new Set<number>(graph.regions.map((r: { id: number }) => r.id));
    const valid = view.v === VERSION
      && (range === undefined || (TIME.test(range.start) && TIME.test(range.end)))
      && (recurrence === undefined || ['years', 'months', 'weekdays', 'hours'].every((key) => numbers(recurrence[key])))
      && graph.regions.every((r: Graph['regions'][0]) =>
        number(r.id) && number(r.group) && TYPES.includes(r.type) && r.points.length >= 3 && r.points.every((p) => numbers(p, 2)))
      && graph.links.every((l: Graph['links'][0]) => number(l.id) && number(l.group) && ids.has(l.from) && ids.has(l.to) && l.from !== l.to)
      && number(graph.nextId) && [...ids, ...graph.links.map((l: { id: number }) => l.id)].every((id) => id < graph.nextId)
      && filters.every((f: Filter) => text(f.attribute) && (f.min === undefined || number(f.min)) && (f.max === undefined || number(f.max)))
      && TYPES.includes(view.type) && [view.trips, view.heat, view.all].every((flag) => typeof flag === 'boolean')
      && (view.hoods === undefined || typeof view.hoods === 'boolean')
      && (map === undefined || (numbers(map.center, 2) && number(map.zoom)))
      && (plots === undefined || (typeof plots.open === 'boolean' && ['series', 'histogram', 'scatter'].includes(plots.tab)
        && [plots.series, plots.bars].every((p) => text(p.attribute) && number(p.bins)) && text(plots.axes.x) && text(plots.axes.y)));
    return valid ? view : null;
  } catch {
    return null; // not a link of ours
  }
}
