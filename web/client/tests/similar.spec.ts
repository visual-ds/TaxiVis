import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

const open = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
};
const plots = (page: Page) => page.getByRole('region', { name: 'Findings' });
const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const list = (page: Page) => page.locator('.found');

test('asks for the days like the whole day in view, and keeps the list in a link', async ({ page, context }) => {
  await open(page);
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('status')).toHaveText('263 trips');
  const asked = page.waitForRequest((request) => request.url().endsWith('/api/similar'));
  await tab(page, 'Similar days').click();
  expect((await asked).postDataJSON()).toEqual({ start: '2013-01-13T00:00', end: '2013-01-14T00:00', ends: 'pickup' });
  // The bundled trips are of one day: at most the day after, which has almost none.
  await expect(list(page)).toContainText(/Days like Sun, Jan 13, 2013|no other days to compare Sun, Jan 13, 2013 with/);
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
  await expect(plots(page).getByLabel('Attribute')).toHaveCount(0);

  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(400);
  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(page.url());
  await expect(tab(copy, 'Similar days')).toHaveAttribute('aria-selected', 'true');

  await page.getByLabel('Start').fill('2013-01-01T00:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(list(page)).toHaveText('Query a week or less to see the days like it.');
});

test('lists the days most alike, queries one and explores them together', async ({ page }) => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  const day = Array.from({ length: 24 }, (_, hour) => 200 + 30 * hour);
  await page.route('**/api/similar', (route) => route.fulfill({ json: {
    start: at('2013-01-13T05:00:00Z'), hours: 24, trips: 10000, ceiling: 0.9, looked: 1095, series: day,
    days: [
      { start: at('2013-12-25T05:00:00Z'), alike: 0.84, trips: 9200, series: day.map((trips) => trips * 0.92) },
      { start: at('2013-06-07T04:00:00Z'), alike: 0.45, trips: 20000, series: day.map((trips) => trips * 2) },
    ],
  } }));
  await open(page);
  await tab(page, 'Similar days').click();
  await expect(list(page).locator('.scope')).toContainText('Days like Sun, Jan 13, 2013 · by the pickups they have in common in each neighborhood and hour');
  await expect(page.getByTestId('alike')).toHaveText('The 2 most alike of 1,095');
  const rows = list(page).locator('ol > li');
  await expect(rows).toHaveCount(2);
  // Each with what the day was like: the weather of Central Park, and the holidays.
  await expect(rows.nth(0)).toHaveText('Wed, Dec 25, 2013Christmas Day · dry84%9.2K trips, −8%');
  await expect(rows.nth(1)).toHaveText('Fri, Jun 7, 2013Rain, 106 mm45%20K trips, +100%');
  // The bar is as long as what the days have in common, with a mark where two samples of the same day would be.
  const bars = await rows.locator('.bar').evaluateAll((all) => all.map((bar) => {
    const [whole, filled, mark] = [bar, bar.querySelector('i')!, bar.querySelector('u')!].map((each) => each.getBoundingClientRect());
    return [filled.width / whole.width, (mark.left - whole.left) / whole.width];
  }));
  expect(bars[0][0]).toBeCloseTo(0.84, 1);
  expect(bars[1][0]).toBeCloseTo(0.45, 1);
  expect(bars[0][1]).toBeCloseTo(0.9, 1);
  await expect(rows.nth(0).locator('svg path')).toHaveCount(2); // this day's shape, and the other day's line

  // Together, in the exploration: the day and those like it.
  await page.getByRole('button', { name: 'Explore them' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('3 periods');
  await expect(dialog).toContainText('Wed, Dec 25, 2013');
  await dialog.getByRole('button', { name: 'Back to the map' }).click();

  // A row queries that day, with the regions and filters as they were.
  await rows.nth(0).click();
  await expect(page.getByTestId('period')).toContainText('Wed, Dec 25, 2013, 12:00 AM – Thu, Dec 26, 2013, 12:00 AM');
  await expect(tab(page, 'Similar days')).toHaveAttribute('aria-selected', 'true'); // and its own days alike follow
});
