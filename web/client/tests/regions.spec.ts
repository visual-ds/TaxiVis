import { expect, test } from '@playwright/test';
import {
  addLink, addRegion, canGroup, canUngroup, constraints, contains, describeGroup, EMPTY, group, groupedConstraints, remove, setType, ungroup, type LatLon,
} from '../src/regions';

const square = (lat: number): LatLon[] => [[lat, 0], [lat, 1], [lat + 1, 1], [lat + 1, 0]];
const three = [0, 10, 20].reduce((graph, lat) => addRegion(graph, 'pickup', square(lat)), EMPTY); // ids 1, 2, 3

test('gives each region its own group and constraint', () => {
  expect(three.regions.map((r) => r.group)).toEqual([1, 2, 3]);
  expect(constraints(three)).toEqual([0, 10, 20].map((lat) => ({ pickup: square(lat) })));
  const either = setType(three, new Set([2]), 'either');
  expect(constraints(either)).toContainEqual({ dropoff: square(10) });
  expect(constraints(either)).toHaveLength(4);
  expect(addRegion(remove(three, new Set([2])), 'pickup', square(5)).regions[2].group).toBe(2); // reused
  const many = Array.from({ length: 11 }).reduce<typeof EMPTY>((graph) => addRegion(graph, 'pickup', square(0)), EMPTY);
  expect(many.regions[10].group).toBe(0);
});

test('links like the desktop application', () => {
  const first = addLink(three, 1, 2);
  expect(first.links[0].group).toBe(1); // the origin's group
  expect(constraints(first)).toEqual([{ pickup: square(0), dropoff: square(10) }, { pickup: square(20) }]);
  expect(addLink(first, 1, 3).links[1].group).toBe(4); // another destination, told apart
  expect(addLink(first, 3, 2).links[1].group).toBe(2); // a destination already linked
  expect(addLink(first, 1, 2)).toBe(first);
  expect(addLink(first, 1, 1)).toBe(first);
  expect(remove(first, new Set([2])).links).toEqual([]);
  expect(remove(first, new Set([first.links[0].id])).regions).toHaveLength(3);
});

test('groups and ungroups', () => {
  const ids = new Set([1, 3]);
  expect([canGroup(three, ids), canUngroup(three, ids), canGroup(three, new Set([1]))]).toEqual([true, false, false]);
  const together = group(three, ids);
  expect(together.regions.map((r) => r.group)).toEqual([1, 2, 1]);
  expect([canGroup(together, ids), canUngroup(together, ids)]).toEqual([false, true]);
  expect(ungroup(together, ids).regions.map((r) => r.group)).toEqual([1, 2, 3]);
  expect(constraints(together)).toEqual(constraints(three));
  expect(groupedConstraints(together).map((c) => c.group)).toEqual([1, 2, 1]);
  expect([describeGroup(together, 1), describeGroup(together, 2), describeGroup(EMPTY, -1)]).toEqual(['2 regions', '1 region', 'All trips']);
});

test('finds points in concave regions', () => {
  const arrow: LatLon[] = [[0, 0], [4, 2], [0, 4], [1, 2]];
  expect(contains(arrow, [2, 2])).toBe(true);
  expect(contains(arrow, [0.5, 2])).toBe(false);
  expect(contains(arrow, [5, 2])).toBe(false);
});

test('places the taxis of the animation along their routes', async () => {
  const { taxisAt } = await import('../src/taxis');
  // Two routes: east for 100 s through a corner at 40 s, and north from 200 s to 300 s.
  const routes = {
    selected: 2, count: 2, straight: 0, startIndices: new Uint32Array([0, 3, 5]), start: 0, end: 300,
    positions: new Float32Array([0, 0, 4, 0, 4, 6, 10, 10, 10, 20]),
    times: new Float32Array([0, 40, 100, 200, 300]),
    colors: new Uint8Array([0, 0, 0, 255, 100, 0, 0, 255, 250, 0, 0, 255, 0, 0, 0, 255, 0, 200, 0, 255]),
  };
  const at = (time: number) => {
    const taxis = taxisAt(routes, time);
    return { length: taxis.length, positions: [...taxis.positions], colors: [...taxis.colors] };
  };
  expect(at(20)).toEqual({ length: 1, positions: [2, 0], colors: [50, 0, 0, 255] });
  expect(at(40).positions).toEqual([4, 0]);
  expect(at(70)).toEqual({ length: 1, positions: [4, 3], colors: [175, 0, 0, 255] });
  expect(at(100).positions).toEqual([4, 6]);
  expect(at(150).length).toBe(0); // between trips, nobody is on the way
  expect(at(250)).toEqual({ length: 1, positions: [10, 15], colors: [0, 100, 0, 255] });
  expect(at(301).length).toBe(0);
});
