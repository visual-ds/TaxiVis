import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'America/Lima' });
test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

/** Pixels of a map with the orange and brown of the heat map, leaving out the legend that lies over it. */
async function heatPixels(page: Page, target = page.getByTestId('map')): Promise<number> {
  const image = (await target.screenshot({ mask: [page.getByRole('complementary', { name: 'Legend' })], maskColor: '#808080' })).toString('base64');
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    canvas.drawImage(bitmap, 0, 0);
    const { data: rgba } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
    let count = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] - rgba[i + 2] > 60 && rgba[i + 1] - rgba[i + 2] > 25) ++count;
    return count;
  }, image);
}

test('shows the heat map instead of the trips', async ({ page }) => {
  expect(await heatPixels(page)).toBeLessThan(200);
  await page.getByLabel('Heat map').check();
  await page.getByRole('checkbox', { name: 'Trips', exact: true }).uncheck();
  await expect(page.getByText('Pickups per hour')).toBeVisible();
  await expect.poll(() => heatPixels(page)).toBeGreaterThan(5000);
  const request = page.waitForRequest('/api/heatmap');
  await page.getByRole('button', { name: 'Dropoff' }).click();
  expect((await request).postDataJSON().ends).toBe('dropoff');
  await page.getByLabel('Heat map').uncheck();
  await expect.poll(() => heatPixels(page)).toBeLessThan(200);
});

test('queries a recurrent selection', async ({ page }) => {
  await page.getByRole('tab', { name: 'Recurrent' }).click();
  await expect(page.getByText('4 periods')).toBeVisible(); // Sundays of January 2013
  await expect(page.getByText('all day')).toBeVisible();
  const hours = page.getByRole('group', { name: 'Hours' });
  await hours.getByRole('button', { name: '8', exact: true }).click();
  await hours.getByRole('button', { name: '10', exact: true }).click();
  await expect(page.getByText('8 periods')).toBeVisible();
  await expect(page.getByText('all day')).toHaveCount(0);
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('period')).toContainText('8 periods');
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
  await page.getByRole('group', { name: 'Months' }).getByRole('button', { name: 'Jan' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose a month');
  await expect(page.getByRole('button', { name: 'Explore' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Regular' }).click();
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

test('compares consecutive ranges', async ({ page }) => {
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByLabel('Step size').selectOption('1 hour');
  await page.getByRole('button', { name: 'Explore' }).click();
  const dialog = page.getByRole('dialog', { name: 'Time exploration' });
  const slices = dialog.getByRole('figure');
  await expect(slices).toHaveCount(2); // the desktop's default for hours
  await dialog.getByLabel('Steps').selectOption('4');
  await expect(slices).toHaveCount(4);
  await expect(slices.nth(0)).toContainText('263 trips');
  await expect(slices.nth(3)).toContainText('Sun, Jan 13, 11:00 AM – 12:00 PM');
  await expect(dialog.locator('.series')).toHaveCount(4);
  await expect.poll(() => heatPixels(page, slices.nth(1))).toBeGreaterThan(300);

  // The maps move together.
  const before = await slices.nth(2).screenshot();
  const box = (await slices.nth(0).boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 150);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await slices.nth(2).screenshot()).equals(before)).toBe(false);

  // Pointing at a map brings out its curve.
  await slices.nth(1).hover();
  await expect(slices.nth(1)).toHaveAttribute('data-active', 'true');
  await expect(dialog.locator('.series[opacity="1"]')).toHaveCount(1);
  await expect(dialog.locator('.series[data-group="2"]')).toHaveAttribute('opacity', '1');

  // One of the ranges can be taken to the main map.
  await slices.nth(3).getByRole('button', { name: 'Open' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Start')).toHaveValue('2013-01-13T11:00');
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
});

test('compares the periods of a recurrent selection, up to ten', async ({ page }) => {
  await page.getByRole('tab', { name: 'Recurrent' }).click();
  for (const hour of ['8', '10', '12']) await page.getByRole('group', { name: 'Hours' }).getByRole('button', { name: hour, exact: true }).click();
  await page.getByRole('button', { name: 'Explore' }).click();
  const dialog = page.getByRole('dialog', { name: 'Time exploration' });
  await expect(dialog.getByRole('status')).toHaveText('Showing the first 10 of 12 periods');
  await expect(dialog.getByRole('figure')).toHaveCount(10);
  await expect(dialog.locator('.maplibregl-canvas')).toHaveCount(10);
  await expect(dialog.locator('.series')).toHaveCount(10);
  await dialog.getByRole('button', { name: 'Back to the map' }).click();
  await expect(page.getByRole('region', { name: 'Plots' })).toHaveCount(0); // those of the exploration went with it
  await expect(page.getByRole('region', { name: 'Time series' })).toHaveCount(1);
});

test('colours the neighborhoods by their trips and names them', async ({ page }) => {
  const purple = async () => {
    const image = (await page.getByTestId('map').screenshot({ mask: [page.getByRole('complementary', { name: 'Legend' })], maskColor: '#808080' })).toString('base64');
    return page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      canvas.drawImage(bitmap, 0, 0);
      const { data: rgba } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
      let count = 0;
      for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 2] - rgba[i + 1] > 25 && rgba[i] - rgba[i + 1] > 5) ++count;
      return count;
    }, image);
  };
  await page.getByRole('checkbox', { name: 'Trips', exact: true }).uncheck();
  expect(await purple()).toBeLessThan(200);
  await page.getByLabel('Neighborhoods').check();
  await expect(page.getByTestId('most')).toHaveText(/^[\d,]{3,}$/);
  const most = Number((await page.getByTestId('most').innerText()).replace(',', ''));
  expect(most).toBeGreaterThan(300);
  expect(most).toBeLessThan(9795);
  await expect.poll(purple).toBeGreaterThan(10000);

  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
  await expect(page.getByRole('tooltip')).toHaveText(/^[A-Z][A-Za-z .'-]+[\d,]+pickupsDouble-click to make it a region$/);
  await page.getByRole('button', { name: 'Dropoff', exact: true }).click();
  await expect(page.getByRole('tooltip')).toHaveCount(0); // the pointer left the map
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
  await expect(page.getByRole('tooltip')).toContainText('dropoffs');
  await page.getByLabel('Neighborhoods').uncheck();
  await expect.poll(purple).toBeLessThan(200);
});

test('animates the taxis along the streets', async ({ page }) => {
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('status')).toHaveText('263 trips');
  await page.getByRole('checkbox', { name: 'Trips', exact: true }).uncheck();
  const map = page.getByTestId('map');
  const empty = await map.screenshot();
  await page.getByRole('checkbox', { name: 'Animation' }).check();
  await expect(page.getByTestId('routed')).toHaveText(/^Animating \d{3} of 263 trips$/);
  // Trips with an end outside Manhattan join in a straight line, when asked.
  const onStreets = Number((await page.getByTestId('routed').innerText()).match(/\d+/)![0]);
  await page.getByLabel('Outside Manhattan, in a straight line').check();
  await expect(page.getByTestId('routed')).toHaveText(/^Animating 2\d\d of 263 trips, \d+ in a straight line$/);
  const [all, straight] = (await page.getByTestId('routed').innerText()).match(/\d+/g)!.filter((n) => n !== '263').map(Number);
  expect(all - straight).toBe(onStreets);

  // It plays by itself; paused, the slider chooses the moment.
  const controls = page.getByRole('group', { name: 'Animation' });
  const clock = controls.getByRole('status');
  await expect(clock).not.toHaveText('Sun, Jan 13, 8:00 AM');
  await controls.getByRole('button', { name: 'Pause' }).click();
  const slider = controls.getByLabel('Time of the animation');
  await slider.fill('1800');
  await expect(clock).toHaveText('Sun, Jan 13, 8:30 AM');
  await page.waitForTimeout(300);
  const half = await map.screenshot();
  expect(half.equals(empty)).toBe(false); // taxis on their way
  await slider.fill('2700');
  await expect(clock).toHaveText('Sun, Jan 13, 8:45 AM');
  await page.waitForTimeout(300);
  expect((await map.screenshot()).equals(half)).toBe(false);
  await page.waitForTimeout(300);
  await expect(clock).toHaveText('Sun, Jan 13, 8:45 AM'); // and it stays there

  // At the end it stops, and Play starts again.
  await slider.fill(await slider.getAttribute('max') as string);
  await controls.getByRole('button', { name: 'Play' }).click();
  await expect(controls.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(clock).toHaveText(/8:\d\d AM/);

  // A link keeps the layer; without it, the controls go away.
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Animation' })).toBeChecked();
  await expect(page.getByLabel('Outside Manhattan, in a straight line')).toBeChecked();
  await expect(page.getByRole('group', { name: 'Animation' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Animation' }).uncheck();
  await expect(page.getByRole('group', { name: 'Animation' })).toHaveCount(0);
});

test('compares places in the heat map, and hides the base map', async ({ page }) => {
  await page.getByLabel('Heat map').check();
  await expect(page.getByText('Pickups per hour')).toBeVisible();
  const request = page.waitForRequest((r) => r.url().endsWith('/api/heatmap') && r.postDataJSON().relative === true);
  await page.getByLabel('Relative to the busiest place').check();
  await request;
  // The scale then ends at the trips of the busiest spot.
  await expect(page.getByText('Pickups at each spot')).toBeVisible();
  await expect(page.getByTestId('busiest')).toHaveText(/^[1-9]\d* at the busiest$/);
  await page.getByLabel('Base map').uncheck();
  await page.reload();
  await expect(page.getByLabel('Relative to the busiest place')).toBeChecked();
  await expect(page.getByLabel('Base map')).not.toBeChecked();
});

test('shows where the trips of a neighborhood go, and makes a region of it', async ({ page }) => {
  await page.getByLabel('Neighborhoods').check();
  await expect(page.getByTestId('most')).toHaveText(/^[\d,]{3,}$/);
  await page.getByLabel('Destinations of the one pointed at').check();
  const box = (await page.getByTestId('map').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/neighborhoods') && Number.isInteger(r.postDataJSON()?.origin));
  await page.mouse.move(x, y);
  await page.mouse.move(x + 3, y + 3);
  await asked;
  await expect(page.getByRole('tooltip')).toHaveText(/^[A-Z][A-Za-z .'-]+[\d,]+pickups, dropped off in the coloured onesDouble-click to make it a region$/);

  await page.mouse.dblclick(x + 3, y + 3);
  await expect(page.locator('.region')).toHaveCount(1);
  await expect(page.locator('.region')).toHaveAttribute('data-selected', 'true');
  await expect(page.getByRole('button', { name: 'Region 1 Pickup' })).toBeVisible();
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
  expect((await page.locator('.region').getAttribute('d'))!.split('L').length).toBeGreaterThan(4); // its outline, not a box
});
