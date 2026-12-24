import { useContext, useState, type ReactNode } from 'react';
import type { HeatMap, References, Routes, Trips } from './api';
import { approx, Dataset, describeUsual, versus, type UsualValue } from './estimate';
import { NEIGHBORHOOD_RAMP, VERSUS_RAMP } from './Neighborhoods';
import { changeOf, FAMILIES, judge, sideOf, type Checked } from './robust';
import type { ViewState } from './view';

const count = new Intl.NumberFormat('en-US');
// The colours of the heat map, from fewer trips to more (server/HeatMap.hpp).
const HEAT = ['#ffdf6d', '#ffb500', '#fa9b00', '#e08500', '#c57000', '#ae5d00', '#9d4f00'];
const ENDS = { pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Pickups and dropoffs' };
const INSIDE = { pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Trips inside' };

/** A colour scale and what its ends stand for: steps where the colours are classes, a ramp where they are continuous. */
function Scale({ colors, steps = false, labels }: { colors: string[]; steps?: boolean; labels: ReactNode[] }) {
  const stops = steps
    ? colors.map((color, i) => `${color} ${(100 * i) / colors.length}% ${(100 * (i + 1)) / colors.length}%`)
    : colors;
  return (
    <div className="scale">
      <i style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} />
      <div>{labels.map((label, i) => <span key={i}>{label}</span>)}</div>
    </div>
  );
}

interface Props {
  view: ViewState;
  trips: Trips | null;
  heat: HeatMap | null;
  most: number | null; // trips of the busiest neighborhood
  routes: Routes | null;
  compared: { usual: UsualValue | null; references: References } | null; // against what is usual, once known
  comparing: boolean;
  nearby: Checked[] | 'asking' | null; // the same asked of queries a little different, once asked for
  onCheck: () => void;
  onChange: (patch: Partial<ViewState>) => void;
}

/**
 * What a map shows: how many trips, how that compares with what is usual, and how to read each layer that is
 * on. It follows the data, and holds the choices that change what the colours mean.
 */
export function Legend({ view, trips, heat, most, routes, compared, comparing, nearby, onCheck, onChange }: Props) {
  const { sampleRate } = useContext(Dataset);
  const [open, setOpen] = useState(true); // closed, it leaves the map free and keeps the count
  const sampled = sampleRate > 1; // then what is shown are estimates of the real trips
  const { type } = view;
  const hidden = trips !== null && trips.drawn < trips.total;
  const thin = (hidden || view.showAll) && (
    <button type="button" className="quiet" onClick={() => onChange({ showAll: !view.showAll })}>{view.showAll ? 'Thin out' : 'Show all'}</button>
  );
  return (
    <aside className="legend" aria-label="Legend" data-open={open}>
      <button
        type="button" className="fold" aria-expanded={open} aria-label={open ? 'Hide the legend' : 'Show the legend'}
        title={open ? 'Hide the legend' : 'Show the legend'} onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d={open ? 'M2.5 7.5l3.5-3.5 3.5 3.5' : 'M2.5 4.5l3.5 3.5 3.5-3.5'} /></svg>
      </button>
      <div className="result">
        <div className="line">
          <strong data-testid="status">
            {!trips ? '…' : sampled ? `${approx(trips.estimate, trips.margin)} trips`
              : hidden ? `Showing ${count.format(trips.drawn)} of ${count.format(trips.total)} trips` : `${count.format(trips.total)} trips`}
          </strong>
          {!sampled && thin}
        </div>
        {open && sampled && trips && (
          <div className="line" title={`The data keeps one trip in ${sampleRate}, taken in order of pickup. Counts are estimates of all the trips, with the range that holds the real number 95 times in 100.`}>
            <span data-testid="sampled">
              {hidden ? `${count.format(trips.drawn)} of ${count.format(trips.total)} in the data drawn` : `${count.format(trips.total)} in the data, 1 in ${sampleRate}`}
            </span>
            {thin}
          </div>
        )}
        {open && comparing && (
          <p
            data-testid="usual"
            title="Against the same selection in the times chosen under Versus. Their usual range is the median and 3.5 robust deviations to each side, so that an odd one among them does not widen it. Above or below is only said when the whole margin is outside that range."
          >
            {!compared || !trips ? '…'
              : !compared.usual ? `No usual value: ${compared.references.used} of ${compared.references.asked} times to compare with have trips`
                : `${versus(trips.estimate, trips.margin, compared.usual).text} · usually ${describeUsual(compared.usual)}`}
          </p>
        )}
        {open && comparing && compared?.usual && trips && (
          nearby === null ? (
            <button
              type="button" className="quiet check" onClick={onCheck}
              title="Asks the same of queries a little different: the regions moved or resized by a tenth, the hours a tenth earlier, later, longer and shorter, and the other times to compare with"
            >
              Does it hold nearby?
            </button>
          ) : nearby === 'asking' ? <span className="holds">Asking the queries nearby…</span> : <Nearby results={nearby} />
        )}
      </div>
      {open && view.showTrips && (
        <div className="entry">
          <span className="key"><i className="dot pickup" />Pickup<i className="dot dropoff" />Dropoff</span>
        </div>
      )}
      {open && view.showHeat && (
        <div className="entry">
          <b>{ENDS[type]} {view.heatRelative ? 'at each spot' : 'per hour'}</b>
          {view.heatRelative ? (
            <div title="Each place against the busiest spot of the map, a square of about 15 m">
              <Scale steps colors={HEAT} labels={['0', <span data-testid="busiest">{heat ? `${approx(heat.busiest, sampled ? undefined : 0)} at the busiest` : '…'}</span>]} />
            </div>
          ) : (
            <div title="A colour stands for the same trips per hour in every map and time: the scale does not stretch to the data">
              <Scale steps colors={HEAT} labels={['fewer', 'more']} />
            </div>
          )}
          <label className="option" title="Colours compare each place with the busiest one, instead of counting trips per hour">
            <input type="checkbox" checked={view.heatRelative} onChange={(e) => onChange({ heatRelative: e.target.checked })} />
            Relative to the busiest place
          </label>
        </div>
      )}
      {open && view.showHoods && (
        <div className="entry">
          {view.hoodFlows ? (
            <>
              <b>Dropoffs of its pickups</b>
              <Scale colors={NEIGHBORHOOD_RAMP} labels={['0', 'most']} />
            </>
          ) : comparing ? (
            <>
              <b>{INSIDE[type]} against usual</b>
              <Scale colors={VERSUS_RAMP} labels={['−100%', 'usual', '+100%']} />
              <span className="marks">
                <span><i className="faint" />within the usual range</span>
                <span><i className="hatch" />too few trips</span>
              </span>
            </>
          ) : (
            <>
              <b>{INSIDE[type]} in each neighborhood</b>
              <Scale colors={NEIGHBORHOOD_RAMP} labels={['0', <span data-testid="most">{most !== null ? approx(most, sampled ? undefined : 0) : '…'}</span>]} />
              {sampled && <span className="marks"><span><i className="hatch" />under 10 trips in the data</span></span>}
            </>
          )}
          <label className="option" title="Point at a neighborhood: the others are coloured by how many of its pickups they receive">
            <input type="checkbox" checked={view.hoodFlows} onChange={(e) => onChange({ hoodFlows: e.target.checked })} />
            Destinations of the one pointed at
          </label>
        </div>
      )}
      {open && view.showRoutes && (
        <div className="entry">
          <b>Taxis along Manhattan’s streets</b>
          <Scale colors={['var(--pickup)', 'var(--dropoff)']} labels={['pickup', 'dropoff']} />
          {routes && (
            <span data-testid="routed">
              Animating {count.format(routes.count)} of {count.format(routes.selected)} trips
              {!!routes.straight && `, ${count.format(routes.straight)} in a straight line`}
            </span>
          )}
          <label className="option" title="Trips with an end off the street map, like those of the airports, in a straight line">
            <input type="checkbox" checked={view.straightRoutes} onChange={(e) => onChange({ straightRoutes: e.target.checked })} />
            Outside Manhattan, in a straight line
          </label>
        </div>
      )}
    </aside>
  );
}

/**
 * What the queries a little different from this one show: each a dot at how far it is from what is usual for
 * it, full when it is outside its usual range. Where the dots agree with the line of the query itself, what the
 * legend says does not hang on where a region or an hour ends.
 */
function Nearby({ results }: { results: Checked[] }) {
  const verdict = judge(results);
  const [itself, ...others] = results;
  const [wide, tall] = [180, 14];
  const x = (change: number) => 4 + ((Math.max(-1, Math.min(1, change)) + 1) / 2) * (wide - 8);
  const own = changeOf(itself);
  return (
    <div className="holds" data-holds={verdict.holds}>
      <p data-testid="holds">{verdict.text}</p>
      {FAMILIES.filter(({ family }) => others.some((each) => each.variant.family === family)).map(({ family, label }) => (
        <div key={family} className="row">
          {label}
          <svg viewBox={`0 0 ${wide} ${tall}`} width={wide} height={tall} role="img" aria-label={`${label}: nearby queries`}>
            <line x1={x(0)} x2={x(0)} y2={tall} className="usual" />
            {own !== null && <line x1={x(own)} x2={x(own)} y2={tall} className="itself" />}
            {others.filter((each) => each.variant.family === family).map((each) => {
              const [side, change] = [sideOf(each), changeOf(each)];
              if (side === null || change === null) return null;
              const percent = `${Math.round(100 * Math.abs(change))}%`;
              return (
                <circle key={each.variant.label} cx={x(change)} cy={tall / 2} r={3.2} data-side={side}>
                  <title>{`${each.variant.label}: ${side === 'within' ? 'within the usual range' : `${percent} ${side} usual`}`}</title>
                </circle>
              );
            })}
          </svg>
        </div>
      ))}
      <div className="row ends"><span /><span><span>−100%</span><span>usual</span><span>+100%</span></span></div>
    </div>
  );
}
