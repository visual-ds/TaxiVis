import { expect, test, type Page } from '@playwright/test';

// The page on trips known by taxi zone: the first day of the congestion fee, of yellow taxis, Uber and Lyft.
const ZONED = 'http://127.0.0.1:8096/';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

const open = async (page: Page) => {
  await page.goto(ZONED);
  await expect(page.getByTestId('status')).toHaveText(/^≈ [\d,]+ ± [\d,]+ trips$/);
};
const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });

test('shows trips by zone, and nothing of where in a zone', async ({ page }) => {
  const meta = await (await page.request.get(`${ZONED}api/meta`)).json();
  expect(meta).toMatchObject({ zones: true, sampleRate: 60, neighborhoods: true, streets: false, cardTips: true, years: [2025], initialDay: '2025-01-05' });
  expect(meta.services).toEqual([{ id: 1, name: 'Yellow taxi' }, { id: 2, name: 'Uber' }, { id: 3, name: 'Lyft' }]);
  const zones = (await (await page.request.get(`${ZONED}api/neighborhoods`)).json()).features;
  expect(zones).toHaveLength(263);
  expect(zones[131].properties).toMatchObject({ name: 'JFK Airport', borough: 'Queens', point: [expect.closeTo(-73.778, 2), expect.closeTo(40.643, 2)] });

  await open(page);
  // The layers that would draw places within a zone cannot be turned on; the zones are on from the start.
  for (const name of ['Trips', 'Heat map', 'Animation']) {
    await expect(layers(page).getByLabel(name)).toBeDisabled();
    await expect(layers(page).getByLabel(name)).not.toBeChecked();
  }
  await expect(layers(page).getByLabel('Zones')).toBeChecked();
  await expect(layers(page).getByLabel('Neighborhoods')).toHaveCount(0);
  await expect(layers(page).locator('label', { hasText: 'Trips' })).toHaveAttribute('title', /known by the zone they start and end in, not by point/);
  await expect(page.getByRole('complementary', { name: 'Legend' })).toContainText('Pickups in each zone');
  // The summary counts the trips; it has none to draw, so none to thin out.
  await expect(page.getByTestId('sampled')).toHaveText(/^[\d,]+ in the data, 1 in 60$/);
  await expect(page.getByRole('button', { name: 'Show all' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Regions' })).toContainText('Draw a shape: it becomes the zones under it.');
  // With one more row of filters, for the service, the side bar still fits a window 700 pixels tall.
  await page.setViewportSize({ width: 1400, height: 700 });
  await expect(page.getByRole('group', { name: 'Service' })).toBeVisible();
  expect(await page.locator('.side').evaluate((side) => side.scrollHeight - side.clientHeight)).toBe(0);
  await page.setViewportSize({ width: 1400, height: 900 });
  // A step past the only day of these trips leaves nothing to show, and the page says why.
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(page.getByText('No trips in this time range: the data has those of Jan 5, 2025')).toBeVisible();
  await page.getByRole('button', { name: 'Step back' }).click();
  await expect(page.getByTestId('status')).toHaveText(/^≈ [\d,]+ ± [\d,]+ trips$/);
});

test('makes a drawn shape the zones under it, by name', async ({ page }) => {
  await open(page);
  const asked = page.waitForRequest((request) => request.url().endsWith('/api/trips') && request.postDataJSON().constraints.length > 0);
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 80);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 10, { steps: 6 });
  await page.mouse.up();
  // Several zones, all of the rectangle's colour and all selected, each a region with the outline of its zone.
  const regions = page.locator('.region');
  await expect.poll(() => regions.count()).toBeGreaterThan(2);
  const count = await regions.count();
  await expect(page.locator('.region[data-selected="true"]')).toHaveCount(count);
  expect((await asked).postDataJSON().constraints).toHaveLength(count);
  const zones: { properties: { name: string } }[] = (await (await page.request.get(`${ZONED}api/neighborhoods`)).json()).features;
  const names = await page.getByRole('region', { name: 'Regions' }).locator('.items .named').allInnerTexts();
  expect(names).toHaveLength(count);
  for (const name of names) expect(zones.map((zone) => zone.properties.name)).toContain(name.replace(/^\d+\s*/, ''));
  await expect(page.getByRole('region', { name: 'Regions' })).toContainText(`${count} selected`);
  // They are fewer trips than the whole city's.
  await expect(page.getByTestId('status')).toHaveText(/^≈ [\d,]+ ± [\d,]+ trips$/);
});

test('filters by service, and tells services apart to say why', async ({ page }) => {
  await open(page);
  const whole = await page.getByTestId('status').innerText();
  const service = page.getByRole('group', { name: 'Service' });
  await expect(service.getByRole('button')).toHaveText(['Any', 'Yellow', 'Uber', 'Lyft']);
  await expect(service.getByRole('button', { name: 'Any' })).toHaveAttribute('aria-pressed', 'true');
  const asked = page.waitForRequest((request) => request.url().endsWith('/api/trips') && request.postDataJSON().filters.length > 0);
  await service.getByRole('button', { name: 'Uber' }).click();
  expect((await asked).postDataJSON().filters).toEqual([{ attribute: 'service', min: 2, max: 2 }]);
  await expect(service.getByRole('button', { name: 'Uber' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('status')).not.toHaveText(whole);
  // The fee can be filtered by, as any amount.
  await expect(page.getByLabel('Add a filter').locator('option')).toContainText(['Congestion fee']);
  await service.getByRole('button', { name: 'Any' }).click();
  await expect(page.getByTestId('status')).toHaveText(whole);

  // Why: the services are one more way of telling the trips apart, and a part of them a filter.
  let by: string[] = [];
  await page.route('**/api/why', async (route) => {
    by = route.request().postDataJSON().by;
    const part = (filter: object, trips: number, usual: number, excess: number) => ({
      trips, margin: 0, usual: { median: usual, low: usual * 0.8, high: usual * 1.2 }, share: 0.1, usualShare: { median: 0.2, low: 0.18, high: 0.22 }, excess, beyond: 9, filter,
    });
    await route.fulfill({ json: {
      trips: { value: 60000, margin: 0, data: 1000 }, usual: { median: 80000, low: 76000, high: 84000 }, references: { asked: 8, used: 8, needed: 4 },
      dimensions: by.map((each) => ({
        by: each, looked: 5, found: each === 'service' ? 2 : 0, times: 8,
        parts: each === 'service' ? [part({ attribute: 'service', max: 1 }, 6000, 12000, -3000), part({ attribute: 'service', min: 2 }, 54000, 68000, 3000)] : [],
      })),
    } });
  });
  await page.getByRole('tab', { name: 'Why', exact: true }).click();
  const ways = page.locator('.found').getByRole('region', { name: 'Service' });
  await expect(ways.locator('li')).toHaveText(['Yellow taxifell more−50%6K of 12K', 'Uber or Lyftfell less−21%54K of 68K']);
  expect(by).toEqual(['time', 'pickup', 'dropoff', 'service', 'card', 'distance', 'fare', 'duration', 'passengers']);
  await ways.getByRole('button', { name: 'Yellow taxi' }).click();
  await expect(service.getByRole('button', { name: 'Yellow' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('why-service')).toHaveText('Already filtered');
});

test('tells the model that the trips are by zone and of which services', async ({ page }) => {
  const answered = page.waitForResponse((response) => response.url().endsWith('/api/ask'));
  await open(page);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.getByLabel('Question').fill('Uber trips to the airports');
  await page.getByLabel('Question').press('Enter');
  const { given } = await (await answered).json();
  expect(given.data).toMatchObject({ zones: true, years: [2025], services: [{ id: 1, name: 'Yellow taxi' }, { id: 2, name: 'Uber' }, { id: 3, name: 'Lyft' }] });
  expect(given.data.neighborhoods).toHaveLength(263);
  expect(given.data.neighborhoods).toContain('JFK Airport');
  // The program that stands in for the model reads everything as the first zone: its region is drawn, by name.
  await expect(page.locator('.region')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Regions' }).locator('.items .named')).toHaveText(/Newark Airport/);
});
