import { expect, test } from '@playwright/test';
import { describeInstant, textAt, timeTicks } from '../src/time';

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
