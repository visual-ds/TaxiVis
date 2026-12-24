import { createContext } from 'react';

/** What the client needs to know of the data as a whole. */
export interface DatasetInfo {
  sampleRate: number; // the data keeps one trip in so many; 1 when it has them all
  cardTips: boolean; // tips are only recorded for card trips
}
export const Dataset = createContext<DatasetInfo>({ sampleRate: 1, cardTips: false });

/**
 * An estimate with the half of its 95% interval, both rounded to what the margin can tell:
 * "≈ 162,000 ± 7,000". Without a margin the value is exact; with an unknown one, only "≈".
 */
export function approx(value: number, margin: number | null | undefined): string {
  if (!margin) {
    const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
    return margin === 0 ? plain : `≈ ${plain}`;
  }
  // Two figures of the margin, and no finer than a cent.
  const unit = Math.max(0.01, 10 ** (Math.floor(Math.log10(margin)) - 1));
  const digits = Math.max(0, -Math.round(Math.log10(unit)));
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const round = (n: number) => Math.round(n / unit) * unit;
  return `≈ ${format.format(round(value))} ± ${format.format(round(margin))}`;
}
