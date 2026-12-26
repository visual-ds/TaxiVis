import { checked, type DayInfo, type Filter } from './api';
import { ATTRIBUTES, KINDS, LAYERS, SHOWS, VERSUS, type Current, type Reading } from './reading';
import { addLink, addRegion, EMPTY, isLinked, type Graph, type LatLon } from './regions';
import { recurrentRanges, type Recurrence } from './time';
import type { ViewState } from './view';

// A question in words becomes a query: the language model reads it into the parts the page has, and the page
// checks every part and draws it. The model never answers with numbers; whatever it says that the page cannot
// make a query of is left out, and said.

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === 'string');
const wholes = (value: unknown, low: number, high: number): value is number[] =>
  Array.isArray(value) && value.every((each) => Number.isInteger(each) && each >= low && each <= high);
const maybe = <T>(value: unknown, is: (given: unknown) => given is T): value is T | null => value === null || is(value);
const text = (value: unknown): value is string => typeof value === 'string';
const amount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Whether a value from the server has the shape of a reading: it comes from a model, so nothing is taken on trust. */
export function isReading(value: unknown): value is Reading {
  try {
    const { understood, time, places, filters, versus, show, layer, assumptions, cannot } = value as Reading;
    return text(understood)
      && ['keep', 'range', 'recurrent'].includes(time.kind) && maybe(time.start, text) && maybe(time.end, text)
      && maybe(time.years, (given): given is number[] => wholes(given, 1900, 2200)) && maybe(time.months, (given): given is number[] => wholes(given, 1, 12))
      && maybe(time.weekdays, (given): given is number[] => wholes(given, 0, 6)) && maybe(time.hours, (given): given is number[] => wholes(given, 0, 23))
      && maybe(time.kinds, (given): given is Reading['time']['kinds'] & object => strings(given) && given.every((kind) => (KINDS as readonly string[]).includes(kind)))
      && ['keep', 'set'].includes(places.kind) && maybe(places.from, strings) && maybe(places.to, strings) && maybe(places.either, strings)
      && ['keep', 'set'].includes(filters.kind)
      && (filters.list === null || (Array.isArray(filters.list) && filters.list.every((each) =>
        (ATTRIBUTES as readonly string[]).includes(each.attribute) && maybe(each.min, amount) && maybe(each.max, amount))))
      && (VERSUS as readonly string[]).includes(versus) && (SHOWS as readonly string[]).includes(show) && (LAYERS as readonly string[]).includes(layer)
      && Array.isArray(assumptions) && assumptions.every((each) => text(each.said) && text(each.taken)) && maybe(cannot, text);
  } catch {
    return false; // not of the shape of one
  }
}

/** A question read into a query by the server's language model. Throws what to tell whoever asked. */
export async function askQuestion(question: string, current: Current, signal?: AbortSignal): Promise<Reading> {
  const answer = await (await checked(await fetch('/api/ask', { method: 'POST', body: JSON.stringify({ question, current }), signal }))).json();
  if (!isReading(answer?.reading)) throw new Error('What came back was not a query');
  return answer.reading;
}

/** The neighborhood a region is the outline of, if it is one. */
export function nameOf(points: LatLon[], outlines: Map<string, LatLon[]>): string | null {
  for (const [name, outline] of outlines) {
    if (outline.length === points.length && outline.every((point, i) => point[0] === points[i][0] && point[1] === points[i][1])) return name;
  }
  return null;
}

/** What the model is told of the query on screen: its time, its regions by the name of their neighborhood, its filters. */
export function describeCurrent(view: Pick<ViewState, 'ranges' | 'recurrence' | 'graph' | 'filters' | 'reference'>, outlines: Map<string, LatLon[]>): Current {
  const { graph } = view;
  const named = new Map(graph.regions.map((region) => [region.id, nameOf(region.points, outlines)]));
  const known = (ids: number[]) => [...new Set(ids.map((id) => named.get(id)).filter((name): name is string => !!name))];
  const alone = graph.regions.filter((region) => !isLinked(graph, region.id));
  return {
    time: view.recurrence ? { ...view.recurrence, kinds: view.recurrence.kinds ?? [] } : view.ranges[0],
    places: {
      from: known([...graph.links.map((link) => link.from), ...alone.filter((region) => region.type === 'pickup').map((region) => region.id)]),
      to: known([...graph.links.map((link) => link.to), ...alone.filter((region) => region.type === 'dropoff').map((region) => region.id)]),
      either: known(alone.filter((region) => region.type === 'either').map((region) => region.id)),
      drawn: [...named.values()].filter((name) => !name).length,
    },
    filters: view.filters,
    versus: view.reference,
  };
}

/** What the page knows that a reading is checked against. */
export interface Known {
  outlines: Map<string, LatLon[]>; // of the neighborhoods, by name
  years: number[]; // with trips
  days: ReadonlyMap<string, DayInfo>; // what each day was like
  weather: boolean;
  cardTips: boolean;
  zones: boolean; // the trips are known by zone, not by point
  services: boolean; // and are of several services
}

/** The parts of a view a question can change. */
export type Asked = Pick<ViewState, 'ranges' | 'recurrence' | 'graph' | 'selection' | 'filters' | 'reference' | 'plots' | 'showTrips' | 'showHeat' | 'showHoods'>;

/**
 * The view a reading asks for, from the one on screen, and what of the reading could not be made part of it. A
 * part that cannot be drawn is left as it was.
 */
export function applyReading(reading: Reading, view: Asked, known: Known, plots: NonNullable<ViewState['plots']>): { patch: Partial<Asked>; problems: string[] } {
  const patch: Partial<Asked> = {};
  const problems: string[] = [];

  const { time } = reading;
  if (time.kind === 'range') {
    if (time.start && time.end && TIME.test(time.start) && TIME.test(time.end) && time.start < time.end) {
      const years = [Number(time.start.slice(0, 4)), Number(time.end.slice(0, 4))];
      if (years[0] > Math.max(...known.years) || years[1] < Math.min(...known.years)) problems.push(`The data has no trips of ${years[0]}`);
      else Object.assign(patch, { ranges: [{ start: time.start, end: time.end }], recurrence: null });
    } else problems.push('The time could not be read');
  } else if (time.kind === 'recurrent') {
    const years = (time.years?.length ? time.years : known.years).filter((year) => known.years.includes(year));
    const kinds = (time.kinds ?? []).filter((kind) => known.weather || kind === 'holiday');
    const recurrence: Recurrence = {
      years, months: time.months?.length ? time.months : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], weekdays: time.weekdays ?? [], hours: time.hours ?? [],
      ...(kinds.length > 0 && { kinds }),
    };
    const ranges = years.length ? recurrentRanges(recurrence, known.days) : [];
    if (!years.length) problems.push(`The data has no trips of ${(time.years ?? []).join(', ')}`);
    else if ((time.kinds?.length ?? 0) > kinds.length) problems.push('The weather of the days is not known here');
    else if (!ranges.length) problems.push('No day of the data is like that');
    else if (ranges.length > 5000) problems.push('That is too many times at once: name fewer years, months or hours');
    else Object.assign(patch, { ranges, recurrence });
  }

  const { places } = reading;
  if (places.kind === 'set') {
    const lower = new Map([...known.outlines.keys()].map((name) => [name.toLowerCase(), name]));
    const found = (names: string[] | null) => [...new Set(names ?? [])].flatMap((given) => {
      const name = lower.get(given.trim().toLowerCase());
      if (!name) problems.push(`No neighborhood is called “${given}”`);
      return name ? [name] : [];
    });
    const [from, to, either] = [found(places.from), found(places.to), found(places.either)];
    if (!known.outlines.size) problems.push('The server has no neighborhoods to make regions of');
    else {
      // The trips from each of the ones to each of the others, when both are named: regions alone are alternatives.
      let graph: Graph = EMPTY;
      const add = (names: string[], type: 'pickup' | 'dropoff' | 'either') => names.map((name) => {
        graph = addRegion(graph, type, known.outlines.get(name)!);
        return graph.nextId - 1;
      });
      const [starts, ends] = [add(from, 'pickup'), add(to, 'dropoff')];
      add(either, 'either');
      for (const start of starts) for (const end of ends) graph = addLink(graph, start, end);
      Object.assign(patch, { graph, selection: new Set<number>() });
    }
  }

  const { filters } = reading;
  if (filters.kind === 'set') {
    const list: Filter[] = [];
    for (const each of filters.list ?? []) {
      if (each.attribute === 'card' && !known.cardTips) problems.push('The data does not tell how a trip was paid');
      else if (each.attribute === 'service' && !known.services) problems.push('The data is of one service');
      else if (each.attribute === 'fee' && !known.zones) problems.push('The data has no congestion fee');
      else if (each.min === null && each.max === null) continue;
      else if (each.min !== null && each.max !== null && each.min > each.max) problems.push(`The limits of ${each.attribute} could not be read`);
      else list.push({ attribute: each.attribute, ...(each.min !== null && { min: each.min }), ...(each.max !== null && { max: each.max }) });
    }
    patch.filters = list;
  }

  if (reading.versus !== 'keep') patch.reference = reading.versus;
  if (reading.show !== 'keep') {
    if (['unusual', 'similar', 'flows'].includes(reading.show) && !known.outlines.size) problems.push('That list needs the neighborhoods, which the server does not have');
    else patch.plots = { ...plots, tab: reading.show, open: true };
  }
  if ((reading.layer === 'trips' || reading.layer === 'heat') && known.zones) problems.push('These trips are known by zone, not by point: there are no points or heat map to show');
  else if (reading.layer === 'trips') patch.showTrips = true;
  else if (reading.layer === 'heat') patch.showHeat = true;
  if (reading.layer === 'neighborhoods') {
    if (known.outlines.size) patch.showHoods = true;
    else problems.push('The server has no neighborhoods to show');
  }
  // What is as it was is no change.
  for (const key of Object.keys(patch) as (keyof Asked)[]) if (JSON.stringify(patch[key]) === JSON.stringify(view[key]) && key !== 'selection') delete patch[key];
  if (Object.keys(patch).length === 1 && 'selection' in patch) delete patch.selection;
  return { patch, problems };
}

/** The corners of the regions of a graph, to bring them into view: south-west and north-east, as longitude and latitude. */
export function boundsOf(graph: Graph): [[number, number], [number, number]] | null {
  const points = graph.regions.flatMap((region) => region.points);
  if (!points.length) return null;
  const lats = points.map((point) => point[0]), lons = points.map((point) => point[1]);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}
