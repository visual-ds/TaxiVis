import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'America/Lima' });
test.beforeEach(async ({ page }) => {
  where = timeline;
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await ready(page);
});

/** A point on the page, from one relative to the centre of the map. */
let centre: [number, number] = [0, 0];
const at = (x: number, y: number): [number, number] => [centre[0] + x, centre[1] + y];
const findCentre = async (page: Page) => {
  const box = (await page.getByTestId('map').boundingBox())!;
  centre = [box.x + box.width / 2, box.y + box.height / 2];
};

// The time series is under the map; the histogram and the scatter plot, among what was found beside it.
const timeline = (page: Page) => page.getByRole('region', { name: 'Time series' });
const found = (page: Page) => page.getByRole('region', { name: 'Findings' });
let where = timeline; // the one a test is looking at
const plots = (page: Page) => where(page);
const chart = (page: Page) => plots(page).getByRole('img');
const ready = async (page: Page) => {
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
  await expect(chart(page)).toBeVisible();
};

/** A point of the plot area, from 0 to 1. */
async function inPlot(page: Page, x: number, y = 0.5): Promise<[number, number]> {
  const box = (await chart(page).boundingBox())!;
  return [box.x + 74 + x * (box.width - 108), box.y + 10 + y * (box.height - 52)];
}

test('plots trips by hour and picks a time range', async ({ page }) => {
  await page.mouse.move(...(await inPlot(page, 8.5 / 24)));
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('8:00 AM – Sun, Jan 13, 2013, 9:00 AM');
  await expect(tip).toContainText('293'); // pickups in that hour
  await plots(page).getByLabel('Attribute').selectOption('Fare per Mile');
  await ready(page);
  await expect(chart(page)).toHaveAttribute('aria-label', 'US$ / mile');
  const fare = Number(await tip.locator('strong').innerText());
  expect(fare).toBeGreaterThan(2);
  expect(fare).toBeLessThan(10);

  await page.mouse.move(...(await inPlot(page, 0.25)));
  await page.mouse.down();
  await page.mouse.move(...(await inPlot(page, 0.5)), { steps: 5 });
  await page.mouse.up();
  await expect(page.getByLabel('Start')).toHaveValue(/2013-01-13T(05:59|06:00|06:01)/);
  await expect(page.getByLabel('End', { exact: true })).toHaveValue(/2013-01-13T(11:59|12:00|12:01)/);
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
});

test('changes the bins once they are typed', async ({ page }) => {
  const points = async () => (await plots(page).locator('.series path').getAttribute('d'))!.split('L').length;
  expect(await points()).toBe(24);
  await plots(page).getByLabel('Num Bins').fill('48');
  expect(await points()).toBe(24);
  await plots(page).getByLabel('Num Bins').press('Enter');
  await expect.poll(points).toBe(48);
  await plots(page).getByLabel('Num Bins').fill('0');
  await plots(page).getByLabel('Num Bins').press('Enter');
  await expect.poll(points).toBe(1);
});

test('draws and zooms the histogram', async ({ page }) => {
  await page.getByRole('tab', { name: 'Histogram' }).click();
  where = found;
  await ready(page);
  await expect(chart(page).getByText('0', { exact: true }).first()).toBeVisible();
  await expect(chart(page).getByText('-0', { exact: true })).toHaveCount(0);
  const outline = () => plots(page).locator('.series path').getAttribute('d');
  const before = await outline();
  await page.mouse.move(...(await inPlot(page, 0.05)));
  await expect(page.getByRole('tooltip')).toContainText('Trips');
  await page.mouse.wheel(0, -400);
  await expect.poll(outline).not.toBe(before);
  await page.mouse.dblclick(...(await inPlot(page, 0.5)));
  await expect.poll(outline).toBe(before);
  await plots(page).getByLabel('Attribute').selectOption('Duration');
  await ready(page);
  await expect(chart(page)).toHaveAttribute('aria-label', 'Trips by Duration (minutes)');
});

test('draws the scatter plot', async ({ page }) => {
  await page.getByRole('tab', { name: 'Scatter', exact: true }).click();
  where = found;
  await ready(page);
  const ink = () => plots(page).locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) ++count;
    return count;
  });
  expect(await ink()).toBeGreaterThan(2000);
  await plots(page).getByLabel('Horizontal').selectOption('Hour of Day');
  await ready(page);
  await expect(chart(page)).toHaveAttribute('aria-label', 'Fare (US$) by Hour of day');
});

test('gives each group its own series', async ({ page }) => {
  await findCentre(page);
  await page.getByRole('button', { name: 'Rectangle' }).click(); // it stays on for both
  for (const [from, to] of [[[-40, -44], [60, 26]], [[-110, 96], [-10, 176]]] as const) {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at(...to), { steps: 5 });
    await page.mouse.up();
  }
  const series = plots(page).locator('.series');
  await expect(series).toHaveCount(2);
  await expect(series.nth(0).locator('path')).toHaveAttribute('stroke', '#1b9e77');
  await expect(plots(page).getByRole('listitem')).toHaveText(['1 · 1 region', '2 · 1 region']);
  await page.mouse.click(...at(10, -4));
  await page.keyboard.down('Shift');
  await page.mouse.click(...at(-60, 136));
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Group', exact: true }).click();
  await expect(series).toHaveCount(1);
  await expect(plots(page).getByRole('listitem')).toHaveText(['1 · 2 regions']);
});

test('hides the plots, and reports errors', async ({ page }) => {
  let queries = 0;
  await page.route('/api/aggregate', (route) => { ++queries; return route.fulfill({ status: 400, json: { error: 'broken' } }); });
  await page.getByRole('button', { name: 'Hide', exact: true }).click();
  await expect(chart(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Step back' }).click();
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
  expect(queries).toBe(0);
  await page.getByRole('button', { name: 'Show the time series' }).click();
  await expect(plots(page).getByRole('alert')).toHaveText('broken');
});

test('filters the trips by a range of the histogram', async ({ page }) => {
  const count = async () => {
    await expect(page.locator('.stage')).toHaveAttribute('aria-busy', 'false');
    return Number((await page.getByTestId('status').innerText()).replace(/\D/g, ''));
  };
  await page.getByRole('tab', { name: 'Histogram' }).click();
  where = found;
  await ready(page);
  const bars = () => plots(page).locator('.series path').getAttribute('d');
  const all = await bars();
  await page.mouse.move(...(await inPlot(page, 0.1)));
  await page.mouse.down();
  await page.mouse.move(...(await inPlot(page, 0.3)), { steps: 5 });
  await page.mouse.up();

  const filter = page.getByRole('group', { name: 'Fare (US$)' });
  const [low, high] = [Number(await filter.getByLabel('Minimum').inputValue()), Number(await filter.getByLabel('Maximum').inputValue())];
  expect(low).toBeGreaterThan(5);
  expect(high).toBeGreaterThan(low * 2);
  await expect.poll(count).toBeLessThan(9795);
  const some = await count();
  expect(some).toBeGreaterThan(500);
  // Its own histogram keeps every bar and marks the range; the others are filtered.
  await expect(plots(page).locator('.band')).toHaveCount(1);
  expect(await bars()).toBe(all);
  await plots(page).getByLabel('Attribute').selectOption('Distance');
  await ready(page);
  await expect(plots(page).locator('.band')).toHaveCount(0);

  // With Shift, another range of the same attribute: trips in either.
  await plots(page).getByLabel('Attribute').selectOption('Fare Amount');
  await ready(page);
  await page.keyboard.down('Shift');
  await page.mouse.move(...(await inPlot(page, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await inPlot(page, 0.9)), { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(filter).toHaveCount(2);
  await expect(plots(page).locator('.band')).toHaveCount(2);
  await expect.poll(count).toBeGreaterThan(some);
  expect(await bars()).toBe(all);
  // Without it, a new range takes the place of both.
  await page.mouse.move(...(await inPlot(page, 0.1)));
  await page.mouse.down();
  await page.mouse.move(...(await inPlot(page, 0.3)), { steps: 5 });
  await page.mouse.up();
  await expect(filter).toHaveCount(1);
  await expect.poll(count).toBe(some);

  await filter.getByLabel('Maximum').fill('');
  await filter.getByLabel('Maximum').press('Enter');
  await expect.poll(count).toBeGreaterThan(some);
  await page.getByLabel('Add a filter').selectOption('Duration');
  const duration = page.getByRole('group', { name: 'Duration (minutes)' });
  await duration.getByLabel('Maximum').fill('-1');
  await duration.getByLabel('Maximum').press('Enter');
  await expect(page.getByText('No trips match this selection')).toBeVisible();
  await page.getByRole('button', { name: 'Remove all' }).click();
  await expect.poll(count).toBe(9795);
});

test('plots every attribute at once', async ({ page }) => {
  await plots(page).getByRole('button', { name: 'All attributes' }).click();
  const all = page.getByRole('dialog', { name: 'All attributes' });
  await expect(all.getByRole('figure')).toHaveCount(14);
  await expect(all.getByRole('figure', { name: 'Average Speed' }).locator('.series')).toHaveCount(1);
  await expect(all.locator('figure[aria-busy="false"]')).toHaveCount(14);
  // Dragging across any of them queries that time, for all.
  const box = (await all.getByRole('figure', { name: 'Tip', exact: true }).locator('svg').boundingBox())!;
  await page.mouse.move(box.x + 74 + (box.width - 108) * 0.25, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 74 + (box.width - 108) * 0.5, box.y + 70, { steps: 5 });
  await page.mouse.up();
  await expect(all).toContainText(/Sun, Jan 13, 2013, (5:5\d|6:0\d) AM/);
  await all.getByRole('button', { name: 'Back to the map' }).click();
  await expect(page.getByLabel('Start')).toHaveValue(/2013-01-13T0(5:5|6:0)\d/);

  await page.getByRole('tab', { name: 'Histogram' }).click();
  where = found;
  await plots(page).getByRole('button', { name: 'All attributes' }).click();
  await expect(all.getByRole('figure')).toHaveText([/^Fare Amount/, /^Tip/, /^Distance/, /^Duration/]);
  await expect(all.locator('.series')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(all).toHaveCount(0);
  await page.getByRole('tab', { name: 'Scatter', exact: true }).click();
  where = found;
  await expect(plots(page).getByRole('button', { name: 'All attributes' })).toHaveCount(0);
});
