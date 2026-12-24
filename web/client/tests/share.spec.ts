import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

test('exports the selected trips', async ({ page }) => {
  await page.getByLabel('Add a filter').selectOption('Fare Amount');
  await page.getByRole('group', { name: 'Fare (US$)' }).getByLabel('Maximum').fill('6');
  await page.getByRole('group', { name: 'Fare (US$)' }).getByLabel('Maximum').press('Enter');
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
  const selected = Number((await page.getByTestId('status').innerText()).replace(/\D/g, ''));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('taxivis-2013-01-13.csv');
  const lines = (await readFile(await file.path(), 'utf8')).trimEnd().split('\n');
  expect(lines).toHaveLength(selected + 1);
  expect(lines[0]).toMatch(/^id_taxi, payment_type, pickup_time/);
  expect(lines[1]).toMatch(/^\d+,\d+,01\/13\/13 \d\d:\d\d:\d\d,01\/13\/13 \d\d:\d\d:\d\d,-7\d\.\d+,4\d\.\d+,/);
  expect(Math.max(...lines.slice(1).map((line) => Number(line.split(',')[9])))).toBeLessThanOrEqual(600); // cents
});

test('a link brings back the whole view', async ({ page, context }) => {
  // A region, a filter, the heat map, another place on the map and another plot.
  await page.getByRole('button', { name: 'Dropoff' }).click();
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const box = (await page.getByTestId('map').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x - 40, y - 50);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 5 });
  await page.mouse.up();
  await page.getByLabel('Add a filter').selectOption('Distance');
  await page.getByRole('group', { name: 'Distance (miles)' }).getByLabel('Minimum').fill('2');
  await page.getByRole('group', { name: 'Distance (miles)' }).getByLabel('Minimum').press('Enter');
  await page.getByLabel('Heat map').check();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('tab', { name: 'Histogram' }).click();
  await page.getByRole('region', { name: 'Findings' }).getByLabel('Num Bins').fill('12');
  await page.getByRole('region', { name: 'Findings' }).getByLabel('Num Bins').press('Enter');
  await expect(page.locator('.stage')).toHaveAttribute('aria-busy', 'false');
  const status = await page.getByTestId('status').innerText();
  expect(status).not.toBe('9,795 trips');
  // To a hundredth of a pixel: the link rounds the centre of the map.
  const outline = async (from = page) => (await from.locator('.region').getAttribute('d'))!.replace(/[\d.]+/g, (n) => Number(n).toFixed(2));
  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(600); // the map settles after zooming
  const [url, shape] = [page.url(), await outline()];

  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(url);
  await expect(copy.getByTestId('status')).toHaveText(status);
  await expect(copy.locator('.region')).toHaveAttribute('data-type', 'dropoff');
  expect(await outline(copy)).toBe(shape); // the same place and zoom
  await expect(copy.getByRole('group', { name: 'Distance (miles)' }).getByLabel('Minimum')).toHaveValue('2');
  await expect(copy.getByLabel('Heat map')).toBeChecked();
  await expect(copy.getByRole('tab', { name: 'Histogram' })).toHaveAttribute('aria-selected', 'true');
  await expect(copy.getByRole('region', { name: 'Findings' }).getByLabel('Num Bins')).toHaveValue('12');
  await expect(copy.getByRole('button', { name: 'Dropoff', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a link keeps a recurrent selection, and a broken one opens the default view', async ({ page, context }) => {
  await page.getByRole('tab', { name: 'Recurrent' }).click();
  await page.getByRole('group', { name: 'Hours' }).getByRole('button', { name: '9', exact: true }).click();
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('period')).toContainText('4 periods');
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
  const status = await page.getByTestId('status').innerText();
  const url = page.url();

  const copy = await context.newPage();
  await copy.goto(url);
  await expect(copy.getByTestId('period')).toContainText('4 periods');
  await expect(copy.getByTestId('status')).toHaveText(status);
  await expect(copy.getByRole('group', { name: 'Hours' }).getByRole('button', { name: '9', exact: true })).toHaveAttribute('aria-pressed', 'true');

  for (const hash of ['#nonsense', '#eyJ2IjoxfQ', `${new URL(url).hash.slice(0, 40)}`]) {
    await copy.goto('about:blank'); // a fresh page: the one before would write its own link back
    await copy.goto(`/${hash}`);
    await expect(copy.getByTestId('status')).toHaveText('9,795 trips');
    await expect(copy.getByLabel('Start')).toHaveValue('2013-01-13T00:00');
  }
});

test('copies the link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  await page.getByRole('button', { name: 'Step forward' }).click(); // another view, another link
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
});
