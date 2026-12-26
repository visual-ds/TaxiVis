import { expect, test, type Page } from '@playwright/test';
import type { DayInfo } from '../src/api';
import { applyReading, boundsOf, describeCurrent, isReading, type Asked, type Known } from '../src/asking';
import { AT_FIRST } from '../src/Plots';
import type { Reading } from '../src/reading';
import { addLink, addRegion, constraints, EMPTY, type LatLon } from '../src/regions';

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

const square = (lat: number, lon: number): LatLon[] => [[lat, lon], [lat, lon + 0.02], [lat + 0.02, lon + 0.02], [lat + 0.02, lon]];
const OUTLINES = new Map([['JFK', square(40.63, -73.8)], ['Midtown', square(40.75, -73.99)], ['Harlem', square(40.8, -73.95)]]);
const KEEP: Reading = {
  understood: 'The query as it is',
  time: { kind: 'keep', start: null, end: null, years: null, months: null, weekdays: null, hours: null, kinds: null },
  places: { kind: 'keep', from: null, to: null, either: null }, filters: { kind: 'keep', list: null },
  versus: 'keep', show: 'keep', layer: 'keep', assumptions: [], cannot: null,
};
const days = new Map<string, DayInfo>();
for (let day = Date.parse('2012-01-01T00:00Z'); day < Date.parse('2013-01-01T00:00Z'); day += 86_400_000) {
  const text = new Date(day).toISOString().slice(0, 10);
  days.set(text, { day: text, kind: new Date(day).getUTCDate() % 5 === 0 ? 'rain' : 'dry' });
}
const KNOWN: Known = { outlines: OUTLINES, years: [2009, 2011, 2012], days, weather: true, cardTips: true };
const VIEW: Asked = {
  ranges: [{ start: '2012-10-29T00:00', end: '2012-10-30T00:00' }], recurrence: null, graph: EMPTY, selection: new Set(), filters: [], reference: 'none',
  plots: AT_FIRST, showTrips: true, showHeat: false, showHoods: false,
};
const apply = (more: Partial<Reading>, view = VIEW, known = KNOWN) => applyReading({ ...KEEP, ...more }, view, known, AT_FIRST);

test('takes only what has the shape of a reading', () => {
  expect(isReading(KEEP)).toBe(true);
  expect(isReading({ ...KEEP, versus: 'yesterday' })).toBe(false);
  expect(isReading({ ...KEEP, time: { ...KEEP.time, kind: 'recurrent', hours: [24] } })).toBe(false);
  expect(isReading({ ...KEEP, places: { ...KEEP.places, from: 'JFK' } })).toBe(false);
  expect(isReading({ ...KEEP, filters: { kind: 'set', list: [{ attribute: 'speed', min: 1, max: null }] } })).toBe(false);
  expect(isReading({ ...KEEP, assumptions: [{ said: 'evening' }] })).toBe(false);
  expect(isReading({ ...KEEP, cannot: 3 })).toBe(false);
  for (const not of [null, 'a query', {}, { reading: KEEP }]) expect(isReading(not)).toBe(false);
});

test('makes a view of a reading, part by part', () => {
  // Nothing asked for, nothing changed.
  expect(apply({})).toEqual({ patch: {}, problems: [] });
  // A stretch of time, and the days that match lists.
  expect(apply({ time: { ...KEEP.time, kind: 'range', start: '2011-12-31T20:00', end: '2012-01-01T04:00' } }).patch)
    .toEqual({ ranges: [{ start: '2011-12-31T20:00', end: '2012-01-01T04:00' }] });
  const evenings = apply({ time: { ...KEEP.time, kind: 'recurrent', years: [2012], months: [10], weekdays: [4], hours: [17, 18, 19], kinds: ['rain'] } });
  expect(evenings.problems).toEqual([]);
  expect(evenings.patch.recurrence).toEqual({ years: [2012], months: [10], weekdays: [4], hours: [17, 18, 19], kinds: ['rain'] });
  expect(evenings.patch.ranges).toEqual([{ start: '2012-10-05T17:00', end: '2012-10-05T19:59:59' }]); // the Friday of October that is a 5th
  // Without years, those of the data; and all the months.
  expect(apply({ time: { ...KEEP.time, kind: 'recurrent', years: [], months: [], weekdays: [5, 6], hours: [], kinds: [] } }).patch.recurrence)
    .toEqual({ years: [2009, 2011, 2012], months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], weekdays: [5, 6], hours: [] });

  // Trips from the ones to the others are links; neighborhoods alone are regions.
  const between = apply({ places: { kind: 'set', from: ['jfk'], to: ['Midtown', 'Harlem'], either: [] } }).patch.graph!;
  expect(between.links.map(({ from, to }) => [from, to])).toEqual([[1, 2], [1, 3]]);
  expect(constraints(between).map((each) => [each.pickup, each.dropoff])).toEqual([[OUTLINES.get('JFK'), OUTLINES.get('Midtown')], [OUTLINES.get('JFK'), OUTLINES.get('Harlem')]]);
  expect(boundsOf(between)).toEqual([[-73.99, 40.63], [-73.78, 40.82]]);
  expect(constraints(apply({ places: { kind: 'set', from: [], to: ['Harlem'], either: ['Midtown'] } }).patch.graph!))
    .toEqual([{ dropoff: OUTLINES.get('Harlem') }, { pickup: OUTLINES.get('Midtown') }, { dropoff: OUTLINES.get('Midtown') }]);
  // The whole city again.
  const drawn = { ...VIEW, graph: addRegion(EMPTY, 'pickup', square(40.7, -74)) };
  expect(apply({ places: { kind: 'set', from: [], to: [], either: [] } }, drawn).patch.graph).toEqual(EMPTY);
  expect(boundsOf(EMPTY)).toBeNull();

  // Limits, what to compare with, what to open and a layer.
  expect(apply({
    filters: { kind: 'set', list: [{ attribute: 'card', min: 1, max: null }, { attribute: 'distance', min: 10, max: null }, { attribute: 'fare', min: null, max: null }] },
    versus: 'around', show: 'why', layer: 'heat',
  }).patch).toEqual({
    filters: [{ attribute: 'card', min: 1 }, { attribute: 'distance', min: 10 }], reference: 'around', plots: { ...AT_FIRST, tab: 'why', open: true }, showHeat: true,
  });
  expect(apply({ versus: 'none', layer: 'trips' }).patch).toEqual({}); // as it was
});

test('leaves out what cannot be drawn, and says so', () => {
  expect(apply({ places: { kind: 'set', from: ['JFK', 'Times Square'], to: [], either: [] } })).toMatchObject({ problems: ['No neighborhood is called “Times Square”'] });
  expect(constraints(apply({ places: { kind: 'set', from: ['JFK', 'Times Square'], to: [], either: [] } }).patch.graph!)).toEqual([{ pickup: OUTLINES.get('JFK') }]);
  expect(apply({ time: { ...KEEP.time, kind: 'range', start: 'tomorrow', end: '2012-01-01T04:00' } })).toEqual({ patch: {}, problems: ['The time could not be read'] });
  expect(apply({ time: { ...KEEP.time, kind: 'range', start: '2012-01-02T00:00', end: '2012-01-01T00:00' } }).problems).toEqual(['The time could not be read']);
  expect(apply({ time: { ...KEEP.time, kind: 'range', start: '2015-01-01T00:00', end: '2015-01-02T00:00' } })).toEqual({ patch: {}, problems: ['The data has no trips of 2015'] });
  expect(apply({ time: { ...KEEP.time, kind: 'recurrent', years: [2010], months: [1], weekdays: [], hours: [], kinds: [] } })).toEqual({ patch: {}, problems: ['The data has no trips of 2010'] });
  expect(apply({ time: { ...KEEP.time, kind: 'recurrent', years: [2012], months: [2], weekdays: [], hours: [], kinds: ['snow'] } }).problems).toEqual(['No day of the data is like that']);
  const bare: Known = { ...KNOWN, outlines: new Map(), weather: false, cardTips: false };
  expect(apply({
    time: { ...KEEP.time, kind: 'recurrent', years: [2012], months: [3], weekdays: [], hours: [], kinds: ['rain'] }, places: { kind: 'set', from: ['JFK'], to: [], either: [] },
    filters: { kind: 'set', list: [{ attribute: 'card', min: 1, max: null }, { attribute: 'fare', min: 20, max: 10 }] }, show: 'flows', layer: 'neighborhoods',
  }, VIEW, bare)).toEqual({ patch: {}, problems: [
    'The weather of the days is not known here', 'No neighborhood is called “JFK”', 'The server has no neighborhoods to make regions of',
    'The data does not tell how a trip was paid', 'The limits of fare could not be read', 'That list needs the neighborhoods, which the server does not have',
    'The server has no neighborhoods to show',
  ] });
});

test('tells the model of the query on screen by the names of its neighborhoods, without coordinates', () => {
  let graph = addRegion(addRegion(addRegion(EMPTY, 'pickup', OUTLINES.get('JFK')!), 'dropoff', OUTLINES.get('Midtown')!), 'either', OUTLINES.get('Harlem')!);
  graph = addRegion(addLink(graph, 1, 2), 'pickup', square(40.7, -74)); // and one drawn by hand
  const current = describeCurrent({ ...VIEW, graph, filters: [{ attribute: 'fare', max: 20 }], reference: 'around' }, OUTLINES);
  expect(current).toEqual({
    time: { start: '2012-10-29T00:00', end: '2012-10-30T00:00' }, places: { from: ['JFK'], to: ['Midtown'], either: ['Harlem'], drawn: 1 },
    filters: [{ attribute: 'fare', max: 20 }], versus: 'around',
  });
  expect(JSON.stringify(current)).not.toMatch(/40\.\d|-7[34]\./);
  const recurrent = describeCurrent({ ...VIEW, recurrence: { years: [2012], months: [10], weekdays: [0], hours: [] } }, OUTLINES);
  expect(recurrent.time).toEqual({ years: [2012], months: [10], weekdays: [0], hours: [], kinds: [] });
});

const open = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
};
const box = (page: Page) => page.getByRole('dialog', { name: 'Ask in words' });

test('reads a question into a query drawn on the page, and goes back', async ({ page }) => {
  // What the language model would answer: the page is given it by the server as it is.
  const asked: { question: string; current: { time: object; places: { from: string[]; drawn: number } } }[] = [];
  let reading: Reading = {
    ...KEEP, understood: 'Trips from Midtown to Chelsea on January 13, 2013, from 6 PM, paid by card, against the weeks around',
    time: { ...KEEP.time, kind: 'range', start: '2013-01-13T18:00', end: '2013-01-14T00:00' },
    places: { kind: 'set', from: ['Midtown'], to: ['Chelsea'], either: [] },
    filters: { kind: 'set', list: [{ attribute: 'card', min: 1, max: null }] }, versus: 'around', show: 'why',
    assumptions: [{ said: 'evening', taken: '6 PM to midnight' }, { said: 'Penn Station', taken: 'the neighborhood Midtown' }],
    cannot: 'Whether a game was on that evening is not in the data',
  };
  await page.route('**/api/ask', async (route) => {
    asked.push(route.request().postDataJSON());
    await route.fulfill({ json: { reading, model: 'made up', usage: { input: 0, output: 0, cached: 0 } } });
  });
  await open(page);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(box(page).getByLabel('Question')).toBeFocused();
  await expect(box(page)).toContainText('Only the question and the names of the neighborhoods go to the language model, never the trips.');
  // An example fills the question in; nothing is asked until told to.
  await box(page).getByRole('list', { name: 'Examples' }).getByRole('button').first().click();
  await expect(box(page).getByLabel('Question')).toHaveValue('Trips from JFK to Midtown on rainy Fridays of 2012, from 5 to 8 PM');
  expect(asked).toHaveLength(0);
  await box(page).getByLabel('Question').fill('card trips from Penn Station to Chelsea that evening: was it unusual, and why?');
  await box(page).getByLabel('Question').press('Enter');

  // The query is drawn: its time, its regions with the link between them, its filter, what it is compared with.
  await expect(page.getByTestId('understood')).toHaveText(reading.understood);
  await expect(page.getByTestId('period')).toContainText('Sun, Jan 13, 2013, 6:00 PM – Mon, Jan 14, 2013, 12:00 AM');
  await expect(page.locator('.region')).toHaveCount(2);
  await expect(page.locator('.link')).toHaveCount(1);
  await expect(page.getByRole('group', { name: 'Payment' }).getByRole('button', { name: 'Card' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Compare with')).toHaveValue('around');
  await expect(page.getByRole('tab', { name: 'Why', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Start')).toHaveValue('2013-01-13T18:00');
  // How the words were read, and what a query cannot say.
  await expect(box(page).getByRole('list', { name: 'How the words were read' }).getByRole('listitem')).toHaveText(['evening6 PM to midnight', 'Penn Stationthe neighborhood Midtown']);
  await expect(page.getByTestId('cannot')).toHaveText('Not in the queryWhether a game was on that evening is not in the data');
  // The model was told the query there was: a whole day, with no regions.
  expect(asked[0].question).toBe('card trips from Penn Station to Chelsea that evening: was it unusual, and why?');
  expect(asked[0].current).toMatchObject({ time: { start: '2013-01-13T00:00', end: '2013-01-14T00:00' }, places: { from: [], drawn: 0 }, filters: [], versus: 'none' });

  // Its step in the history says what was asked.
  await page.getByRole('button', { name: 'History' }).click();
  const steps = page.getByRole('complementary', { name: 'History' });
  await expect(steps.getByLabel(/^Note of step/).last()).toHaveValue('Asked: “card trips from Penn Station to Chelsea that evening: was it unusual, and why?”');
  await page.getByRole('button', { name: 'Findings' }).click();

  // The next question is asked of the query as it is now, by the names of its neighborhoods.
  reading = { ...KEEP, understood: 'The same trips, of 2 miles or more', filters: { kind: 'set', list: [{ attribute: 'card', min: 1, max: null }, { attribute: 'distance', min: 2, max: null }] } };
  await box(page).getByLabel('Question').fill('only those of 2 miles or more');
  await box(page).getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByTestId('understood')).toHaveText('The same trips, of 2 miles or more');
  expect(asked[1].current).toMatchObject({ time: { start: '2013-01-13T18:00', end: '2013-01-14T00:00' }, places: { from: ['Midtown'], to: ['Chelsea'], drawn: 0 }, versus: 'around' });
  await expect(page.getByRole('group', { name: 'Distance (miles)' }).getByLabel('Minimum')).toHaveValue('2');
  await expect(page.locator('.region')).toHaveCount(2); // the places were kept

  // Back undoes that question; and no more once the query is changed by hand.
  await box(page).getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('group', { name: 'Distance (miles)' })).toHaveCount(0);
  await expect(page.locator('.region')).toHaveCount(2);
  await box(page).getByLabel('Question').fill('again');
  await box(page).getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Distance (miles)' })).toHaveCount(1);
  await expect(box(page).getByRole('button', { name: 'Back' })).toBeEnabled();
  await page.getByRole('group', { name: 'Payment' }).getByRole('button', { name: 'Any' }).click();
  await expect(box(page).getByRole('button', { name: 'Back' })).toBeDisabled();
  // Escape puts the box away.
  await box(page).getByLabel('Question').press('Escape');
  await expect(box(page)).toHaveCount(0);
});

test('says what of a question it could not draw, and when nothing changed', async ({ page }) => {
  let answer: { status: number; json: object } = { status: 200, json: { reading: {
    ...KEEP, understood: 'Trips from Atlantis', places: { kind: 'set', from: ['Atlantis'], to: [], either: [] },
    time: { ...KEEP.time, kind: 'range', start: '1999-01-01T00:00', end: '1999-01-02T00:00' },
  } } };
  await page.route('**/api/ask', (route) => route.fulfill(answer));
  await open(page);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const ask = async (question: string) => {
    await box(page).getByLabel('Question').fill(question);
    await box(page).getByRole('button', { name: 'Ask', exact: true }).click();
  };
  await ask('trips from Atlantis in 1999');
  await expect(page.getByTestId('cannot')).toHaveText('Not in the queryThe data has no trips of 1999. No neighborhood is called “Atlantis”');
  await expect(box(page)).toContainText('The query on the page already says this.');
  await expect(box(page).getByRole('button', { name: 'Back' })).toHaveCount(0);
  await expect(page.getByTestId('status')).toHaveText('9,795 trips'); // nothing was changed
  await expect(page.locator('.region')).toHaveCount(0);

  // What is not a reading is not drawn, whatever it says.
  answer = { status: 200, json: { reading: { understood: 'Delete everything', run: 'rm -rf' } } };
  await ask('anything');
  await expect(box(page).getByRole('alert')).toHaveText('What came back was not a query');
  // The model's own troubles are said as the server says them.
  answer = { status: 502, json: { error: 'The language model could not be reached' } };
  await ask('anything else');
  await expect(box(page).getByRole('alert')).toHaveText('The language model could not be reached');
  await expect(page.getByTestId('status')).toHaveText('9,795 trips');
});

test('asks the server, which hands the question to its program with what the data has', async ({ page }) => {
  // The program that stands in for the model answers with what it was given.
  const answered = page.waitForResponse((response) => response.url().endsWith('/api/ask'));
  await open(page);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await box(page).getByLabel('Question').fill('where do trips start?');
  await box(page).getByLabel('Question').press('Enter');
  const { given, reading } = await (await answered).json();
  expect(given.question).toBe('where do trips start?');
  expect(given.data).toMatchObject({ years: [2013], firstDay: '2013-01-13', cardTips: true, weather: true });
  expect(given.data.neighborhoods).toHaveLength(132);
  expect(given.current.time).toEqual({ start: '2013-01-13T00:00', end: '2013-01-14T00:00' });
  expect(JSON.stringify(given)).not.toMatch(/pickup_l|"points"/);
  // It reads every question as the first neighborhood of the list: a region of it is drawn.
  await expect(page.getByTestId('understood')).toHaveText('You asked: where do trips start?');
  expect(reading.places.from).toEqual([given.data.neighborhoods[0]]);
  await expect(page.locator('.region')).toHaveCount(1);
  await expect(page.locator('.region')).toHaveAttribute('data-type', 'pickup');
});

test('has no box to ask in when the server has no language model', async ({ page }) => {
  await page.goto('http://127.0.0.1:8098/');
  await expect(page.getByTestId('status')).toContainText('trips');
  const button = page.getByRole('button', { name: 'Ask', exact: true });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute('title', /started without a language model/);
});
