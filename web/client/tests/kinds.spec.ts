import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

test('says what the day in view was like, and chooses days by their kind', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
  // Sunday, January 13, 2013 in Central Park.
  await expect(page.getByTestId('day')).toHaveText('Dry');
  await expect(page.getByTestId('day')).toHaveAttribute('title', 'From 6 to 10 °C in Central Park');

  await page.getByRole('tab', { name: 'Recurrent' }).click();
  const kinds = page.getByRole('group', { name: 'Kinds of day' });
  const summary = page.locator('.go .summary');
  await expect(kinds.getByRole('button')).toHaveText(['Dry', 'Rain', 'Snow', 'Holiday']);
  await expect(summary).toHaveText('4 periods · all day'); // the Sundays of January
  await kinds.getByRole('button', { name: 'Dry' }).click();
  await expect(summary).toHaveText('4 periods · all day'); // all four were dry
  await kinds.getByRole('button', { name: 'Dry' }).click();
  await kinds.getByRole('button', { name: 'Snow' }).click();
  await expect(summary).toHaveText('No such days');
  await expect(page.getByRole('button', { name: 'Query' })).toBeDisabled();
  // Every day of the week: the month had one day of snow, eight of rain and two holidays.
  await page.getByRole('group', { name: 'Days' }).getByRole('button', { name: 'Sun' }).click();
  await expect(summary).toHaveText('1 period · all day');
  await kinds.getByRole('button', { name: 'Snow' }).click();
  await kinds.getByRole('button', { name: 'Holiday' }).click();
  await expect(summary).toHaveText('2 periods · all day');
  await page.getByRole('button', { name: 'Query' }).click();
  await expect(page.getByTestId('period')).toContainText('2 periods, Tue, Jan 1, 2013, 12:00 AM – Mon, Jan 21, 2013, 11:59 PM');
  await expect(page.getByTestId('day')).toHaveCount(0); // several days are not one kind of day

  // A link keeps the kinds.
  await expect.poll(() => page.url()).toContain('#');
  await page.waitForTimeout(400);
  const copy = await context.newPage();
  await copy.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await copy.goto(page.url());
  await expect(copy.getByTestId('period')).toContainText('2 periods, Tue, Jan 1, 2013');
  await expect(copy.getByRole('group', { name: 'Kinds of day' }).getByRole('button', { name: 'Holiday' })).toHaveAttribute('aria-pressed', 'true');
  await expect(copy.locator('.go .summary')).toHaveText('2 periods · all day');

  // Rain, at the hours of the evening: each day its own period.
  await kinds.getByRole('button', { name: 'Holiday' }).click();
  await kinds.getByRole('button', { name: 'Rain' }).click();
  for (const hour of ['17', '18']) await page.getByRole('group', { name: 'Hours' }).getByRole('button', { name: hour, exact: true }).click();
  await expect(summary).toHaveText('8 periods');
});

test('without the weather only holidays can be chosen', async ({ page }) => {
  await page.goto('http://127.0.0.1:8098/'); // the server started without it
  await expect(page.getByTestId('status')).toBeVisible();
  await expect(page.getByTestId('day')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Recurrent' }).click();
  const kinds = page.getByRole('group', { name: 'Kinds of day' });
  for (const kind of ['Dry', 'Rain', 'Snow']) await expect(kinds.getByRole('button', { name: kind })).toBeDisabled();
  await page.getByRole('group', { name: 'Days' }).getByRole('button', { name: 'Sun' }).click();
  await kinds.getByRole('button', { name: 'Holiday' }).click();
  await expect(page.locator('.go .summary')).toHaveText('2 periods · all day');
});
