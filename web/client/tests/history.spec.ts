import { readFile, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Link } from '../src/link';
import { EMPTY } from '../src/regions';
import { describeChange, fromFile, merge, NO_TRAIL, pathTo, readTrail, toFile, toReport, trailKey, visit, withNote, type Trail } from '../src/trail';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

// ---- The steps themselves

const day = (date: number) => ({ start: `2013-01-${date}T00:00`, end: `2013-01-${date + 1}T00:00` });
const pageOf = (date: number, more: Partial<Link['views'][0]> = {}): Link => ({
  views: [{ range: day(date), graph: EMPTY, filters: [], type: 'pickup', trips: true, heat: false, all: false, ...more }], active: 0, linked: true,
});
const DATA = { trips: 10_000, years: [2013], sampleRate: 1 };

test('a new query is a step from the one on screen, and one seen before is that step again', () => {
  let trail = visit(NO_TRAIL, pageOf(13), 1000);
  trail = visit(trail, pageOf(14), 2000);
  trail = visit(trail, pageOf(15), 3000);
  expect(trail.steps.map((step) => [step.id, step.from, step.change])).toEqual([
    [1, null, 'Start: Sun, Jan 13, 2013'], [2, 1, 'Time: Mon, Jan 14, 2013'], [3, 2, 'Time: Tue, Jan 15, 2013'],
  ]);
  // The same query shown another way is the same step, and keeps how it looks now.
  trail = visit(trail, pageOf(14, { heat: true }), 4000);
  expect(trail.current).toBe(2);
  expect(trail.steps).toHaveLength(3);
  expect(trail.steps[1].link.views[0].heat).toBe(true);
  // What follows starts from it: the third step is not on the way to the fourth.
  trail = visit(trail, pageOf(14, { filters: [{ attribute: 'fare', max: 6 }] }), 5000);
  expect(trail.steps[3]).toMatchObject({ id: 4, from: 2, change: 'Filter: fare at most 6 US$' });
  expect([...pathTo(trail)].sort()).toEqual([1, 2, 4]);
});

test('says what changed from a step to the next', () => {
  const square = { id: 1, type: 'pickup' as const, group: 1, points: [[40.7, -74], [40.7, -73.9], [40.8, -73.9]] as [number, number][] };
  const other = { ...square, id: 2, type: 'dropoff' as const, group: 2 };
  const drawn = pageOf(13, { graph: { regions: [square], links: [], nextId: 2 } });
  expect(describeChange(pageOf(13), drawn)).toBe('Added a pickup region');
  expect(describeChange(drawn, pageOf(13, { graph: { regions: [{ ...square, points: [[40.6, -74], [40.7, -73.9], [40.8, -73.9]] }], links: [], nextId: 2 } }))).toBe('Changed a region');
  expect(describeChange(drawn, pageOf(13, { graph: { regions: [square, other], links: [{ id: 3, from: 1, to: 2, group: 1 }], nextId: 4 } }))).toBe('Added a dropoff region, added a link');
  expect(describeChange(drawn, pageOf(13))).toBe('Removed a region');
  expect(describeChange(pageOf(13), pageOf(13, { reference: 'around' }))).toBe('Versus the weeks around');
  expect(describeChange(pageOf(13, { reference: 'around' }), pageOf(13))).toBe('Not compared');
  expect(describeChange(pageOf(13), pageOf(13, { filters: [{ attribute: 'card', min: 1 }, { attribute: 'distance', min: 2, max: 5 }] }))).toBe('Filters: paid by card, distance 2 to 5 miles');
  expect(describeChange(pageOf(13), pageOf(13, { range: undefined, recurrence: { years: [2012], months: [10], weekdays: [0, 1], hours: [17, 18, 19], kinds: ['rain'] } })))
    .toBe('Time: Mon, Tue of Oct 2012, 5 PM – 8 PM, only rain');
  // With several maps, which one.
  const two = { ...pageOf(13), views: [pageOf(13).views[0], pageOf(13).views[0]] };
  expect(describeChange(pageOf(13), two)).toBe('Added map 2');
  expect(describeChange(two, { ...two, views: [two.views[0], pageOf(14).views[0]] })).toBe('Map 2 · Time: Mon, Jan 14, 2013');
  expect(describeChange(two, pageOf(13))).toBe('Closed a map');
});

test('a saved history comes back, and adds to the one there is', () => {
  let trail = visit(visit(NO_TRAIL, pageOf(13), 1000), pageOf(14), 2000);
  trail = withNote(trail, 2, 'Fewer on Monday');
  const file = toFile(trail, DATA, new Map(), 3000);
  // Each step has its queries as the server takes them.
  expect(JSON.parse(file).steps[1].queries).toEqual([{ ranges: [day(14)], constraints: [], filters: [] }]);
  expect(fromFile(file, DATA)).toEqual(trail.steps);

  // Added to another history: a query both have is one step, with the note that came; the rest follow it.
  const mine = visit(visit(NO_TRAIL, pageOf(20), 5000), pageOf(14), 6000);
  const both = merge(mine, fromFile(file, DATA));
  expect(both.steps.map((step) => [step.id, step.from, step.note])).toEqual([[1, null, ''], [2, 1, 'Fewer on Monday'], [3, null, '']]);
  expect(both.current).toBe(2);
  expect(merge(both, fromFile(file, DATA)).steps).toEqual(both.steps); // twice changes nothing

  // Other data, or not a history at all.
  expect(() => fromFile(file, { ...DATA, trips: 21_939_971, sampleRate: 24 })).toThrow('This history is of other data: 10,000 trips');
  expect(() => fromFile('{"taxivis":"history","version":1,"steps":[{}],"dataset":{"trips":10000,"sampleRate":1}}', DATA)).toThrow('not a history of TaxiVis');
  expect(() => fromFile('trips, fare', DATA)).toThrow('not a history of TaxiVis');
  // What the browser kept is read with the same care.
  expect(readTrail('{"v":1,"steps":[{"id":1}]}')).toEqual(NO_TRAIL);
  expect(readTrail(JSON.stringify({ v: 1, steps: trail.steps }))).toEqual({ steps: trail.steps, current: null, next: 3 } satisfies Trail);
});

test('the report says of each step its query, what it found and its note', () => {
  let trail = visit(NO_TRAIL, pageOf(13, { reference: 'around' }), new Date(2026, 11, 26, 9, 30).getTime());
  trail = { ...trail, steps: [{ ...trail.steps[0], note: 'The busiest day\nof the sample', found: [{
    trips: '≈ 162,000 ± 7,000 trips', against: '62% below usual', usual: '≈ 436,000 (414,000 to 449,000)', holds: 'Holds: the nearby query is also below usual, by 60%.',
    total: 6750, estimate: 162_000, margin: 7000,
  }] }] };
  const report = toReport(trail.steps, trail, { ...DATA, sampleRate: 24 }, 'http://127.0.0.1:8080/', new Date(2026, 11, 26, 10, 0).getTime());
  expect(report).toContain('10,000 taxi trips of 2013, one in 24 of the real ones');
  expect(report).toContain('1 step, 1 with a note. Written Dec 26, 2026, 10:00 AM.');
  expect(report).toContain('## 1. Start: Sun, Jan 13, 2013\n\nDec 26, 2026, 9:30 AM\n\n> The busiest day\n> of the sample\n');
  expect(report).toContain('- Time: Sun, Jan 13, 2013, 12:00 AM – Mon, Jan 14, 2013, 12:00 AM\n- Regions: none, every trip of that time\n- Filters: none\n- Compared with: the weeks around\n');
  expect(report).toContain('- Found: ≈ 162,000 ± 7,000 trips · 62% below usual, usually ≈ 436,000 (414,000 to 449,000)\n- Nearby: Holds: the nearby query is also below usual, by 60%.\n');
  expect(report).toMatch(/\[Open this step\]\(http:\/\/127\.0\.0\.1:8080\/#[\w-]+\)\n$/);
});

// ---- On the page

const open = async (page: Page, address = '/') => {
  await page.goto(address);
  await expect(page.getByTestId('status')).toBeVisible();
};
const history = (page: Page) => page.getByRole('complementary', { name: 'History' });
const count = (page: Page) => history(page).getByTestId('steps');
const rows = (page: Page) => history(page).getByRole('list', { name: 'Steps' }).getByRole('listitem');
const show = (page: Page) => page.getByRole('button', { name: 'History', exact: true }).click();
/** Long enough for a query to become a step, had it been going to. */
const stay = (page: Page) => page.waitForTimeout(1400);

test('a query that stays on screen becomes a step, with what it found', async ({ page }) => {
  await open(page);
  await show(page);
  await expect(page.getByRole('button', { name: 'History', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Findings' })).toHaveAttribute('aria-pressed', 'false');
  await expect(count(page)).toHaveText('1 step · 0 with a note');
  await expect(rows(page).locator('.what')).toHaveText(['Start: Sun, Jan 13, 2013']);
  await expect(rows(page).locator('.got')).toHaveText(['9,795 trips']);
  await expect(rows(page).getByRole('button', { name: /^1/ })).toHaveAttribute('aria-current', 'step');

  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(count(page)).toHaveText('2 steps · 0 with a note');
  await expect(rows(page).nth(1).locator('.what')).toHaveText('Time: Mon, Jan 14, 2013');
  await expect(rows(page).nth(1).locator('.got')).toHaveText(/^\d+ trips$/);
  await expect(rows(page).nth(1).getByRole('button', { name: /^2/ })).toHaveAttribute('aria-current', 'step');
  // The whole query of a step is one pointer away.
  await expect(rows(page).nth(1).getByRole('button', { name: /^2/ })).toHaveAttribute(
    'title', 'On screen\nTime: Mon, Jan 14, 2013, 12:00 AM – Tue, Jan 15, 2013, 12:00 AM\nRegions: none, every trip of that time\nFilters: none\nCompared with: nothing',
  );

  // Queries passed through on the way to another are not steps; neither is another way of showing the same one.
  await page.getByRole('button', { name: 'Step forward' }).click();
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(rows(page).nth(2).locator('.what')).toHaveText('Time: Wed, Jan 16, 2013');
  await page.getByLabel('Heat map').check();
  await page.getByRole('tab', { name: 'Recurrent' }).click();
  await stay(page);
  await expect(count(page)).toHaveText('3 steps · 0 with a note');

  // What it is compared with is part of what it asks.
  await page.getByRole('tab', { name: 'Regular' }).click();
  await page.getByRole('button', { name: 'Findings' }).click();
  await page.getByLabel('Compare with').selectOption('The weeks around');
  await show(page);
  await expect(rows(page).nth(3).locator('.what')).toHaveText('Versus the weeks around');
  await expect(rows(page).nth(3).locator('.got')).toHaveText(/^\d+ trips · no usual value$/);
});

test('a step brings its page back, and what follows starts from it', async ({ page }) => {
  await open(page);
  await show(page);
  await expect(count(page)).toHaveText('1 step · 0 with a note');
  await page.getByLabel('Heat map').check(); // how the first step is left
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(count(page)).toHaveText('2 steps · 0 with a note');
  await page.getByLabel('Heat map').uncheck();
  await page.getByRole('tab', { name: 'Recurrent' }).click();

  // Back: its time, in the controls too, and its layers. Being there again is no new step.
  await rows(page).getByRole('button', { name: /^1/ }).click();
  await expect(page.getByTestId('period')).toContainText('Sun, Jan 13, 2013, 12:00 AM – Mon, Jan 14, 2013, 12:00 AM');
  await expect(page.getByTestId('count')).toHaveText('9,795 trips');
  await expect(page.getByRole('textbox', { name: 'Start' })).toHaveValue('2013-01-13T00:00');
  await expect(page.getByLabel('Heat map')).toBeChecked();
  await expect(rows(page).getByRole('button', { name: /^1/ })).toHaveAttribute('aria-current', 'step');
  await stay(page);
  await expect(count(page)).toHaveText('2 steps · 0 with a note');

  // Another way from there: the new step says where it comes from, and the second is off the way to it.
  await page.getByLabel('Add a filter').selectOption('Fare Amount');
  await page.getByRole('group', { name: 'Fare (US$)' }).getByLabel('Maximum').fill('6');
  await page.getByRole('group', { name: 'Fare (US$)' }).getByLabel('Maximum').press('Enter');
  await expect(rows(page).nth(2).locator('.what')).toHaveText('Filter: fare at most 6 US$');
  await expect(rows(page).nth(2).locator('.when small')).toHaveText('from 1');
  await expect(rows(page).nth(2)).toHaveAttribute('data-current', 'true');
  await expect.poll(() => rows(page).evaluateAll((all) => all.map((row) => row.getAttribute('data-path')))).toEqual(['true', 'false', 'true']);

  // The query of a step, made again by hand, is that step.
  await page.getByRole('button', { name: 'Remove all' }).click();
  await expect(rows(page).first()).toHaveAttribute('data-current', 'true');
  await expect(count(page)).toHaveText('3 steps · 0 with a note');
});

test('what is written of a step stays with it', async ({ page }) => {
  await open(page);
  // From the summary: the query on screen is a step from that moment.
  await page.getByRole('region', { name: 'Summary' }).getByRole('button', { name: 'Add a note' }).click();
  const note = history(page).getByLabel('Note of step 1');
  await expect(note).toBeFocused();
  await note.fill('The whole sample is of this Sunday.');
  await history(page).getByRole('heading').click(); // away from the note
  await expect(count(page)).toHaveText('1 step · 1 with a note');

  // It is shown with the summary of that query, and only of that one.
  await page.getByRole('button', { name: 'Findings' }).click();
  await expect(page.getByTestId('noted')).toHaveText('The whole sample is of this Sunday.');
  await expect(page.getByRole('region', { name: 'Summary' }).getByRole('button', { name: 'Edit the note' })).toBeVisible();
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(page.getByTestId('noted')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Summary' }).getByRole('button', { name: 'Add a note' })).toBeVisible();

  // Reloading the page loses nothing: the history goes on, at the step the page asks.
  await show(page);
  await expect(count(page)).toHaveText('2 steps · 1 with a note');
  await page.reload();
  await expect(page.getByTestId('status')).toBeVisible();
  await show(page);
  await expect(count(page)).toHaveText('2 steps · 1 with a note');
  await expect(history(page).getByLabel('Note of step 1')).toHaveValue('The whole sample is of this Sunday.');
  await expect(rows(page).nth(1)).toHaveAttribute('data-current', 'true');
  // Only the steps with a note, to read them as a story.
  await history(page).getByRole('button', { name: 'With notes' }).click();
  await expect(rows(page)).toHaveCount(1);
});

test('the history is taken away as a text and as a file, and the file brings it back', async ({ page, request }, info) => {
  await open(page);
  await show(page);
  await expect(count(page)).toHaveText('1 step · 0 with a note');
  await rows(page).first().getByRole('button', { name: 'Add a note' }).click();
  await history(page).getByLabel('Note of step 1').fill('Almost every trip of the sample.');
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(count(page)).toHaveText('2 steps · 1 with a note');
  await expect(rows(page).nth(1).locator('.got')).toHaveText(/^\d+ trips$/);

  // A text to read, of the steps listed, with an address that opens each.
  const download = async (name: string) => {
    const [file] = await Promise.all([page.waitForEvent('download'), history(page).getByRole('button', { name, exact: true }).click()]);
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
  };
  const report = await download('Report');
  expect(report.name).toMatch(/^taxivis-history-\d{4}-\d\d-\d\d\.md$/);
  expect(report.text).toContain('10,000 taxi trips of 2013. Times are New York\'s.');
  expect(report.text).toContain('2 steps, 1 with a note.');
  expect(report.text).toContain('\n> Almost every trip of the sample.\n');
  expect(report.text).toContain('- Found: 9,795 trips\n');
  expect(report.text).toMatch(/## 2\. Time: Mon, Jan 14, 2013\n\n.* · from step 1\n/);
  await history(page).getByRole('button', { name: 'With notes' }).click();
  expect((await download('Report')).text).toContain('1 step of 2, 1 with a note.');
  await history(page).getByRole('button', { name: 'All' }).click();
  const address = /\[Open this step\]\((\S+)\)/.exec(report.text)![1];

  // A file with the queries as the server takes them: asked again, they answer what the step found.
  const saved = await download('Save');
  expect(saved.name).toMatch(/^taxivis-history-\d{4}-\d\d-\d\d\.json$/);
  const file = JSON.parse(saved.text);
  expect(file).toMatchObject({ taxivis: 'history', version: 1, dataset: { trips: 10_000, years: [2013], sampleRate: 1 } });
  expect(file.steps.map((step: { note: string }) => step.note)).toEqual(['Almost every trip of the sample.', '']);
  const answer = await request.post('/api/trips', { data: { ...file.steps[0].queries[0], zoom: 0 } });
  expect(new Uint32Array((await answer.body()).buffer.slice(0, 4))[0]).toBe(9795);
  expect(file.steps[0].found[0]).toMatchObject({ trips: '9,795 trips', total: 9795, against: null });

  // Forgetting it takes two clicks. The page it was at is the first step of the next one.
  await history(page).getByRole('button', { name: 'Clear' }).click();
  await expect(history(page).getByRole('status')).toHaveText('Double-click Clear to forget every step and its note');
  await expect(count(page)).toHaveText('2 steps · 1 with a note');
  await history(page).getByRole('button', { name: 'Clear' }).dblclick();
  await expect(count(page)).toHaveText('1 step · 0 with a note');
  await expect(rows(page).locator('.what')).toHaveText(['Start: Mon, Jan 14, 2013']);

  // The file adds its steps: the query already there takes its place among them, and the note comes back.
  const path = info.outputPath('history.json');
  await writeFile(path, saved.text);
  await history(page).getByLabel('A saved history').setInputFiles(path);
  await expect(history(page).getByRole('status')).toHaveText('2 steps of history.json added to the history');
  await expect(count(page)).toHaveText('2 steps · 1 with a note');
  await expect(rows(page).locator('.what')).toHaveText(['Start: Mon, Jan 14, 2013', 'Start: Sun, Jan 13, 2013']);
  await expect(history(page).getByLabel('Note of step 2')).toHaveValue('Almost every trip of the sample.');
  await rows(page).getByRole('button', { name: /^2/ }).click();
  await expect(page.getByTestId('count')).toHaveText('9,795 trips');

  // What is not a history is said, and changes nothing.
  await history(page).getByLabel('A saved history').setInputFiles({ name: 'trips.json', mimeType: 'application/json', buffer: Buffer.from('{"trips": 3}') });
  await expect(history(page).getByRole('alert')).toHaveText('This file is not a history of TaxiVis');
  await history(page).getByLabel('A saved history').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from(saved.text.replace('"trips":10000', '"trips":21939971')) });
  await expect(history(page).getByRole('alert')).toHaveText('This history is of other data: 21,939,971 trips');
  await expect(count(page)).toHaveText('2 steps · 1 with a note');

  // The address of the report opens its step.
  await page.goto('about:blank');
  await page.goto(address);
  await expect(page.getByTestId('period')).toContainText('Sun, Jan 13, 2013, 12:00 AM – Mon, Jan 14, 2013, 12:00 AM');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

test('with several maps a step says which one changed, and going back closes those it did not have', async ({ page }) => {
  await open(page);
  await show(page);
  await expect(count(page)).toHaveText('1 step · 0 with a note');
  await page.getByRole('button', { name: 'Add map' }).click();
  await expect(rows(page).nth(1).locator('.what')).toHaveText('Added map 2');
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(rows(page).nth(2).locator('.what')).toHaveText('Map 2 · Time: Mon, Jan 14, 2013');
  await expect(rows(page).nth(2).locator('.got')).toHaveText(['Map 1 · 9,795 trips', /^Map 2 · \d+ trips$/]);

  await rows(page).getByRole('button', { name: /^1/ }).click();
  await expect(page.getByRole('region', { name: /^Map \d$/ })).toHaveCount(1);
  await expect(page.getByTestId('count')).toHaveText('9,795 trips');
  await rows(page).getByRole('button', { name: /^3/ }).click();
  await expect(page.getByRole('region', { name: /^Map \d$/ })).toHaveCount(2);
  await expect(page.getByTestId('period')).toContainText('Mon, Jan 14, 2013');
  await stay(page);
  await expect(count(page)).toHaveText('3 steps · 0 with a note');
});

test('estimates are kept as they were said, and a long history scrolls within its column', async ({ page }) => {
  // What the browser kept of an earlier session: twenty-one days, one of them the day the page opens at.
  let kept = NO_TRAIL;
  for (let date = 10; date <= 30; date++) kept = visit(kept, pageOf(date), date * 1000);
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [trailKey({ trips: 10_000, sampleRate: 24 }), JSON.stringify({ v: 1, steps: kept.steps })]);
  await page.setViewportSize({ width: 1400, height: 720 });
  await open(page, 'http://127.0.0.1:8098/');
  await show(page);
  await expect(count(page)).toHaveText('21 steps · 0 with a note');
  // The page is at the step that asks what it asks, which now has what was found: an estimate, as it was said.
  const here = rows(page).nth(3);
  await expect(here).toHaveAttribute('data-current', 'true');
  await expect(here.locator('.what')).toHaveText('Time: Sun, Jan 13, 2013');
  await expect(here.locator('.got')).toHaveText(/^≈ [\d,]+ ± [\d,]+ trips$/);
  await expect(rows(page).first().locator('.got')).toHaveText('Not answered while it was on screen');

  // The steps scroll within the column: the page itself never does. The one on screen is kept in sight.
  await rows(page).last().getByRole('button', { name: /^21/ }).click();
  await expect(rows(page).last()).toHaveAttribute('data-current', 'true');
  await expect(rows(page).last()).toBeInViewport();
  const sizes = await page.evaluate(() => {
    const [list, column] = [document.querySelector('.trail')!, document.querySelector('.findings')!];
    return {
      page: document.documentElement.scrollHeight - window.innerHeight, wide: document.documentElement.scrollWidth - window.innerWidth,
      column: Math.round(column.getBoundingClientRect().bottom) - window.innerHeight, scrolls: list.scrollHeight > list.clientHeight,
      across: list.scrollWidth - list.clientWidth,
    };
  });
  expect(sizes).toEqual({ page: 0, wide: 0, column: 0, scrolls: true, across: 0 });
});
