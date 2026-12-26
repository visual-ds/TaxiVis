import type { Filter, TimeRange, WhyBy, WhyPart } from './api';
import { addLink, addRegion, type Graph, type LatLon } from './regions';
import { textAt } from './time';

// Why a selection is far from what is usual: the server finds the parts of it that changed more, or less, than
// the whole. Here is what a query can still be narrowed by, how each part is called, and what it adds to the
// query: every answer is a query, to look at and to change like any other.

/** The ways of telling the trips of a selection apart, in the order they are listed. */
export const WAYS: { by: WhyBy; label: string; none: string }[] = [
  { by: 'time', label: 'When', none: 'no stretch of it' },
  { by: 'pickup', label: 'From where', none: 'no neighborhood' },
  { by: 'dropoff', label: 'To where', none: 'no neighborhood' },
  { by: 'service', label: 'Service', none: 'no service' },
  { by: 'card', label: 'Paid', none: 'neither card nor cash' },
  { by: 'distance', label: 'Distance', none: 'no range of it' },
  { by: 'fare', label: 'Fare', none: 'no range of it' },
  { by: 'duration', label: 'Duration', none: 'no range of it' },
  { by: 'passengers', label: 'Passengers', none: 'no number of them' },
];

/**
 * The ways a query can still be narrowed by, and why not by the others. Regions are alternatives to each other,
 * so a neighborhood only narrows a query at the end of the trips its regions leave free, through links; and the
 * ranges of a filter are alternatives too, so an attribute already filtered is not narrowed further.
 */
export function waysOpen(
  graph: Graph, filters: Filter[], data: { neighborhoods?: boolean; cardTips: boolean; services?: unknown[] },
): { by: WhyBy; closed: string | null }[] {
  const ends = new Set(graph.regions.map((region) => region.type));
  const tied = graph.links.length > 0 || ends.has('either') || ends.size > 1;
  const place = (end: 'pickup' | 'dropoff') => (!data.neighborhoods ? 'The server has no neighborhoods'
    : tied ? 'The regions already say where the trips start and end'
      : ends.has(end) ? `The regions already say where the trips ${end === 'pickup' ? 'start' : 'end'}` : null);
  // Data of a single service has no such way of telling its trips apart: it is not listed at all.
  return WAYS.filter(({ by }) => by !== 'service' || !!data.services?.length).map(({ by }) => ({
    by,
    closed: by === 'time' ? null : by === 'pickup' || by === 'dropoff' ? place(by)
      : by === 'card' && !data.cardTips ? 'The data does not tell how a trip was paid'
        : filters.some((filter) => filter.attribute === by) ? 'Already filtered' : null,
  }));
}

/** What a part adds to a query: a region, with links from or to those there are; a time within the range; or a filter. */
export function narrowed(
  view: { graph: Graph; filters: Filter[] }, by: WhyBy, part: WhyPart, outline: LatLon[] | null,
): { graph: Graph; selection: Set<number> } | { ranges: TimeRange[]; recurrence: null } | { filters: Filter[] } | null {
  if (by === 'time') return part.start === undefined || part.end === undefined ? null : { ranges: [{ start: textAt(part.start), end: textAt(part.end) }], recurrence: null };
  if (by !== 'pickup' && by !== 'dropoff') return part.filter ? { filters: [...view.filters, part.filter] } : null;
  if (!outline) return null;
  // Trips from each region there is to the neighborhood, or from it to each of them.
  const id = view.graph.nextId;
  const graph = view.graph.regions.reduce(
    (next, region) => (by === 'dropoff' ? addLink(next, region.id, id) : addLink(next, id, region.id)), addRegion(view.graph, by, outline),
  );
  return { graph, selection: new Set([id]) };
}

// How the limits of an attribute are said: counted ones as they are, measured ones up to where the next band starts.
const UNITS: Record<string, { one: string; many: string; step: number; money?: boolean; counted?: boolean }> = {
  distance: { one: 'mile', many: 'miles', step: 0.01 },
  fare: { one: '', many: '', step: 0.01, money: true },
  duration: { one: 'minute', many: 'minutes', step: 1 },
  passengers: { one: 'passenger', many: 'passengers', step: 1, counted: true },
};
const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** The services of trips by zone, as the server numbers them. */
export const SERVICES: Record<number, string> = { 1: 'Yellow taxi', 2: 'Uber', 3: 'Lyft', 4: 'Other for-hire' };

/** The services within the limits of a filter, of those the data has: "Uber or Lyft". */
export function nameServices(min: number | undefined, max: number | undefined, has: number[] = [1, 2, 3]): string {
  const names = has.filter((id) => id >= (min ?? -Infinity) && id <= (max ?? Infinity)).map((id) => SERVICES[id] ?? `Service ${id}`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0] ?? 'No service';
}

/** The limits of a filter in words: "Under 2 miles", "US$ 45 or more", "5 to 10 minutes", "3 to 4 passengers", "Card". */
export function nameFilter({ attribute, min, max }: Filter, services?: number[]): string {
  if (attribute === 'card') return min !== undefined && min >= 1 ? 'Card' : 'Cash';
  if (attribute === 'service') return nameServices(min, max, services);
  const unit = UNITS[attribute];
  if (!unit || (min === undefined && max === undefined)) return attribute;
  const amount = (value: number) => (unit.money ? `US$ ${plain.format(value)}` : `${plain.format(value)} ${value === 1 ? unit.one : unit.many}`);
  if (unit.counted) {
    if (min === undefined) return `At most ${amount(max!)}`;
    if (max === undefined) return `${amount(min)} or more`;
    return min === max ? amount(min) : `${plain.format(min)} to ${amount(max)}`;
  }
  // A band ends just under where the next one starts: that is where it is said to end.
  const upto = max === undefined ? undefined : Math.round((max + unit.step) * 100) / 100;
  if (min === undefined) return `Under ${amount(upto!)}`;
  if (upto === undefined) return `${amount(min)} or more`;
  return unit.money ? `US$ ${plain.format(min)} to ${plain.format(upto)}` : `${plain.format(min)} to ${amount(upto)}`;
}

const at = (time: string, options: Intl.DateTimeFormatOptions) => new Date(`${time}Z`).toLocaleString('en-US', { timeZone: 'UTC', ...options });

/** A time within a range in words: its hours, with the day when the range has several. */
export function nameStretch(start: number, end: number, range: TimeRange): string {
  const [from, to] = [textAt(start), textAt(end)];
  const whole = from.endsWith(':00') && to.endsWith(':00');
  const clock = (time: string) => at(time, whole ? { hour: 'numeric' } : { hour: 'numeric', minute: '2-digit' });
  const date = (time: string) => at(time, { weekday: 'short', month: 'short', day: 'numeric' });
  const midnight = (time: string) => time.endsWith('T00:00');
  // A range within a day needs no dates; nor do whole days their hours.
  if (range.start.slice(0, 10) === range.end.slice(0, 10) || (midnight(range.end) && Date.parse(`${range.end}Z`) - Date.parse(`${range.start}Z`) <= 86_400_000)) {
    return `${clock(from)} – ${clock(to)}`;
  }
  if (midnight(from) && midnight(to)) {
    const last = date(new Date(Date.parse(`${to}Z`) - 60_000).toISOString().slice(0, 16));
    return date(from) === last ? date(from) : `${date(from)} – ${last}`;
  }
  return from.slice(0, 10) === to.slice(0, 10) || midnight(to) && Date.parse(`${to}Z`) - Date.parse(`${from}Z`) <= 86_400_000
    ? `${date(from)}, ${clock(from)} – ${clock(to)}` : `${date(from)}, ${clock(from)} – ${date(to)}, ${clock(to)}`;
}

/** A part in words. */
export function namePart(by: WhyBy, part: WhyPart, range: TimeRange, services?: number[]): string {
  if (by === 'time') return nameStretch(part.start ?? 0, part.end ?? 0, range);
  if (by === 'pickup' || by === 'dropoff') return part.name ?? '';
  return part.filter ? nameFilter(part.filter, services) : '';
}

/** How far a value is from its usual one, as a share of it: -0.74 is 74% below. Null when nothing is usual there. */
export const changeFrom = (value: number, usual: number) => (usual > 0 ? (value - usual) / usual : null);

/**
 * How a part went against the whole, in two words: with the whole below usual, a part that lost more of its
 * share "fell more", and one that gained share "fell less", or "rose" when it is above its own usual.
 */
export function against(part: WhyPart, whole: 'below' | 'above' | 'within'): string {
  const rose = part.trips > part.usual.median;
  if (whole === 'below') return part.excess < 0 ? 'fell more' : rose ? 'rose' : 'fell less';
  if (whole === 'above') return part.excess > 0 ? 'rose more' : rose ? 'rose less' : 'fell';
  return rose ? 'rose' : 'fell';
}
