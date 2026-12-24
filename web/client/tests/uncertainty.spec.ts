import { expect, test, type Page } from '@playwright/test';

// The server that takes the bundled trips as one in 24 of the real ones.
test.use({ baseURL: 'http://127.0.0.1:8098' });
test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toBeVisible();
});

// The time series under the map, and what was found beside it, where the histogram is.
const plots = (page: Page) => page.getByRole('region', { name: 'Time series' });
const found = (page: Page) => page.getByRole('region', { name: 'Findings' });
const settled = async (page: Page) => {
  await expect(page.locator('.stage')).toHaveAttribute('aria-busy', 'false');
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
};
/** The estimate and its margin, as numbers. */
async function estimate(page: Page): Promise<[number, number]> {
  const [value, margin] = (await page.getByTestId('status').innerText()).match(/[\d,]+/g)!.map((n) => Number(n.replaceAll(',', '')));
  return [value, margin];
}

async function drawRegion(page: Page) {
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const box = (await page.getByTestId('map').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x - 40, y - 45);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 25, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.region')).toHaveCount(1);
  await settled(page);
}

test('gives the real trips, almost exactly for the whole city and with a margin for a region', async ({ page }) => {
  await expect(page.getByTestId('status')).toHaveText('≈ 235,080 ± 19 trips'); // 24 times 9,795
  await expect(page.getByTestId('sampled')).toHaveText('9,795 in the data, 1 in 24');
  await settled(page);
  await drawRegion(page);
  const [trips, margin] = await estimate(page);
  expect(trips).toBeLessThan(235080 / 2);
  expect(margin).toBeGreaterThan(500);
  expect(margin).toBeLessThan(24 * 1.96 * Math.sqrt(trips / 24)); // narrower than for a random sample of the same size
  expect(trips % 100).toBe(0); // no more figures than the margin allows

  // The same in the plots: a band around the series, a whisker on each bar.
  await expect(plots(page).locator('.spread')).toHaveCount(1);
  const chart = (await plots(page).getByRole('img').boundingBox())!;
  await page.mouse.move(chart.x + 74 + (chart.width - 108) * 0.4, chart.y + 80);
  await expect(page.getByRole('tooltip')).toContainText(/≈ [\d,]+ ± [\d,]+/);
  await plots(page).getByLabel('Attribute').selectOption('Fare per Trip');
  await settled(page);
  await expect(page.getByRole('tooltip')).toContainText(/≈ \d+\.\d ± \d\.\d/); // dollars, not multiplied
  await page.mouse.move(chart.x + 74 + (chart.width - 108) * 0.9, chart.y + 80); // an hour without trips
  await expect(page.getByRole('tooltip')).toContainText('too few trips to tell');
  await page.getByRole('tab', { name: 'Histogram' }).click();
  await expect(found(page)).toHaveAttribute('aria-busy', 'false');
  expect((await found(page).locator('.spread').getAttribute('d'))!.split('M').length).toBeGreaterThan(10);
});

test('takes tips over card trips, the only ones that record them', async ({ page }) => {
  await settled(page);
  await expect(plots(page).getByLabel('Card trips only')).toHaveCount(0); // nothing about tips on screen
  await plots(page).getByLabel('Attribute').selectOption('Tips per Trip');
  await expect(plots(page).getByLabel('Card trips only')).toBeChecked();
  await settled(page);
  const value = async () => {
    const chart = (await plots(page).getByRole('img').boundingBox())!;
    await page.mouse.move(chart.x + 74 + (chart.width - 108) * 0.4, chart.y + 80);
    await page.mouse.move(chart.x + 74 + (chart.width - 108) * 0.4 + 2, chart.y + 82);
    return Number((await page.getByRole('tooltip').locator('strong').innerText()).match(/[\d.]+/)![0]);
  };
  const card = await value();
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/aggregate') && r.postDataJSON().tips === 'all');
  await plots(page).getByLabel('Card trips only').uncheck();
  await asked;
  await settled(page);
  expect(await value()).toBeLessThan(card * 0.7); // about half the trips paid in cash, with no tip on record
  await page.getByRole('tab', { name: 'Histogram' }).click();
  await found(page).getByLabel('Attribute').selectOption('Tip');
  await expect(found(page).getByLabel('Card trips only')).not.toBeChecked(); // the same choice in every plot
});

test('filters by payment and by passengers', async ({ page }) => {
  const payment = page.getByRole('group', { name: 'Payment' });
  await expect(payment.getByRole('button', { name: 'Any' })).toHaveAttribute('aria-pressed', 'true');
  await payment.getByRole('button', { name: 'Card' }).click();
  await expect(page.getByTestId('sampled')).not.toHaveText('9,795 in the data, 1 in 24');
  const sampled = async () => Number((await page.getByTestId('sampled').innerText()).match(/[\d,]+/)![0].replace(',', ''));
  await settled(page);
  const card = await sampled();
  await payment.getByRole('button', { name: 'Cash' }).click();
  await expect.poll(sampled).toBe(9795 - card);
  expect((await estimate(page))[1]).toBeGreaterThan(1000); // half the trips: a margin again
  await payment.getByRole('button', { name: 'Any' }).click();
  await expect(page.getByTestId('status')).toHaveText('≈ 235,080 ± 19 trips');

  await page.getByLabel('Add a filter').selectOption('Passengers');
  const passengers = page.getByRole('group', { name: 'Passengers' });
  await passengers.getByLabel('Minimum').fill('5');
  await passengers.getByLabel('Minimum').press('Enter');
  await expect.poll(sampled).toBe(1272 + 756);
  // The view comes back from its link with both.
  await payment.getByRole('button', { name: 'Card' }).click();
  await settled(page);
  const both = await sampled();
  await page.reload();
  await expect(page.getByRole('group', { name: 'Payment' }).getByRole('button', { name: 'Card' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(sampled).toBe(both);
});

test('marks the neighborhoods with too few trips to tell', async ({ page }) => {
  await page.getByLabel('Neighborhoods').check();
  await expect(page.getByTestId('most')).toHaveText(/^≈ [\d,]{5,}$/);
  const box = (await page.getByTestId('map').boundingBox())!;
  // The layer is drawn a moment after its numbers arrive: the pointer goes over it until it answers.
  await expect(async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
    await expect(page.getByRole('tooltip')).toContainText(/≈ [\d,]+ ± [\d,]+pickups/, { timeout: 500 });
  }).toPass();
  await expect(page.getByRole('tooltip')).not.toContainText('too few');
  // Far from Manhattan, a neighborhood with a handful of trips or none.
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.waitForTimeout(700);
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 150);
  await page.mouse.move(box.x + box.width / 2 + 123, box.y + box.height / 2 + 153);
  await expect(page.getByRole('tooltip')).toContainText(/Only \d in the data: too few to compare/);
});
