import { expect, test } from '@playwright/test';
import {
  dayRange, describeDay, describeElapsed, describeInstant, elapsedTicks, nameRange, recurrenceOf, recurrentRanges, referenceRanges, steppedRanges, textAt,
  timeTicks,
} from '../src/time';

const at = (iso: string) => Date.parse(iso) / 1000;

test('shows instants in New York time', () => {
  expect(textAt(at('2013-01-13T05:00:00Z'))).toBe('2013-01-13T00:00');
  expect(textAt(at('2012-07-01T04:00:31Z'))).toBe('2012-07-01T00:01'); // summer, nearest minute
  expect(describeInstant(at('2012-12-31T13:00:00Z'))).toBe('Mon, Dec 31, 2012, 8:00 AM');
});

test('places round time ticks', () => {
  const day = timeTicks(at('2013-01-13T05:00:00Z'), at('2013-01-14T05:00:00Z'), 8);
  expect(day.map((t) => t.lines[0])).toEqual(['12:00 AM', '3:00 AM', '6:00 AM', '9:00 AM', '12:00 PM', '3:00 PM', '6:00 PM', '9:00 PM', '12:00 AM']);
  expect(day[0]).toEqual({ at: at('2013-01-13T05:00:00Z'), lines: ['12:00 AM', 'Jan 13'] });
  // The clock went forward on 2012-03-11 at 2:00: midnight stays midnight.
  const spring = timeTicks(at('2012-03-10T05:00:00Z'), at('2012-03-13T04:00:00Z'), 4);
  expect(spring.map((t) => t.at)).toEqual(['2012-03-10T05', '2012-03-11T05', '2012-03-12T04', '2012-03-13T04'].map((t) => at(`${t}:00:00Z`)));
  const years = timeTicks(at('2009-01-01T05:00:00Z'), at('2013-01-01T05:00:00Z'), 10);
  expect(years.length).toBeGreaterThan(6);
  expect(years[0].lines).toEqual(['Jan', '2009']);
  expect(years.at(-1)!.lines).toEqual(['Jan', '2013']);
});

test('lists the periods of a recurrent selection', () => {
  expect(recurrenceOf('2013-01-13')).toEqual({ years: [2013], months: [1], weekdays: [6], hours: [] });
  // Figure 11 of the paper: the Mondays of May 2011 and 2012.
  const mondays = recurrentRanges({ years: [2012, 2011], months: [5], weekdays: [0], hours: [] });
  expect(mondays.map((r) => r.start.slice(0, 10))).toEqual([
    '2011-05-02', '2011-05-09', '2011-05-16', '2011-05-23', '2011-05-30', '2012-05-07', '2012-05-14', '2012-05-21', '2012-05-28',
  ]);
  expect(mondays[0]).toEqual({ start: '2011-05-02T00:00', end: '2011-05-02T23:59:59' });
  // Consecutive days and hours are single periods.
  expect(recurrentRanges({ years: [2012], months: [1, 2, 4], weekdays: [], hours: [] })).toEqual([
    { start: '2012-01-01T00:00', end: '2012-02-29T23:59:59' }, { start: '2012-04-01T00:00', end: '2012-04-30T23:59:59' },
  ]);
  const rush = recurrentRanges({ years: [2012], months: [2], weekdays: [2], hours: [9, 8, 23] });
  expect(rush).toHaveLength(10);
  expect(rush.slice(0, 2)).toEqual([
    { start: '2012-02-01T08:00', end: '2012-02-01T09:59:59' }, { start: '2012-02-01T23:00', end: '2012-02-01T23:59:59' },
  ]);
});

test('names compared ranges and their common axis', () => {
  const week = steppedRanges(dayRange('2012-10-28'), 1440, 7);
  expect(week[6]).toEqual({ start: '2012-11-03T00:00', end: '2012-11-04T00:00' });
  expect(nameRange(week[1])).toBe('Mon, Oct 29, 2012');
  expect(elapsedTicks(0, 86_400, 4, week).map((t) => t.lines)).toEqual([['12:00 AM'], ['6:00 AM'], ['12:00 PM'], ['6:00 PM'], ['12:00 AM']]);
  const hours = steppedRanges({ start: '2012-10-28T08:00', end: '2012-10-28T09:00' }, 60, 2);
  expect(nameRange(hours[1])).toBe('Sun, Oct 28, 9:00 AM – 10:00 AM');
  expect(elapsedTicks(0, 3600, 2, hours).map((t) => t.lines)).toEqual([['+0:00'], ['+0:30'], ['+1:00']]);
  expect(describeElapsed(86_400, 90_000, 7 * 86_400, week)).toBe('Day 2, 12:00 AM – Day 2, 1:00 AM');
});

test('finds the times a range is compared with', () => {
  // The Monday of hurricane Sandy. The clock went back on November 4: the hours stay the same.
  const sandy = { start: '2012-10-29T06:00', end: '2012-10-29T10:00' };
  const starts = (ranges: { start: string; end: string }[]) => ranges.map((r) => r.start);
  const around = referenceRanges(sandy, 'around', [2012]);
  expect(starts(around)).toEqual(['10-01', '10-08', '10-15', '10-22', '11-05', '11-12', '11-19', '11-26'].map((day) => `2012-${day}T06:00`));
  expect(around[4]).toEqual({ start: '2012-11-05T06:00', end: '2012-11-05T10:00' });
  expect(starts(referenceRanges(sandy, 'before', [2012])).at(0)).toBe('2012-09-03T06:00');
  expect(starts(referenceRanges(sandy, 'before', [2012])).at(-1)).toBe('2012-10-22T06:00');
  // In other years the same date is another weekday: the nearest Mondays, five of each year.
  expect(starts(referenceRanges(sandy, 'years', [2009, 2011, 2012]))).toEqual(
    ['2009-10-12', '2009-10-19', '2009-10-26', '2009-11-02', '2009-11-09', '2011-10-17', '2011-10-24', '2011-10-31', '2011-11-07', '2011-11-14']
      .map((day) => `${day}T06:00`),
  );
  expect(referenceRanges(sandy, 'years', [2012])).toEqual([]);
  expect(referenceRanges(sandy, 'none', [2011, 2012])).toEqual([]);
  // Ten days move by two weeks, so that they do not overlap themselves.
  const days = referenceRanges({ start: '2012-06-01T00:00', end: '2012-06-11T00:00' }, 'around', [2012]);
  expect(starts(days).slice(3, 5)).toEqual(['2012-05-18T00:00', '2012-06-15T00:00']);
  expect(days[3].end).toBe('2012-05-28T00:00');
});

test('chooses days by what they were like', () => {
  // A week of October 2012: a holiday, three days of rain, and one the weather is not known of.
  const days = new Map([
    ['2012-10-08', { day: '2012-10-08', kind: 'holiday' as const, holiday: 'Columbus Day', rain: 2.1, snow: 0 }],
    ['2012-10-09', { day: '2012-10-09', kind: 'rain' as const, rain: 5.3, snow: 0 }],
    ['2012-10-10', { day: '2012-10-10', kind: 'rain' as const, rain: 1.2, snow: 0 }],
    ['2012-10-11', { day: '2012-10-11', kind: 'dry' as const, rain: 0, snow: 0 }],
    ['2012-10-12', { day: '2012-10-12', kind: 'rain' as const, rain: 18, snow: 0 }],
    ['2012-10-13', { day: '2012-10-13', kind: 'snow' as const, rain: 30, snow: 254 }],
    ['2012-10-14', { day: '2012-10-14' }],
  ]);
  const october = { years: [2012], months: [10], weekdays: [], hours: [] };
  const starts = (kinds: ('dry' | 'rain' | 'snow' | 'holiday')[], hours: number[] = []) => recurrentRanges({ ...october, hours, kinds }, days).map((r) => `${r.start.slice(8)}–${r.end.slice(8)}`);
  expect(starts(['rain'])).toEqual(['09T00:00–10T23:59:59', '12T00:00–12T23:59:59']); // days in a row are one period
  expect(starts(['rain', 'holiday'])).toEqual(['08T00:00–10T23:59:59', '12T00:00–12T23:59:59']);
  expect(starts(['dry'], [17, 18])).toEqual(['11T17:00–11T18:59:59']);
  expect(starts(['snow'])).toEqual(['13T00:00–13T23:59:59']);
  expect(recurrentRanges({ ...october, kinds: [] }, days)).toHaveLength(1); // no kind chosen: the whole month
  expect(recurrentRanges({ ...october, kinds: ['rain'] })).toEqual([]); // nothing is known of the days
  expect(describeDay(days.get('2012-10-08'))).toBe('Columbus Day · rain, 2 mm');
  expect(describeDay(days.get('2012-10-11'))).toBe('Dry');
  expect(describeDay(days.get('2012-10-13'))).toBe('Snow, 25 cm');
  expect(describeDay(days.get('2012-10-14'))).toBeNull();
  expect(describeDay(undefined)).toBeNull();
});
