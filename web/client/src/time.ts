import type { TimeRange } from './api';

export const STEPS = [
  { label: '15 min', minutes: 15 },
  { label: '30 min', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '1 day', minutes: 24 * 60 },
  { label: '1 week', minutes: 7 * 24 * 60 },
];

// Times are New York wall-clock text. Treating them as UTC keeps the browser's
// own time zone out of the arithmetic: a day later is always the same hour.
const toMs = (time: string) => Date.parse(`${time}Z`);
const toText = (ms: number) => new Date(ms).toISOString().slice(0, 16);

export function shift(time: string, minutes: number): string {
  return toText(toMs(time) + minutes * 60_000);
}

export function shiftRange(range: TimeRange, minutes: number): TimeRange {
  return { start: shift(range.start, minutes), end: shift(range.end, minutes) };
}

export function dayRange(day: string): TimeRange {
  const start = `${day}T00:00`;
  return { start, end: shift(start, 24 * 60) };
}

/** Why a range cannot be queried, or null. */
export function rangeError(range: TimeRange): string | null {
  if (Number.isNaN(toMs(range.start)) || Number.isNaN(toMs(range.end))) return 'Enter both dates';
  return range.start > range.end ? 'Start is after end' : null;
}

export function describe(range: TimeRange): string {
  const format = (time: string) =>
    new Date(toMs(time)).toLocaleString('en-US', {
      timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  return `${format(range.start)} – ${format(range.end)}`;
}

// ---- Instants, in seconds, as the plots use them

const newYork = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** New York's wall clock at an instant, as if it were UTC, in milliseconds. */
function wallClock(seconds: number): number {
  const part = Object.fromEntries(newYork.formatToParts(seconds * 1000).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
}

function instant(wall: number): number {
  const guess = wall / 1000 + 5 * 3600;
  return guess + (wall - wallClock(guess)) / 1000;
}

/** Wall-clock text of an instant, to the nearest minute. */
export const textAt = (seconds: number) => toText(wallClock(Math.round(seconds / 60) * 60));

export function describeInstant(seconds: number): string {
  return new Date(wallClock(seconds)).toLocaleString('en-US', {
    timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

const MINUTE_STEPS = [1, 5, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080, 20160];
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120];

/** At most about `count` round times within a range, with labels of up to two lines. */
export function timeTicks(start: number, end: number, count: number): { at: number; lines: string[] }[] {
  const [first, last] = [wallClock(start), wallClock(end)];
  const minutes = (last - first) / 60_000;
  const step = MINUTE_STEPS.find((s) => minutes / s <= count);
  const walls: number[] = [];
  if (step) {
    const ms = step * 60_000;
    for (let wall = Math.ceil(first / ms) * ms; wall <= last; wall += ms) walls.push(wall);
  } else {
    const months = MONTH_STEPS.find((s) => minutes / (s * 43_800) <= count) ?? 1200;
    const date = new Date(first);
    for (let month = Math.ceil((date.getUTCFullYear() * 12 + date.getUTCMonth()) / months) * months; ; month += months) {
      const wall = Date.UTC(2000, month - 24_000);
      if (wall > last) break;
      if (wall >= first) walls.push(wall);
    }
  }
  const label = (wall: number, options: Intl.DateTimeFormatOptions) =>
    new Date(wall).toLocaleString('en-US', { timeZone: 'UTC', ...options });
  return walls.map((wall) => {
    const day = label(wall, { month: 'short', day: 'numeric' });
    if (!step) return { at: instant(wall), lines: [label(wall, { month: 'short' }), label(wall, { year: 'numeric' })] };
    if (step >= 1440) return { at: instant(wall), lines: [day, label(wall, { weekday: 'short' })] };
    return { at: instant(wall), lines: [label(wall, { hour: 'numeric', minute: '2-digit' }), day] };
  });
}
