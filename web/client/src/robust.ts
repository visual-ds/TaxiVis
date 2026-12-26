import type { DayInfo, TimeRange } from './api';
import { versus, type UsualValue } from './estimate';
import { centre, type Graph, type LatLon } from './regions';
import { referenceRanges, shift, type ReferenceKind } from './time';

// Does what a query shows hold a little way from it? The same question is asked of queries that differ by a
// tenth: the regions moved or resized, the hours earlier, later, longer or shorter, and other times to compare
// with. Where the answers agree, the finding does not hang on where a line was drawn.

export type Family = 'region' | 'hours' | 'versus';
export const FAMILIES: { family: Family; label: string; changes: string }[] = [
  { family: 'region', label: 'Region', changes: 'where the regions end' },
  { family: 'hours', label: 'Hours', changes: 'the hours' },
  { family: 'versus', label: 'Versus', changes: 'what it is compared with' },
];

/** A query a little different from the one in view. */
export interface Variant {
  family: Family | 'itself';
  label: string; // "moved north", "a tenth longer"
  range: TimeRange;
  graph: Graph;
  kind: ReferenceKind;
}

const METERS = 111_320; // in a degree of latitude
const KINDS: { kind: ReferenceKind; label: string }[] = [
  { kind: 'around', label: 'against the weeks around' }, { kind: 'before', label: 'against the weeks before' }, { kind: 'years', label: 'against other years' },
  { kind: 'alike', label: 'against days like it' },
];

/** Every region changed in the same way; links and types stay. */
const reshaped = (graph: Graph, change: (points: LatLon[]) => LatLon[]): Graph => ({ ...graph, regions: graph.regions.map((region) => ({ ...region, points: change(region.points) })) });

/** A tenth of the shorter side of a region, in meters. */
function tenth(points: LatLon[]): number {
  const lats = points.map((p) => p[0]), lons = points.map((p) => p[1]);
  const tall = (Math.max(...lats) - Math.min(...lats)) * METERS;
  const wide = (Math.max(...lons) - Math.min(...lons)) * METERS * Math.cos((centre(points)[0] * Math.PI) / 180);
  return Math.min(tall, wide) / 10;
}
const moved = (north: number, east: number) => (points: LatLon[]): LatLon[] => {
  const by = tenth(points), level = Math.cos((centre(points)[0] * Math.PI) / 180);
  return points.map(([lat, lon]) => [lat + (north * by) / METERS, lon + (east * by) / (METERS * level)]);
};
const scaled = (times: number) => (points: LatLon[]): LatLon[] => {
  const [lat0, lon0] = centre(points);
  return points.map(([lat, lon]) => [lat0 + (lat - lat0) * times, lon0 + (lon - lon0) * times]);
};

/** The query itself first, then those a little different from it. */
export function variants(range: TimeRange, graph: Graph, kind: ReferenceKind, years: number[], days?: ReadonlyMap<string, DayInfo>): Variant[] {
  const out: Variant[] = [{ family: 'itself', label: 'as it is', range, graph, kind }];
  if (graph.regions.length) {
    const s = graph.regions.length === 1 ? '' : 's';
    for (const [label, change] of [
      [`region${s} moved north`, moved(1, 0)], [`region${s} moved east`, moved(0, 1)], [`region${s} moved south`, moved(-1, 0)], [`region${s} moved west`, moved(0, -1)],
      [`region${s} a tenth larger`, scaled(1.1)], [`region${s} a tenth smaller`, scaled(0.9)],
    ] as const) out.push({ family: 'region', label, range, graph: reshaped(graph, change), kind });
  }
  // A tenth of the range, in whole steps of five minutes.
  const minutes = (Date.parse(`${range.end}Z`) - Date.parse(`${range.start}Z`)) / 60_000;
  const step = Math.max(5, Math.round(minutes / 10 / 5) * 5), half = Math.max(5, Math.round(minutes / 20 / 5) * 5);
  const span = (start: number, end: number) => ({ start: shift(range.start, start), end: shift(range.end, end) });
  const length = step >= 120 ? `${Math.round(step / 6) / 10} hours` : `${step} minutes`;
  out.push({ family: 'hours', label: `${length} earlier`, range: span(-step, -step), graph, kind });
  out.push({ family: 'hours', label: `${length} later`, range: span(step, step), graph, kind });
  out.push({ family: 'hours', label: 'a tenth longer', range: span(-half, half), graph, kind });
  if (minutes > 4 * half) out.push({ family: 'hours', label: 'a tenth shorter', range: span(half, -half), graph, kind });
  for (const other of KINDS) {
    if (other.kind !== kind && referenceRanges(range, other.kind, years, days).length) out.push({ family: 'versus', label: other.label, range, graph, kind: other.kind });
  }
  return out;
}

/** What a variant showed: its trips against what is usual for it, or no usual value. */
export interface Checked {
  variant: Variant;
  value: number;
  margin: number | null;
  usual: UsualValue | null;
}
const against = (each: Checked) => (each.usual ? versus(each.value, each.margin, each.usual) : null);
/** Below, above or within the usual range; null when that is not known. */
export const sideOf = (each: Checked): 'below' | 'above' | 'within' | null => {
  const found = against(each);
  return !found ? null : !found.notable ? 'within' : found.change < 0 ? 'below' : 'above';
};
export const changeOf = (each: Checked) => against(each)?.change ?? null;

/** Whether the variants say what the query itself says, in words. */
export function judge(results: Checked[]): { holds: boolean | null; text: string } {
  const [itself, ...others] = results;
  const side = sideOf(itself);
  const nearby = others.filter((each) => sideOf(each) !== null);
  if (side === null || !nearby.length) return { holds: null, text: 'Nothing nearby can be compared with what is usual.' };
  const same = nearby.filter((each) => sideOf(each) === side);
  const queries = nearby.length === 1 ? 'the nearby query' : `all ${nearby.length} nearby queries`;
  if (same.length === nearby.length) {
    if (side === 'within') return { holds: true, text: `Holds: ${nearby.length === 1 ? 'the nearby query is' : `none of the ${nearby.length} nearby queries is`} outside its usual range either.` };
    const percents = same.map((each) => Math.round(100 * Math.abs(changeOf(each)!)));
    const [least, most] = [Math.min(...percents), Math.max(...percents)];
    return { holds: true, text: `Holds: ${queries} ${nearby.length === 1 ? 'is' : 'are'} also ${side} usual, by ${least === most ? `${least}%` : `${least}% to ${most}%`}.` };
  }
  // What it hangs on: the kinds of change that gave another answer.
  const broken = FAMILIES.filter(({ family }) => nearby.some((each) => each.variant.family === family && sideOf(each) !== side)).map(({ changes }) => changes);
  const hangs = ` It changes with ${broken.length > 1 ? `${broken.slice(0, -1).join(', ')} and ${broken.at(-1)}` : broken[0]}.`;
  if (side === 'within') {
    const out = nearby.length - same.length;
    return { holds: false, text: `Fragile: ${out} of the ${nearby.length} nearby queries ${out === 1 ? 'is' : 'are'} outside ${out === 1 ? 'its' : 'their'} usual range.${hangs}` };
  }
  const few = !same.length ? (nearby.length === 1 ? `the nearby query is not ${side} usual` : `none of the ${nearby.length} nearby queries is ${side} usual`)
    : `only ${same.length} of the ${nearby.length} nearby queries ${same.length === 1 ? 'is' : 'are'} also ${side} usual`;
  return { holds: false, text: `Fragile: ${few}.${hangs}` };
}
