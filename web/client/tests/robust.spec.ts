import { expect, test, type Page } from '@playwright/test';
import type { Graph } from '../src/regions';
import { judge, variants, type Checked, type Variant } from '../src/robust';

const day = { start: '2012-10-29T00:00', end: '2012-10-30T00:00' };
// A square of about a kilometer in Midtown.
const square: Graph = { regions: [{ id: 1, type: 'pickup', group: 1, points: [[40.75, -73.99], [40.75, -73.978], [40.759, -73.978], [40.759, -73.99]] }], links: [], nextId: 2 };

test('makes queries a tenth away: regions, hours and what they are compared with', () => {
  const city = variants(day, { regions: [], links: [], nextId: 1 }, 'around', [2011, 2012]);
  expect(city.map((each) => `${each.family}: ${each.label}`)).toEqual([
    'itself: as it is', 'hours: 2.4 hours earlier', 'hours: 2.4 hours later', 'hours: a tenth longer', 'hours: a tenth shorter',
    'versus: against the weeks before', 'versus: against other years',
  ]);
  expect(city[1].range).toEqual({ start: '2012-10-28T21:35', end: '2012-10-29T21:35' });
  expect(city[3].range).toEqual({ start: '2012-10-28T22:50', end: '2012-10-30T01:10' });
  expect(city[4].range).toEqual({ start: '2012-10-29T01:10', end: '2012-10-29T22:50' });
  expect(variants(day, square, 'years', [2012]).filter((each) => each.family === 'versus').map((each) => each.kind)).toEqual(['around', 'before']);

  const hour = variants({ start: '2012-10-29T08:00', end: '2012-10-29T09:00' }, square, 'around', [2012]);
  expect(hour.filter((each) => each.family === 'hours').map((each) => each.label)).toEqual(['5 minutes earlier', '5 minutes later', 'a tenth longer', 'a tenth shorter']);
  const regions = hour.filter((each) => each.family === 'region');
  expect(regions.map((each) => each.label)).toEqual([
    'region moved north', 'region moved east', 'region moved south', 'region moved west', 'region a tenth larger', 'region a tenth smaller',
  ]);
  // A tenth of its shorter side, about 100 m: 0.0009 of a degree north.
  const [north, east, , , larger, smaller] = regions.map((each) => each.graph.regions[0].points);
  expect(north[0][0] - 40.75).toBeCloseTo(0.0009, 4);
  expect(north[0][1]).toBe(-73.99);
  expect(east[0][0]).toBe(40.75);
  expect((east[0][1] + 73.99) * Math.cos((40.7545 * Math.PI) / 180)).toBeCloseTo(0.0009, 4);
  expect(larger[2][0] - larger[0][0]).toBeCloseTo(0.0099, 6);
  expect(smaller[2][1] - smaller[0][1]).toBeCloseTo(0.0108, 6);
  expect(regions[0].graph.regions[0]).toMatchObject({ id: 1, type: 'pickup', group: 1 }); // the same region otherwise
});

test('says whether the nearby queries agree, and what the answer hangs on', () => {
  const usual = { median: 1000, low: 800, high: 1200 };
  const checked = (family: Variant['family'], value: number, known = true): Checked => (
    { variant: { family, label: family, range: day, graph: square, kind: 'around' }, value, margin: 50, usual: known ? usual : null }
  );
  expect(judge([checked('itself', 300), checked('region', 250), checked('region', 320), checked('hours', 400)]))
    .toEqual({ holds: true, text: 'Holds: all 3 nearby queries are also below usual, by 60% to 75%.' });
  expect(judge([checked('itself', 300), checked('hours', 300)])).toEqual({ holds: true, text: 'Holds: the nearby query is also below usual, by 70%.' });
  expect(judge([checked('itself', 700), checked('region', 900), checked('region', 600), checked('hours', 650), checked('versus', 1000)]))
    .toEqual({ holds: false, text: 'Fragile: only 2 of the 4 nearby queries are also below usual. It changes with where the regions end and what it is compared with.' });
  expect(judge([checked('itself', 1000), checked('region', 1100), checked('hours', 900)]))
    .toEqual({ holds: true, text: 'Holds: none of the 2 nearby queries is outside its usual range either.' });
  expect(judge([checked('itself', 1000), checked('region', 1100), checked('hours', 1400), checked('hours', 1000)]))
    .toEqual({ holds: false, text: 'Fragile: 1 of the 3 nearby queries is outside its usual range. It changes with the hours.' });
  // A margin that reaches the usual range is not outside it, and what has no usual value is left out.
  expect(judge([checked('itself', 300), checked('region', 760), checked('versus', 5, false)]).text)
    .toBe('Fragile: the nearby query is not below usual. It changes with where the regions end.');
  expect(judge([checked('itself', 300), checked('region', 900), checked('hours', 1000)]).text)
    .toBe('Fragile: none of the 2 nearby queries is below usual. It changes with where the regions end and the hours.');
  expect(judge([checked('itself', 300), checked('versus', 5, false)])).toEqual({ holds: null, text: 'Nothing nearby can be compared with what is usual.' });
});

// In the browser: what is usual is made up, twice the trips of the day in view, give or take a tenth.
async function open(page: Page, trips: (request: { constraints?: { pickup?: number[][] }[] }) => number) {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.route('**/api/aggregate', (route) => {
    const request = route.request().postDataJSON();
    if (request.bins !== 1 || !request.reference) return route.fallback();
    return route.fulfill({ json: {
      plot: 'series', start: 0, end: 86400, width: 86400, tips: 'all', references: { asked: request.reference.length, used: request.reference.length, needed: 4 },
      groups: [{ group: 0, values: [trips(request)], margins: [0], usual: { median: [20000], low: [18000], high: [22000] } }],
    } });
  });
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
}

test('asks the queries nearby when told to, and forgets them with the query', async ({ page }) => {
  let asked = 0;
  await open(page, () => { ++asked; return 9795; });
  await expect(page.getByRole('button', { name: 'Does it hold nearby?' })).toHaveCount(0); // nothing is said against usual yet
  await page.getByLabel('Compare with').selectOption('The weeks around');
  await expect(page.getByTestId('usual')).toHaveText('51% below usual · usually ≈ 20,000 (18,000 to 22,000)');
  expect(asked).toBe(1); // nothing nearby until asked
  await page.getByRole('button', { name: 'Does it hold nearby?' }).click();
  // The hours a tenth earlier, later, longer and shorter, and against the weeks before and the days like it; the data has no other years.
  await expect(page.getByTestId('holds')).toHaveText('Holds: all 6 nearby queries are also below usual, by 51%.');
  expect(asked).toBe(8);
  const legend = page.getByRole('region', { name: 'Summary' }); // where the selection is summed up
  await expect(legend.getByRole('img')).toHaveCount(2);
  await expect(legend.getByRole('img', { name: 'Hours: nearby queries' }).locator('circle')).toHaveCount(4);
  await expect(legend.locator('circle title').first()).toHaveText('2.4 hours earlier: 51% below usual');
  await expect(legend.locator('circle[data-side="below"]')).toHaveCount(6);
  await expect(legend.getByRole('img', { name: 'Versus: nearby queries' }).locator('circle title')).toHaveText(
    ['against the weeks before: 51% below usual', 'against days like it: 51% below usual'],
  );

  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(page.getByTestId('holds')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Does it hold nearby?' })).toBeVisible();
});

test('calls fragile what changes when the region moves', async ({ page }) => {
  // The region a tenth to the north has as many trips as usual.
  let own: number | null = null;
  await open(page, (request) => {
    const points = request.constraints?.[0]?.pickup;
    if (!points) return 9795;
    const lat = points.reduce((sum, point) => sum + point[0], 0) / points.length;
    own ??= lat;
    return lat > own + 1e-6 ? 20000 : 9795;
  });
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect(page.locator('.region')).toHaveCount(1);
  await page.getByLabel('Compare with').selectOption('The weeks around');
  await expect(page.getByTestId('usual')).toContainText('below usual');
  await page.getByRole('button', { name: 'Does it hold nearby?' }).click();
  await expect(page.getByTestId('holds')).toHaveText('Fragile: only 11 of the 12 nearby queries are also below usual. It changes with where the regions end.');
  const legend = page.getByRole('region', { name: 'Summary' }); // where the selection is summed up
  await expect(legend.getByRole('img', { name: 'Region: nearby queries' }).locator('circle')).toHaveCount(6);
  await expect(legend.locator('circle[data-side="within"] title')).toHaveText('region moved north: within the usual range');
  await expect(page.locator('.holds')).toHaveAttribute('data-holds', 'false');
});
