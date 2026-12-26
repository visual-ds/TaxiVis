import { useContext, useEffect, useMemo, useState } from 'react';
import { fetchUnusual, type TimeRange, type Unusual, type UnusualStretch } from './api';
import { approx, Dataset } from './estimate';
import type { RegionType } from './regions';
import { nameRange, REFERENCES, referenceRanges, textAt, wholeDays, type ReferenceKind } from './time';

const MOST_DAYS = 31; // the server's limit
const ENDS = { pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Pickups and dropoffs' };
// The ends of the scale of the neighborhoods against usual: fewer trips, and more.
export const SIDE = { below: '#8c510a', above: '#01665e' };
const rounded = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });

interface Props {
  ranges: TimeRange[];
  type: RegionType; // which end of the trips is counted
  reference: ReferenceKind; // what the view is compared with; the weeks around when with nothing
  ready: boolean; // the outlines of the neighborhoods are there, to make a region of one
  onOpen: (stretch: UnusualStretch, reference: ReferenceKind) => void;
  onPoint: (place: number | null) => void; // a row under the pointer, to bring out its neighborhood on the map
  onBusy: (busy: boolean) => void;
}

/**
 * Where to look: the neighborhoods and hours of the days in view whose trips are far from what is usual, the
 * largest differences first. A row opens that place and time as a query.
 */
export function UnusualList({ ranges, type, reference, ready, onOpen, onPoint, onBusy }: Props) {
  const { years, sampleRate, days, zones } = useContext(Dataset);
  const place = zones ? 'zone' : 'neighborhood';
  const kind = reference === 'none' ? 'around' : reference;
  // The whole days of the range: the list stays while an hour of them is looked into.
  const scope = useMemo(() => (ranges.length === 1 ? wholeDays(ranges[0]) : null), [ranges]);
  const compared = useMemo(
    () => (scope && scope.count <= MOST_DAYS ? referenceRanges(scope.days, kind, years, days).map((range) => [range]) : null),
    [scope, kind, years, days],
  );
  const query = compared?.length ? JSON.stringify([scope!.days, type, compared]) : null;
  const [result, setResult] = useState<{ query: string; data: Unusual } | null>(null);
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const [days, ends, others] = JSON.parse(query);
    fetchUnusual(days, ends, others, controller.signal).then(
      (data) => setResult({ query, data }),
      (reason: Error) => {
        if (!controller.signal.aborted) setFailure({ query, message: reason.message });
      },
    );
    return () => controller.abort();
  }, [query]);
  const error = query && failure?.query === query ? failure.message : null;
  const busy = !!query && !error && result?.query !== query;
  useEffect(() => onBusy(busy), [onBusy, busy]);
  useEffect(() => () => onPoint(null), [onPoint]); // nothing stays brought out when the list goes

  const against = REFERENCES.find((each) => each.kind === kind)!.label.toLowerCase();
  const say = (text: string) => <div className="found"><p className="message">{text}</p></div>;
  if (!scope) return say('A recurrent selection has several times: query one of them to see what stands out in it.');
  if (scope.count > MOST_DAYS) return say('Query a month or less to see what stands out in it.');
  if (!compared?.length) return say(`The data has no ${against} to compare ${nameRange(scope.days)} with.`);
  if (error) return <div className="found"><p className="message error" role="alert">{error}</p></div>;
  if (!result) return <div className="found" />;
  const { data } = result;
  const day = nameRange(scope.days);
  if (data.clock) return say(`The clock changes in ${day}: its hours are not those of other weeks. Query the days before or after it.`);
  if (data.references.used < data.references.needed) {
    return say(`Only ${data.references.used} of the ${data.references.asked} times to compare ${day} with have trips: too few to say what is usual.`);
  }
  if (!data.stretches.length) {
    return say(`Nothing stands out in ${day}: no ${place} is far from its usual ${ENDS[type].toLowerCase()} for any stretch of it, against ${against}.`);
  }

  const most = Math.max(...data.stretches.map((each) => Math.abs(each.trips - each.usual.median)));
  // Hours are whole: "8 AM – 8 PM", with the day when there are several.
  const at = (time: string, options: Intl.DateTimeFormatOptions) => new Date(`${time}Z`).toLocaleString('en-US', { timeZone: 'UTC', ...options });
  const clock = (time: string) => at(time, { hour: 'numeric' });
  const date = (time: string) => at(time, { weekday: 'short', day: 'numeric' });
  const when = (stretch: UnusualStretch) => {
    const [start, end] = [textAt(stretch.start), textAt(stretch.end)];
    if (start === scope.days.start && end === scope.days.end) return scope.count === 1 ? 'All day' : `All ${scope.count} days`;
    if (scope.count === 1) return `${clock(start)} – ${clock(end)}`;
    return start.slice(0, 10) === end.slice(0, 10) ? `${date(start)}, ${clock(start)} – ${clock(end)}` : `${date(start)}, ${clock(start)} – ${date(end)}, ${clock(end)}`;
  };
  const full = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
  return (
    <div className="found" data-list="unusual" data-stale={busy} onPointerLeave={() => onPoint(null)}>
      <p className="scope">
        <b>{day}</b> · {ENDS[type].toLowerCase()} by {place}, against {against}, of every trip whatever the regions and filters. A row queries it.
        <span data-testid="stretches" className="count">
          {data.found > data.stretches.length ? `The ${data.stretches.length} largest of ${data.found} differences` : `${data.found} ${data.found === 1 ? 'difference' : 'differences'}, the largest first`}
        </span>
      </p>
      <ol>
        {data.stretches.map((stretch) => {
          const away = stretch.trips - stretch.usual.median;
          const side = away < 0 ? 'below' : 'above';
          const sign = away < 0 ? '−' : '+';
          return (
            <li
              key={`${stretch.place} ${stretch.ends} ${stretch.start}`} onClick={() => ready && onOpen(stretch, kind)} onPointerEnter={() => onPoint(stretch.place)}
              title={`${approx(stretch.trips, sampleRate > 1 ? stretch.margin : 0)} trips; usually ≈ ${full.format(stretch.usual.median)} (${full.format(stretch.usual.low)} to ${full.format(stretch.usual.high)})`}
            >
              <span className="what">
                <button
                  type="button" disabled={!ready} onFocus={() => onPoint(stretch.place)}
                  onClick={(event) => { event.stopPropagation(); onOpen(stretch, kind); }}
                >
                  {type === 'either' && <i className={`dot ${stretch.ends}`} title={ENDS[stretch.ends]} />}{stretch.name}
                </button>
                <small>{when(stretch)}</small>
              </span>
              <Spark stretch={stretch} from={(stretch.start - data.start) / 3600} to={(stretch.end - data.start) / 3600} color={SIDE[side]} />
              <span className="much">
                <b>{stretch.usual.median >= 1 ? `${sign}${Math.round((100 * Math.abs(away)) / stretch.usual.median)}%` : `${sign}${rounded.format(Math.abs(away))}`}</b>
                <small>{compact.format(stretch.trips)} of {compact.format(stretch.usual.median)}</small>
                <span className="bar"><i style={{ width: `${(100 * Math.abs(away)) / most}%`, background: SIDE[side] }} /></span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A neighborhood hour by hour over the days in view: its trips over the band of what is usual, with the stretch brought out. */
function Spark({ stretch, from, to, color }: { stretch: UnusualStretch; from: number; to: number; color: string }) {
  const [wide, tall] = [108, 26];
  const { values, low, high } = stretch.series;
  const top = Math.max(1, ...values, ...high.map((each) => each ?? 0));
  const x = (hour: number) => ((hour + 0.5) / values.length) * wide;
  const y = (trips: number) => tall - 1 - (trips / top) * (tall - 2);
  // The band breaks where what is usual is not known.
  const runs: number[][] = [];
  high.forEach((each, hour) => {
    if (each === null || low[hour] === null) return;
    if (runs.length && runs[runs.length - 1].at(-1) === hour - 1) runs[runs.length - 1].push(hour);
    else runs.push([hour]);
  });
  return (
    <svg viewBox={`0 0 ${wide} ${tall}`} width={wide} height={tall} aria-hidden="true">
      <rect x={(from / values.length) * wide} width={((to - from) / values.length) * wide} height={tall} fill={color} fillOpacity={0.16} />
      {runs.map((run) => (
        <path
          key={run[0]} fill="#16191d" fillOpacity={0.14}
          d={`M${run.map((hour) => `${x(hour)} ${y(high[hour]!)}`).join('L')}L${[...run].reverse().map((hour) => `${x(hour)} ${y(low[hour]!)}`).join('L')}Z`}
        />
      ))}
      <path fill="none" stroke="#16191d" strokeWidth={1.2} strokeLinejoin="round" d={`M${values.map((trips, hour) => `${x(hour)} ${y(trips)}`).join('L')}`} />
    </svg>
  );
}
