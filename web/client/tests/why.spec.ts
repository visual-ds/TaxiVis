import { expect, test, type Page } from '@playwright/test';
import type { DayInfo, WhyPart } from '../src/api';
import { against, nameFilter, namePart, nameStretch, narrowed, waysOpen } from '../src/apart';
import { addRegion, constraints, EMPTY, type LatLon } from '../src/regions';
import { dayOf, referenceRanges } from '../src/time';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

const open = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  await expect(found(page)).toHaveAttribute('aria-busy', 'false');
};
const found = (page: Page) => page.getByRole('region', { name: 'Findings' });
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const list = (page: Page) => page.locator('.found');
const way = (page: Page, name: string) => list(page).getByRole('region', { name, exact: true });
const said = (page: Page, by: string) => page.getByTestId(`why-${by}`);

const SQUARE: LatLon[] = [[40.75, -74], [40.75, -73.97], [40.77, -73.97], [40.77, -74]];
const part = (more: Partial<WhyPart>): WhyPart => ({
  trips: 100, margin: 0, usual: { median: 400, low: 300, high: 500 }, share: 0.05, usualShare: { median: 0.1, low: 0.08, high: 0.12 }, excess: -100, beyond: 9, ...more,
});

test('tells what a query can still be narrowed by', () => {
  const data = { neighborhoods: true, cardTips: true };
  const closed = (graph: typeof EMPTY, filters = [] as { attribute: string }[], known = data) =>
    Object.fromEntries(waysOpen(graph, filters, known).filter((each) => each.closed).map((each) => [each.by, each.closed]));
  expect(waysOpen(EMPTY, [], data).map((each) => each.by)).toEqual(['time', 'pickup', 'dropoff', 'card', 'distance', 'fare', 'duration', 'passengers']);
  expect(closed(EMPTY)).toEqual({});
  // Regions are alternatives: a neighborhood narrows the query only at the end they leave free.
  const from = addRegion(EMPTY, 'pickup', SQUARE);
  expect(closed(from)).toEqual({ pickup: 'The regions already say where the trips start' });
  expect(closed(addRegion(EMPTY, 'dropoff', SQUARE))).toEqual({ dropoff: 'The regions already say where the trips end' });
  const both = 'The regions already say where the trips start and end';
  expect(closed(addRegion(EMPTY, 'either', SQUARE))).toEqual({ pickup: both, dropoff: both });
  expect(closed(addRegion(from, 'dropoff', SQUARE))).toEqual({ pickup: both, dropoff: both });
  // And so are the ranges of a filter.
  expect(closed(EMPTY, [{ attribute: 'fare' }, { attribute: 'card' }])).toEqual({ fare: 'Already filtered', card: 'Already filtered' });
  expect(closed(EMPTY, [], { neighborhoods: false, cardTips: false })).toEqual({
    pickup: 'The server has no neighborhoods', dropoff: 'The server has no neighborhoods', card: 'The data does not tell how a trip was paid',
  });
});

test('adds a part to a query as a time, a filter or a region with its links', () => {
  const start = Date.parse('2012-10-29T22:00:00Z') / 1000; // 6 PM in New York
  expect(narrowed({ graph: EMPTY, filters: [] }, 'time', part({ start, end: start + 6 * 3600 }), null))
    .toEqual({ ranges: [{ start: '2012-10-29T18:00', end: '2012-10-30T00:00' }], recurrence: null });
  const cheap = { attribute: 'fare', max: 9.99 };
  expect(narrowed({ graph: EMPTY, filters: [cheap] }, 'card', part({ filter: { attribute: 'card', min: 1 } }), null)).toEqual({ filters: [cheap, { attribute: 'card', min: 1 }] });
  // Without regions, the neighborhood is one; without its outline, nothing can be added.
  expect(narrowed({ graph: EMPTY, filters: [] }, 'pickup', part({ place: 3, name: 'JFK' }), null)).toBeNull();
  const alone = narrowed({ graph: EMPTY, filters: [] }, 'pickup', part({ place: 3, name: 'JFK' }), SQUARE) as { graph: typeof EMPTY; selection: Set<number> };
  expect(constraints(alone.graph)).toEqual([{ pickup: SQUARE }]);
  expect([...alone.selection]).toEqual([1]);
  // With regions where the trips start, the trips from each of them to the neighborhood: not one more place to start from.
  const other: LatLon[] = SQUARE.map(([lat, lon]) => [lat + 0.05, lon]);
  const two = addRegion(addRegion(EMPTY, 'pickup', SQUARE), 'pickup', other);
  const linked = narrowed({ graph: two, filters: [] }, 'dropoff', part({ place: 3, name: 'JFK' }), SQUARE.map(([lat, lon]): LatLon => [lat - 0.1, lon])) as { graph: typeof EMPTY };
  expect(linked.graph.links.map(({ from, to }) => [from, to])).toEqual([[1, 3], [2, 3]]);
  expect(constraints(linked.graph).map((each) => [each.pickup, each.dropoff?.[0]])).toEqual([[SQUARE, [40.65, -74]], [other, [40.65, -74]]]);
  const back = narrowed({ graph: addRegion(EMPTY, 'dropoff', SQUARE), filters: [] }, 'pickup', part({ place: 3 }), other) as { graph: typeof EMPTY };
  expect(constraints(back.graph)).toEqual([{ pickup: other, dropoff: SQUARE }]);
});

test('names parts as their limits read', () => {
  expect(nameFilter({ attribute: 'distance', max: 1.99 })).toBe('Under 2 miles');
  expect(nameFilter({ attribute: 'distance', max: 0.99 })).toBe('Under 1 mile');
  expect(nameFilter({ attribute: 'distance', min: 2, max: 9.99 })).toBe('2 to 10 miles');
  expect(nameFilter({ attribute: 'distance', min: 10 })).toBe('10 miles or more');
  expect(nameFilter({ attribute: 'fare', min: 45 })).toBe('US$ 45 or more');
  expect(nameFilter({ attribute: 'fare', min: 7.5, max: 9.99 })).toBe('US$ 7.5 to 10');
  expect(nameFilter({ attribute: 'fare', max: 4.99 })).toBe('Under US$ 5');
  expect(nameFilter({ attribute: 'duration', max: 4 })).toBe('Under 5 minutes');
  expect(nameFilter({ attribute: 'duration', min: 5, max: 44 })).toBe('5 to 45 minutes');
  expect(nameFilter({ attribute: 'passengers', max: 1 })).toBe('At most 1 passenger');
  expect(nameFilter({ attribute: 'passengers', min: 2, max: 2 })).toBe('2 passengers');
  expect(nameFilter({ attribute: 'passengers', min: 3, max: 4 })).toBe('3 to 4 passengers');
  expect(nameFilter({ attribute: 'passengers', min: 5 })).toBe('5 passengers or more');
  expect(nameFilter({ attribute: 'card', min: 1 })).toBe('Card');
  expect(nameFilter({ attribute: 'card', max: 0 })).toBe('Cash');

  const at = (text: string) => Date.parse(`${text}:00Z`) / 1000 + 4 * 3600; // New York, in summer time
  const day = { start: '2012-10-29T00:00', end: '2012-10-30T00:00' };
  expect(nameStretch(at('2012-10-29T18:00'), at('2012-10-30T00:00'), day)).toBe('6 PM – 12 AM');
  expect(nameStretch(at('2012-10-29T08:15'), at('2012-10-29T08:30'), { start: '2012-10-29T08:00', end: '2012-10-29T09:00' })).toBe('8:15 AM – 8:30 AM');
  const week = { start: '2012-10-22T00:00', end: '2012-10-29T00:00' };
  expect(nameStretch(at('2012-10-27T00:00'), at('2012-10-29T00:00'), week)).toBe('Sat, Oct 27 – Sun, Oct 28');
  expect(nameStretch(at('2012-10-27T00:00'), at('2012-10-28T00:00'), week)).toBe('Sat, Oct 27');
  expect(nameStretch(at('2012-10-27T12:00'), at('2012-10-28T00:00'), week)).toBe('Sat, Oct 27, 12 PM – 12 AM');
  expect(nameStretch(at('2012-10-27T12:00'), at('2012-10-28T12:00'), week)).toBe('Sat, Oct 27, 12 PM – Sun, Oct 28, 12 PM');
  expect(namePart('pickup', part({ place: 3, name: 'JFK' }), day)).toBe('JFK');
  expect(namePart('fare', part({ filter: { attribute: 'fare', min: 45 } }), day)).toBe('US$ 45 or more');

  // With the whole below usual, a part that lost share fell more; one that gained it fell less, or rose.
  expect(against(part({ excess: -100 }), 'below')).toBe('fell more');
  expect(against(part({ excess: 100, trips: 350 }), 'below')).toBe('fell less');
  expect(against(part({ excess: 100, trips: 450 }), 'below')).toBe('rose');
  expect(against(part({ excess: 100, trips: 900 }), 'above')).toBe('rose more');
  expect(against(part({ excess: -100, trips: 450 }), 'above')).toBe('rose less');
  expect(against(part({ excess: -100, trips: 100 }), 'within')).toBe('fell');
});

test('compares a day with the nearest days of its kind', () => {
  // Mondays from September 2012 on: Sandy's and three more of rain, a holiday, and the rest dry.
  const rain = ['2012-10-29', '2012-09-03', '2012-10-15', '2012-11-12', '2012-12-10', '2012-12-17'];
  const days = new Map<string, DayInfo>();
  for (let day = Date.parse('2012-01-02T00:00Z'); day < Date.parse('2014-01-01T00:00Z'); day += 7 * 86_400_000) {
    const text = new Date(day).toISOString().slice(0, 10);
    days.set(text, { day: text, kind: text === '2012-10-08' ? 'holiday' : rain.includes(text) ? 'rain' : 'dry' });
  }
  const sandy = { start: '2012-10-29T06:00', end: '2012-10-29T09:00' };
  expect(dayOf(sandy)).toBe('2012-10-29');
  expect(dayOf({ start: '2012-10-29T00:00', end: '2012-10-30T00:00' })).toBe('2012-10-29');
  expect(dayOf({ start: '2012-10-29T00:00', end: '2012-10-30T00:01' })).toBeNull();
  // The same hours of the Mondays of rain within half a year, in order; those of a year without trips do not count.
  expect(referenceRanges(sandy, 'alike', [2012], days).map((each) => each.start)).toEqual(
    ['2012-09-03T06:00', '2012-10-15T06:00', '2012-11-12T06:00', '2012-12-10T06:00', '2012-12-17T06:00'],
  );
  expect(referenceRanges(sandy, 'alike', [2012], days).every((each) => each.end.endsWith('T09:00'))).toBe(true);
  // A dry Monday: the eight nearest dry ones, which leaves out the holiday and the rain around it.
  const dry = referenceRanges({ start: '2012-10-22T00:00', end: '2012-10-23T00:00' }, 'alike', [2012, 2013], days).map((each) => each.start.slice(0, 10));
  expect(dry).toEqual(['2012-09-10', '2012-09-17', '2012-09-24', '2012-10-01', '2012-11-05', '2012-11-19', '2012-11-26', '2012-12-03']);
  // Without what the days were like, or over several days, there are no days like it.
  expect(referenceRanges(sandy, 'alike', [2012])).toEqual([]);
  expect(referenceRanges({ start: '2012-10-29T00:00', end: '2012-10-31T00:00' }, 'alike', [2012], days)).toEqual([]);
  expect(referenceRanges(sandy, 'alike', [2011], days)).toEqual([]);
});

test('asks why of the selection in view, and says when nothing tells what is usual', async ({ page, context }) => {
  const asked = page.waitForRequest((request) => request.url().endsWith('/api/why'));
  await open(page);
  await tab(page, 'Why').click();
  // The whole range against the weeks around, by every way the query leaves open.
  const body = (await asked).postDataJSON();
  expect(body).toMatchObject({ start: '2013-01-13T00:00', end: '2013-01-14T00:00', constraints: [], filters: [] });
  expect(body.by).toEqual(['time', 'pickup', 'dropoff', 'card', 'distance', 'fare', 'duration', 'passengers']);
  expect(body.reference).toHaveLength(8);
  expect(body.reference[3]).toEqual([{ start: '2013-01-06T00:00', end: '2013-01-07T00:00' }]);
  // The bundled trips are of one day.
  await expect(list(page)).toHaveText(/^Only [0-2] of the 8 times to compare Sun, Jan 13, 2013 with have trips: too few to say what is usual\.$/);

  // The list comes back with a link.
  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(400);
  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(page.url());
  await expect(tab(copy, 'Why')).toHaveAttribute('aria-selected', 'true');
  await expect(list(copy)).toContainText('too few to say what is usual');

  // Several times at once have no one usual value.
  await page.getByRole('tab', { name: 'Recurrent' }).click();
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(list(page)).toHaveText('A recurrent selection has several times: query one of them to ask why it is as it is.');
});

test('compares with days like it, and says when the data has none', async ({ page }) => {
  await open(page);
  const versus = page.getByLabel('Compare with');
  await expect(versus.locator('option')).toHaveText(['Nothing', 'The weeks around', 'The weeks before', 'Other years', 'Days like it']);
  // The Sundays of the same kind nearest to this one, in the year of the data.
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/aggregate') && r.postDataJSON()?.reference?.length === 8 && r.postDataJSON().bins === 1);
  await versus.selectOption('Days like it');
  const { reference } = (await asked).postDataJSON();
  expect(reference.every(([each]: [{ start: string; end: string }]) => /^2013-\d\d-\d\dT00:00$/.test(each.start) && new Date(`${each.start}Z`).getUTCDay() === 0)).toBe(true);
  await expect(page.getByTestId('usual')).toHaveText(/^No usual value: [0-2] of 8 times to compare with have trips$/);
  // The data is of one year: no other to compare with.
  await versus.selectOption('Other years');
  await expect(page.getByTestId('usual')).toHaveText('No usual value: the data has no other years to compare with');
});

test('lists the parts that stand apart and adds one to the query', async ({ page }) => {
  // What the server would say of a day far below usual: its evening, two neighborhoods, card trips and long ones.
  const midnight = Date.parse('2013-01-13T05:00:00Z') / 1000;
  const share = (now: number, usual: number) => ({ share: now, usualShare: { median: usual, low: usual * 0.9, high: usual * 1.1 } });
  const usual = (median: number) => ({ median, low: median * 0.8, high: median * 1.2 });
  const answers: Record<string, object> = {
    time: { looked: 299, found: 1, times: 8, width: 3600, parts: [
      { trips: 300, margin: 0, usual: usual(6000), ...share(0.1, 0.34), excess: -720, beyond: 40, start: midnight + 18 * 3600, end: midnight + 24 * 3600 },
    ] },
    pickup: { looked: 40, found: 7, times: 8, parts: [
      { trips: 60, margin: 0, usual: usual(1500), ...share(0.02, 0.08), excess: -180, beyond: 9, place: 70, name: 'Midtown' },
      { trips: 330, margin: 0, usual: usual(300), ...share(0.11, 0.02), excess: 270, beyond: 7, place: 12, name: 'Chelsea' },
    ] },
    dropoff: { looked: 44, found: 1, times: 8, parts: [
      { trips: 30, margin: 0, usual: usual(900), ...share(0.01, 0.05), excess: -120, beyond: 8, place: 12, name: 'Chelsea' },
    ] },
    card: { looked: 2, found: 1, times: 8, parts: [
      { trips: 900, margin: 0, usual: usual(6000), ...share(0.3, 0.5), excess: -600, beyond: 12, filter: { attribute: 'card', min: 1 } },
    ] },
    distance: { looked: 20, found: 1, times: 8, parts: [
      { trips: 150, margin: 0, usual: usual(2000), ...share(0.05, 0.17), excess: -360, beyond: 11, filter: { attribute: 'distance', min: 5 } },
    ] },
    fare: { looked: 27, found: 0, times: 8, parts: [] },
    duration: { looked: 27, found: 0, times: 8, parts: [] },
    passengers: { looked: 9, found: 0, times: 8, parts: [] },
  };
  const asked: { by: string[]; start: string; end: string; constraints: unknown[]; filters: unknown[] }[] = [];
  await page.route('**/api/why', async (route) => {
    const request = route.request().postDataJSON();
    asked.push(request);
    await route.fulfill({ json: {
      trips: { value: 3000, margin: 0, data: 3000 }, usual: usual(12000), references: { asked: 8, used: 8, needed: 4 },
      dimensions: request.by.map((by: string) => ({ by, ...answers[by] })),
    } });
  });
  // The summary's own usual value, so that it offers to ask why.
  await page.route('**/api/aggregate', async (route) => {
    const request = route.request().postDataJSON();
    if (!request.reference || request.bins !== 1) return route.fallback();
    await route.fulfill({ json: {
      plot: 'series', start: midnight, end: midnight + 86400, width: 86400, references: { asked: 8, used: 8, needed: 4 },
      groups: [{ group: -1, values: [3000], margins: [0], usual: { median: [40000], low: [32000], high: [48000] } }],
    } });
  });
  await open(page);
  // From the summary: once it is compared with other times, it offers to say why.
  await expect(page.getByRole('button', { name: 'Why?' })).toHaveCount(0);
  await page.getByLabel('Compare with').selectOption('The weeks around');
  await expect(page.getByTestId('usual')).toContainText('below usual');
  await page.getByRole('button', { name: 'Why?' }).click();
  await expect(tab(page, 'Why')).toHaveAttribute('aria-selected', 'true');

  await expect(list(page).locator('.scope')).toContainText('Sun, Jan 13, 2013 · 75% below usual, against the weeks around. The parts of it that changed more, or less, than the whole:');
  await expect(list(page).getByRole('region')).toHaveCount(8); // every way of telling the trips apart, with or without parts
  await expect(said(page, 'time')).toHaveText('1 apart');
  await expect(said(page, 'pickup')).toHaveText('The 2 largest of 7 apart');
  await expect(said(page, 'fare')).toHaveText('Alike: no range of it stands apart');
  await expect(said(page, 'passengers')).toHaveText('Alike: no number of them stands apart');
  await expect(way(page, 'When').locator('li')).toHaveText('6 PM – 12 AMfell more−95%300 of 6K');
  await expect(way(page, 'From where').locator('li')).toHaveText(['Midtownfell more−96%60 of 1.5K', 'Chelsearose+10%330 of 300']);
  await expect(way(page, 'Paid').locator('li')).toHaveText('Cardfell more−85%900 of 6K');
  await expect(way(page, 'Distance').locator('li')).toHaveText('5 miles or morefell more−93%150 of 2K');
  await expect(way(page, 'When').locator('li')).toHaveAttribute(
    'title', '300 trips; usually ≈ 6,000 (4,800 to 7,200). 10% of the trips of the selection; usually 34% (31% to 37%)',
  );
  // Each part is drawn against the whole: its dot, on its side of usual, and the line of the whole selection.
  await expect(way(page, 'From where').locator('li svg circle')).toHaveCount(2);
  const [whole, fell, rose] = await way(page, 'From where').evaluate((section) => [
    section.querySelector('line.whole')!.getAttribute('x1'), ...[...section.querySelectorAll('circle')].map((dot) => dot.getAttribute('cx')),
  ].map(Number));
  expect(fell).toBeLessThan(whole);
  expect(rose).toBeGreaterThan(whole);
  // The longest bar is of the largest excess.
  const bars = await list(page).locator('li .bar i').evaluateAll((all) => all.map((bar) => bar.getBoundingClientRect().width));
  expect(Math.max(...bars)).toBe(bars[0]);

  // Pointing at a neighborhood brings it out on the map.
  await expect(page.locator('.spot path')).toHaveCount(0);
  await way(page, 'From where').locator('li').first().hover();
  await expect(page.locator('.spot path')).toHaveCount(1);

  // The evening: the query becomes those hours, and the list is asked again of them. The one before can come back.
  await expect(list(page).getByRole('button', { name: 'Back' })).toHaveCount(0);
  await way(page, 'When').locator('li').click();
  await expect(page.getByTestId('period')).toContainText('Sun, Jan 13, 2013, 6:00 PM – Mon, Jan 14, 2013, 12:00 AM');
  await expect.poll(() => asked.at(-1)).toMatchObject({ start: '2013-01-13T18:00', end: '2013-01-14T00:00' });
  await expect(list(page).locator('.scope')).toContainText('This query came from a row of this list.');
  await list(page).getByRole('button', { name: 'Back' }).click();
  await expect(page.getByTestId('period')).toContainText('Sun, Jan 13, 2013, 12:00 AM – Mon, Jan 14, 2013, 12:00 AM');
  await expect(list(page).getByRole('button', { name: 'Back' })).toHaveCount(0);

  // Card trips: a filter, there to change like any other, which that way of telling them apart no longer adds to.
  await way(page, 'Paid').getByRole('button', { name: 'Card' }).click();
  await expect(page.getByRole('group', { name: 'Payment' }).getByRole('button', { name: 'Card' })).toHaveAttribute('aria-pressed', 'true');
  await expect(said(page, 'card')).toHaveText('Already filtered');
  await expect(way(page, 'Paid').locator('li')).toHaveCount(0);
  await expect.poll(() => asked.at(-1)).toMatchObject({ filters: [{ attribute: 'card', min: 1 }], by: ['time', 'pickup', 'dropoff', 'distance', 'fare', 'duration', 'passengers'] });

  // A neighborhood where they start: a region, selected. The other end can still be told apart, through a link.
  await way(page, 'From where').getByRole('button', { name: 'Midtown' }).click();
  await expect(page.locator('.region')).toHaveCount(1);
  await expect(page.locator('.region')).toHaveAttribute('data-type', 'pickup');
  await expect(page.locator('.region')).toHaveAttribute('data-selected', 'true');
  await expect(said(page, 'pickup')).toHaveText('The regions already say where the trips start');
  await expect.poll(() => asked.at(-1)?.by).toEqual(['time', 'dropoff', 'distance', 'fare', 'duration', 'passengers']);
  expect(asked.at(-1)!.constraints).toHaveLength(1);
  await way(page, 'To where').getByRole('button', { name: 'Chelsea' }).click();
  await expect(page.locator('.region')).toHaveCount(2);
  await expect(page.locator('.link')).toHaveCount(1);
  const both = 'The regions already say where the trips start and end';
  await expect(said(page, 'dropoff')).toHaveText(both);
  await expect(said(page, 'pickup')).toHaveText(both);
  await expect.poll(() => asked.at(-1)?.constraints).toHaveLength(1); // the trips from the one to the other
  expect(Object.keys(asked.at(-1)!.constraints[0] as object).sort()).toEqual(['dropoff', 'pickup']);

  // Each of those was a step back: to the region alone, to the filter alone, to the day.
  await list(page).getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.region')).toHaveCount(1);
  await list(page).getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.region')).toHaveCount(0);
  await expect(said(page, 'card')).toHaveText('Already filtered');
  await list(page).getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('group', { name: 'Payment' }).getByRole('button', { name: 'Any' })).toHaveAttribute('aria-pressed', 'true');
  await expect(list(page).getByRole('button', { name: 'Back' })).toHaveCount(0);
});

test('says when no part stands apart, and what the day was like', async ({ page }) => {
  await page.route('**/api/why', async (route) => {
    const request = route.request().postDataJSON();
    await route.fulfill({ json: {
      trips: { value: 9795, margin: 0, data: 9795 }, usual: { median: 10000, low: 9000, high: 11000 }, references: { asked: 8, used: 8, needed: 4 },
      dimensions: request.by.map((by: string) => ({ by, looked: 20, found: 0, times: by === 'time' ? 3 : 8, parts: [] })),
    } });
  });
  await open(page);
  await tab(page, 'Why').click();
  await expect(page.getByTestId('whole')).toHaveText('within the usual range');
  await expect(list(page).locator('.scope')).toContainText('No part of it changed more, or less, than the whole: whatever it is, it is alike all over.');
  await expect(said(page, 'pickup')).toHaveText('Alike: no neighborhood stands apart');
  await expect(said(page, 'card')).toHaveText('Alike: neither card nor cash stands apart');
  await expect(said(page, 'time')).toHaveText('The clock changes in it, or in the times compared with');
  await expect(list(page).locator('li')).toHaveCount(0);
  // The weather of that Sunday is known; the other Sundays like it have no trips here to compare it with.
  await expect(page.getByTestId('like')).toContainText(/^(Dry|Rain, \d+ mm|Snow, \d+ cm)\./);
  await expect(page.getByTestId('like')).toContainText(/Too few of the (dry days|days of rain|days of snow) like it have trips to compare it with\./);
  // Comparing with those is one click away, and then the list is of that comparison.
  await page.getByTestId('like').getByRole('button', { name: 'Compare with those' }).click();
  await expect(page.getByLabel('Compare with')).toHaveValue('alike');
  await expect(list(page).locator('.scope')).toContainText('against days like it');
  await expect(page.getByTestId('like').getByRole('button')).toHaveCount(0);
});
