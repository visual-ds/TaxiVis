import { expect, test, type Page } from '@playwright/test';

// Room for the map: the time series is hidden, except for its bar.
test.use({ viewport: { width: 1400, height: 945 } });
test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  await page.getByRole('button', { name: 'Hide', exact: true }).click();
  await findCentre(page);
});

/** A point on the page, from one relative to the centre of the map. */
let centre: [number, number] = [0, 0];
const at = (x: number, y: number): [number, number] => [centre[0] + x, centre[1] + y];
const findCentre = async (page: Page) => {
  const box = (await page.getByTestId('map').boundingBox())!;
  centre = [box.x + box.width / 2, box.y + box.height / 2];
};

const regions = (page: Page) => page.locator('.region');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const outline = (page: Page, index = 0) => regions(page).nth(index).getAttribute('d');

async function trips(page: Page): Promise<number> {
  await expect(page.locator('.stage')).toHaveAttribute('aria-busy', 'false');
  return Number((await page.getByTestId('status').innerText()).match(/[\d,]+/)![0].replace(',', ''));
}

/** Presses at the first point, moves through the others and releases. */
async function drag(page: Page, ...points: [number, number][]) {
  await page.mouse.move(...at(...points[0]));
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...at(...point), { steps: 6 });
  await page.mouse.up();
}

async function rectangle(page: Page, from: [number, number], to: [number, number]) {
  const before = await regions(page).count();
  if ((await button(page, 'Rectangle').getAttribute('aria-pressed')) !== 'true') await button(page, 'Rectangle').click();
  await drag(page, from, to);
  await expect(regions(page)).toHaveCount(before + 1);
}

// Midtown is just above the centre of the map, and Lower Manhattan below it to the left.
const MIDTOWN: [[number, number], [number, number]] = [[-40, -52], [60, 28]];
const DOWNTOWN: [[number, number], [number, number]] = [[-110, 98], [-10, 178]];

test('draws a rectangle, changes its type, moves and deletes it', async ({ page }) => {
  await rectangle(page, ...MIDTOWN);
  // The new region is selected, ready to change or delete.
  await expect(regions(page)).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('delete-region')).toBeVisible();
  const pickups = await trips(page);
  expect(pickups).toBeGreaterThan(500);
  expect(pickups).toBeLessThan(9000);

  await expect(page.locator('.handle')).toHaveCount(4);
  await button(page, 'Dropoff').click();
  await expect(regions(page)).toHaveAttribute('data-type', 'dropoff');
  const dropoffs = await trips(page);
  await button(page, 'Either').click();
  await expect(regions(page)).toHaveAttribute('data-type', 'either');
  const either = await trips(page);
  expect(either).toBeGreaterThan(Math.max(pickups, dropoffs));
  expect(either).toBeLessThan(pickups + dropoffs);

  const before = await outline(page);
  await drag(page, [0, -12], [-60, 138]);
  expect(await outline(page)).not.toBe(before);
  expect(await trips(page)).not.toBe(either);

  // The cross beside the selected region, on the map.
  const cross = (await page.getByTestId('delete-region').boundingBox())!;
  await page.mouse.click(cross.x + cross.width / 2, cross.y + cross.height / 2);
  await expect(regions(page)).toHaveCount(0);
  expect(await trips(page)).toBe(9795);
});

test('draws polygons and freehand shapes', async ({ page }) => {
  await button(page, 'Polygon').click();
  for (const point of [[-40, -52], [60, -52], [60, 28], [-40, 28]] as const) await page.mouse.click(...at(...point));
  await expect(regions(page)).toHaveCount(0);
  await page.mouse.click(...at(-37, -50)); // back on the first corner
  await expect(regions(page)).toHaveCount(1);
  const polygon = await trips(page);
  await button(page, 'Clear all').click();
  await expect(regions(page)).toHaveCount(0);
  await rectangle(page, ...MIDTOWN);
  expect(await trips(page)).toBe(polygon); // the same outline
  await button(page, 'Clear all').click();

  await button(page, 'Freehand').click();
  await drag(page, [-40, -52], [60, -52], [60, 28], [-40, 28], [-40, -47]);
  await expect(regions(page)).toHaveCount(1);
  expect(Math.abs((await trips(page)) - polygon)).toBeLessThan(polygon * 0.05);

  await button(page, 'Polygon').click(); // Enter closes, Escape gives up
  for (const point of [[-110, 98], [-10, 98], [-10, 178]] as const) await page.mouse.click(...at(...point));
  await page.keyboard.press('Enter');
  await expect(regions(page)).toHaveCount(2);
  await button(page, 'Polygon').click();
  await page.mouse.click(...at(-200, -162));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.toolbox [aria-pressed="true"]')).toHaveCount(0);
  await expect(regions(page)).toHaveCount(2);
});

test('a drawing tool stays on until it is turned off', async ({ page }) => {
  await button(page, 'Rectangle').click();
  await drag(page, ...MIDTOWN);
  await drag(page, ...DOWNTOWN);
  await expect(regions(page)).toHaveCount(2);
  await expect(button(page, 'Rectangle')).toHaveAttribute('aria-pressed', 'true');
  await expect(regions(page).nth(1)).toHaveAttribute('data-selected', 'true'); // the last one drawn
  // Dragging a region moves it instead of drawing another, and so does dragging a corner.
  const first = await outline(page);
  await drag(page, [0, -12], [200, -112]);
  await expect(regions(page)).toHaveCount(2);
  expect(await outline(page)).not.toBe(first);
  const moved = await outline(page);
  await drag(page, [260, -72], [300, -40]); // its bottom right corner
  await expect(regions(page)).toHaveCount(2);
  expect(await outline(page)).not.toBe(moved);
  await drag(page, [0, -12], [50, 20]); // where it was, the map is empty again: this draws
  await expect(regions(page)).toHaveCount(3);
  const extra = (await page.getByTestId('delete-region').boundingBox())!;
  await page.mouse.click(extra.x + extra.width / 2, extra.y + extra.height / 2);
  await expect(regions(page)).toHaveCount(2);
  await drag(page, [200, -112], [0, -12]); // and back
  // A click selects the region under it; its row in the side bar does too.
  await page.mouse.click(...at(0, -12));
  await expect(regions(page).nth(0)).toHaveAttribute('data-selected', 'true');
  await expect(regions(page).nth(1)).toHaveAttribute('data-selected', 'false');
  await button(page, 'Region 2 Pickup').click();
  await expect(regions(page).nth(1)).toHaveAttribute('data-selected', 'true');
  await expect(button(page, 'Rectangle')).toHaveAttribute('aria-pressed', 'true');
  // The cross deletes without leaving the tool; Escape, or the tool's button again, turns it off.
  const cross = (await page.getByTestId('delete-region').boundingBox())!;
  await page.mouse.click(cross.x + cross.width / 2, cross.y + cross.height / 2);
  await expect(regions(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.toolbox [aria-pressed="true"]')).toHaveCount(0);
  await button(page, 'Rectangle').click();
  await button(page, 'Rectangle').click();
  await expect(page.locator('.toolbox [aria-pressed="true"]')).toHaveCount(0);
  const before = await outline(page);
  await drag(page, [-300, -162], [-240, -122]); // the empty map: it moves, and nothing is drawn
  await expect(regions(page)).toHaveCount(1);
  await expect.poll(() => outline(page)).not.toBe(before);
});

test('links two regions, and removing the link brings them back', async ({ page }) => {
  await expect(button(page, 'Link')).toBeDisabled();
  await rectangle(page, ...MIDTOWN);
  await rectangle(page, ...DOWNTOWN);
  const apart = await trips(page);
  await button(page, 'Link').click();
  await drag(page, [40, -32], [-90, 158]);
  await expect(page.locator('.link')).toHaveCount(1);
  const linked = await trips(page);
  expect(linked).toBeGreaterThan(0);
  expect(linked).toBeLessThan(apart / 3);

  await expect(button(page, 'Link')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape'); // no tool: dragging moves the map
  await page.mouse.click(...at(-25, 63)); // on the arrow, between the regions
  await expect(page.locator('.link')).toHaveAttribute('data-selected', 'true');
  await button(page, 'Delete link 1 → 2').click();
  await expect(page.locator('.link')).toHaveCount(0);
  await expect(regions(page)).toHaveCount(2);
  expect(await trips(page)).toBe(apart);
});

test('groups regions without repeating the query', async ({ page }) => {
  await rectangle(page, ...MIDTOWN);
  await rectangle(page, ...DOWNTOWN);
  await trips(page);
  let queries = 0;
  page.on('request', (request) => { if (request.url().endsWith('/api/trips')) ++queries; });
  await page.mouse.click(...at(0, -12));
  await page.mouse.click(...at(-60, 138));
  await expect(regions(page).nth(0)).toHaveAttribute('data-selected', 'false');
  await page.keyboard.down('Shift');
  await page.mouse.click(...at(0, -12));
  await page.keyboard.up('Shift');
  await button(page, 'Group').click();
  await expect(regions(page).nth(1)).toHaveAttribute('data-group', '1');
  await button(page, 'Ungroup').click();
  await expect(regions(page).nth(1)).toHaveAttribute('data-group', '2');
  await page.mouse.click(...at(-300, -162)); // an empty place clears the selection
  await expect(page.locator('[data-selected="true"]')).toHaveCount(0);
  expect(queries).toBe(0);

  await page.keyboard.down('Shift');
  await page.mouse.click(...at(0, -12));
  await page.mouse.click(...at(-60, 138));
  await page.keyboard.up('Shift');
  await page.keyboard.press('Delete'); // both regions
  await expect(regions(page)).toHaveCount(0);
  await rectangle(page, ...MIDTOWN);
  await button(page, 'Delete region 1').click();
  await expect(regions(page)).toHaveCount(0);
});

test('reshapes a region, and the map still pans and zooms', async ({ page }) => {
  await rectangle(page, ...MIDTOWN);
  const before = await trips(page);
  await page.keyboard.press('Escape'); // no tool: dragging moves the map
  await drag(page, [60, 28], [160, 98]);
  await expect.poll(() => trips(page)).toBeGreaterThan(before);

  const place = await outline(page);
  await drag(page, [-300, -162], [-240, -122]);
  await expect.poll(() => outline(page)).not.toBe(place);
  const reshaped = await trips(page);
  const zoomed = await outline(page);
  await page.mouse.move(...at(0, 8)); // over the region
  await page.mouse.wheel(0, -300);
  await expect.poll(() => outline(page)).not.toBe(zoomed);
  expect(await trips(page)).toBe(reshaped);
});

test('regions are drawn over the trips', async ({ page }) => {
  await rectangle(page, ...MIDTOWN);
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(-300, -162)); // not selected: a solid outline
  await expect(page.locator('.stage')).toHaveAttribute('aria-busy', 'false');
  await page.waitForTimeout(500);
  // Its top edge crosses hundreds of trips, and none of them covers it.
  const [x, y] = at(-30, -53);
  const row = (await page.screenshot({ clip: { x, y, width: 80, height: 2 } })).toString('base64');
  const covered = await page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    canvas.drawImage(bitmap, 0, 0);
    const { data: rgba } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
    let other = 0;
    for (let i = 0; i < rgba.length; i += 4) if (Math.abs(rgba[i] - 27) > 12 || Math.abs(rgba[i + 1] - 158) > 12 || Math.abs(rgba[i + 2] - 119) > 12) ++other; // the first group's colour
    return other;
  }, row);
  expect(covered).toBe(0);
});
