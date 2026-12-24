import type { RegionType } from './regions';

const ENDS: Record<RegionType, string> = { pickup: 'Pickups', dropoff: 'Dropoffs', either: 'Pickups and dropoffs' };

/** The scale has no numbers: a colour adds up the trips of nearby places. */
export function HeatLegend({ ends }: { ends: RegionType }) {
  return (
    <span className="heat-legend">
      <span>{ENDS[ends]} per hour</span>
      <span>fewer<i />more</span>
    </span>
  );
}
