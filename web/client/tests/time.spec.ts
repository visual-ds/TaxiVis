import { expect, test } from '@playwright/test';
import {
  dayRange, describeElapsed, describeInstant, elapsedTicks, nameRange, recurrenceOf, recurrentRanges, steppedRanges, textAt, timeTicks,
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
