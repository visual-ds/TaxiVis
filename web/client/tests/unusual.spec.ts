import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

const open = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
};
const rows = (page: Page) => list(page).locator('ol > li');
const plots = (page: Page) => page.getByRole('region', { name: 'Findings' });
const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const list = (page: Page) => page.locator('.found');

test('says why nothing can stand out without other weeks, and keeps the list in a link', async ({ page, context }) => {
  // What stands out is the first thing among what was found: it is asked for with the page.
  const asked = page.waitForRequest((request) => request.url().endsWith('/api/unusual'));
  await open(page);
  await expect(tab(page, 'Unusual')).toHaveAttribute('aria-selected', 'true');
  // The whole day and the same day of the weeks around, whatever the hours in view.
  const body = (await asked).postDataJSON();
  expect(body).toMatchObject({ start: '2013-01-13T00:00', end: '2013-01-14T00:00', ends: 'pickup' });
  expect(body.reference).toHaveLength(8);
  expect(body.reference[3]).toEqual([{ start: '2013-01-06T00:00', end: '2013-01-07T00:00' }]);
  // The bundled trips are of one day.
  await expect(list(page)).toHaveText(/^Only [0-2] of the 8 times to compare Sun, Jan 13, 2013 with have trips: too few to say what is usual\.$/);
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
  await expect(plots(page).getByLabel('Attribute')).toHaveCount(0); // the list has no attribute to choose

  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(400);
  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(page.url());
  await expect(tab(copy, 'Unusual')).toHaveAttribute('aria-selected', 'true');
  await expect(list(copy)).toContainText('too few to say what is usual');

  // Several times at once are not compared, nor more than a month.
  await page.getByRole('tab', { name: 'Recurrent' }).click();
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(list(page)).toHaveText('A recurrent selection has several times: query one of them to see what stands out in it.');
  await page.getByRole('tab', { name: 'Regular' }).click();
  await page.getByLabel('Start').fill('2012-11-01T00:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(list(page)).toHaveText('Query a month or less to see what stands out in it.');
  await tab(page, 'Histogram').click();
  await expect(plots(page).getByLabel('Attribute')).toBeVisible();
});

test('lists what stands out, shows where it is and opens it as a query', async ({ page }) => {
  // Two neighborhoods far from what is usual: one that lost its evening, one busier in the morning.
  const midnight = Date.parse('2013-01-13T05:00:00Z') / 1000;
  const hours = (from: number, to: number, usual: number, times: number) => ({
    values: Array.from({ length: 24 }, (_, hour) => usual * (hour >= from && hour < to ? times : 1)),
    median: Array(24).fill(usual), low: Array(24).fill(usual * 0.8), high: Array(24).fill(usual * 1.2),
  });
  let asked: Record<string, unknown> = {};
  await page.route('**/api/unusual', async (route) => {
    asked = route.request().postDataJSON();
    await route.fulfill({ json: {
      start: midnight, hours: 24, clock: false, found: 31, references: { asked: 8, used: 8, needed: 4 },
      stretches: [
        { place: 70, name: 'Midtown', ends: 'pickup', start: midnight + 16 * 3600, end: midnight + 20 * 3600, trips: 2000, margin: 0,
          usual: { median: 8000, low: 6400, high: 9600 }, beyond: 18, series: hours(16, 20, 2000, 0.25) },
        { place: 12, name: 'Chelsea', ends: 'dropoff', start: midnight + 6 * 3600, end: midnight + 9 * 3600, trips: 4500, margin: 0,
          usual: { median: 3000, low: 2400, high: 3600 }, beyond: 7.5, series: hours(6, 9, 1000, 1.5) },
      ],
    } });
  });
  await open(page);
  // An hour of the day in view: the list is still of the whole day.
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('status')).toHaveText('263 trips');
  await page.getByRole('button', { name: 'Either', exact: true }).click();
  await expect(list(page).locator('.scope')).toContainText('Sun, Jan 13, 2013 · pickups and dropoffs by neighborhood, against the weeks around');
  await expect(page.getByTestId('stretches')).toHaveText('The 2 largest of 31 differences');
  expect(asked).toMatchObject({ start: '2013-01-13T00:00', end: '2013-01-14T00:00', ends: 'either' });

  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toHaveText('Midtown4 PM – 8 PM−75%2K of 8K');
  await expect(rows(page).nth(1)).toHaveText('Chelsea6 AM – 9 AM+50%4.5K of 3K');
  await expect(rows(page).nth(0)).toHaveAttribute('title', '2,000 trips; usually ≈ 8,000 (6,400 to 9,600)');
  await expect(rows(page).nth(0).locator('svg path')).toHaveCount(2); // the usual band and the trips of each hour
  // The longer bar is of the larger difference, and each side has its colour.
  const bars = await rows(page).locator('.bar i').evaluateAll((all) => all.map((bar) => [bar.getBoundingClientRect().width, getComputedStyle(bar).backgroundColor]));
  expect(bars[0][0]).toBeGreaterThan(3 * (bars[1][0] as number));
  expect(bars[0][1]).not.toBe(bars[1][1]);

  // Pointing at a row brings out its neighborhood on the map.
  await expect(page.locator('.spot path')).toHaveCount(0);
  await rows(page).nth(1).hover();
  await expect(page.locator('.spot path')).toHaveCount(1);
  const outline = await page.locator('.spot path').getAttribute('d');
  await rows(page).nth(0).hover();
  await expect(page.locator('.spot path')).not.toHaveAttribute('d', outline!);

  // A row becomes the query of that neighborhood in those hours, compared as the list compared it.
  await rows(page).nth(0).click();
  await expect(page.getByTestId('period')).toContainText('Sun, Jan 13, 2013, 4:00 PM – Sun, Jan 13, 2013, 8:00 PM');
  await expect(page.locator('.region')).toHaveCount(1);
  await expect(page.locator('.region')).toHaveAttribute('data-type', 'pickup');
  await expect(page.locator('.region')).toHaveAttribute('data-selected', 'true');
  await expect(page.getByLabel('Compare with')).toHaveValue('around');
  await expect(page.locator('.spot path')).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveText(/^[\d,]+ trips$/);
  await expect(page.getByTestId('status')).not.toHaveText('263 trips');

  // The list is still there, and still that of the day; another row takes the place of the region the first one made.
  await expect(rows(page)).toHaveCount(2);
  expect(asked).toMatchObject({ start: '2013-01-13T00:00', end: '2013-01-14T00:00' });
  await rows(page).nth(1).getByRole('button', { name: 'Chelsea' }).click();
  await expect(page.getByTestId('period')).toContainText('6:00 AM – Sun, Jan 13, 2013, 9:00 AM');
  await expect(page.locator('.region')).toHaveCount(1);
  await expect(page.locator('.region')).toHaveAttribute('data-type', 'dropoff');
});
