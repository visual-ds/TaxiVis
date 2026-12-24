import type { RegionType } from './regions';

const ENDS: Record<RegionType, string> = { pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Pickups and dropoffs' };

/** The scale has no numbers: a colour adds up the trips of nearby places. */
export function HeatLegend({ ends, relative = false }: { ends: RegionType; relative?: boolean }) {
  return (
    <span className="heat-legend">
      <span>{ENDS[ends]}{relative ? ', by place' : ' per hour'}</span>
      <span>fewer<i />more</span>
    </span>
  );
}
