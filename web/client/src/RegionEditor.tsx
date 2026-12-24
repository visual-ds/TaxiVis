import type { Map as MapLibre } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  addLink, addRegion, centre, contains, GROUP_COLORS, isLinked, remove, setPoints,
  type Graph, type LatLon, type RegionType,
} from './regions';

export type Tool = 'select' | 'rectangle' | 'polygon' | 'freehand' | 'link';
export type Selection = ReadonlySet<number>; // ids of regions and links

type Pixel = [x: number, y: number];

type Draft =
  | { kind: 'rectangle'; from: LatLon; to: LatLon }
  | { kind: 'freehand'; points: LatLon[] }
  | { kind: 'polygon'; points: LatLon[]; pointer: LatLon }
  | { kind: 'link'; from: number; start: LatLon; pointer: LatLon }
  | { kind: 'move'; id: number; start: LatLon; points: LatLon[]; pointer: LatLon }
  | { kind: 'reshape'; id: number; index: number; points: LatLon[] };

interface Props {
  map: MapLibre;
  active: boolean; // keys are for the active view only
  graph: Graph;
  selection: Selection;
  tool: Tool;
  type: RegionType;
  onGraph: (graph: Graph) => void;
  onSelection: (selection: Selection) => void;
  onTool: (tool: Tool) => void;
}

const FILL: Record<RegionType, string> = { pickup: '#0000ff', dropoff: '#ff0000', either: '#00c000' };
const MOST_HANDLES = 40; // freehand outlines have too many points to drag one by one
const EMPTY_SELECTION: Selection = new Set();

/** Where the selected region is deleted from: outside its top right corner. */
function deleteSpot(pixels: Pixel[]): Pixel {
  return [Math.max(...pixels.map((p) => p[0])) + 13, Math.min(...pixels.map((p) => p[1])) - 13];
}

const distance = (a: Pixel, b: Pixel) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function distanceToSegment(p: Pixel, a: Pixel, b: Pixel): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, along));
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
}

const corners = (a: LatLon, b: LatLon): LatLon[] => [a, [a[0], b[1]], b, [b[0], a[1]]];

function moved(draft: Extract<Draft, { kind: 'move' }>): LatLon[] {
  const [dLat, dLon] = [draft.pointer[0] - draft.start[0], draft.pointer[1] - draft.start[1]];
  return draft.points.map(([lat, lon]) => [lat + dLat, lon + dLon]);
}

/** Draws the regions over the map and turns gestures on it into changes. */
export function RegionEditor(props: Props) {
  const { map, graph, selection, tool, type } = props;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [, redraw] = useState(0);
  const latest = useRef({ ...props, draft });
  latest.current = { ...props, draft };

  const toPixel = ([lat, lon]: LatLon): Pixel => {
    const p = map.project([lon, lat]);
    return [p.x, p.y];
  };

  useEffect(() => {
    const update = () => redraw((n) => n + 1);
    map.on('move', update);
    map.on('resize', update);
    return () => {
      map.off('move', update);
      map.off('resize', update);
    };
  }, [map]);

  // A half-drawn shape does not survive a change of tool.
  useEffect(() => setDraft(null), [tool]);

  useEffect(() => {
    const surface = map.getCanvasContainer();
    let taken = false; // the current gesture is ours, not the map's
    let adding = false; // it began with Shift, which adds to the selection

    const change = (next: Draft | null) => {
      latest.current.draft = next; // events can arrive before the next render
      setDraft(next);
    };
    const locate = (event: PointerEvent): { pixel: Pixel; place: LatLon } => {
      const box = surface.getBoundingClientRect();
      const pixel: Pixel = [event.clientX - box.left, event.clientY - box.top];
      const place = map.unproject(pixel);
      return { pixel, place: [place.lat, place.lng] };
    };
    const regionAt = (place: LatLon) => latest.current.graph.regions.findLast((r) => contains(r.points, place));
    const linkAt = (pixel: Pixel) => {
      const { links, regions } = latest.current.graph;
      const end = (id: number) => toPixel(centre(regions.find((r) => r.id === id)!.points));
      return links.findLast((l) => distanceToSegment(pixel, end(l.from), end(l.to)) < 6);
    };
    const handleAt = (pixel: Pixel) => {
      const { graph: current, selection: ids } = latest.current;
      const region = ids.size === 1 ? current.regions.find((r) => ids.has(r.id)) : undefined;
      if (!region || region.points.length > MOST_HANDLES) return undefined;
      const index = region.points.findIndex((point) => distance(pixel, toPixel(point)) < 8);
      return index < 0 ? undefined : { region, index };
    };
    const deletes = (pixel: Pixel) => {
      const { graph: current, selection: ids, draft: open } = latest.current;
      const region = ids.size === 1 && !open ? current.regions.find((r) => ids.has(r.id)) : undefined;
      return region && distance(pixel, deleteSpot(region.points.map(toPixel))) < 10 ? region : undefined;
    };
    const select = (id: number, extend: boolean) => {
      const { selection: ids, onSelection } = latest.current;
      if (extend) {
        const next = new Set(ids);
        if (!next.delete(id)) next.add(id);
        onSelection(next);
      } else if (!ids.has(id)) onSelection(new Set([id]));
    };
    const finish = (points: LatLon[]) => {
      const { graph: current, type: kind, onGraph, onSelection } = latest.current;
      change(null);
      const pixels = points.map(toPixel);
      const extent = (axis: 0 | 1) => Math.max(...pixels.map((p) => p[axis])) - Math.min(...pixels.map((p) => p[axis]));
      if (points.length < 3 || extent(0) * extent(1) <= 10) { // a click, not a shape: it selects what is there
        const under = regionAt(points[0]);
        if (under) select(under.id, adding);
        else if (!adding) onSelection(EMPTY_SELECTION);
        return;
      }
      // The tool stays on for the next one. The new region is selected, to change or delete it right away.
      onGraph(addRegion(current, kind, points));
      onSelection(new Set([current.nextId]));
    };

    const down = (event: PointerEvent) => {
      taken = false;
      if (event.button !== 0 || !event.isPrimary) return;
      adding = event.shiftKey;
      const { tool: current, draft: open } = latest.current;
      const { pixel, place } = locate(event);

      const doomed = deletes(pixel); // the cross works with any tool
      if (doomed) {
        const { graph: before, onGraph, onSelection } = latest.current;
        onGraph(remove(before, new Set([doomed.id])));
        onSelection(EMPTY_SELECTION);
        taken = true;
        return;
      }
      const polygon = open?.kind === 'polygon' ? open : null;
      if (polygon) { // each click is a corner, wherever it falls
        taken = true;
        const { points } = polygon;
        const closes = points.length > 2
          && (distance(pixel, toPixel(points[0])) < 10 || distance(pixel, toPixel(points[points.length - 1])) < 4);
        if (closes) finish(points);
        else if (distance(pixel, toPixel(points[points.length - 1])) >= 4) change({ ...polygon, points: [...points, place] });
        return;
      }
      if (current === 'link') {
        const from = regionAt(place);
        if (!from) return; // drag the map as usual
        change({ kind: 'link', from: from.id, start: place, pointer: place });
        taken = true;
        return;
      }
      // What is under the pointer comes first: a region is moved, whatever the tool. The tool is for the empty map.
      const handle = handleAt(pixel);
      const link = handle ? undefined : linkAt(pixel);
      const region = handle || link ? undefined : regionAt(place);
      if (handle) change({ kind: 'reshape', id: handle.region.id, index: handle.index, points: handle.region.points });
      else if (link) select(link.id, event.shiftKey);
      else if (region) {
        select(region.id, event.shiftKey);
        if (!event.shiftKey) change({ kind: 'move', id: region.id, start: place, points: region.points, pointer: place });
      } else if (current === 'rectangle') change({ kind: 'rectangle', from: place, to: place });
      else if (current === 'freehand') change({ kind: 'freehand', points: [place] });
      else if (current === 'polygon') change({ kind: 'polygon', points: [place], pointer: place });
      else return; // drag the map
      taken = true;
    };

    const move = (event: PointerEvent) => {
      const { draft: open, tool: current } = latest.current;
      if (!event.isPrimary) return;
      if (!open) {
        if (event.buttons || !(event.target instanceof Node && surface.contains(event.target))) return;
        const { pixel, place } = locate(event);
        const over = current === 'link' ? regionAt(place) : deletes(pixel) || handleAt(pixel) || linkAt(pixel) || regionAt(place);
        surface.style.cursor = current === 'link' ? (over ? 'crosshair' : '') : over ? 'pointer' : current === 'select' ? '' : 'crosshair';
        return;
      }
      const { pixel, place } = locate(event);
      if (open.kind === 'rectangle') change({ ...open, to: place });
      else if (open.kind === 'freehand') {
        if (distance(pixel, toPixel(open.points[open.points.length - 1])) >= 3) change({ ...open, points: [...open.points, place] });
      } else if (open.kind === 'reshape') change({ ...open, points: open.points.map((p, i) => (i === open.index ? place : p)) });
      else change({ ...open, pointer: place });
    };

    const up = (event: PointerEvent) => {
      const { draft: open, graph: current, onGraph } = latest.current;
      if (!open || open.kind === 'polygon' || !event.isPrimary) return;
      if (open.kind === 'rectangle') return finish(corners(open.from, open.to));
      if (open.kind === 'freehand') return finish(open.points);
      change(null);
      if (open.kind === 'link') {
        const to = regionAt(locate(event).place);
        const next = to ? addLink(current, open.from, to.id) : current;
        if (next === current) return;
        onGraph(next);
      } else if (open.kind === 'reshape') onGraph(setPoints(current, open.id, open.points));
      else if (distance(toPixel(open.start), toPixel(open.pointer)) >= 2) onGraph(setPoints(current, open.id, moved(open)));
    };

    const cancel = () => {
      if (latest.current.draft?.kind !== 'polygon') change(null);
    };
    // MapLibre listens to these on the same element, after us.
    const swallow = (event: Event) => {
      if (taken) event.stopPropagation();
    };
    const clicked = () => {
      const { tool: current, selection: ids, onSelection } = latest.current;
      if (current === 'select' && ids.size) onSelection(EMPTY_SELECTION);
    };

    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea')) return;
      if (!latest.current.active || document.querySelector('dialog[open]')) return;
      const { draft: open, tool: current, selection: ids, graph: before, onTool, onSelection, onGraph } = latest.current;
      if (event.key === 'Escape') {
        if (open) change(null);
        else if (current !== 'select') onTool('select');
        else onSelection(EMPTY_SELECTION);
      } else if (event.key === 'Enter' && open?.kind === 'polygon') {
        event.preventDefault(); // not a click on the focused button as well
        finish(open.points);
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && ids.size && !open) {
        onGraph(remove(before, ids));
        onSelection(EMPTY_SELECTION);
      }
    };

    const swallowed = ['mousedown', 'touchstart', 'touchmove', 'click', 'dblclick'];
    surface.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    swallowed.forEach((name) => surface.addEventListener(name, swallow, true));
    map.on('click', clicked);
    return () => {
      surface.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
      swallowed.forEach((name) => surface.removeEventListener(name, swallow, true));
      map.off('click', clicked);
    };
  }, [map]);

  const path = (points: LatLon[], closed = true) => `M${points.map((p) => toPixel(p).join(' ')).join('L')}${closed ? 'Z' : ''}`;
  const regions = graph.regions.map((region) => {
    if (draft?.kind === 'move' && draft.id === region.id) return { ...region, points: moved(draft) };
    if (draft?.kind === 'reshape' && draft.id === region.id) return { ...region, points: draft.points };
    return region;
  });
  const endOf = (id: number) => toPixel(centre(regions.find((r) => r.id === id)!.points));
  const single = selection.size === 1 ? regions.find((r) => selection.has(r.id)) : undefined;
  const only = tool === 'link' ? undefined : single; // with handles to reshape it
  const drawing = { fill: FILL[type], fillOpacity: 0.25, stroke: '#1d2329', strokeWidth: 2, strokeDasharray: '5 4' };

  return createPortal(
    <svg className="regions" data-testid="regions">
      {regions.map((region) => {
        const linked = isLinked(graph, region.id);
        const chosen = selection.has(region.id);
        return [
          // A white edge, so that the outline stands out among the trips.
          <path key={`edge ${region.id}`} d={path(region.points)} fill="none" stroke="#fff" strokeOpacity={0.95} strokeWidth={chosen ? 9 : 7} strokeLinejoin="round" />,
          <path
            key={region.id}
            className="region"
            data-type={region.type}
            data-group={region.group}
            data-selected={chosen}
            d={path(region.points)}
            fill={linked ? 'none' : FILL[region.type]}
            fillOpacity={0.1}
            fillRule="evenodd"
            stroke={linked ? '#000' : GROUP_COLORS[region.group]}
            strokeWidth={chosen ? 4 : 3}
            strokeDasharray={chosen ? '9 5' : undefined}
            strokeLinejoin="round"
          />,
        ];
      })}
      {regions.map((region, i) => {
        // Its number in the side bar, at the top left corner.
        const pixels = region.points.map(toPixel);
        return <text key={region.id} x={Math.min(...pixels.map((p) => p[0])) + 6} y={Math.min(...pixels.map((p) => p[1])) + 16}>{i + 1}</text>;
      })}
      {graph.links.map((link) => (
        <Arrow
          key={link.id}
          from={endOf(link.from)}
          to={endOf(link.to)}
          color={GROUP_COLORS[link.group]}
          group={link.group}
          selected={selection.has(link.id)}
        />
      ))}
      {only && only.points.length <= MOST_HANDLES && only.points.map((point, i) => {
        const [x, y] = toPixel(point);
        return <circle key={i} className="handle" cx={x} cy={y} r={5} fill="#fff" stroke="#000" strokeWidth={1.5} />;
      })}
      {single && !draft && (() => {
        const [x, y] = deleteSpot(single.points.map(toPixel));
        return (
          <g className="x" data-testid="delete-region">
            <circle cx={x} cy={y} r={9} fill="#fff" />
            <path d={`M${x - 3.5} ${y - 3.5}l7 7m0 -7l-7 7`} />
          </g>
        );
      })()}
      {draft?.kind === 'rectangle' && <path d={path(corners(draft.from, draft.to))} {...drawing} />}
      {draft?.kind === 'freehand' && <path d={path(draft.points)} fillRule="evenodd" {...drawing} />}
      {draft?.kind === 'polygon' && (
        <>
          <path d={path([...draft.points, draft.pointer])} fillRule="evenodd" {...drawing} />
          <circle cx={toPixel(draft.points[0])[0]} cy={toPixel(draft.points[0])[1]} r={6} fill="#fff" stroke="#000" strokeWidth={2} />
        </>
      )}
      {draft?.kind === 'link' && <Arrow from={toPixel(draft.start)} to={toPixel(draft.pointer)} color="#000" selected={false} />}
    </svg>,
    map.getContainer(), // above the trips, which deck.gl draws among the map's controls
  );
}

function Arrow({ from, to, color, group, selected }: { from: Pixel; to: Pixel; color: string; group?: number; selected: boolean }) {
  const length = distance(from, to);
  if (length < 1) return null;
  const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const base: Pixel = [to[0] - 14 * ux, to[1] - 14 * uy];
  const head = `M${to.join(' ')}L${base[0] - 7 * uy} ${base[1] + 7 * ux}L${base[0] + 7 * uy} ${base[1] - 7 * ux}Z`;
  const shaft = `M${from.join(' ')}L${base.join(' ')}`;
  return (
    <g className={group === undefined ? undefined : 'link'} data-group={group} data-selected={selected} strokeLinejoin="round">
      <path d={shaft} stroke="#000" strokeWidth={5} strokeDasharray={selected ? '9 6' : undefined} />
      <path d={head} fill="#000" stroke="#000" strokeWidth={3} />
      <path d={shaft} stroke={color} strokeWidth={2.5} strokeDasharray={selected ? '9 6' : undefined} />
      <path d={head} fill={color} />
    </g>
  );
}
