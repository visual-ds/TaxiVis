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
