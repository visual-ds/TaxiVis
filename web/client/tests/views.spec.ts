import { expect, test, type Locator, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

const panes = (page: Page) => page.locator('.pane');
/** The count of trips on the legend of the map the side bar controls: each map has its own. */
const status = (page: Page) => page.locator('.pane[data-active="true"]').getByTestId('status');
const settled = (pane: Locator) => expect(pane.locator('.stage')).toHaveAttribute('aria-busy', 'false');
const changes = async (pane: Locator, action: () => Promise<void>) => {
  const before = await pane.getByTestId('map').screenshot();
  await action();
  await pane.page().waitForTimeout(500);
  return !(await pane.getByTestId('map').screenshot()).equals(before);
};

test('compares two maps, which step in time together when asked', async ({ page }) => {
  await expect(panes(page).locator('header')).toHaveCount(0); // alone, a map needs no title
  await page.getByRole('button', { name: 'Add map' }).click();
  await expect(panes(page)).toHaveCount(2);
  await expect(page.getByText('Controls of map 2')).toBeVisible();
  await expect(panes(page).nth(1)).toHaveAttribute('data-active', 'true');

  // The second map looks at an hour of the same day.
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(status(page)).toHaveText('263 trips');
  await expect(panes(page).nth(0).locator('header')).toContainText('Sun, Jan 13, 2013, 12:00 AM – Mon, Jan 14');
  await expect(panes(page).nth(1).locator('header')).toContainText('8:00 AM – Sun, Jan 13, 2013, 9:00 AM');
  await expect(panes(page).nth(1).locator('.series path')).toHaveCount(1);

  // A step moves the active map only, unless the time is linked.
  await page.getByLabel('Step size').selectOption('1 hour');
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(panes(page).nth(1).locator('header')).toContainText('9:00 AM – Sun, Jan 13, 2013, 10:00 AM');
  await expect(panes(page).nth(0).locator('header')).toContainText('Sun, Jan 13, 2013, 12:00 AM – Mon, Jan 14');
  await page.getByRole('button', { name: 'Link time' }).click();
  await page.getByRole('button', { name: 'Step back' }).click();
  await expect(panes(page).nth(1).locator('header')).toContainText('8:00 AM – Sun, Jan 13, 2013, 9:00 AM');
  await expect(panes(page).nth(0).locator('header')).toContainText('Sat, Jan 12, 2013, 11:00 PM – Sun, Jan 13, 2013, 11:00 PM');
  await page.getByRole('button', { name: 'Step forward' }).click();
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(panes(page).nth(1).locator('header')).toContainText('10:00 AM – Sun, Jan 13, 2013, 11:00 AM');
  // The first one becomes the active map with a click.
  await panes(page).nth(0).locator('header').click();
  await expect(page.getByText('Controls of map 1')).toBeVisible();
  await expect(page.getByLabel('Start')).toHaveValue('2013-01-13T01:00');
  await expect(status(page)).not.toHaveText('263 trips');
  await expect(page.getByRole('button', { name: 'Link time' })).toHaveAttribute('aria-pressed', 'true');
});

test('linked maps move together, until they are not linked', async ({ page }) => {
  await page.getByRole('button', { name: 'Add map' }).click();
  const [first, second] = [panes(page).nth(0), panes(page).nth(1)];
  await settled(second);
  await page.waitForTimeout(800); // both maps drawn
  const zoom = async () => {
    const box = (await first.getByTestId('map').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -300);
  };
  expect(await changes(second, zoom)).toBe(true);
  const link = page.getByRole('button', { name: 'Link position' });
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  await link.click();
  await expect(link).toHaveAttribute('aria-pressed', 'false');
  expect(await changes(second, zoom)).toBe(false);
  expect(await changes(second, async () => {})).toBe(false); // and it stays still
  // Linking again brings the others to the active map.
  await second.locator('header').click();
  expect(await changes(first, () => link.click())).toBe(true);
});

test('each map has its own regions, and a link keeps all the maps', async ({ page, context }) => {
  await page.getByRole('button', { name: 'Add map' }).click();
  await page.getByRole('button', { name: 'Add map' }).click();
  await expect(page.getByRole('button', { name: 'Add map' })).toBeDisabled(); // three at most
  await page.getByRole('button', { name: 'Close map 3' }).click();
  await expect(panes(page)).toHaveCount(2);

  const second = panes(page).nth(1);
  await second.locator('header').click();
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const box = (await second.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2 - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  await expect(second.locator('.region')).toHaveCount(1);
  await expect(panes(page).nth(0).locator('.region')).toHaveCount(0);
  await expect(second.locator('.series')).toHaveCount(1);
  await expect(status(page)).not.toHaveText('9,795 trips');
  const trips = await status(page).innerText();
  // The Delete key is for the active map only.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(second.locator('.region')).toHaveAttribute('data-selected', 'true');
  await panes(page).nth(0).locator('header').click();
  await page.keyboard.press('Delete');
  await expect(second.locator('.region')).toHaveCount(1);
  await second.locator('header').click();

  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(page.url());
  await expect(panes(copy)).toHaveCount(2);
  await expect(copy.getByText('Controls of map 2')).toBeVisible();
  await expect(status(copy)).toHaveText(trips);
  await expect(panes(copy).nth(1).locator('.region')).toHaveCount(1);
  await copy.getByRole('button', { name: 'Close map 2' }).click();
  await expect(panes(copy)).toHaveCount(1);
  await expect(status(copy)).toHaveText('9,795 trips');
});

test('linked plots show the same attribute on one vertical scale', async ({ page }) => {
  await page.getByRole('button', { name: 'Add map' }).click();
  await page.getByLabel('Start').fill('2013-01-13T08:00');
  await page.getByLabel('End', { exact: true }).fill('2013-01-13T09:00');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(status(page)).toHaveText('263 trips');
  const [first, second] = [panes(page).nth(0), panes(page).nth(1)];
  const ticks = (pane: Locator) => pane.locator('.chart svg text[text-anchor="end"]').allTextContents();
  const chart = (pane: Locator) => pane.locator('.chart svg');
  await expect(second.locator('.plots')).toHaveAttribute('aria-busy', 'false');
  expect(await ticks(first)).not.toEqual(await ticks(second)); // a day and an hour: different scales

  await page.getByRole('button', { name: 'Link plots' }).click();
  await expect.poll(async () => (await ticks(first)).join()).toBe((await ticks(second)).join());
  // What one shows, the other shows too.
  await second.getByLabel('Attribute').selectOption('Fare per Mile');
  await expect(chart(first)).toHaveAttribute('aria-label', 'US$ / mile');
  await expect(first.getByLabel('Attribute')).toHaveValue('fare_per_mile');
  await first.getByRole('tab', { name: 'Histogram' }).click();
  await expect(chart(second)).toHaveAttribute('aria-label', 'Trips by Fare (US$)');
  await expect.poll(async () => (await ticks(first)).join()).toBe((await ticks(second)).join());

  await page.getByRole('button', { name: 'Link plots' }).click();
  await second.getByRole('tab', { name: 'Time Series' }).click();
  await expect(chart(second)).toHaveAttribute('aria-label', 'US$ / mile');
  await expect(chart(first)).toHaveAttribute('aria-label', 'Trips by Fare (US$)'); // on its own again
});
