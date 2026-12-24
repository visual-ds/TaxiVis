import { useContext, useEffect, useMemo, useState } from 'react';
import { fetchSimilar, type Similar, type SimilarDay, type TimeRange } from './api';
import { Dataset } from './estimate';
import type { RegionType } from './regions';
import { describeDay, nameRange, textAt, wholeDays } from './time';

const MOST_DAYS = 7; // the server's limit
const MOST_COMPARED = 9; // with the day itself, what the exploration shows at once
const ENDS = { pickup: 'pickups', dropoff: 'dropoffs', either: 'pickups and dropoffs' };
const count = new Intl.NumberFormat('en-US');
const rounded = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const share = (part: number) => `${Math.round(100 * part)}%`;

interface Props {
  ranges: TimeRange[];
  type: RegionType; // which end of the trips is counted
  onOpen: (range: TimeRange) => void;
  onExplore: (periods: TimeRange[]) => void; // the day and those like it, side by side
  onBusy: (busy: boolean) => void;
}

/**
 * Days like this one: the days of the data whose trips are most like those of the day in view, neighborhood by
 * neighborhood and hour by hour. A row queries that day.
 */
export function SimilarList({ ranges, type, onOpen, onExplore, onBusy }: Props) {
  const { sampleRate, days } = useContext(Dataset);
  const scope = useMemo(() => (ranges.length === 1 ? wholeDays(ranges[0]) : null), [ranges]);
  const query = scope && scope.count <= MOST_DAYS ? JSON.stringify([scope.days, type]) : null;
  const [result, setResult] = useState<{ query: string; data: Similar } | null>(null);
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const [days, ends] = JSON.parse(query);
    fetchSimilar(days, ends, controller.signal).then(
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

  const say = (text: string) => <div className="unusual"><p className="message">{text}</p></div>;
  if (!scope) return say('A recurrent selection has several times: query one of them to see the days like it.');
  if (scope.count > MOST_DAYS) return say('Query a week or less to see the days like it.');
  if (error) return <div className="unusual"><p className="message error" role="alert">{error}</p></div>;
  if (!result) return <div className="unusual" />;
  const { data } = result;
  const day = nameRange(scope.days);
  if (!data.trips) return say(`The data has no trips in ${day}.`);
  if (!data.days.length) return say(`The data has no other days to compare ${day} with.`);

  const span = (start: number) => ({ start: textAt(start), end: textAt(start + data.hours * 3600) });
  const top = Math.max(1, ...data.series, ...data.days.flatMap((each) => each.series));
  return (
    <div className="unusual similar" data-stale={busy}>
      <table>
        <caption>
          <b>Days like {day}</b> · by the {ENDS[type]} they have in common in each neighborhood and hour · every trip, whatever the regions and filters
          <span>
            <span data-testid="alike" className="count">The {data.days.length} most alike of {count.format(data.looked)}</span>
            <button
              type="button" title="Heat maps and plots of this day and the most alike, side by side"
              onClick={() => onExplore([scope.days, ...data.days.slice(0, MOST_COMPARED).map((each) => span(each.start))])}
            >
              Explore them
            </button>
          </span>
        </caption>
        <thead>
          <tr>
            <th>Day</th><th className="spark">The city hour by hour, over this day’s</th><th className="number">Trips</th>
            <th className="number usually">Against this day</th>
            <th className="number" title={`The share of trips the two days have in common. Two samples of this same day would have ${share(data.ceiling)}: the mark on each bar.`}>In common</th>
          </tr>
        </thead>
        <tbody>
          {data.days.map((each) => {
            const more = each.trips / data.trips - 1;
            return (
              <tr key={each.start} onClick={() => onOpen(span(each.start))}>
                <th scope="row">
                  <button type="button" title="Query this day" onClick={(event) => { event.stopPropagation(); onOpen(span(each.start)); }}>{nameRange(span(each.start))}</button>
                  {data.hours <= 24 && <small>{describeDay(days.get(textAt(each.start).slice(0, 10)))}</small>}
                </th>
                <td className="spark"><Spark own={data.series} other={each} top={top} /></td>
                <td className="number">{sampleRate > 1 ? '≈ ' : ''}{rounded.format(each.trips)}</td>
                <td className="number usually">{Math.abs(more) < 0.005 ? 'the same' : `${more < 0 ? '−' : '+'}${Math.round(100 * Math.abs(more))}%`}</td>
                <td className="number away">
                  <span className="bar"><i style={{ width: share(each.alike) }} /><u style={{ left: share(data.ceiling) }} /></span>
                  {share(each.alike)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A day hour by hour, as a line over the shape of the day it is compared with. */
function Spark({ own, other, top }: { own: number[]; other: SimilarDay; top: number }) {
  const [wide, tall] = [168, 24];
  const x = (hour: number) => ((hour + 0.5) / own.length) * wide;
  const y = (trips: number) => tall - 1 - (trips / top) * (tall - 2);
  const line = (series: number[]) => series.map((trips, hour) => `${x(hour)} ${y(trips)}`).join('L');
  return (
    <svg viewBox={`0 0 ${wide} ${tall}`} width={wide} height={tall} aria-hidden="true">
      <path fill="#16191d" fillOpacity={0.14} d={`M${x(0)} ${tall}L${line(own)}L${x(own.length - 1)} ${tall}Z`} />
      <path fill="none" stroke="#16191d" strokeWidth={1.2} strokeLinejoin="round" d={`M${line(other.series)}`} />
    </svg>
  );
}
