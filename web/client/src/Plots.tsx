import { useContext, useEffect, useMemo, useState } from 'react';
import { fetchPlot, type Filter, type PlotData, type PlotRequest, type TimeRange, type UnusualStretch, type WhyBy, type WhyPart } from './api';
import { AllPlots } from './AllPlots';
import { Chart, type Mark } from './Chart';
import { Dataset } from './estimate';
import { describeGroup, GROUP_COLORS, groupedConstraints, type Graph, type RegionType } from './regions';
import { describeElapsed, describeInstant, elapsedTicks, nameRange, textAt, timeTicks, type ReferenceKind } from './time';
import { FlowMatrix } from './Flows';
import { SimilarList } from './Similar';
import { UnusualList } from './Unusual';
import { WhyList } from './Why';

interface Attribute {
  name: string; // in the server
  label: string;
  axis: string;
}

// The attributes and names of the desktop application.
export const SERIES: Attribute[] = [
  { name: 'trips', label: 'Num Trips', axis: 'Trips' },
  { name: 'fare', label: 'Fare Amount', axis: 'US$' },
  { name: 'tip', label: 'Tip', axis: 'US$' },
  { name: 'revenue', label: 'Total Revenue', axis: 'US$' },
  { name: 'fare_per_trip', label: 'Fare per Trip', axis: 'US$ / trip' },
  { name: 'fare_per_mile', label: 'Fare per Mile', axis: 'US$ / mile' },
  { name: 'tip_per_trip', label: 'Tips per Trip', axis: 'US$ / trip' },
  { name: 'tip_per_mile', label: 'Tips per Mile', axis: 'US$ / mile' },
  { name: 'tolls', label: 'Tolls Amount', axis: 'US$' },
  { name: 'tolls_per_trip', label: 'Tolls per Trip', axis: 'US$ / trip' },
  { name: 'cabs', label: 'Active Cabs', axis: 'Cabs' },
  { name: 'distance', label: 'Distance', axis: 'Miles / trip' },
  { name: 'duration', label: 'Duration', axis: 'Minutes / trip' },
  { name: 'speed', label: 'Average Speed', axis: 'Miles / hour' },
];
const FARE = { name: 'fare', label: 'Fare Amount', axis: 'Fare (US$)' };
const TIP = { name: 'tip', label: 'Tip', axis: 'Tip (US$)' };
const DISTANCE = { name: 'distance', label: 'Distance', axis: 'Distance (miles)' };
const DURATION = { name: 'duration', label: 'Duration', axis: 'Duration (minutes)' };
export const HISTOGRAM: Attribute[] = [FARE, TIP, DISTANCE, DURATION];
const SCATTER: Attribute[] = [
  FARE, TIP, DISTANCE, DURATION,
  { name: 'tolls', label: 'Tolls Amount', axis: 'Tolls (US$)' },
  { name: 'speed', label: 'Average Speed', axis: 'Speed (miles / hour)' },
  { name: 'hour', label: 'Hour of Day', axis: 'Hour of day' },
];
const axisOf = (list: Attribute[], name: string) => list.find((a) => a.name === name)!.axis;

type Tab = PlotData['plot'] | 'why' | 'unusual' | 'similar' | 'flows'; // the plots, and what is listed instead of one

/** What the panel shows, to keep it in links. */
export interface PlotState {
  open: boolean;
  tab: Tab;
  series: { attribute: string; bins: number };
  bars: { attribute: string; bins: number };
  axes: { x: string; y: string };
  allTips?: boolean; // tips over every trip, though cash trips do not record them
}
const TABS: { tab: Tab; label: string; title?: string }[] = [
  { tab: 'series', label: 'Time Series' },
  { tab: 'unusual', label: 'Unusual', title: 'The neighborhoods and hours far from what is usual: where to look' },
  { tab: 'why', label: 'Why', title: 'The parts of the selection that changed more, or less, than the whole: what its difference from usual is made of' },
  { tab: 'similar', label: 'Similar days', title: 'The days of the data most like this one' },
  { tab: 'flows', label: 'Flows', title: 'The trips from each neighborhood to each other' },
  { tab: 'histogram', label: 'Histogram', title: 'How the trips of the selection spread over an attribute' },
  { tab: 'scatter', label: 'Scatter', title: 'A scatter plot: one attribute of the trips of the selection against another' },
];
const PLOTS: Tab[] = ['series', 'histogram', 'scatter'];
/** What is listed instead of plotted. */
const LISTED: Tab[] = ['why', 'unusual', 'similar', 'flows'];
/** What the findings offer, the first at first: most of the lists need the neighborhoods of the server. */
export const findingsOf = (places: boolean): Tab[] => (places ? ['unusual', 'why', 'similar', 'flows', 'histogram', 'scatter'] : ['histogram', 'scatter', 'why']);
const NOTES: Record<string, string> = {
  why: 'A row adds that part to the query', unusual: 'A row queries that neighborhood in those hours', similar: 'A row queries that day',
  flows: 'A cell queries the trips from the one to the other',
};

/** What the lists, of unusual places and hours and of similar days, need of the view they belong to. */
export interface Listing {
  type: RegionType; // which end of the trips is counted
  reference: ReferenceKind; // what the view is compared with
  ready: boolean; // a row of the unusual can be opened
  onOpen: (stretch: UnusualStretch, reference: ReferenceKind) => void;
  onPoint: (place: number | null, to?: number) => void; // a neighborhood to bring out on the map, or a flow from it to another
  own: Graph; // the regions of the selection, without those the lists made
  onFlow: (from: number, to: number) => void; // a flow between two neighborhoods, to query
  onDay: (range: TimeRange) => void; // a similar day, to query
  narrowed: boolean; // the query came from a part of it: the one before can be brought back
  onBack: () => void;
  onPart: (by: WhyBy, part: WhyPart, reference: ReferenceKind) => void; // a part of the selection, to add to the query
  onReference: (reference: ReferenceKind) => void; // other times to compare the selection with
  onExplore: (periods: TimeRange[]) => void; // the day and those like it, side by side
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** The colour of a region group; every trip is drawn in ink. */
export const plotColor = (group: number) => (group < 0 ? '#1d2329' : GROUP_COLORS[group]);

// Time ranges compared with each other, where no trips are drawn: D3's Category10.
const RANGE_COLORS = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'];
/** The colour of the n-th range, from 1. */
export const rangeColor = (range: number) => RANGE_COLORS[(range - 1) % RANGE_COLORS.length];

interface Props {
  ranges: TimeRange[];
  graph: Graph;
  /** One series for each range, from a common start, instead of for each region group. */
  compare?: boolean;
  reference?: TimeRange[][] | null; // other times of the same selection: the series show what is usual in them
  emphasis?: number; // a group to bring out
  filters: Filter[];
  onRange?: (range: TimeRange) => void;
  onFilter?: (filter: Filter, add: boolean) => void; // `add` keeps the other ranges of the attribute
  initial?: PlotState;
  state?: PlotState; // instead of its own, when the plots of several maps go together
  onState?: (state: PlotState) => void;
  yRange?: [number, number]; // a vertical scale shared with other plots
  onExtent?: (extent: [number, number] | null) => void; // the vertical scale of its own data
  unusual?: Listing; // what the lists need of their view
  kinds?: Tab[]; // what it offers, in this order: the three plots unless told; a single one has no tabs
  /** A strip under a map, which can be hidden; or a column, as tall as the room it is given. */
  variant?: 'strip' | 'column';
  label?: string; // its name, for those who do not see it
}

export const AT_FIRST: PlotState = {
  open: true, tab: 'series', series: { attribute: 'trips', bins: 24 }, bars: { attribute: 'fare', bins: 50 }, axes: { x: 'distance', y: 'fare' },
};

export function Plots({
  ranges, graph, filters, compare = false, reference, emphasis, onRange, onFilter, initial, state, onState, yRange, onExtent, unusual,
  kinds = PLOTS, variant = 'strip', label = 'Plots',
}: Props) {
  const [mine, setMine] = useState(initial ?? AT_FIRST);
  const current = state ?? mine;
  const { series, bars, axes } = current;
  const open = variant === 'column' || current.open; // a column is always there
  const chosen = kinds.includes(current.tab) ? current.tab : kinds[0];
  const listed = unusual && LISTED.includes(chosen) ? chosen : null; // a list instead of a plot
  const tab = (LISTED.includes(chosen) ? 'series' : chosen) as PlotData['plot']; // the plot, when there is one
  const [listing, setListing] = useState(false); // the list is on its way
  const update = (patch: Partial<PlotState>) => {
    const next = { ...current, ...patch };
    setMine(next);
    onState?.(next);
  };
  const setOpen = (value: boolean) => update({ open: value });
  const setSeries = (value: PlotState['series']) => update({ series: value });
  const setBars = (value: PlotState['bars']) => update({ bars: value });
  const setAxes = (value: PlotState['axes']) => update({ axes: value });
  // Where tips are averaged or plotted, only card trips count unless asked: the others do not record them.
  const { cardTips } = useContext(Dataset);
  const tipped = cardTips && (tab === 'series' ? series.attribute.startsWith('tip_per') : tab === 'histogram' ? bars.attribute === 'tip' : axes.x === 'tip' || axes.y === 'tip');
  const [result, setResult] = useState<{ query: string; request: PlotRequest; compared: TimeRange[] | null; data: PlotData } | null>(null);
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  const [all, setAll] = useState(false); // every attribute at once

  const request: PlotRequest = {
    ...(tab === 'scatter' ? { plot: tab, ...axes } : { plot: tab, ...(tab === 'series' ? series : bars) }),
    ...(tipped && current.allTips && { tips: 'all' as const }),
    ...(tab === 'series' && reference && !compare && { reference }),
  };
  // The histogram of an attribute shows all its values, with the filtered ones marked.
  const own = tab === 'histogram' ? filters.filter((f) => f.attribute === bars.attribute) : [];
  const query = JSON.stringify([ranges, groupedConstraints(graph), filters.filter((f) => !own.includes(f)), compare, request]);
  useEffect(() => {
    if (!open || listed) return;
    const controller = new AbortController();
    const [when, constraints, limits, each, what] = JSON.parse(query);
    fetchPlot(when, constraints, limits, each, what, controller.signal).then(
      (data) => setResult({ query, request: what, compared: each ? when : null, data }),
      (reason: Error) => {
        if (!controller.signal.aborted) setFailure({ query, message: reason.message });
      },
    );
    return () => controller.abort();
  }, [open, query, listed]);

  const error = failure?.query === query ? failure.message : null;
  // While a query runs, the previous plot of the same kind stays, faded.
  const shown = !error && result?.request.plot === tab ? result : null;
  const settings = tab === 'series' ? series : bars;
  const change = tab === 'series' ? setSeries : setBars;

  return (
    <section className="plots" data-variant={variant} aria-label={label} aria-busy={open && (listed ? listing : !error && result?.query !== query)}>
      <nav>
        {kinds.length > 1 && (
          <div className="seg" role="tablist">
            {TABS.filter((t) => kinds.includes(t.tab)).map((t) => (
              <button
                key={t.tab} type="button" role="tab" aria-selected={open && t.tab === chosen} title={t.title}
                onClick={() => update({ tab: t.tab, open: true })}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        {open && listed && (
          <span className="note" data-about="list">
            {listed === 'flows' && unusual?.own.regions.length ? 'Of the trips of the regions drawn: clear them to query a flow' : NOTES[listed]}
          </span>
        )}
        {open && !listed && tab !== 'scatter' && (
          <>
            <Choice label="Attribute" list={tab === 'series' ? SERIES : HISTOGRAM} value={settings.attribute}
              onChange={(attribute) => change({ ...settings, attribute })} />
            <Bins key={tab} value={settings.bins} onChange={(bins) => change({ ...settings, bins })} />
          </>
        )}
        {open && !listed && tab === 'scatter' && (
          <>
            <Choice label="Horizontal" list={SCATTER} value={axes.x} onChange={(x) => setAxes({ ...axes, x })} />
            <Choice label="Vertical" list={SCATTER} value={axes.y} onChange={(y) => setAxes({ ...axes, y })} />
          </>
        )}
        {open && !listed && tipped && (
          <label className="tips" title="Cash trips almost never record a tip, so they would count as trips without one">
            <input type="checkbox" checked={!current.allTips} onChange={(e) => update({ allTips: !e.target.checked })} />
            Card trips only
          </label>
        )}
        {open && !listed && !compare && shown && shown.data.groups.some((g) => g.group >= 0) && (
          <ul className="groups" aria-label="Groups">
            {shown.data.groups.map(({ group }) => (
              <li key={group}><i style={{ background: plotColor(group) }} />{group} · {describeGroup(graph, group)}</li>
            ))}
          </ul>
        )}
        {open && !listed && !compare && tab !== 'scatter' && onRange && onFilter && (
          <button type="button" className="all" title="A small plot of every attribute, side by side" onClick={() => setAll(true)}>All attributes</button>
        )}
        {all && tab !== 'scatter' && onRange && onFilter && (
          <AllPlots
            plot={tab} bins={settings.bins} ranges={ranges} graph={graph} filters={filters} reference={reference}
            onRange={onRange} onFilter={onFilter} onClose={() => setAll(false)}
          />
        )}
        {open && !listed && shown?.data.plot === 'series' && shown.data.references && (
          <span className="versus" data-testid="references" title="Dashed: the median of the times compared with. Band: the range an ordinary one stays in, 3.5 robust deviations to each side.">
            {shown.data.references.used < shown.data.references.needed
              ? `Only ${shown.data.references.used} of the ${shown.data.references.asked} times to compare with have trips: too few to say what is usual`
              : `Band: the usual range, from ${shown.data.references.used} comparable times`}
          </span>
        )}
        {open && !listed && shown && <span className="note">{tab === 'series' && onRange ? 'Drag across the plot to query that time'
          : tab === 'histogram' && onFilter ? 'Drag across the plot to filter the trips; with Shift, to add a range' : ''}</span>}
        {!compare && variant === 'strip' && (
          <button type="button" className="toggle" aria-expanded={open} title={open ? 'Give its room to the map' : undefined} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : `Show the ${label.toLowerCase()}`}
          </button>
        )}
      </nav>
      {open && listed === 'flows' && unusual && (
        <FlowMatrix
          ranges={ranges} graph={unusual.own} filters={filters} ready={unusual.ready} onOpen={unusual.onFlow} onPoint={unusual.onPoint} onBusy={setListing}
        />
      )}
      {open && listed === 'similar' && unusual && (
        <SimilarList ranges={ranges} type={unusual.type} onOpen={unusual.onDay} onExplore={unusual.onExplore} onBusy={setListing} />
      )}
      {open && listed === 'why' && unusual && (
        <WhyList
          ranges={ranges} graph={graph} filters={filters} reference={unusual.reference} ready={unusual.ready} back={unusual.narrowed} onBack={unusual.onBack}
          onOpen={unusual.onPart} onReference={unusual.onReference} onPoint={unusual.onPoint} onBusy={setListing}
        />
      )}
      {open && listed === 'unusual' && unusual && (
        <UnusualList
          ranges={ranges} type={unusual.type} reference={unusual.reference} ready={unusual.ready} onPoint={unusual.onPoint} onBusy={setListing}
          onOpen={unusual.onOpen}
        />
      )}
      {open && !listed && (
        <div className="chart" data-stale={!!shown && shown.query !== query}>
          {shown && <Plot
            request={shown.request} data={shown.data} compared={shown.compared} bands={own} emphasis={emphasis}
            onRange={onRange} onFilter={onFilter} yRange={yRange} onExtent={onExtent}
          />}
          {error && <div className="message error" role="alert">{error}</div>}
        </div>
      )}
    </section>
  );
}

export function Plot({ request, data, compared, bands, emphasis, onRange, onFilter, yRange, onExtent }: {
  request: PlotRequest; data: PlotData; compared: TimeRange[] | null; bands: Filter[]; emphasis: number | undefined;
  onRange: Props['onRange']; onFilter: Props['onFilter']; yRange?: Props['yRange']; onExtent?: Props['onExtent'];
}) {
  // A new object for new data only, so that the chart keeps its zoom otherwise.
  const chart = useMemo(() => {
    if (data.plot === 'series' && request.plot === 'series') {
      const { start, end, width } = data;
      const bins = request.bins;
      const until = (i: number) => (i === bins - 1 ? Math.max(end, start + i * width) : start + (i + 1) * width);
      // With room for what the sample cannot tell, and for what is usual.
      const [low, high] = extent(data.groups.flatMap((g) => [
        ...g.values.flatMap((v, i) => [Math.max(0, v - (g.margins?.[i] ?? 0)), v + (g.margins?.[i] ?? 0)]),
        ...(g.usual ? [...g.usual.low, ...g.usual.high].filter((v): v is number => v !== null) : []),
      ]));
      return {
        x: [start, Math.max(end, start + 1)] as [number, number],
        y: (low === high ? [Math.min(0, low), high || 1] : [0.95 * low, 1.05 * high]) as [number, number],
        xLabel: '',
        yLabel: axisOf(SERIES, request.attribute),
        empty: false,
        marks: data.groups.map(({ group, values: v, margins, usual }): Mark => ({
          kind: 'line', group, x: v.map((_, i) => (start + i * width + until(i)) / 2), y: v, spread: margins, usual,
        })),
        title: (i: number) => {
          if (!compared) return `${describeInstant(start + i * width)} – ${describeInstant(until(i))}`;
          return describeElapsed(i * width, until(i) - start, end - start, compared);
        },
      };
    }
    if (data.plot === 'histogram') {
      const { low, high } = data;
      const bins = data.groups[0]?.values.length ?? 1;
      const edge = (i: number) => low + ((high - low) * i) / bins;
      const highest = extent(data.groups.flatMap((g) => g.values.map((v, i) => v + (g.margins?.[i] ?? 0))))[1];
      return {
        x: [low, high] as [number, number],
        y: [0, highest * 1.05 || 1] as [number, number],
        xLabel: axisOf(HISTOGRAM, request.plot === 'histogram' ? request.attribute : 'fare'),
        yLabel: 'Trips',
        empty: highest === 0,
        marks: data.groups.map(({ group, values, margins }): Mark => ({
          kind: 'bars', group, x: values.map((_, i) => edge(i)), y: values, width: edge(1) - low, spread: margins,
        })),
        title: (i: number) => `${number.format(edge(i))} – ${number.format(edge(i + 1))}`,
      };
    }
    if (data.plot === 'scatter' && request.plot === 'scatter') {
      const wide = ([low, high]: [number, number]): [number, number] => {
        const margin = (high - low) * 0.03 || 0.5;
        return [low - margin, high + margin];
      };
      return {
        x: wide(data.xRange),
        y: wide(data.yRange),
        xLabel: axisOf(SCATTER, request.x),
        yLabel: axisOf(SCATTER, request.y),
        empty: data.total === 0,
        marks: data.groups.map(({ group, x, y }): Mark => ({ kind: 'points', group, x, y })),
        title: () => '',
      };
    }
    return null;
  }, [request, data, compared]);
  // Scatter plots keep their own axes: both are attributes.
  const scale = chart && data.plot !== 'scatter' && !chart.empty ? chart.y : null;
  const [bottom, top] = scale ?? [NaN, NaN];
  useEffect(() => onExtent?.(Number.isNaN(bottom) ? null : [bottom, top]), [onExtent, bottom, top]);
  if (!chart) return null;
  if (chart.empty) return <div className="message">No trips to plot</div>;

  const time = data.plot === 'series';
  return (
    <>
      <Chart
        {...chart}
        y={(scale && yRange) ?? chart.y}
        color={compared ? rangeColor : plotColor}
        name={compared ? (group) => nameRange(compared[group - 1]) : undefined}
        ticks={!time ? undefined : compared
          ? (from, to, count) => elapsedTicks(from - data.start, to - data.start, count, compared).map((t) => ({ ...t, at: t.at + data.start }))
          : timeTicks}
        bands={bands.map((band) => [band.min, band.max])}
        emphasis={emphasis}
        onSelect={time && onRange ? (from, to) => {
          const picked = { start: textAt(from), end: textAt(to) };
          if (picked.start < picked.end) onRange(picked);
        } : request.plot === 'histogram' && onFilter ? (from, to, add) => {
          const cents = (value: number) => Math.round(value * 100) / 100;
          onFilter({ attribute: request.attribute, min: cents(from), max: cents(to) }, add);
        } : undefined}
      />
      {data.plot === 'scatter' && data.drawn < data.total && (
        <span className="sample">Showing {number.format(data.drawn)} of {number.format(data.total)} points</span>
      )}
    </>
  );
}

function extent(values: number[]): [number, number] {
  let [low, high] = [Infinity, -Infinity];
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return values.length ? [low, high] : [0, 0];
}

function Choice({ label, list, value, onChange }: { label: string; list: Attribute[]; value: string; onChange: (name: string) => void }) {
  return (
    <label>
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {list.map((a) => <option key={a.name} value={a.name}>{a.label}</option>)}
      </select>
    </label>
  );
}

/** Applies on Enter or when leaving the field, as on the desktop. */
function Bins({ value, onChange }: { value: number; onChange: (bins: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const apply = () => {
    const bins = Math.min(10_000, Math.max(1, draft === '' ? value : Math.round(Number(draft))));
    setDraft(String(bins));
    if (bins !== value) onChange(bins);
  };
  return (
    <label>
      <span>Num Bins</span>
      <input aria-label="Num Bins"
        type="number" min={1} max={10_000} value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
      />
    </label>
  );
}
