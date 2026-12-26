import type { DayInfo, DayKind, TimeRange } from './api';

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

/** Ranges of round lengths: `minutes`, or a calendar month from the start. */
export const LENGTHS: { label: string; minutes: number | null }[] = [
  { label: '1 hour', minutes: 60 }, { label: '1 day', minutes: 24 * 60 }, { label: '1 week', minutes: 7 * 24 * 60 }, { label: '1 month', minutes: null },
];
/** The end of a range of one of those lengths from a start. */
export function endAfter(start: string, minutes: number | null): string {
  if (minutes !== null) return shift(start, minutes);
  const date = new Date(toMs(start));
  date.setUTCMonth(date.getUTCMonth() + 1);
  return toText(date.getTime());
}

/** How long a range is by the clock: "1 day", "3 hours", "1 day 6 hours". */
export function describeLength(range: TimeRange): string {
  const minutes = Math.round((toMs(range.end) - toMs(range.start)) / 60_000);
  const parts = [[Math.floor(minutes / 1440), 'day'], [Math.floor((minutes % 1440) / 60), 'hour'], [minutes % 60, 'minute']] as const;
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}${n === 1 ? '' : 's'}`).join(' ') || 'No time';
}

/** The whole days a range touches, and how many they are. */
export function wholeDays(range: TimeRange): { days: TimeRange; count: number } {
  const start = `${range.start.slice(0, 10)}T00:00`;
  const midnight = `${range.end.slice(0, 10)}T00:00`;
  // A range that ends at midnight does not touch the day that starts then.
  const end = toMs(range.end) === toMs(midnight) && midnight > start ? midnight : shift(midnight, 24 * 60);
  return { days: { start, end }, count: Math.round((toMs(end) - toMs(start)) / 86_400_000) };
}

/** Consecutive ranges, each a step after the one before. */
export function steppedRanges(range: TimeRange, minutes: number, steps: number): TimeRange[] {
  return Array.from({ length: steps }, (_, i) => shiftRange(range, i * minutes));
}

/** Numbered as on a calendar; weekdays from Monday, 0, to Sunday, 6. */
export interface Recurrence {
  years: number[];
  months: number[]; // 1 to 12
  weekdays: number[]; // none means all
  hours: number[]; // none means all
  kinds?: DayKind[]; // only the days of these kinds; none means all
}

export const KINDS: { kind: DayKind; label: string; title: string }[] = [
  { kind: 'dry', label: 'Dry', title: 'Days with under a millimeter of rain and under an inch of snow, holidays apart' },
  { kind: 'rain', label: 'Rain', title: 'Days with a millimeter of rain or more, holidays and days of snow apart' },
  { kind: 'snow', label: 'Snow', title: 'Days when an inch of snow or more fell, holidays apart' },
  { kind: 'holiday', label: 'Holiday', title: 'Federal holidays, whatever their weather' },
];

/** What a day was like, in a few words: "Thanksgiving Day · rain, 3 mm". */
export function describeDay(info: DayInfo | undefined): string | null {
  if (!info) return null;
  const weather = info.rain === undefined ? null
    : (info.snow ?? 0) >= 25 ? `snow, ${Math.round(info.snow! / 10)} cm` : info.rain >= 1 ? `rain, ${Math.round(info.rain)} mm` : 'dry';
  const text = [info.holiday, weather].filter(Boolean).join(' · ');
  return text ? text[0].toUpperCase() + text.slice(1) : null;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** A recurrence in words: "Mon, Tue of Oct 2012, 5 PM – 8 PM, only rain". */
export function describeRecurrence({ years, months, weekdays, hours, kinds }: Recurrence): string {
  const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const days = weekdays.length && weekdays.length < 7 ? sorted(weekdays).map((day) => DAY_NAMES[day]).join(', ') : 'Every day';
  const when = `${months.length === 12 ? '' : `${sorted(months).map((month) => MONTH_NAMES[month - 1]).join(', ')} `}${sorted(years).join(', ')}`;
  const clock = (hour: number) => `${hour % 12 || 12} ${hour % 24 < 12 ? 'AM' : 'PM'}`;
  const runs = sorted(hours).reduce<[number, number][]>((list, hour) => {
    const last = list.at(-1);
    if (last && hour === last[1] + 1) last[1] = hour;
    else list.push([hour, hour]);
    return list;
  }, []);
  const within = !hours.length || new Set(hours).size === 24 ? '' : `, ${runs.map(([first, last]) => `${clock(first)} – ${clock(last + 1)}`).join(' and ')}`;
  return `${days} of ${when}${within}${kinds?.length ? `, only ${kinds.join(', ')}` : ''}`;
}

export function recurrenceOf(day: string): Recurrence {
  const date = new Date(toMs(`${day}T00:00`));
  return { years: [date.getUTCFullYear()], months: [date.getUTCMonth() + 1], weekdays: [(date.getUTCDay() + 6) % 7], hours: [] };
}

/**
 * The periods of a recurrence, as in the desktop's recurrent selection: runs of
 * hours within each day, or of whole days. They end one second before the next hour.
 */
export function recurrentRanges({ years, months, weekdays, hours, kinds }: Recurrence, known?: ReadonlyMap<string, DayInfo>): TimeRange[] {
  const DAY = 24 * 3_600_000;
  const days: number[] = [];
  // With kinds chosen, only the days known to be of one of them.
  const kind = (day: number) => known?.get(new Date(day).toISOString().slice(0, 10))?.kind;
  for (const year of [...years].sort((a, b) => a - b)) {
    for (const month of [...months].sort((a, b) => a - b)) {
      for (let day = Date.UTC(year, month - 1, 1); new Date(day).getUTCMonth() === month - 1; day += DAY) {
        if (weekdays.length && !weekdays.includes((new Date(day).getUTCDay() + 6) % 7)) continue;
        if (kinds?.length && !kinds.includes(kind(day)!)) continue;
        days.push(day);
      }
    }
  }
  const runs = (values: number[], step: number) =>
    values.reduce<[number, number][]>((list, value) => {
      const last = list.at(-1);
      if (last && value === last[1] + step) last[1] = value;
      else list.push([value, value]);
      return list;
    }, []);
  const range = (start: number, end: number) => ({ start: toText(start), end: new Date(end - 1000).toISOString().slice(0, 19) });
  const hourRuns = runs([...new Set(hours)].sort((a, b) => a - b), 1);
  if (!hours.length || new Set(hours).size === 24) return runs(days, DAY).map(([first, last]) => range(first, last + DAY));
  return days.flatMap((day) => hourRuns.map(([first, last]) => range(day + first * 3_600_000, day + (last + 1) * 3_600_000)));
}

/** Short name of a range: the day when it is whole, otherwise its times too. */
export function nameRange({ start, end }: TimeRange): string {
  const format = (time: string, options: Intl.DateTimeFormatOptions) => new Date(toMs(time)).toLocaleString('en-US', { timeZone: 'UTC', ...options });
  const day = (time: string) => format(time, { weekday: 'short', month: 'short', day: 'numeric' });
  const clock = (time: string) => format(time, { hour: 'numeric', minute: '2-digit' });
  const seconds = (toMs(end) - toMs(start)) / 1000;
  if (clock(start) === '12:00 AM' && (seconds === 86_400 || seconds === 86_399)) return `${day(start)}, ${format(start, { year: 'numeric' })}`;
  if (start.slice(0, 10) === end.slice(0, 10)) return `${day(start)}, ${clock(start)} – ${clock(end)}`;
  return `${day(start)}, ${clock(start)} – ${day(end)}, ${clock(end)}`;
}

export function describePeriods(ranges: TimeRange[]): string {
  if (ranges.length === 1) return describe(ranges[0]);
  return `${ranges.length} periods, ${describe({ start: ranges[0].start, end: ranges[ranges.length - 1].end })}`;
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

// ---- Ranges compared from a common start, in seconds from it

/** The clock when all the ranges start at the same time of day; otherwise, the time since the start. */
function elapsedClock(ranges: TimeRange[]) {
  const same = ranges.every((r) => r.start.slice(11, 16) === ranges[0].start.slice(11, 16));
  const offset = same ? (toMs(ranges[0].start) / 1000) % 86_400 : 0;
  return {
    offset,
    label(at: number): { day: string; time: string } {
      const minutes = Math.round((at + offset) / 60);
      const inDay = minutes % 1440;
      return {
        day: `Day ${Math.floor(minutes / 1440) + 1}`,
        time: same
          ? new Date(inDay * 60_000).toLocaleString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' })
          : `+${Math.floor(inDay / 60)}:${String(inDay % 60).padStart(2, '0')}`,
      };
    },
  };
}

const LONG = 90_000; // more than a day, even when the clock changes

export function describeElapsed(from: number, to: number, length: number, ranges: TimeRange[]): string {
  const { label } = elapsedClock(ranges);
  const text = (at: number) => (length > LONG ? `${label(at).day}, ${label(at).time}` : label(at).time);
  return `${text(from)} – ${text(to)}`;
}

export function elapsedTicks(from: number, to: number, count: number, ranges: TimeRange[]): { at: number; lines: string[] }[] {
  const step = 60 * (MINUTE_STEPS.find((s) => (to - from) / 60 / s <= count) ?? Math.ceil((to - from) / 86_400 / count) * 1440);
  const { offset, label } = elapsedClock(ranges);
  const ticks = [];
  for (let at = Math.ceil((from + offset) / step) * step - offset; at <= to + 1; at += step) {
    const { day, time } = label(at);
    ticks.push({ at, lines: step >= 86_400 ? [day] : to - from > LONG ? [time, day] : [time] });
  }
  return ticks;
}

/** The clock a number of seconds after a time, to the minute. */
export function clockAt(start: string, seconds: number): string {
  return new Date(toMs(start) + seconds * 1000).toLocaleString('en-US', {
    timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

// ---- What a range is compared with, to tell what is usual

export type ReferenceKind = 'none' | 'around' | 'before' | 'years' | 'alike';
export const REFERENCES: { kind: ReferenceKind; label: string; title: string }[] = [
  { kind: 'none', label: 'Nothing', title: '' },
  { kind: 'around', label: 'The weeks around', title: 'The same weekday and hours in the four weeks before and the four after' },
  { kind: 'before', label: 'The weeks before', title: 'The same weekday and hours in the eight weeks before, as it would have looked then' },
  { kind: 'years', label: 'Other years', title: 'The same weekday and hours in the nearest week of each other year of the data, and the two weeks to each side of it' },
  {
    kind: 'alike', label: 'Days like it',
    title: 'The same weekday and hours in the eight nearest weeks, up to half a year away, whose day was of the same kind: dry, of rain, of snow or a holiday',
  },
];

/** The day a range is within, when it is within one: "2012-10-29". */
export function dayOf(range: TimeRange): string | null {
  const day = range.start.slice(0, 10);
  return range.end <= shift(`${day}T00:00`, 24 * 60) ? day : null;
}

/** Days of a kind, in words: "days of rain". */
export const KIND_DAYS: Record<DayKind, string> = { dry: 'dry days', rain: 'days of rain', snow: 'days of snow', holiday: 'holidays' };

/**
 * The ranges a range is compared with. They are whole weeks apart, which keeps the weekday and the clock; a
 * range longer than a week moves by as many whole weeks as it takes not to overlap itself. Days like it need
 * what the server knows of each day.
 */
export function referenceRanges(range: TimeRange, kind: ReferenceKind, years: number[], days?: ReadonlyMap<string, DayInfo>): TimeRange[] {
  const week = 7 * 24 * 60;
  const step = Math.max(1, Math.ceil((toMs(range.end) - toMs(range.start)) / 60_000 / week)) * week;
  if (kind === 'alike') {
    // A range within a day of a known kind, against the nearest days of that kind, in the years with trips.
    const day = dayOf(range);
    const like = day && days?.get(day)?.kind;
    if (!like) return [];
    const found: TimeRange[] = [];
    for (let weeks = 1; weeks <= 26 && found.length < 8; ++weeks) {
      for (const other of [shiftRange(range, -weeks * week), shiftRange(range, weeks * week)]) {
        const there = other.start.slice(0, 10);
        if (found.length < 8 && days!.get(there)?.kind === like && years.includes(Number(there.slice(0, 4)))) found.push(other);
      }
    }
    return found.sort((a, b) => (a.start < b.start ? -1 : 1));
  }
  if (kind === 'around') return [-4, -3, -2, -1, 1, 2, 3, 4].map((k) => shiftRange(range, k * step));
  if (kind === 'before') return [-8, -7, -6, -5, -4, -3, -2, -1].map((k) => shiftRange(range, k * step));
  if (kind !== 'years') return [];
  // A year later the same date is another weekday: the nearest whole weeks keep it, and the weeks around that
  // one make enough times to tell what is usual.
  const year = Number(range.start.slice(0, 4));
  return years.filter((other) => other !== year).flatMap((other) => {
    const weeks = Math.round(((other - year) * 365.2425) / 7);
    return [-2, -1, 0, 1, 2].map((k) => shiftRange(range, weeks * week + k * step));
  });
}
