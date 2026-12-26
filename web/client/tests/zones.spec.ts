import { expect, test, type Page } from '@playwright/test';
import { nameFilter, nameServices, waysOpen } from '../src/apart';
import { applyReading, type Asked, type Known } from '../src/asking';
import { approx } from '../src/estimate';
import { AT_FIRST } from '../src/Plots';
import type { Reading } from '../src/reading';
import { addLink, addRegion, EMPTY, type LatLon } from '../src/regions';
import { snapToZones, zonesOf, zonesUnder, type Zone } from '../src/zones';

// Four square zones side by side, each with its point in the middle.
const square = (lat: number, lon: number, side = 0.02): LatLon[] => [[lat, lon], [lat, lon + side], [lat + side, lon + side], [lat + side, lon]];
const ZONES: Zone[] = [0, 1, 2, 3].map((i) => ({ name: `Zone ${i + 1}`, outline: square(40.7, -74 + i * 0.02), point: [40.71, -73.99 + i * 0.02] }));

test('reads the zones from the outlines the server gives', () => {
  const outlines = {
    type: 'FeatureCollection', features: [
      { type: 'Feature', id: 0, properties: { name: 'JFK Airport', point: [-73.78, 40.64], borough: 'Queens' }, geometry: { type: 'MultiPolygon', coordinates: [] } },
      { type: 'Feature', id: 1, properties: { name: 'A neighborhood' }, geometry: { type: 'MultiPolygon', coordinates: [] } }, // of data known by point
    ],
  } as GeoJSON.FeatureCollection;
  expect(zonesOf(outlines, () => square(40.63, -73.8))).toEqual([{ name: 'JFK Airport', outline: square(40.63, -73.8), point: [40.64, -73.78] }]);
  expect(zonesOf(null, () => [])).toEqual([]);
});

test('makes what is drawn the zones under it', () => {
  // A shape stands for the zones whose point it holds, however little of them it covers.
  const wide: LatLon[] = [[40.705, -73.995], [40.705, -73.965], [40.715, -73.965], [40.715, -73.995]];
  expect(zonesUnder(wide, ZONES).map((zone) => zone.name)).toEqual(['Zone 1', 'Zone 2']);
  // One that holds no point, for the zone its middle is in; and for none, out of them all.
  expect(zonesUnder(square(40.7005, -73.9795, 0.002), ZONES).map((zone) => zone.name)).toEqual(['Zone 2']);
  expect(zonesUnder(square(41, -75), ZONES)).toEqual([]);

  const drawn = addRegion(EMPTY, 'pickup', wide);
  const { graph, made } = snapToZones(EMPTY, drawn, ZONES);
  expect(made).toEqual([2, 3]);
  expect(graph.regions.map((region) => [region.id, region.type, region.group, region.points])).toEqual([
    [2, 'pickup', drawn.regions[0].group, ZONES[0].outline], [3, 'pickup', drawn.regions[0].group, ZONES[1].outline],
  ]);
  expect(graph.nextId).toBe(4);
  // What is already zones stays as it is; and a zone there with the same end of the trips is not added again.
  expect(snapToZones(graph, graph, ZONES)).toEqual({ graph, made: [] });
  const more = snapToZones(graph, addRegion(graph, 'pickup', [[40.705, -73.975], [40.705, -73.945], [40.715, -73.945], [40.715, -73.975]]), ZONES);
  expect(more.graph.regions.map((region) => region.points)).toEqual([ZONES[0].outline, ZONES[1].outline, ZONES[2].outline]);
  expect(more.made).toEqual([5]);
  // The other end of the trips is another matter.
  expect(snapToZones(graph, addRegion(graph, 'dropoff', wide), ZONES).graph.regions).toHaveLength(4);
  // Nothing under it: nothing is left of it.
  expect(snapToZones(EMPTY, addRegion(EMPTY, 'pickup', square(41, -75)), ZONES).graph.regions).toEqual([]);

  // A zone moved becomes the zones it was moved over; one with links stays where it was, as its links are of that zone.
  const over = square(40.7005, -73.9395); // most of the fourth zone, and its point
  const moved = { ...graph, regions: graph.regions.map((region) => (region.id === 2 ? { ...region, points: over } : region)) };
  expect(snapToZones(graph, moved, ZONES).graph.regions.map((region) => region.points)).toEqual([ZONES[1].outline, ZONES[3].outline]);
  const linked = addLink(graph, 2, 3);
  const pulled = { ...linked, regions: linked.regions.map((region) => (region.id === 2 ? { ...region, points: over } : region)) };
  expect(snapToZones(linked, pulled, ZONES).graph).toEqual(linked);
});

test('names services, and offers them as a way to tell trips apart only where there are several', () => {
  expect(nameServices(undefined, 1)).toBe('Yellow taxi');
  expect(nameServices(2, 2)).toBe('Uber');
  expect(nameServices(2, undefined)).toBe('Uber or Lyft');
  expect(nameServices(undefined, 2)).toBe('Yellow taxi or Uber');
  expect(nameServices(3, undefined, [1, 2, 3, 4])).toBe('Lyft or Other for-hire');
  expect(nameServices(undefined, undefined)).toBe('Yellow taxi, Uber or Lyft');
  expect(nameFilter({ attribute: 'service', min: 3 })).toBe('Lyft');
  const by = (services?: unknown[]) => waysOpen(EMPTY, [], { neighborhoods: true, cardTips: true, services }).map((each) => each.by);
  expect(by()).not.toContain('service');
  expect(by([])).not.toContain('service');
  expect(by([1, 2, 3])).toEqual(['time', 'pickup', 'dropoff', 'service', 'card', 'distance', 'fare', 'duration', 'passengers']);
  expect(waysOpen(EMPTY, [{ attribute: 'service', min: 2 }], { neighborhoods: true, cardTips: true, services: [1, 2] }).find((each) => each.by === 'service')!.closed).toBe('Already filtered');
});

test('writes trips without decimals, whatever the margin', () => {
  expect(approx(121_280, 8)).toBe('≈ 121,280 ± 8');
  expect(approx(121_280, 0.4)).toBe('≈ 121,280 ± 0');
  expect(approx(38_050, 950)).toBe('≈ 38,050 ± 950');
  expect(approx(11.63, 0.21)).toBe('≈ 11.63 ± 0.21'); // dollars a trip keep theirs
});

test('reads a question about services and the fee only where the data has them', () => {
  const keep: Reading = {
    understood: '', time: { kind: 'keep', start: null, end: null, years: null, months: null, weekdays: null, hours: null, kinds: null },
    places: { kind: 'keep', from: null, to: null, either: null }, filters: { kind: 'keep', list: null },
    versus: 'keep', show: 'keep', layer: 'keep', assumptions: [], cannot: null,
  };
  const view: Asked = {
    ranges: [{ start: '2025-01-14T00:00', end: '2025-01-15T00:00' }], recurrence: null, graph: EMPTY, selection: new Set(), filters: [], reference: 'none',
    plots: AT_FIRST, showTrips: false, showHeat: false, showHoods: true,
  };
  const known: Known = { outlines: new Map(), years: [2024, 2025], days: new Map(), weather: true, cardTips: true, zones: true, services: true };
  const forHire: Reading = { ...keep, filters: { kind: 'set', list: [{ attribute: 'service', min: 2, max: null }, { attribute: 'fee', min: 0.01, max: null }] }, layer: 'heat' };
  expect(applyReading(forHire, view, known, AT_FIRST)).toEqual({
    patch: { filters: [{ attribute: 'service', min: 2 }, { attribute: 'fee', min: 0.01 }] },
    problems: ['These trips are known by zone, not by point: there are no points or heat map to show'],
  });
  expect(applyReading(forHire, { ...view, showTrips: true }, { ...known, zones: false, services: false }, AT_FIRST)).toEqual({
    patch: { showHeat: true }, problems: ['The data is of one service', 'The data has no congestion fee'], // no filter is left, as there was none
  });
});
