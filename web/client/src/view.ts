import type { DayInfo, Filter, TimeRange } from './api';
import type { View } from './link';
import type { Camera } from './MapView';
import type { PlotState } from './Plots';
import type { Selection, Tool } from './RegionEditor';
import { constraints, EMPTY, type Graph, type RegionType } from './regions';
import { recurrentRanges, type Recurrence, type ReferenceKind } from './time';

/** A map with its own query, layers and plots. The side bar edits the active one. */
export interface ViewState {
  id: number;
  ranges: TimeRange[]; // several for a recurrent selection
  recurrence: Recurrence | null; // of the ranges, when they come from one
  reference: ReferenceKind; // what the range is compared with, to tell what is usual
  graph: Graph;
  selection: Selection;
  tool: Tool;
  type: RegionType;
  filters: Filter[];
  showAll: boolean; // every trip, however many
  showTrips: boolean;
  showHeat: boolean;
  heatRelative: boolean; // each place against the busiest, not trips per hour
  showHoods: boolean;
  hoodFlows: boolean; // where the trips of the neighborhood under the pointer go
  showBase: boolean; // streets and names
  showRoutes: boolean; // the animation
  straightRoutes: boolean; // and in it, trips off the street map, in a straight line
  camera?: Camera;
  plots?: PlotState;
}

export function newView(id: number, range: TimeRange): ViewState {
  return {
    id, ranges: [range], recurrence: null, reference: 'none', graph: EMPTY, selection: new Set(), tool: 'select', type: 'pickup', filters: [],
    showAll: false, showTrips: true, showHeat: false, heatRelative: false, showHoods: false, hoodFlows: false, showBase: true, showRoutes: false, straightRoutes: false,
  };
}

/** A view of trips known by zone: it draws no points, no heat map and no routes, which would show where in a zone. */
export const byZone = (view: ViewState): ViewState => ({ ...view, showTrips: false, showHeat: false, showRoutes: false });

/** What a view asks of the data, as text: what it is told belongs to this. */
export const asked = (view: Pick<ViewState, 'ranges' | 'graph' | 'filters' | 'reference'>) =>
  JSON.stringify([view.ranges, constraints(view.graph), view.filters, view.reference]);

/** What a link keeps of a view. */
export function saveView(view: ViewState): View {
  return {
    ...(view.recurrence ? { recurrence: view.recurrence } : { range: view.ranges[0] }),
    ...(view.reference !== 'none' && { reference: view.reference }),
    graph: view.graph, filters: view.filters, type: view.type,
    trips: view.showTrips, heat: view.showHeat, hoods: view.showHoods, routes: view.showRoutes, straight: view.straightRoutes,
    relative: view.heatRelative, flows: view.hoodFlows, base: view.showBase, all: view.showAll, map: view.camera, plots: view.plots,
  };
}

export function restoreView(saved: View, id: number, range: TimeRange, days?: ReadonlyMap<string, DayInfo>): ViewState {
  // Days chosen by their kind need what the server knows of them: without it, the recurrence gives nothing and is left.
  const periods = saved.recurrence ? recurrentRanges(saved.recurrence, days) : [];
  return {
    ...newView(id, saved.range ?? range),
    ...(periods.length && { ranges: periods, recurrence: saved.recurrence }),
    reference: saved.reference ?? 'none',
    graph: saved.graph, filters: saved.filters, type: saved.type,
    showTrips: saved.trips, showHeat: saved.heat, showHoods: saved.hoods ?? false, showRoutes: saved.routes ?? false, straightRoutes: saved.straight ?? false,
    heatRelative: saved.relative ?? false, hoodFlows: saved.flows ?? false, showBase: saved.base ?? true, showAll: saved.all, camera: saved.map, plots: saved.plots,
  };
}
