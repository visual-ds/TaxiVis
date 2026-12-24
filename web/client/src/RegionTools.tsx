import { canGroup, canUngroup, EMPTY, group, remove, setType, ungroup, type Graph, type RegionType } from './regions';
import type { Selection, Tool } from './RegionEditor';

const TYPES: { type: RegionType; label: string; title: string }[] = [
  { type: 'pickup', label: 'Pickup', title: 'Trips picked up in the region' },
  { type: 'dropoff', label: 'Dropoff', title: 'Trips dropped off in the region' },
  { type: 'either', label: 'Either', title: 'Trips picked up or dropped off in the region' },
];

const TOOLS: { tool: Tool; label: string; hint: string }[] = [
  { tool: 'select', label: 'Select', hint: 'Drag a region to move it. Shift-click selects several.' },
  { tool: 'rectangle', label: 'Rectangle', hint: 'Drag from corner to corner.' },
  { tool: 'polygon', label: 'Polygon', hint: 'Click each corner, then the first one to finish.' },
  { tool: 'freehand', label: 'Freehand', hint: 'Drag around the area.' },
  { tool: 'link', label: 'Link', hint: 'Drag from the origin region to the destination.' },
];

interface Props {
  graph: Graph;
  selection: Selection;
  tool: Tool;
  type: RegionType;
  onGraph: (graph: Graph) => void;
  onSelection: (selection: Selection) => void;
  onTool: (tool: Tool) => void;
  onType: (type: RegionType) => void;
}

export function RegionTools({ graph, selection, tool, type, onGraph, onSelection, onTool, onType }: Props) {
  const clear = (next: Graph) => {
    onGraph(next);
    onSelection(new Set());
  };
  return (
    <aside className="tools" aria-label="Regions">
      <div role="group" aria-label="Region type" className="types">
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
            {t.label}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Tool">
        {TOOLS.map((t) => (
          <button
            key={t.tool}
            type="button"
            aria-pressed={tool === t.tool}
            disabled={t.tool === 'link' && graph.regions.length < 2}
            onClick={() => onTool(t.tool)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p>{TOOLS.find((t) => t.tool === tool)!.hint}</p>
      {graph.regions.length > 0 && (
        <div role="group" aria-label="Selected regions">
          <button type="button" disabled={!canGroup(graph, selection)} onClick={() => onGraph(group(graph, selection))}>Group</button>
          <button type="button" disabled={!canUngroup(graph, selection)} onClick={() => onGraph(ungroup(graph, selection))}>Ungroup</button>
          <button type="button" disabled={!selection.size} onClick={() => clear(remove(graph, selection))}>Delete</button>
          <button type="button" onClick={() => clear(EMPTY)}>Clear all</button>
        </div>
      )}
    </aside>
  );
}
