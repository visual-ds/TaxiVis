// The history of an analysis: the queries it stopped at, what each found and what the analyst wrote of it.
// A step keeps the page as a link does, so going back to one is opening its link.

import { nameServices } from './apart';
import type { DayInfo, Filter, TimeRange } from './api';
import { isLink, writeLink, type Link, type View } from './link';
import { constraints, isLinked, type Constraint, type Graph } from './regions';
import { describe, describeRecurrence, nameRange, recurrentRanges, REFERENCES, referenceRanges } from './time';

/** What the summary of a map said at a step, once its query had answered. */
export interface Found {
  trips: string; // "≈ 162,000 ± 7,000 trips"
  against: string | null; // "62% below usual", when it was compared
  usual: string | null; // "≈ 436,000 (414,000 to 449,000)"
  holds: string | null; // what the queries nearby said, when they were asked
  total: number; // trips in the data
  estimate: number; // of the real trips, when the data is a sample
  margin: number | null; // half its 95% interval
}

/** A query the analysis stopped at. */
export interface Step {
  id: number; // from 1, in the order they were made
  from: number | null; // the step it was reached from
  at: number; // when, in milliseconds
  change: string; // what changed from that step, in words
  link: Link; // the page, as last seen at this step
  found: (Found | null)[]; // by each of its maps
  note: string;
}

export interface Trail {
  steps: Step[];
  current: number | null; // the step on screen
  next: number; // the id of the next one
}
export const NO_TRAIL: Trail = { steps: [], current: null, next: 1 };

/** A query has to stay this long on screen to be a step: those passed through on the way to another are not. */
export const LOOKED_AT = 1000;
const MOST_STEPS = 200;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a page asks, whatever it shows of it: two pages that ask the same are at the same step. */
export function asks(link: Link): string {
  return JSON.stringify(link.views.map((view) => [view.recurrence ?? view.range, view.reference ?? 'none', view.graph.regions, view.graph.links, view.filters]));
}

// ---- In words

const UNITS: Record<string, string> = { fare: ' US$', tip: ' US$', distance: ' miles', duration: ' minutes' };
function describeFilter({ attribute, min, max }: Filter): string {
  if (attribute === 'card') return min ? 'paid by card' : 'paid in cash';
  if (attribute === 'service') return nameServices(min, max).toLowerCase().replace('uber', 'Uber').replace('lyft', 'Lyft');
  if (attribute === 'fee') return min ? 'charged the congestion fee' : 'not charged the congestion fee';
  const range = min !== undefined && max !== undefined ? `${min} to ${max}` : min !== undefined ? `at least ${min}` : max !== undefined ? `at most ${max}` : 'any';
  return `${attribute} ${range}${UNITS[attribute] ?? ''}`;
}

const ENDS = { pickup: 'pickup', dropoff: 'dropoff', either: 'pickup or dropoff' };
const some = (n: number, noun: string) => (n === 1 ? `a ${noun}` : `${n} ${noun}s`);
const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

function describeRegions(graph: Graph): string {
  const alone = graph.regions.filter((region) => !isLinked(graph, region.id));
  const parts = (['pickup', 'dropoff', 'either'] as const).flatMap((type) => {
    const n = alone.filter((region) => region.type === type).length;
    return n ? [counted(n, `${ENDS[type]} region`)] : [];
  });
  if (graph.links.length) parts.push(`${counted(graph.links.length, 'link')} from a region to another`);
  return parts.join(', ');
}

function regionChanges(before: Graph, after: Graph): string[] {
  const was = new Map(before.regions.map((region) => [region.id, region]));
  const kept = after.regions.filter((region) => was.has(region.id));
  const added = after.regions.filter((region) => !was.has(region.id));
  const removed = before.regions.length - kept.length;
  const moved = kept.filter((region) => !same(was.get(region.id)!.points, region.points)).length;
  const turned = kept.filter((region) => was.get(region.id)!.type !== region.type);
  const linked = after.links.filter((link) => !before.links.some((old) => old.id === link.id)).length;
  const unlinked = before.links.filter((link) => !after.links.some((now) => now.id === link.id)).length;
  const out = [
    ...(added.length ? [`added ${added.length === 1 ? `a ${ENDS[added[0].type]} region` : `${added.length} regions`}`] : []),
    ...(removed ? [`removed ${some(removed, 'region')}`] : []),
    ...(moved ? [`changed ${some(moved, 'region')}`] : []),
    ...(turned.length ? [turned.length === 1 ? `a region now ${ENDS[turned[0].type]}` : `${turned.length} regions of another end`] : []),
    ...(linked ? [`added ${some(linked, 'link')}`] : []),
    ...(unlinked ? [`removed ${some(unlinked, 'link')}`] : []),
  ];
  const groups = (graph: Graph) => [...graph.regions, ...graph.links].map((item) => [item.id, item.group]);
  return out.length || same(groups(before), groups(after)) ? out : ['regrouped the regions'];
}

const versusOf = (view: View) => REFERENCES.find((each) => each.kind === (view.reference ?? 'none'))!.label.toLowerCase();
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const lower = (text: string) => text[0].toLowerCase() + text.slice(1);

/** What changed from a page to the next, in a few words: "Time: Wed, Jan 2, 2013", "Added a pickup region". */
export function describeChange(before: Link | null, after: Link): string {
  if (!before) return `Start: ${after.views.map((view) => (view.recurrence ? describeRecurrence(view.recurrence) : nameRange(view.range!))).join('; ')}`;
  if (after.views.length > before.views.length) return `Added map ${after.views.length}`;
  if (after.views.length < before.views.length) return 'Closed a map';
  const several = after.views.length > 1;
  const parts = after.views.flatMap((view, i) => {
    const old = before.views[i];
    const changes = [
      ...(same(old.recurrence ?? old.range, view.recurrence ?? view.range) ? [] : [`time: ${view.recurrence ? describeRecurrence(view.recurrence) : nameRange(view.range!)}`]),
      ...regionChanges(old.graph, view.graph),
      ...(same(old.filters, view.filters) ? [] : [view.filters.length ? `${view.filters.length === 1 ? 'filter' : 'filters'}: ${view.filters.map(describeFilter).join(', ')}` : 'no filters']),
      ...((old.reference ?? 'none') === (view.reference ?? 'none') ? [] : [view.reference && view.reference !== 'none' ? `versus ${versusOf(view)}` : 'not compared']),
    ];
    return changes.length ? [several ? `Map ${i + 1} · ${capital(changes.join(', '))}` : capital(changes.join(', '))] : [];
  });
  return parts.join('; ') || 'Changed the query';
}

/** The whole query of a map, a line for each part of it. */
export function describeView(view: View): string[] {
  return [
    `Time: ${view.recurrence ? describeRecurrence(view.recurrence) : describe(view.range!)}`,
    `Regions: ${describeRegions(view.graph) || 'none, every trip of that time'}`,
    `Filters: ${view.filters.map(describeFilter).join(', ') || 'none'}`,
    `Compared with: ${versusOf(view)}`,
  ];
}

/** What a step found, in a line for each map. */
export function describeFound(step: Step): string[] {
  const several = step.link.views.length > 1;
  return step.link.views.map((_, i) => {
    const found = step.found[i];
    const text = !found ? 'Not answered while it was on screen' : `${found.trips}${found.against ? ` · ${lower(found.against)}` : ''}`;
    return several ? `Map ${i + 1} · ${text}` : text;
  });
}

// ---- Steps

const replaced = (trail: Trail, step: Step): Trail => ({ ...trail, steps: trail.steps.map((each) => (each.id === step.id ? step : each)) });
const stepOf = (trail: Trail, id: number | null) => trail.steps.find((step) => step.id === id);

/** The step on screen keeps how the page looks now: its layers, its maps, its plots. */
export function look(trail: Trail, link: Link): Trail {
  const here = stepOf(trail, trail.current);
  return !here || here.link === link || asks(here.link) !== asks(link) ? trail : replaced(trail, { ...here, link });
}

/** The trail with the page at the step that asks what it asks, when there is one. */
export function back(trail: Trail, link: Link): Trail {
  const asked = asks(link);
  const again = trail.steps.find((step) => asks(step.link) === asked);
  return again ? { ...replaced(trail, { ...again, link }), current: again.id } : trail;
}

/**
 * The page stopped at a query. One it has been at before is that step again; a new one is a new step, reached
 * from the one on screen until then.
 */
export function visit(trail: Trail, link: Link, now: number): Trail {
  const returned = back(trail, link);
  if (returned.current !== null && asks(stepOf(returned, returned.current)!.link) === asks(link)) return returned;
  const here = stepOf(trail, trail.current);
  const step: Step = { id: trail.next, from: here?.id ?? null, at: now, change: describeChange(here?.link ?? null, link), link, found: [], note: '' };
  // With no room for more, the oldest steps without a note go.
  let steps = [...trail.steps, step];
  for (let extra = steps.length - MOST_STEPS; extra > 0; extra--) {
    const plain = steps.findIndex((each) => !each.note && each.id !== step.id);
    if (plain < 0) break;
    steps = steps.filter((_, i) => i !== plain);
  }
  return { steps, current: step.id, next: trail.next + 1 };
}

/** What the maps of the step on screen found: those still asking keep what they had. */
export function withFound(trail: Trail, found: (Found | null)[]): Trail {
  const here = stepOf(trail, trail.current);
  if (!here) return trail;
  const next = found.map((each, i) => each ?? here.found[i] ?? null);
  return same(next, here.found) ? trail : replaced(trail, { ...here, found: next });
}

export function withNote(trail: Trail, id: number, note: string): Trail {
  const step = stepOf(trail, id);
  return !step || step.note === note ? trail : replaced(trail, { ...step, note });
}

/** The steps that led to the one on screen, itself among them. */
export function pathTo(trail: Trail): Set<number> {
  const path = new Set<number>();
  for (let step = stepOf(trail, trail.current); step && !path.has(step.id); step = stepOf(trail, step.from)) path.add(step.id);
  return path;
}

/** Steps from somewhere else, after those there are. A query already among them is not repeated: it takes the note it lacks. */
export function merge(trail: Trail, steps: Step[]): Trail {
  const known = new Map(trail.steps.map((step) => [asks(step.link), step]));
  const ids = new Map<number, number>(); // theirs to ours
  let next = trail.next;
  for (const step of [...steps].sort((a, b) => a.id - b.id)) {
    const asked = asks(step.link);
    const mine = known.get(asked);
    if (mine) {
      ids.set(step.id, mine.id);
      if (!mine.note && step.note) known.set(asked, { ...mine, note: step.note });
      if (!mine.found.some(Boolean) && step.found.some(Boolean)) known.set(asked, { ...known.get(asked)!, found: step.found });
      continue;
    }
    ids.set(step.id, next);
    known.set(asked, { ...step, id: next++, from: step.from === null ? null : ids.get(step.from) ?? null });
  }
  return { steps: [...known.values()].sort((a, b) => a.id - b.id), current: trail.current, next };
}

// ---- Kept by the browser, so that reloading the page does not lose it

function isFound(found: Found | null): boolean {
  return found === null || (typeof found.trips === 'string' && [found.against, found.usual, found.holds].every((text) => text === null || typeof text === 'string')
    && Number.isFinite(found.total) && Number.isFinite(found.estimate) && (found.margin === null || Number.isFinite(found.margin)));
}
function isStep(step: Step): boolean {
  try {
    return Number.isInteger(step.id) && step.id > 0 && (step.from === null || Number.isInteger(step.from)) && Number.isFinite(step.at)
      && typeof step.change === 'string' && typeof step.note === 'string' && isLink(step.link) && Array.isArray(step.found) && step.found.every(isFound);
  } catch {
    return false; // not of the shape of one
  }
}

/** Where the history of a data set is kept: that of other data would lead to other trips. */
export const trailKey = (data: { trips: number; sampleRate: number }) => `taxivis-history:${data.trips}:${data.sampleRate}`;

/** The steps kept, with none on screen yet; nothing when the text is not theirs. */
export function readTrail(text: string | null): Trail {
  try {
    const kept = JSON.parse(text ?? 'null');
    if (kept?.v !== 1 || !Array.isArray(kept.steps) || !kept.steps.every(isStep)) return NO_TRAIL;
    return { steps: kept.steps, current: null, next: Math.max(0, ...kept.steps.map((step: Step) => step.id)) + 1 };
  } catch {
    return NO_TRAIL;
  }
}

export function loadTrail(key: string): Trail {
  try {
    return readTrail(localStorage.getItem(key));
  } catch {
    return NO_TRAIL; // a browser that keeps nothing
  }
}

export function storeTrail(key: string, trail: Trail): void {
  let steps = trail.steps;
  for (;;) {
    try {
      localStorage.setItem(key, JSON.stringify({ v: 1, steps }));
      return;
    } catch {
      // No room: the older half of the steps without a note goes, and the notes stay.
      const plain = steps.filter((step) => !step.note && step.id !== trail.current);
      if (!plain.length) return;
      const gone = new Set(plain.slice(0, Math.ceil(plain.length / 2)).map((step) => step.id));
      steps = steps.filter((step) => !gone.has(step.id));
    }
  }
}

// ---- To take away: a file that brings the history back, and a text to read

export interface TrailData {
  trips: number;
  years: number[];
  sampleRate: number;
}

/** A map's query as the server takes it: `ranges`, `constraints` and `filters` for any of its questions, `reference` for what is usual. */
function queryOf(view: View, years: number[], days: ReadonlyMap<string, DayInfo>): { ranges: TimeRange[]; constraints: Constraint[]; filters: Filter[]; reference?: TimeRange[][] } {
  const ranges = view.recurrence ? recurrentRanges(view.recurrence, days) : [view.range!];
  const compared = !view.recurrence && view.reference && view.reference !== 'none' ? referenceRanges(ranges[0], view.reference, years, days).map((range) => [range]) : [];
  return { ranges, constraints: constraints(view.graph), filters: view.filters, ...(compared.length && { reference: compared }) };
}

/** The history as a file: each step with its note, what it found, its queries as the server takes them, and its page. */
export function toFile(trail: Trail, data: TrailData, days: ReadonlyMap<string, DayInfo>, now: number): string {
  return JSON.stringify({
    taxivis: 'history', version: 1, written: new Date(now).toISOString(),
    dataset: { trips: data.trips, years: data.years, sampleRate: data.sampleRate },
    steps: trail.steps.map((step) => ({
      id: step.id, from: step.from, at: new Date(step.at).toISOString(), change: step.change, note: step.note, found: step.found,
      queries: step.link.views.map((view) => queryOf(view, data.years, days)), link: step.link,
    })),
  });
}

const count = new Intl.NumberFormat('en-US');
const ofData = (data: { trips: number; sampleRate: number }) => `${count.format(data.trips)} trips${data.sampleRate > 1 ? `, one in ${data.sampleRate}` : ''}`;

/** The steps of such a file. Throws what to tell whoever opened it, when it is not one or is of other data. */
export function fromFile(text: string, data: TrailData): Step[] {
  const wrong = new Error('This file is not a history of TaxiVis');
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw wrong;
  }
  if (file?.taxivis !== 'history' || file.version !== 1 || !Array.isArray(file.steps)) throw wrong;
  if (file.dataset?.trips !== data.trips || file.dataset?.sampleRate !== data.sampleRate) {
    throw new Error(`This history is of other data: ${Number.isFinite(file.dataset?.trips) && Number.isFinite(file.dataset?.sampleRate) ? ofData(file.dataset) : 'it does not say which'}`);
  }
  const steps: Step[] = file.steps.map((step: Step & { at: string }) => ({
    id: step?.id, from: step?.from ?? null, at: Date.parse(step?.at), change: step?.change, link: step?.link, found: step?.found ?? [], note: step?.note ?? '',
  }));
  if (!steps.every(isStep)) throw wrong;
  return steps;
}

const moment = (at: number) => new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Steps as a text to read, in Markdown: each with its note, its whole query, what it found and the address that
 * opens it. The numbers are those the page showed, not written again.
 */
export function toReport(steps: Step[], trail: Trail, data: TrailData, address: string, now: number): string {
  const noted = steps.filter((step) => step.note.trim()).length;
  const years = data.years.length > 1 ? `${data.years.slice(0, -1).join(', ')} and ${data.years.at(-1)}` : `${data.years[0] ?? ''}`;
  const out = [
    '# TaxiVis: history of an analysis', '',
    `${count.format(data.trips)} taxi trips of ${years}${data.sampleRate > 1
      ? `, one in ${data.sampleRate} of the real ones: the counts are estimates of all of them, with the range that holds the real number 95 times in 100` : ''}. Times are New York's.`, '',
    `${counted(steps.length, 'step')}${steps.length < trail.steps.length ? ` of ${trail.steps.length}` : ''}, ${noted} with a note. Written ${moment(now)}.`,
  ];
  for (const step of steps) {
    const several = step.link.views.length > 1;
    out.push('', `## ${step.id}. ${step.change}`, '', `${moment(step.at)}${step.from !== null ? ` · from step ${step.from}` : ''}`);
    if (step.note.trim()) out.push('', ...step.note.trim().split('\n').map((line) => `> ${line}`));
    step.link.views.forEach((view, i) => {
      const found = step.found[i];
      out.push('', ...(several ? [`**Map ${i + 1}**`, ''] : []), ...describeView(view).map((line) => `- ${line}`));
      out.push(`- Found: ${!found ? 'not answered while it was on screen' : `${found.trips}${found.against ? ` · ${lower(found.against)}${found.usual ? `, usually ${found.usual}` : ''}` : ''}`}`);
      if (found?.holds) out.push(`- Nearby: ${found.holds}`);
    });
    out.push('', `[Open this step](${address}#${writeLink(step.link)})`);
  }
  return `${out.join('\n')}\n`;
}
