import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

/** How much of the side bar is out of sight, and where each of its blocks is. */
const side = (page: Page) => page.evaluate(() => {
  const bar = document.querySelector('.side')!;
  const blocks = [...bar.querySelectorAll('.panel')].map((panel) => [panel.getAttribute('aria-label'), Math.round(panel.getBoundingClientRect().top)]);
  return { hidden: bar.scrollHeight - bar.clientHeight, blocks: Object.fromEntries(blocks) as Record<string, number> };
});

for (const height of [900, 720]) {
  test(`the side bar fits a window ${height} pixels tall, and nothing in it moves`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height });
    const start = await side(page);
    expect(start.hidden).toBe(0);
    expect(Object.keys(start.blocks)).toEqual(['Time', 'Regions', 'Filters', 'Layers']);

    // Neither way of choosing the time moves what is below, and no layer does.
    await page.getByRole('tab', { name: 'Recurrent' }).click();
    await expect(page.getByRole('group', { name: 'Hours' })).toBeVisible();
    expect(await side(page)).toEqual(start);
    for (const layer of ['Heat map', 'Neighborhoods', 'Animation']) await page.getByLabel(layer).check();
    expect(await side(page)).toEqual(start);

    // Regions fill the room their list already had. Three maps and a filter still fit.
    await page.getByRole('tab', { name: 'Regular' }).click();
    await page.getByRole('button', { name: 'Rectangle' }).click();
    const box = (await page.getByTestId('map').boundingBox())!;
    for (const y of [-60, 40]) {
      await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 + y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + y + 50, { steps: 4 });
      await page.mouse.up();
    }
    await expect(page.locator('.region')).toHaveCount(2);
    expect(await side(page)).toEqual(start);
    await page.getByLabel('Add a filter').selectOption('Distance');
    await page.getByRole('button', { name: 'Add map' }).click();
    await page.getByRole('button', { name: 'Add map' }).click();
    await expect(page.getByText('Controls of map 3')).toBeVisible();
    expect((await side(page)).hidden).toBe(0);
  });
}

test('each map carries its legend, which follows the data and folds away', async ({ page }) => {
  const legend = page.getByRole('complementary', { name: 'Legend' });
  await expect(legend).toHaveText('PickupDropoff');
  await page.getByLabel('Heat map').check();
  await expect(legend).toContainText('Pickups per hourfewermore'); // only the layers that are on
  await page.getByRole('button', { name: 'Dropoff', exact: true }).click();
  await expect(legend).toContainText('Dropoffs per hour');
  // It is inside the map, beside the zoom buttons and clear of them.
  const [card, map, zoom] = await Promise.all([legend, page.getByTestId('map'), page.getByRole('button', { name: 'Zoom in' })].map((each) => each.boundingBox()));
  expect(card!.x).toBeGreaterThan(map!.x);
  expect(card!.y + card!.height).toBeLessThan(map!.y + map!.height);
  expect(card!.x + card!.width).toBeLessThan(zoom!.x);

  // The busiest neighborhood changes with the time shown.
  await page.getByLabel('Neighborhoods').check();
  await expect(page.getByTestId('most')).toHaveText(/^[\d,]{3,}$/);
  const day = await page.getByTestId('most').innerText();
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('status')).toHaveText('263 trips');
  await expect(page.getByTestId('most')).not.toHaveText(day);
  await expect(page.getByTestId('most')).toHaveText(/^\d{1,2}$/);

  await page.getByRole('button', { name: 'Hide the legend' }).click();
  await expect(legend).toHaveText('Legend');
  expect((await legend.boundingBox())!.height).toBeLessThan(50);
  await page.getByRole('button', { name: 'Show the legend' }).click();
  await expect(legend).toContainText('Dropoffs in each neighborhood');
  // With nothing drawn but the streets there is nothing to read.
  for (const layer of ['Trips', 'Heat map', 'Neighborhoods']) await page.getByRole('checkbox', { name: layer, exact: true }).uncheck();
  await expect(legend).toHaveCount(0);
  await page.getByLabel('Heat map').check();

  // A second map has its own.
  await page.getByRole('button', { name: 'Add map' }).click();
  await expect(legend).toHaveCount(2);
  await page.getByLabel('Heat map').uncheck();
  await expect(legend).toHaveCount(1);
});

test('what was found is beside the maps: the summary of the one in hand, and it can be put away', async ({ page }) => {
  const found = page.getByRole('complementary', { name: 'Findings' });
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary.getByTestId('status')).toHaveText('9,795 trips');
  await expect(summary.getByLabel('Compare with')).toHaveValue('none');
  await expect(summary).toContainText('Choose other times to compare with');
  await expect(found.getByRole('tab')).toHaveText(['Unusual', 'Why', 'Similar days', 'Flows', 'Histogram', 'Scatter']);
  // The time series stays under the map, whatever is looked at beside it.
  await found.getByRole('tab', { name: 'Histogram' }).click();
  await expect(found.getByRole('img')).toHaveAttribute('aria-label', 'Trips by Fare (US$)');
  await expect(page.getByRole('region', { name: 'Time series' }).getByRole('img')).toHaveAttribute('aria-label', 'Trips');
  // Nothing in it overflows, and the columns do not overlap.
  const [left, map, right] = await Promise.all([page.locator('.side'), page.getByTestId('map'), found].map((each) => each.boundingBox()));
  expect(left!.x + left!.width).toBeLessThanOrEqual(map!.x);
  expect(map!.x + map!.width).toBeLessThanOrEqual(right!.x);
  expect(await found.evaluate((rail) => rail.scrollHeight - rail.clientHeight)).toBe(0);

  // Of two maps, it is of the one in hand; each says its trips in its title.
  await page.getByRole('button', { name: 'Add map' }).click();
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(summary).toContainText('of map 2');
  await expect(summary.getByTestId('status')).toHaveText('263 trips');
  await expect(page.getByTestId('count')).toHaveText(['9,795 trips', '263 trips']);
  await page.locator('.pane').first().locator('header').click();
  await expect(summary).toContainText('of map 1');
  await expect(summary.getByTestId('status')).toHaveText('9,795 trips');
  await page.getByRole('button', { name: 'Close map 2' }).click();

  // Put away, the map takes its room and says its trips itself; a link keeps it so.
  const wide = (await page.getByTestId('map').boundingBox())!.width;
  await page.getByRole('button', { name: 'Findings' }).click();
  await expect(found).toHaveCount(0);
  await expect(page.getByTestId('count')).toHaveText('9,795 trips');
  expect((await page.getByTestId('map').boundingBox())!.width).toBeGreaterThan(wide + 300);
  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.getByTestId('count')).toHaveText('9,795 trips');
  await expect(found).toHaveCount(0);
  await page.getByRole('button', { name: 'Findings' }).click();
  await expect(summary.getByTestId('status')).toHaveText('9,795 trips');
});

test('says on the map how the tool in hand draws', async ({ page }) => {
  const hint = page.locator('.notice.hint');
  await expect(hint).toHaveCount(0);
  await page.getByRole('button', { name: 'Polygon' }).click();
  await expect(hint).toHaveText('Click each corner on the empty map, then the first one to close it. Esc when done.');
  const [note, map] = await Promise.all([hint.boundingBox(), page.getByTestId('map').boundingBox()]);
  expect(note!.y).toBeGreaterThan(map!.y + map!.height / 2); // at the foot of the map, away from the legend
  await page.keyboard.press('Escape');
  await expect(hint).toHaveCount(0);
});
