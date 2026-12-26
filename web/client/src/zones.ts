import { centre, contains, isLinked, setPoints, type Graph, type LatLon } from './regions';

// Trips known by zone. The files of the TLC since 2016 say the taxi zone a trip starts and ends in, not where:
// the server keeps every trip at the point of its zone. So a region can only mean whole zones, and the page
// makes it say so: whatever is drawn becomes the zones under it.

/** A zone: its outline, and the point its trips are kept at. */
export interface Zone {
  name: string;
  outline: LatLon[];
  point: LatLon;
}

/** The zones of the outlines the server gave, when it says where their trips are. */
export function zonesOf(outlines: GeoJSON.FeatureCollection | null, outlineOf: (feature: GeoJSON.Feature) => LatLon[]): Zone[] {
  return (outlines?.features ?? []).flatMap((feature) => {
    const point = feature.properties?.point as [number, number] | undefined;
    return point ? [{ name: String(feature.properties?.name), outline: outlineOf(feature), point: [point[1], point[0]] as LatLon }] : [];
  });
}

const same = (a: LatLon[], b: LatLon[]) => a.length === b.length && a.every((point, i) => point[0] === b[i][0] && point[1] === b[i][1]);

/** The zones a shape stands for: those whose point it holds or, when it holds none, the one its middle is in. */
export function zonesUnder(points: LatLon[], zones: Zone[]): Zone[] {
  const held = zones.filter((zone) => contains(points, zone.point));
  if (held.length) return held;
  const middle = centre(points);
  const under = zones.find((zone) => contains(zone.outline, middle));
  return under ? [under] : [];
}

/**
 * The regions of a graph as zones. A region that is not the outline of a zone, because it was just drawn or
 * moved, becomes the zones under it, in its colour and of its type; `made` are those new regions. One with
 * links stays the zone it was, as its links are of that zone.
 */
export function snapToZones(before: Graph, after: Graph, zones: Zone[]): { graph: Graph; made: number[] } {
  let graph = after;
  const made: number[] = [];
  for (const region of after.regions) {
    if (zones.some((zone) => same(zone.outline, region.points))) continue;
    if (isLinked(after, region.id)) {
      const old = before.regions.find((each) => each.id === region.id);
      if (old) graph = setPoints(graph, region.id, old.points);
      continue;
    }
    // A zone already there with that end of the trips is not added twice.
    const others = graph.regions.filter((each) => each.id !== region.id);
    const fresh = zonesUnder(region.points, zones).filter((zone) => !others.some((each) => each.type === region.type && same(each.points, zone.outline)));
    const added = fresh.map((zone, i) => ({ id: graph.nextId + i, type: region.type, points: zone.outline, group: region.group }));
    graph = { ...graph, regions: [...others, ...added], nextId: graph.nextId + added.length };
    made.push(...added.map((each) => each.id));
  }
  return { graph, made };
}
