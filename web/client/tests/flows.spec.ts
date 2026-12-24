import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

const plots = (page: Page) => page.getByRole('region', { name: 'Findings' });
const matrix = (page: Page) => page.getByRole('table', { name: 'Trips from each neighborhood to each other' });
/** What a cell says of itself: "Midtown → Chelsea: 123 trips, 1.3% of the selection". */
const trips = async (page: Page, row: number, column: number) => {
  const title = (await matrix(page).locator('tbody tr').nth(row).locator('td').nth(column).getAttribute('title'))!;
  return { title, trips: Number(title.match(/: ([\d,]+) trips/)![1].replaceAll(',', '')) };
};

test('shows the trips from each neighborhood to each other, and queries a flow', async ({ page, context }) => {
  await page.getByRole('tab', { name: 'Flows' }).click();
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
  // The ten neighborhoods with most trips, and everywhere else: every trip is in one cell.
  await expect(matrix(page).locator('tbody tr')).toHaveCount(11);
  await expect(matrix(page).locator('tbody td')).toHaveCount(121);
  await expect(matrix(page).locator('tbody tr').last().locator('th')).toHaveText('Elsewhere');
  const titles = await matrix(page).locator('tbody td').evaluateAll((cells) => cells.map((cell) => cell.getAttribute('title')!));
  expect(titles.reduce((sum, title) => sum + Number(title.match(/: ([\d,]+) trips/)![1].replaceAll(',', '')), 0)).toBe(9795);
  const names = await matrix(page).locator('tbody th').allInnerTexts();
  expect(await matrix(page).locator('thead th span').allInnerTexts()).toEqual(names); // the same order in rows and columns

  // The largest flows, beside it: the first is the largest cell.
  const largest = page.locator('.largest li');
  await expect(largest).toHaveCount(8);
  const numbers = (await largest.locator('.number').allInnerTexts()).map((text) => Number(text.replaceAll(',', '')));
  expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
  expect(numbers[0]).toBe(Math.max(...titles.slice(0, 110).filter((_, i) => i % 11 < 10).map((title) => Number(title.match(/: ([\d,]+) trips/)![1].replaceAll(',', '')))));

  // Pointing at a cell brings out where the flow starts and where it ends.
  const cell = matrix(page).locator('tbody tr').nth(0).locator('td').nth(1);
  const flow = await trips(page, 0, 1);
  expect(flow.title).toContain(`${names[0]} → ${names[1]}: `);
  await cell.hover();
  await expect(page.locator('.spot[data-tone="pickup"] path')).toHaveCount(1);
  await expect(page.locator('.spot[data-tone="dropoff"] path')).toHaveCount(1);
  // A cell becomes two regions and their link: the map and the legend are of those trips, and the matrix stays whole.
  await cell.click();
  await expect(page.locator('.region')).toHaveCount(2);
  await expect(page.locator('.link')).toHaveCount(1);
  await expect(page.getByTestId('status')).toHaveText(`${flow.trips.toLocaleString('en-US')} trips`);
  await expect(matrix(page).locator('tbody td')).toHaveCount(121);
  expect((await trips(page, 0, 1)).trips).toBe(flow.trips);
  await expect(page.getByRole('region', { name: 'Regions' })).toContainText('Region 1 → 2');
  // Another cell takes its place; one of the diagonal is of the trips that stay in a neighborhood.
  const within = await trips(page, 1, 1);
  await matrix(page).locator('tbody tr').nth(1).locator('td').nth(1).click();
  await expect(page.getByTestId('status')).toHaveText(`${within.trips.toLocaleString('en-US')} trips`);
  await expect(page.locator('.region')).toHaveCount(2);
  await largest.first().getByRole('button').click();
  await expect(page.getByTestId('status')).toHaveText(`${numbers[0].toLocaleString('en-US')} trips`);
  // Everywhere else is not a place to query.
  await matrix(page).locator('tbody tr').nth(10).locator('td').nth(0).click();
  await expect(page.getByTestId('status')).toHaveText(`${numbers[0].toLocaleString('en-US')} trips`);

  // A link keeps the tab.
  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(400);
  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(page.url());
  await expect(copy.getByRole('tab', { name: 'Flows' })).toHaveAttribute('aria-selected', 'true');
  await expect(matrix(copy).locator('tbody td').first()).toBeVisible();
});

test('the flows are of the selection: a region drawn narrows them, and then they only show', async ({ page }) => {
  await page.getByRole('tab', { name: 'Flows' }).click();
  await expect(matrix(page).locator('tbody td')).toHaveCount(121);
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 - 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 140, box.y + box.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('status')).not.toHaveText('9,795 trips');
  const selected = Number((await page.getByTestId('status').innerText()).replace(/\D/g, ''));
  await expect(plots(page)).toHaveAttribute('aria-busy', 'false');
  await expect.poll(async () => {
    const titles = await matrix(page).locator('tbody td').evaluateAll((cells) => cells.map((cell) => cell.getAttribute('title')!));
    return titles.reduce((sum, title) => sum + Number(title.match(/: ([\d,]+) trips/)![1].replaceAll(',', '')), 0);
  }).toBe(selected);
  // Regions add up, so a flow beside the one drawn would bring other trips: the cells do not open.
  await expect(plots(page).locator('.note')).toHaveText('Of the trips of the regions drawn: clear them to query a flow');
  await matrix(page).locator('tbody tr').nth(0).locator('td').nth(0).click();
  await expect(page.locator('.region')).toHaveCount(1);
  await expect(page.locator('.largest button').first()).toBeDisabled();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(plots(page).locator('.note')).toHaveText('A cell queries the trips from the one to the other');
  await matrix(page).locator('tbody tr').nth(0).locator('td').nth(0).click();
  await expect(page.locator('.region')).toHaveCount(2);
});
