import type { ReactNode } from 'react';
import {
  canGroup, canUngroup, EMPTY, group, GROUP_COLORS, isLinked, remove, setType, ungroup, type Graph, type RegionType,
} from './regions';
import type { Selection, Tool } from './RegionEditor';

const TYPES: { type: RegionType; label: string; title: string }[] = [
  { type: 'pickup', label: 'Pickup', title: 'Trips that start in the region' },
  { type: 'dropoff', label: 'Dropoff', title: 'Trips that end in the region' },
  { type: 'either', label: 'Either', title: 'Trips that start or end in the region' },
];
const TYPE_NAME: Record<RegionType, string> = { pickup: 'Pickup', dropoff: 'Dropoff', either: 'Pickup or dropoff' };

// A tool says what dragging on the empty map does. It stays on until it is clicked again or another is chosen;
// with none, dragging moves the map. How each one draws is said on the map, while it is in hand.
const NO_TOOL = 'Dragging moves the map, or a region. Choose a shape to draw regions; click it again, or press Esc, when done.';
const STAYS = 'Esc when done.';
const TOOLS: { tool: Exclude<Tool, 'select'>; label: string; hint: string; icon: ReactNode }[] = [
  { tool: 'rectangle', label: 'Rectangle', hint: `Drag on the empty map, from corner to corner. ${STAYS}`, icon: <rect x="3.5" y="5.5" width="13" height="9" rx="1" /> },
  { tool: 'polygon', label: 'Polygon', hint: `Click each corner on the empty map, then the first one to close it. ${STAYS}`, icon: <path d="M10 3l7 5-2.6 8H5.6L3 8z" /> },
  { tool: 'freehand', label: 'Freehand', hint: `Drag on the empty map, around the area. ${STAYS}`, icon: <path d="M4 11c0-5 5-8 9-6s5 7 1 10-10 2-10-4z" /> },
  {
    tool: 'link', label: 'Link', hint: `Drag from the origin region to the destination: only trips between them count. ${STAYS}`,
    icon: <><rect x="2" y="7" width="5" height="6" rx="1" /><rect x="13" y="7" width="5" height="6" rx="1" /><path d="M7.5 10h5M10.5 8l2 2-2 2" /></>,
  },
];
export const TOOL_HINT = Object.fromEntries(TOOLS.map((each) => [each.tool, each.hint])) as Record<Exclude<Tool, 'select'>, string>;

const dots = (type: RegionType) => (
  <span>
    {type !== 'dropoff' && <i className="dot pickup" />}
    {type !== 'pickup' && <i className="dot dropoff" />}
  </span>
);

interface Props {
  graph: Graph;
  selection: Selection;
  tool: Tool;
  type: RegionType;
  onGraph: (graph: Graph) => void;
  onSelection: (selection: Selection) => void;
  onTool: (tool: Tool) => void;
  onType: (type: RegionType) => void;
  nameOf?: (region: Graph['regions'][number]) => string | null; // the neighborhood or zone a region is the outline of
  zoned?: boolean; // the trips are known by zone: what is drawn becomes zones
}

/** What a region asks of a trip, how to draw one, and those on the map. */
export function RegionTools({ graph, selection, tool, type, onGraph, onSelection, onTool, onType, nameOf, zoned }: Props) {
  const clear = (next: Graph) => {
    onGraph(next);
    onSelection(new Set());
  };
  const toggle = (id: number, extend: boolean) => {
    const next = new Set(extend ? selection : []);
    if (selection.has(id) && (extend || selection.size === 1)) next.delete(id);
    else next.add(id);
    onSelection(next);
  };
  const number = (id: number) => graph.regions.findIndex((r) => r.id === id) + 1;
  const some = selection.size > 0;
  const x = (id: number, label: string) => (
    <button
      type="button" className="x" aria-label={label} title={label}
      onClick={() => {
        onGraph(remove(graph, new Set([id])));
        onSelection(new Set([...selection].filter((other) => other !== id)));
      }}
    >
      ×
    </button>
  );

  return (
    <section className="panel" aria-label="Regions">
      <h2>
        Regions
        <button type="button" className="quiet" disabled={!graph.regions.length} onClick={() => clear(EMPTY)}>Clear all</button>
      </h2>

      <div className="row" title={some ? 'Which trips a region takes. Choosing one also changes the selected regions.' : 'Which trips a region takes: those of the next regions drawn'}>
        Trips
        <div role="group" aria-label="Region type" className="seg">
          {TYPES.map((t) => (
            <button
              key={t.type}
              type="button"
              title={t.title}
              aria-pressed={type === t.type}
              onClick={() => {
                onType(t.type);
                if (graph.regions.some((r) => selection.has(r.id) && r.type !== t.type)) onGraph(setType(graph, selection, t.type));
              }}
            >
              {dots(t.type)}{t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="row" title={NO_TOOL}>
        Draw
        <div role="group" aria-label="Tool" className="toolbox">
          {TOOLS.map((t) => (
            <button
              key={t.tool}
              type="button"
              aria-pressed={tool === t.tool}
              disabled={t.tool === 'link' && graph.regions.length < 2}
              title={t.hint}
              onClick={() => onTool(tool === t.tool ? 'select' : t.tool)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">{t.icon}</svg>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="field list">
        <div className="field-head">
          On the map<small>{some ? `${selection.size} selected` : ''}</small>
          <span className="mini">
            <button type="button" disabled={!canGroup(graph, selection)} title="Plot the selected regions as one series" onClick={() => onGraph(group(graph, selection))}>Group</button>
            <button type="button" disabled={!canUngroup(graph, selection)} title="Plot each selected region as its own series" onClick={() => onGraph(ungroup(graph, selection))}>Ungroup</button>
          </span>
        </div>
        {graph.regions.length === 0 && (
          <p className="empty">
            {zoned ? 'No regions: every trip in the time range counts. Draw a shape and it becomes the zones under it, or double-click a zone.'
              : 'No regions: every trip in the time range counts. Choose a shape and drag on the map to draw one.'}
          </p>
        )}
        <ul className="items">
          {graph.regions.map((region) => (
            <li key={region.id}>
              <button type="button" aria-pressed={selection.has(region.id)} onClick={(e) => toggle(region.id, e.shiftKey)}>
                <i style={{ borderColor: isLinked(graph, region.id) ? '#000' : GROUP_COLORS[region.group] }} />
                {nameOf?.(region) ? <span className="named" title={nameOf(region)!}><b>{number(region.id)}</b>{nameOf(region)}</span> : <>Region {number(region.id)}</>}
                <small>{isLinked(graph, region.id) ? 'linked' : TYPE_NAME[region.type]}</small>
              </button>
              {x(region.id, `Delete region ${number(region.id)}`)}
            </li>
          ))}
          {graph.links.map((link) => (
            <li key={link.id}>
              <button type="button" aria-pressed={selection.has(link.id)} onClick={(e) => toggle(link.id, e.shiftKey)}>
                <i className="arrow" style={{ borderColor: GROUP_COLORS[link.group] }} />
                Region {number(link.from)} → {number(link.to)}
                <small>pickup → dropoff</small>
              </button>
              {x(link.id, `Delete link ${number(link.from)} → ${number(link.to)}`)}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
