import { expect, test, type Page } from '@playwright/test';

// A browser far from New York, and no requests outside this computer.
test.use({ timezoneId: 'America/Lima' });
test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toBeVisible();
});

/** Pixels on the map close to the dropoff colour, leaving out the legend that lies over it. */
async function redPixels(page: Page): Promise<number> {
  const image = (await page.getByTestId('map').screenshot({ mask: [page.getByRole('complementary', { name: 'Legend' })], maskColor: '#808080' })).toString('base64');
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    canvas.drawImage(bitmap, 0, 0);
    const { data: rgba } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
    let red = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] > 200 && rgba[i + 1] < 130 && rgba[i + 2] < 110) ++red;
    return red;
  }, image);
}

test('opens on the initial day and draws its trips', async ({ page }) => {
  await expect(page.getByLabel('Start')).toHaveValue('2013-01-13T00:00');
  await expect(page.getByLabel('End', { exact: true })).toHaveValue('2013-01-14T00:00');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  await expect.poll(() => redPixels(page)).toBeGreaterThan(3000);
  // The query is on one side of the map and what was found on the other, neither over it.
  const [side, map, found] = await Promise.all([page.locator('.side').first(), page.getByTestId('map'), page.getByRole('complementary', { name: 'Findings' })].map((each) => each.boundingBox()));
  expect(side!.x + side!.width).toBeLessThanOrEqual(map!.x);
  expect(map!.x + map!.width).toBeLessThanOrEqual(found!.x);
});

test('steps by days and hours', async ({ page }) => {
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(page.getByLabel('Start')).toHaveValue('2013-01-14T00:00');
  await expect(page.getByTestId('status')).toHaveText('4 trips');
  await page.getByRole('button', { name: 'Step back' }).click();
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  await page.getByLabel('Step size').selectOption('1 hour');
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(page.getByLabel('Start')).toHaveValue('2013-01-13T01:00');
});

test('queries typed dates, and says when nothing matches', async ({ page }) => {
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips'); // not before Query
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('status')).toHaveText('263 trips'); // as in the desktop application

  await page.getByLabel('Start').fill('2013-01-20T00:00');
  await expect(page.getByRole('alert')).toHaveText('Start is after end');
  await expect(page.getByRole('button', { name: 'Query' })).toBeDisabled();
  await page.getByLabel('End', { exact: true }).fill('2013-01-21T00:00');
  await page.getByRole('button', { name: 'Query' }).click();
  // A week after the only day of the bundled trips: the page says which days the data has.
  await expect(page.getByText('No trips in this time range: the data has those of Jan 13, 2013')).toBeVisible();
  await expect.poll(() => redPixels(page)).toBe(0)
});

test('thins out large selections until asked for all', async ({ page }) => {
  let zoom: unknown = 'none';
  await page.route('/api/trips', async (route) => {
    zoom = route.request().postDataJSON().zoom;
    const body = Buffer.alloc(24 + (zoom === undefined ? 32 : 16)); // two counts, the estimate and its margin, then the points
    body.writeUInt32LE(2, 0);
    body.writeUInt32LE(zoom === undefined ? 2 : 1, 4);
    body.writeDoubleLE(2, 8);
    await route.fulfill({ body, contentType: 'application/octet-stream' });
  });
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(page.getByTestId('status')).toContainText('Showing 1 of 2 trips');
  expect(zoom).toBe(12);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.getByTestId('status')).toContainText('2 trips');
  expect(zoom).toBeUndefined();
  await page.getByRole('button', { name: 'Thin out' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => zoom).toBe(13);
});

test('reports a server error', async ({ page }) => {
  await page.route('/api/trips', (route) => route.fulfill({ status: 400, json: { error: 'broken' } }));
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(page.getByRole('alert')).toHaveText('broken');
});
