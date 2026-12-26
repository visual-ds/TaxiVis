import { useContext, useEffect, useMemo, useState } from 'react';
import { fetchPlot, fetchWhy, type Filter, type References, type TimeRange, type Why, type WhyBy, type WhyDimension, type WhyPart } from './api';
import { approx, Dataset, versus, type UsualValue } from './estimate';
import { constraints, type Graph } from './regions';
import { dayOf, describeDay, KIND_DAYS, nameRange, REFERENCES, referenceRanges, type ReferenceKind } from './time';
import { SIDE } from './Unusual';
import { against, changeFrom, namePart, WAYS, waysOpen } from './apart';

const rounded = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const percent = (share: number) => `${share < 0.1 ? Math.round(share * 1000) / 10 : Math.round(share * 100)}%`;
const lower = (text: string) => text[0].toLowerCase() + text.slice(1);
const FEW = 100; // with fewer trips in the data, hardly a part has the ten it takes to say anything of it

interface Props {
  ranges: TimeRange[];
  graph: Graph;
  filters: Filter[];
  reference: ReferenceKind; // what the view is compared with; the weeks around when with nothing
  ready: boolean; // the outlines of the neighborhoods are there, to make a region of one
  back: boolean; // the query came from a row of this list: the one before can be brought back
  onBack: () => void;
  onOpen: (by: WhyBy, part: WhyPart, reference: ReferenceKind) => void; // a part, to add to the query
  onReference: (reference: ReferenceKind) => void; // other times to compare with
  onPoint: (place: number | null) => void; // a row under the pointer, to bring out its neighborhood on the map
  onBusy: (busy: boolean) => void;
}

/**
 * Why the selection is far from what is usual, as far as its own trips can tell: by each way of telling them
 * apart, the parts that changed more, or less, than the whole. A row adds that part to the query, where it can
 * be looked at and changed like any other.
 */
export function WhyList({ ranges, graph, filters, reference, ready, back, onBack, onOpen, onReference, onPoint, onBusy }: Props) {
  const dataset = useContext(Dataset);
  const { years, sampleRate, days } = dataset;
  const kind = reference === 'none' ? 'around' : reference;
  const range = ranges.length === 1 ? ranges[0] : null;
  const compared = useMemo(() => (range ? referenceRanges(range, kind, years, days).map((each) => [each]) : null), [range, kind, years, days]);
  const ways = useMemo(() => waysOpen(graph, filters, dataset), [graph, filters, dataset]);
  const where = useMemo(() => constraints(graph), [graph]);
  const query = range && compared?.length ? JSON.stringify([range, where, filters, compared, ways.filter((way) => !way.closed).map((way) => way.by)]) : null;
  const [result, setResult] = useState<{ query: string; data: Why } | null>(null);
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const [when, regions, limits, others, by] = JSON.parse(query);
    fetchWhy(when, regions, limits, others, by, controller.signal).then(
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

  // What the day was like, and the same selection against the days like it: whether its weather, or its being a
  // holiday, accounts for the difference.
  const info = range && dayOf(range) ? days.get(dayOf(range)!) : undefined;
  const alike = useMemo(
    () => (range && info?.kind && kind !== 'alike' ? referenceRanges(range, 'alike', years, days).map((each) => [each]) : []),
    [range, info, kind, years, days],
  );
  const likeQuery = range && alike.length ? JSON.stringify([range, where, filters, alike]) : null;
  const [like, setLike] = useState<{ query: string; value: number; margin: number | null; usual: UsualValue | null; references: References } | null>(null);
  useEffect(() => {
    if (!likeQuery) return;
    const controller = new AbortController();
    const [when, regions, limits, others] = JSON.parse(likeQuery) as [TimeRange, ReturnType<typeof constraints>, Filter[], TimeRange[][]];
    fetchPlot([when], regions.map((each) => ({ ...each, group: 0 })), limits, false, { plot: 'series', attribute: 'trips', bins: 1, reference: others }, controller.signal)
      .then((data) => {
        if (data.plot !== 'series' || !data.references) return;
        const group = data.groups[0];
        const [median, low, high] = [group?.usual?.median[0], group?.usual?.low[0], group?.usual?.high[0]];
        setLike({
          query: likeQuery, value: group?.values[0] ?? 0, margin: group?.margins?.[0] ?? null,
          usual: median != null && low != null && high != null ? { median, low, high } : null, references: data.references,
        });
      }, () => undefined);
    return () => controller.abort();
  }, [likeQuery]);

  const versusLabel = REFERENCES.find((each) => each.kind === kind)!.label;
  const say = (text: string) => <div className="found"><p className="message">{text}</p></div>;
  if (!range) return say('A recurrent selection has several times: query one of them to ask why it is as it is.');
  if (!compared?.length) return say(`The data has no ${lower(versusLabel)} to compare ${nameRange(range)} with.`);
  if (error) return <div className="found"><p className="message error" role="alert">{error}</p></div>;
  if (!result) return <div className="found" />;
  const { data } = result;
  if (!data.usual) {
    return say(`Only ${data.references.used} of the ${data.references.asked} times to compare ${nameRange(range)} with have trips: too few to say what is usual.`);
  }
  if (!data.trips.data) return say('There are no trips in this selection: nothing in it can be told apart.');

  const whole = versus(data.trips.value, data.trips.margin, data.usual);
  const side = !whole.notable ? 'within' : whole.change < 0 ? 'below' : 'above';
  const answered = new Map(data.dimensions.map((each) => [each.by, each]));
  const most = Math.max(1, ...data.dimensions.flatMap((each) => each.parts.map((part) => Math.abs(part.excess))));
  const found = data.dimensions.reduce((sum, each) => sum + each.found, 0);
  // The times compared with that were days of another kind than this one.
  const others = !info?.kind ? [] : compared.map(([each]) => days.get(each.start.slice(0, 10))?.kind).filter((each) => each && each !== info.kind);
  const likeKnown = like && like.query === likeQuery ? like : null;

  const verdict = (way: (typeof WAYS)[number], closed: string | null, dimension: WhyDimension | undefined) => {
    if (closed) return closed;
    if (!dimension) return '';
    if (dimension.width === 0) return 'Too short, or too long, to tell its hours apart';
    if (dimension.times < data.references.needed) return way.by === 'time' ? 'The clock changes in it, or in the times compared with' : 'Too few times to compare with';
    if (!dimension.found) return `Alike: ${dataset.zones ? way.none.replace('neighborhood', 'zone') : way.none} stands apart`;
    return dimension.found > dimension.parts.length ? `The ${dimension.parts.length} largest of ${dimension.found} apart` : `${dimension.found} apart`;
  };
  return (
    <div className="found" data-list="why" data-stale={busy} onPointerLeave={() => onPoint(null)}>
      <p className="scope">
        <b>{nameRange(range)}</b> · <span data-testid="whole">{lower(whole.text)}</span>, against {lower(versusLabel)}.{' '}
        {found ? 'The parts of it that changed more, or less, than the whole:'
          : data.trips.data < FEW ? `No part of it stands apart, but with ${data.trips.data} ${data.trips.data === 1 ? 'trip' : 'trips'} in the data little could.`
            : 'No part of it changed more, or less, than the whole: whatever it is, it is alike all over.'}
        {info && describeDay(info) && (
          <span className="like" data-testid="like">
            <span>
              {describeDay(info)}.
              {others.length > 0 && ` Of the ${compared.length} times compared with, ${others.length} ${others.length === 1 ? 'was' : 'were'} not ${KIND_DAYS[info.kind!]}.`}
              {info.kind && kind !== 'alike' && (
                alike.length < data.references.needed ? ` The data has too few ${KIND_DAYS[info.kind]} like it to compare it with.`
                  : !likeKnown ? ' …'
                    : !likeKnown.usual ? ` Too few of the ${KIND_DAYS[info.kind]} like it have trips to compare it with.`
                      : ` Against ${likeKnown.references.used} ${KIND_DAYS[info.kind]} like it: ${lower(versus(likeKnown.value, likeKnown.margin, likeKnown.usual).text)}.`
              )}
            </span>
            {info.kind && kind !== 'alike' && alike.length >= data.references.needed && (
              <button type="button" className="quiet" title={REFERENCES.find((each) => each.kind === 'alike')!.title} onClick={() => onReference('alike')}>
                Compare with those
              </button>
            )}
          </span>
        )}
        {back && (
          <span className="count">
            <span>This query came from a row of this list.</span>
            <button type="button" title="The query as it was before that row was added to it" onClick={onBack}>Back</button>
          </span>
        )}
      </p>
      <div className="axis" aria-hidden="true">
        <span><i className="whole" />the whole<i className="part" />a part</span>
        <span><span>−100%</span><span>usual</span><span>+100%</span></span>
        <span>trips of usual</span>
      </div>
      {WAYS.filter((way) => ways.some((each) => each.by === way.by)).map((way) => {
        const closed = ways.find((each) => each.by === way.by)!.closed;
        const dimension = answered.get(way.by);
        return (
          <section key={way.by} aria-label={way.label} data-closed={!!closed}>
            <h3>{way.label}<small data-testid={`why-${way.by}`}>{verdict(way, closed, dimension)}</small></h3>
            {!closed && dimension && dimension.parts.length > 0 && (
              <ol>
                {dimension.parts.map((part) => {
                  const name = namePart(way.by, part, range, dataset.services?.map((each) => each.id));
                  const away = part.trips - part.usual.median;
                  const own = changeFrom(part.trips, part.usual.median);
                  const sign = away < 0 ? '−' : '+';
                  const can = part.place === undefined || ready;
                  const tone = SIDE[away < 0 ? 'below' : 'above'];
                  return (
                    <li
                      key={name} onClick={() => can && onOpen(way.by, part, kind)} onPointerEnter={() => onPoint(part.place ?? null)}
                      title={`${approx(part.trips, sampleRate > 1 ? part.margin : 0)} trips; usually ≈ ${rounded.format(part.usual.median)} (${rounded.format(part.usual.low)} to ${rounded.format(part.usual.high)}). ${percent(part.share)} of the trips of the selection; usually ${percent(part.usualShare.median)} (${percent(part.usualShare.low)} to ${percent(part.usualShare.high)})`}
                    >
                      <span className="what">
                        <button
                          type="button" disabled={!can} onFocus={() => onPoint(part.place ?? null)}
                          onClick={(event) => { event.stopPropagation(); onOpen(way.by, part, kind); }}
                        >
                          {name}
                        </button>
                        <small>{against(part, side)}</small>
                      </span>
                      <Against own={own} whole={whole.change} color={tone} />
                      <span className="much">
                        <b>{own === null ? `${sign}${rounded.format(Math.abs(away))}` : `${sign}${Math.round(100 * Math.abs(own))}%`}</b>
                        <small>{compact.format(part.trips)} of {compact.format(part.usual.median)}</small>
                        <span className="bar"><i style={{ width: `${(100 * Math.abs(part.excess)) / most}%`, background: tone }} /></span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * A part against the whole: where each is from what is usual for it, from all its trips gone to twice as many.
 * The line is the whole selection; the dot, the part.
 */
function Against({ own, whole, color }: { own: number | null; whole: number; color: string }) {
  const [wide, tall] = [108, 22];
  const x = (change: number) => 5 + ((Math.max(-1, Math.min(1, change)) + 1) / 2) * (wide - 10);
  return (
    <svg viewBox={`0 0 ${wide} ${tall}`} width={wide} height={tall} aria-hidden="true">
      <line x1={x(-1)} x2={x(1)} y1={tall / 2} y2={tall / 2} className="scale" />
      <line x1={x(0)} x2={x(0)} y1={3} y2={tall - 3} className="usual" />
      <line x1={x(whole)} x2={x(whole)} y1={1} y2={tall - 1} className="whole" />
      {own !== null && <circle cx={x(own)} cy={tall / 2} r={4} fill={color} />}
    </svg>
  );
}
