import { useContext, useState, type ReactNode } from 'react';
import type { HeatMap, Routes } from './api';
import { approx, Dataset } from './estimate';
import { NEIGHBORHOOD_RAMP, VERSUS_RAMP } from './Neighborhoods';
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
  heat: HeatMap | null;
  most: number | null; // trips of the busiest neighborhood
  routes: Routes | null;
  comparing: boolean; // the neighborhoods are coloured against what is usual
  onChange: (patch: Partial<ViewState>) => void;
}

/**
 * How to read what a map draws: a colour scale for each layer that is on, with numbers that follow the data and
 * the choices that change what the colours mean. What the selection amounts to is said in the summary.
 */
export function Legend({ view, heat, most, routes, comparing, onChange }: Props) {
  const { sampleRate, zones } = useContext(Dataset);
  const place = zones ? 'zone' : 'neighborhood';
  const [open, setOpen] = useState(true); // closed, it leaves the map free
  const sampled = sampleRate > 1; // then what is shown are estimates of the real trips
  const { type } = view;
  if (!view.showTrips && !view.showHeat && !view.showHoods && !view.showRoutes) return null; // nothing to read
  return (
    <aside className="legend" aria-label="Legend" data-open={open}>
      <button
        type="button" className="fold" aria-expanded={open} aria-label={open ? 'Hide the legend' : 'Show the legend'}
        title={open ? 'Hide the legend' : 'Show the legend'} onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d={open ? 'M2.5 7.5l3.5-3.5 3.5 3.5' : 'M2.5 4.5l3.5 3.5 3.5-3.5'} /></svg>
      </button>
      {!open && <b className="folded">Legend</b>}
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
              <b>{INSIDE[type]} in each {place}</b>
              <Scale colors={NEIGHBORHOOD_RAMP} labels={['0', <span data-testid="most">{most !== null ? approx(most, sampled ? undefined : 0) : '…'}</span>]} />
              {sampled && <span className="marks"><span><i className="hatch" />under 10 trips in the data</span></span>}
            </>
          )}
          <label className="option" title={`Point at a ${place}: the others are coloured by how many of its pickups they receive`}>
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
