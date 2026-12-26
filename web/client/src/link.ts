import type { Filter, TimeRange } from './api';
import type { PlotState } from './Plots';
import type { Graph, RegionType } from './regions';
import type { Recurrence, ReferenceKind } from './time';

/** What a link brings back: the query, and how it is shown. */
export interface View {
  range?: TimeRange;
  recurrence?: Recurrence; // instead of the range
  reference?: ReferenceKind; // what it is compared with
  graph: Graph;
  filters: Filter[];
  type: RegionType;
  trips: boolean;
  heat: boolean;
  hoods?: boolean; // the neighborhoods layer
  routes?: boolean; // the animation
  straight?: boolean; // with trips off the street map
  relative?: boolean; // the heat map compares places
  flows?: boolean; // the neighborhoods show destinations
  base?: boolean; // streets and names; shown unless false
  all: boolean; // draw every trip
  map?: { center: [lon: number, lat: number]; zoom: number };
  plots?: PlotState;
}

/** The views side by side, which one the side bar edits, and whether they move together. */
export interface Link {
  views: View[];
  active: number;
  linked: boolean; // position and zoom
  timeLinked?: boolean; // steps in time
  plotsLinked?: boolean; // what the plots show, and their vertical scale
  findings?: boolean; // what was found, beside the maps; shown unless false
}

const VERSION = 2;

/** The part of the address after the #. */
export function writeLink(link: Link): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: VERSION, ...link }));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/;
const TYPES = ['pickup', 'dropoff', 'either'];
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numbers = (value: unknown, length?: number): value is number[] =>
  Array.isArray(value) && value.every(number) && (length === undefined || value.length === length);
const text = (value: unknown): value is string => typeof value === 'string';

function isView(view: View): boolean {
  const { range, recurrence, graph, filters, map, plots } = view;
  const ids = new Set<number>(graph.regions.map((r) => r.id));
  return (range === undefined || (TIME.test(range.start) && TIME.test(range.end)))
    && (recurrence === undefined || ((['years', 'months', 'weekdays', 'hours'] as const).every((key) => numbers(recurrence[key]))
      && (recurrence.kinds === undefined || (Array.isArray(recurrence.kinds) && recurrence.kinds.every((kind) => ['dry', 'rain', 'snow', 'holiday'].includes(kind))))))
    && graph.regions.every((r) => number(r.id) && number(r.group) && TYPES.includes(r.type) && r.points.length >= 3 && r.points.every((p) => numbers(p, 2)))
    && graph.links.every((l) => number(l.id) && number(l.group) && ids.has(l.from) && ids.has(l.to) && l.from !== l.to)
    && number(graph.nextId) && [...ids, ...graph.links.map((l) => l.id)].every((id) => id < graph.nextId)
    && filters.every((f) => text(f.attribute) && (f.min === undefined || number(f.min)) && (f.max === undefined || number(f.max)))
    && TYPES.includes(view.type) && [view.trips, view.heat, view.all].every((flag) => typeof flag === 'boolean')
    && (view.reference === undefined || ['none', 'around', 'before', 'years', 'alike'].includes(view.reference))
    && [view.hoods, view.routes, view.straight, view.relative, view.flows, view.base].every((flag) => flag === undefined || typeof flag === 'boolean')
    && (map === undefined || (numbers(map.center, 2) && number(map.zoom)))
    && (plots === undefined || (typeof plots.open === 'boolean' && ['series', 'histogram', 'scatter', 'why', 'unusual', 'similar', 'flows'].includes(plots.tab)
      && [plots.series, plots.bars].every((p) => text(p.attribute) && number(p.bins)) && text(plots.axes.x) && text(plots.axes.y)));
}

/** Whether a value read from somewhere else is a page of ours: links are typed and pasted, and histories are opened from files. */
export function isLink(link: Link): boolean {
  try {
    return Array.isArray(link.views) && link.views.length >= 1 && link.views.length <= 3 && link.views.every(isView)
      && Number.isInteger(link.active) && link.active >= 0 && link.active < link.views.length && typeof link.linked === 'boolean'
      && [link.timeLinked, link.plotsLinked, link.findings].every((flag) => flag === undefined || typeof flag === 'boolean');
  } catch {
    return false; // not of the shape of one
  }
}

/** Null unless the text is a whole link: they are typed and pasted by people. */
export function readLink(hash: string): Link | null {
  try {
    const binary = atob(hash.replace(/^#/, '').replaceAll('-', '+').replaceAll('_', '/'));
    const link = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    if (link.v === 1) return isView(link) ? { views: [link], active: 0, linked: true } : null; // from before there were several maps
    return link.v === VERSION && isLink(link) ? link : null;
  } catch {
    return null; // not a link of ours
  }
}
