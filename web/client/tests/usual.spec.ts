import { expect, test, type Page, type Route } from '@playwright/test';
import { describeUsual, versus } from '../src/estimate';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

const open = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  await settled(page);
};
const plots = (page: Page) => page.getByRole('region', { name: 'Time series' });
const settled = async (page: Page) => {
  await expect(page.locator('.stage')).toHaveAttribute('aria-busy', 'false');
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
};
const versusSelect = (page: Page) => page.getByLabel('Compare with');

test('says above or below only when the whole margin is outside the usual range', () => {
  const usual = { median: 436_116, low: 413_808, high: 448_992 };
  expect(describeUsual(usual)).toBe('≈ 436,000 (414,000 to 449,000)');
  expect(versus(113_736, 19, usual)).toMatchObject({ text: '74% below usual', notable: true });
  expect(versus(460_000, 5_000, usual)).toMatchObject({ text: '5% above usual', notable: true });
  expect(versus(460_000, 12_000, usual)).toMatchObject({ text: 'Within the usual range', notable: false }); // could be chance
  expect(versus(420_000, null, usual).notable).toBe(false);
  expect(versus(420_000, null, usual).change).toBeCloseTo(-0.037, 3);
  expect(versus(48, 0, { median: 0, low: 0, high: 0 })).toMatchObject({ text: 'above usual', change: 1 }); // no percentage of nothing
});

test('asks for the weeks around, and says when they are too few to tell what is usual', async ({ page, context }) => {
  await open(page);
  await expect(page.getByTestId('usual')).toHaveCount(0); // not compared with other times
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/aggregate') && r.postDataJSON()?.reference?.length === 8 && r.postDataJSON().bins === 24);
  await versusSelect(page).selectOption('The weeks around');
  const { reference } = (await asked).postDataJSON();
  expect(reference[3]).toEqual([{ start: '2013-01-06T00:00', end: '2013-01-07T00:00' }]); // the Sunday before
  expect(reference[4]).toEqual([{ start: '2013-01-20T00:00', end: '2013-01-21T00:00' }]);
  // The bundled trips are of one day: there is no other Sunday to compare with.
  await expect(page.getByTestId('usual')).toHaveText(/^No usual value: [0-2] of 8 times to compare with have trips$/);
  await expect(page.getByTestId('references')).toHaveText(/^Only [0-2] of the 8 times to compare with have trips: too few to say what is usual$/);
  await expect(plots(page).locator('.usual')).toHaveCount(0);

  // The link keeps it; a recurrent selection is not compared.
  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(400);
  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(page.url());
  await expect(versusSelect(copy)).toHaveValue('around');
  await expect(copy.getByTestId('usual')).toHaveText(/^No usual value/);
  await copy.getByRole('tab', { name: 'Recurrent' }).click();
  await copy.getByRole('button', { name: 'Query' }).click();
  await expect(copy.getByTestId('usual')).toHaveCount(0);
  await expect(copy.getByTestId('references')).toHaveCount(0);

  await versusSelect(page).selectOption('Nothing');
  await expect(page.getByTestId('usual')).toHaveCount(0);
  await expect(page.getByTestId('references')).toHaveCount(0);
});

/** Answers as if the times compared with had so many times the trips, twice unless told, give or take a tenth. */
let times = 2;
async function twice(route: Route, values: (body: Record<string, unknown>) => (number | null)[][]) {
  if (!route.request().postDataJSON()?.reference) return route.fallback();
  const response = await route.fetch();
  const body = await response.json();
  const usual = (list: (number | null)[]) => ({
    median: list.map((n) => (n == null ? null : n * times)), low: list.map((n) => (n == null ? null : n * times * 0.9)),
    high: list.map((n) => (n == null ? null : n * times * 1.1)),
  });
  const lists = values(body);
  if (body.groups) body.groups.forEach((group: Record<string, unknown>, each: number) => { group.usual = usual(lists[each]); });
  else body.usual = usual(lists[0]);
  body.references = { asked: 8, used: 8, needed: 4 };
  return route.fulfill({ response, json: body });
}

test('draws what is usual behind the series and says how far the selection is from it', async ({ page }) => {
  await page.route('**/api/aggregate', (route) => twice(route, (body) => (body.groups as { values: number[] }[]).map((group) => group.values)));
  await page.route('**/api/neighborhoods', (route) => twice(route, (body) => [body.estimates as number[]]));
  await open(page);
  await versusSelect(page).selectOption('The weeks before');
  await expect(page.getByTestId('usual')).toHaveText('50% below usual · usually ≈ 19,600 (17,600 to 21,500)');
  await expect(page.getByTestId('references')).toHaveText('Band: the usual range, from 8 comparable times');
  await settled(page);
  const band = plots(page).locator('.usual');
  await expect(band).toHaveCount(1);
  await expect(band.locator('path')).toHaveCount(2); // the range and its median
  const chart = (await plots(page).getByRole('img').boundingBox())!;
  await page.mouse.move(chart.x + 74 + (chart.width - 108) * (8.5 / 24), chart.y + 80);
  await expect(page.getByRole('tooltip')).toContainText('293'); // pickups from 8 to 9
  await expect(page.getByRole('tooltip')).toContainText('50% below usual · usually ≈ 586 (527 to 645)');
  // Twice the trips need twice the height.
  const top = async () => Number((await plots(page).locator('svg text[text-anchor="end"]').allTextContents()).map((t) => t.replaceAll(',', '')).filter(Number).at(-1));
  const withUsual = await top();
  await versusSelect(page).selectOption('Nothing');
  await expect(band).toHaveCount(0);
  await settled(page);
  expect(withUsual).toBeGreaterThan(1.5 * (await top()));

  // The neighborhoods, by how far they are from what they usually have.
  await page.mouse.move(0, 0);
  await page.getByRole('checkbox', { name: 'Trips', exact: true }).uncheck();
  await page.getByLabel('Neighborhoods').check();
  // The legend on the map says what the colours stand for, and follows the data.
  const legend = page.getByRole('complementary', { name: 'Legend' });
  await page.getByRole('button', { name: 'Hide', exact: true }).click(); // the map to itself
  await expect(legend).toContainText('Pickups in each neighborhood');
  const tinted = async () => {
    const image = (await page.getByTestId('map').screenshot({ mask: [legend], maskColor: '#808080' })).toString('base64');
    return page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      canvas.drawImage(bitmap, 0, 0);
      const { data: rgba } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
      let count = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const [red, green, blue] = [rgba[i], rgba[i + 1], rgba[i + 2]];
        if ((red - blue > 50 && red > green) || green - red > 40) ++count; // brown or teal, and not the purple of the trips
      }
      return count;
    }, image);
  };
  await expect(page.getByTestId('most')).toHaveText(/^[\d,]{3,}$/);
  expect(await tinted()).toBeLessThan(200);
  await versusSelect(page).selectOption('The weeks around');
  await expect(legend).toContainText('Pickups against usual');
  await expect(legend).toContainText('−100%usual+100%');
  await expect.poll(tinted).toBeGreaterThan(10000);
  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
  await expect(page.getByRole('tooltip')).toContainText(/50% below usual · usually ≈ [\d,]+ \([\d,]+ to [\d,]+\)/);

  times = 0.5;
  await page.mouse.move(0, 0);
  await versusSelect(page).selectOption('The weeks before');
  await expect(page.getByTestId('usual')).toContainText('100% above usual');
  await expect.poll(tinted).toBeGreaterThan(10000);

  // Where there is usually a handful of trips, a few more are a large share of them: no colour, and no claim.
  times = 0.001;
  await versusSelect(page).selectOption('The weeks around');
  await expect(page.getByTestId('usual')).toContainText('usually ≈ 9.8');
  await expect.poll(tinted).toBeLessThan(200);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
  await expect(page.getByRole('tooltip')).toContainText(/^[A-Z][A-Za-z .'-]+[\d,]+pickupsUsually ≈ [\d.]+ \([\d.]+ to [\d.]+\): too few trips to compare/);
  times = 2;
});
