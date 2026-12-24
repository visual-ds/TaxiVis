// Regions, the links between them and their colour groups. Same rules as
// SelectionGraph, SelectionSnapshot and GeographicalViewWidget on the desktop.

export type LatLon = [lat: number, lon: number];

/** Which end of a trip has to be inside; `either` accepts any of the two. */
export type RegionType = 'pickup' | 'dropoff' | 'either';

export interface Region {
  id: number;
  type: RegionType;
  points: LatLon[]; // implicitly closed
  group: number; // index in GROUP_COLORS
}

/** Trips picked up in `from` and dropped off in `to`. */
export interface Link {
  id: number;
  from: number;
  to: number;
  group: number;
}

export interface Graph {
  regions: Region[];
  links: Link[];
  nextId: number;
}

export interface Constraint {
  pickup?: LatLon[];
  dropoff?: LatLon[];
}

export const EMPTY: Graph = { regions: [], links: [], nextId: 1 };

// None of them is close to the blue of pickups or the red of dropoffs, nor to each other for
// people who see colours differently. The first one, grey, is only used when the others run out.
export const GROUP_COLORS = ['#6b747d', '#008a17', '#ee7fac', '#6a4ce2', '#00b894', '#c9a800', '#a13d9b'];

export function availableGroup(graph: Graph): number {
  const used = new Set([...graph.regions, ...graph.links].map((item) => item.group));
  return Math.max(0, GROUP_COLORS.findIndex((_, group) => group > 0 && !used.has(group)));
}

export const isLinked = (graph: Graph, region: number) =>
  graph.links.some((link) => link.from === region || link.to === region);

export function addRegion(graph: Graph, type: RegionType, points: LatLon[]): Graph {
  const region = { id: graph.nextId, type, points, group: availableGroup(graph) };
  return { ...graph, regions: [...graph.regions, region], nextId: graph.nextId + 1 };
}

export function setPoints(graph: Graph, id: number, points: LatLon[]): Graph {
  return { ...graph, regions: graph.regions.map((r) => (r.id === id ? { ...r, points } : r)) };
}

export function setType(graph: Graph, ids: ReadonlySet<number>, type: RegionType): Graph {
  return { ...graph, regions: graph.regions.map((r) => (ids.has(r.id) ? { ...r, type } : r)) };
}

/** Removes regions, with their links, and links. */
export function remove(graph: Graph, ids: ReadonlySet<number>): Graph {
  return {
    ...graph,
    regions: graph.regions.filter((r) => !ids.has(r.id)),
    links: graph.links.filter((l) => !ids.has(l.id) && !ids.has(l.from) && !ids.has(l.to)),
  };
}

/**
 * The group of a new link: that of a destination already linked, the origin's
 * for its first link, and a new one for its other links, so that destinations
 * can be told apart.
 */
export function addLink(graph: Graph, from: number, to: number): Graph {
  if (from === to || graph.links.some((l) => l.from === from && l.to === to)) return graph;
  const groupOf = (id: number) => graph.regions.find((r) => r.id === id)!.group;
  const group = isLinked(graph, to) ? groupOf(to) : isLinked(graph, from) ? availableGroup(graph) : groupOf(from);
  return { ...graph, links: [...graph.links, { id: graph.nextId, from, to, group }], nextId: graph.nextId + 1 };
}

const chosen = (graph: Graph, ids: ReadonlySet<number>) =>
  [...graph.regions, ...graph.links].filter((item) => ids.has(item.id));

function withGroups(graph: Graph, groups: ReadonlyMap<number, number>): Graph {
  const update = <T extends { id: number; group: number }>(item: T): T => ({ ...item, group: groups.get(item.id) ?? item.group });
  return { ...graph, regions: graph.regions.map(update), links: graph.links.map(update) };
}

export const canGroup = (graph: Graph, ids: ReadonlySet<number>) =>
  new Set(chosen(graph, ids).map((item) => item.group)).size > 1;

export function group(graph: Graph, ids: ReadonlySet<number>): Graph {
  const items = chosen(graph, ids);
  return withGroups(graph, new Map(items.map((item) => [item.id, items[0].group])));
}

export const canUngroup = (graph: Graph, ids: ReadonlySet<number>) =>
  chosen(graph, ids).length > 1 && !canGroup(graph, ids);

/** The first item keeps the group; each of the others gets its own. */
export function ungroup(graph: Graph, ids: ReadonlySet<number>): Graph {
  return chosen(graph, ids)
    .slice(1)
    .reduce((result, item) => withGroups(result, new Map([[item.id, availableGroup(result)]])), graph);
}

export interface GroupedConstraint extends Constraint {
  group: number;
}

/** What the server filters by: a trip has to satisfy one of these. Linked regions only count through their links. */
export function groupedConstraints(graph: Graph): GroupedConstraint[] {
  const points = new Map(graph.regions.map((r) => [r.id, r.points]));
  const linked = graph.links.map((l) => ({ pickup: points.get(l.from), dropoff: points.get(l.to), group: l.group }));
  const alone = graph.regions
    .filter((r) => !isLinked(graph, r.id))
    .flatMap((r): GroupedConstraint[] => [
      ...(r.type !== 'dropoff' ? [{ pickup: r.points, group: r.group }] : []),
      ...(r.type !== 'pickup' ? [{ dropoff: r.points, group: r.group }] : []),
    ]);
  return [...linked, ...alone];
}

/** The same without the groups, which only matter to the plots. */
export const constraints = (graph: Graph): Constraint[] =>
  groupedConstraints(graph).map(({ pickup, dropoff }) => ({ ...(pickup && { pickup }), ...(dropoff && { dropoff }) }));

/** What a group of the plots holds, like "2 links, 1 region"; -1 is every trip. */
export function describeGroup(graph: Graph, index: number): string {
  if (index < 0) return 'All trips';
  const count = (n: number, noun: string) => (n ? [`${n} ${noun}${n > 1 ? 's' : ''}`] : []);
  return [
    ...count(graph.links.filter((l) => l.group === index).length, 'link'),
    ...count(graph.regions.filter((r) => r.group === index && !isLinked(graph, r.id)).length, 'region'),
  ].join(', ');
}

/** Even-odd rule, as the queries use. */
export function contains(points: LatLon[], [lat, lon]: LatLon): boolean {
  let inside = false;
  points.forEach(([lat1, lon1], i) => {
    const [lat2, lon2] = points[(i + 1) % points.length];
    if (lon1 > lon !== lon2 > lon && lat1 + ((lat2 - lat1) / (lon2 - lon1)) * (lon - lon1) <= lat) inside = !inside;
  });
  return inside;
}

/** Centre of the bounding box, where arrows start and end. */
export function centre(points: LatLon[]): LatLon {
  const middle = (axis: 0 | 1) => {
    const values = points.map((p) => p[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  return [middle(0), middle(1)];
}
