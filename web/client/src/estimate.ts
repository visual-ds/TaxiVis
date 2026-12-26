import { createContext } from 'react';
import type { DayInfo } from './api';

/** What the client needs to know of the data as a whole. */
export interface DatasetInfo {
  trips: number; // in the data
  sampleRate: number; // the data keeps one trip in so many; 1 when it has them all
  cardTips: boolean; // tips are only recorded for card trips
  years: number[]; // with trips
  firstDay?: string; // the first and the last day with trips, "2025-01-05"
  lastDay?: string;
  neighborhoods?: boolean; // the server has their outlines, and so what is listed by neighborhood
  days: ReadonlyMap<string, DayInfo>; // what each day was like, by its date
  weather: boolean; // the weather of the days is known
  zones?: boolean; // the trips are known by zone, not by point: nothing is drawn of where in a zone
  services?: { id: number; name: string }[]; // of those trips, when they are of several
}
export const Dataset = createContext<DatasetInfo>({ trips: 0, sampleRate: 1, cardTips: false, years: [], days: new Map(), weather: false });

/**
 * An estimate with the half of its 95% interval, both rounded to what the margin can tell:
 * "≈ 162,000 ± 7,000". Without a margin the value is exact; with an unknown one, only "≈".
 */
export function approx(value: number, margin: number | null | undefined): string {
  if (!margin) {
    const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
    return margin === 0 ? plain : `≈ ${plain}`;
  }
  // Two figures of the margin, and no finer than a cent; nor than one, for what runs to the hundreds, as trips do.
  const unit = Math.max(Math.abs(value) >= 100 ? 1 : 0.01, 10 ** (Math.floor(Math.log10(margin)) - 1));
  const digits = Math.max(0, -Math.round(Math.log10(unit)));
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const round = (n: number) => Math.round(n / unit) * unit;
  return `≈ ${format.format(round(value))} ± ${format.format(round(margin))}`;
}

/** What a value usually is: the median of comparable periods and the range an ordinary one stays in. */
export interface UsualValue {
  median: number;
  low: number;
  high: number;
}

const rounded = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });

/** "≈ 436,000 (414,000 to 449,000)". */
export function describeUsual(usual: UsualValue): string {
  return `≈ ${rounded.format(usual.median)} (${rounded.format(usual.low)} to ${rounded.format(usual.high)})`;
}

/**
 * How a value stands against what is usual. It is only said to be above or below when its whole interval is
 * outside the usual range; anything closer could be chance.
 */
export function versus(value: number, margin: number | null | undefined, usual: UsualValue): { text: string; notable: boolean; change: number } {
  const change = usual.median ? (value - usual.median) / usual.median : value ? 1 : 0;
  const doubt = margin ?? 0;
  const [below, above] = [value + doubt < usual.low, value - doubt > usual.high];
  const percent = usual.median ? `${Math.round(Math.abs(change) * 100)}% ` : '';
  if (below) return { text: `${percent}below usual`, notable: true, change };
  if (above) return { text: `${percent}above usual`, notable: true, change };
  return { text: 'Within the usual range', notable: false, change };
}
