import { approx, describeUsual, versus } from './estimate';
import type { UsualSeries } from './api';
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';

type Range = [low: number, high: number];

/** `spread` is half the 95% interval of each value: null when it cannot be told, absent when the values are exact. */
export type Mark =
  | { kind: 'line' | 'points'; group: number; x: number[]; y: number[]; spread?: (number | null)[]; usual?: UsualSeries } // what a line usually is
  | { kind: 'bars'; group: number; x: number[]; y: number[]; width: number; spread?: (number | null)[] }; // x is the left edge

export interface Tick {
  at: number;
  lines: string[];
}

interface Props {
  x: Range;
  y: Range;
  xLabel: string;
  yLabel: string;
  marks: Mark[];
  color: (group: number) => string;
  name?: (group: number) => string; // for the tooltip, instead of the vertical axis
  title: (index: number) => string; // of a position of the lines or bars
  ticks?: (from: number, to: number, count: number) => Tick[]; // of the horizontal axis
  emphasis?: number; // a group to bring out from the others
  bands?: [from: number | undefined, to: number | undefined][]; // horizontal ranges to mark, open without a number
  /** With it, dragging picks a horizontal range; without it, dragging pans. The wheel zooms. */
  onSelect?: (from: number, to: number, add: boolean) => void; // `add` when Shift was held
}

const MARGIN = { left: 74, right: 34, top: 10, bottom: 42 };
const RADIUS = 3;

function roundTicks([low, high]: Range, count: number): Tick[] {
  const raw = (high - low) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw * 0.999)!;
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const ticks: Tick[] = [];
  for (let n = Math.ceil(low / step - 1e-9) + 0; /* not -0 */ n * step <= high + step * 1e-9; ++n) ticks.push({ at: n * step, lines: [format.format(n * step)] });
  return ticks;
}

export function Chart(props: Props) {
  const { x, y, xLabel, yLabel, marks, color, name, title, ticks, bands, emphasis, onSelect } = props;
  const clip = useId();
  const box = useRef<SVGSVGElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<{ of: Mark[]; x: Range; y: Range } | null>(null); // after zooming
  const [pointer, setPointer] = useState<[number, number] | null>(null);
  const [drag, setDrag] = useState<{ from: [number, number]; x: Range; y: Range } | null>(null);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  // New data starts without zoom.
  const zoomed = view?.of === marks ? view : null;
  const xRange = zoomed?.x ?? x;
  const yRange = zoomed?.y ?? y;
  const [width, height] = [Math.max(1, size.width - MARGIN.left - MARGIN.right), Math.max(1, size.height - MARGIN.top - MARGIN.bottom)];
  const toX = (value: number) => MARGIN.left + ((value - xRange[0]) / (xRange[1] - xRange[0])) * width;
  const toY = (value: number) => MARGIN.top + height - ((value - yRange[0]) / (yRange[1] - yRange[0])) * height;
  const fromX = (pixel: number) => xRange[0] + ((pixel - MARGIN.left) / width) * (xRange[1] - xRange[0]);
  const fromY = (pixel: number) => yRange[0] + ((MARGIN.top + height - pixel) / height) * (yRange[1] - yRange[0]);
  const inside = (pixel: number) => Math.min(MARGIN.left + width, Math.max(MARGIN.left, pixel));
  const scatter = marks[0]?.kind === 'points';

  useEffect(() => {
    const element = box.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const factor = Math.exp(Math.max(-100, Math.min(100, event.deltaY)) * 0.004);
      const around = (range: Range, centre: number): Range => [centre + (range[0] - centre) * factor, centre + (range[1] - centre) * factor];
      setView({
        of: marks,
        x: around(xRange, fromX(inside(event.clientX - bounds.left))),
        y: scatter ? around(yRange, fromY(event.clientY - bounds.top)) : yRange, // bars keep their baseline
      });
    };
    element.addEventListener('wheel', wheel, { passive: false }); // React's are passive
    return () => element.removeEventListener('wheel', wheel);
  });

  useLayoutEffect(() => {
    const surface = canvas.current;
    if (!surface || !size.width) return;
    const ratio = window.devicePixelRatio || 1;
    surface.width = size.width * ratio;
    surface.height = size.height * ratio;
    const context = surface.getContext('2d')!;
    context.scale(ratio, ratio);
    context.beginPath();
    context.rect(MARGIN.left, MARGIN.top, width, height);
    context.clip();
    for (const mark of marks) {
      if (mark.kind !== 'points') continue;
      context.fillStyle = color(mark.group);
      const faded = emphasis !== undefined && mark.group !== emphasis;
      context.globalAlpha = faded ? 0.03 : mark.group < 0 ? 0.15 : 0.3; // overlaps show the density
      mark.x.forEach((value, i) => {
        context.beginPath();
        context.arc(toX(value), toY(mark.y[i]), RADIUS, 0, 7);
        context.fill();
      });
    }
  }, [marks, size, emphasis, xRange[0], xRange[1], yRange[0], yRange[1]]);

  const place = (event: PointerEvent): [number, number] => {
    const bounds = box.current!.getBoundingClientRect();
    return [event.clientX - bounds.left, event.clientY - bounds.top];
  };
  const move = (event: PointerEvent) => {
    const at = place(event);
    setPointer(at);
    if (!drag || onSelect) return;
    const shift = (range: Range, by: number): Range => [range[0] + by, range[1] + by];
    setView({
      of: marks,
      x: shift(drag.x, ((drag.from[0] - at[0]) / width) * (drag.x[1] - drag.x[0])),
      y: scatter ? shift(drag.y, ((at[1] - drag.from[1]) / height) * (drag.y[1] - drag.y[0])) : drag.y,
    });
  };
  const up = (event: PointerEvent) => {
    setDrag(null);
    if (!drag || !onSelect) return;
    const [a, b] = [inside(drag.from[0]), inside(place(event)[0])].sort((p, q) => p - q);
    if (b - a >= 4) onSelect(fromX(a), fromX(b), event.shiftKey);
  };

  const over = pointer && !drag && pointer[0] >= MARGIN.left && pointer[0] <= MARGIN.left + width && pointer[1] <= MARGIN.top + height ? pointer : null;
  const tip = over && describe(over);

  function describe(at: [number, number]): { x: number; y: number; body: ReactNode; mark: ReactNode } | null {
    const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
    if (scatter) {
      let best = { distance: 12, x: 0, y: 0, group: 0 };
      for (const mark of marks) {
        mark.x.forEach((value, i) => {
          const distance = Math.hypot(toX(value) - at[0], toY(mark.y[i]) - at[1]);
          if (distance < best.distance) best = { distance, x: value, y: mark.y[i], group: mark.group };
        });
      }
      if (best.distance === 12) return null;
      const [px, py] = [toX(best.x), toY(best.y)];
      return {
        x: px,
        y: py,
        body: <>{name && <p>{name(best.group)}</p>}<div><strong>{format.format(best.x)}</strong>{xLabel}</div><div><strong>{format.format(best.y)}</strong>{yLabel}</div></>,
        mark: <circle cx={px} cy={py} r={RADIUS + 2} fill="none" stroke="#1d2329" strokeWidth={1.5} />,
      };
    }
    const first = marks[0];
    if (!first) return null;
    const value = fromX(at[0]);
    const index = first.kind === 'bars'
      ? first.x.findLastIndex((left) => left <= value)
      : first.x.reduce((best, position, i) => (Math.abs(position - value) < Math.abs(first.x[best] - value) ? i : best), 0);
    if (index < 0 || (first.kind === 'bars' && value > first.x[index] + first.width)) return null;
    const px = toX(first.x[index]);
    return {
      x: at[0],
      y: at[1],
      body: (
        <>
          <p>{title(index)}</p>
          {marks.map((mark) => (
            <div key={mark.group}><i style={{ background: color(mark.group) }} /><strong>{mark.spread ? approx(mark.y[index], mark.spread[index]) : format.format(mark.y[index])}</strong>{name ? name(mark.group) : yLabel}
              {mark.spread && mark.spread[index] === null && <small> · too few trips to tell</small>}
              {mark.kind === 'line' && mark.usual && (() => {
                const [median, low, high] = [mark.usual.median[index], mark.usual.low[index], mark.usual.high[index]];
                if (median === null || low === null || high === null) return <small><br />no usual value: too few comparable periods</small>;
                const usual = { median, low, high };
                return <small><br />{versus(mark.y[index], mark.spread?.[index], usual).text} · usually {describeUsual(usual)}</small>;
              })()}
            </div>
          ))}
        </>
      ),
      mark: first.kind === 'bars'
        ? <rect x={px} y={MARGIN.top} width={toX(first.x[index] + first.width) - px} height={height} fill="#1d2329" fillOpacity={0.07} />
        : (
          <>
            <line x1={px} x2={px} y1={MARGIN.top} y2={MARGIN.top + height} className="axis" />
            {marks.map((mark) => <circle key={mark.group} cx={px} cy={toY(mark.y[index])} r={4} fill={color(mark.group)} stroke="#fff" strokeWidth={2} />)}
          </>
        ),
    };
  }

  const xCount = Math.max(1, Math.floor(width / 90));
  const xTicks = ticks ? ticks(xRange[0], xRange[1], xCount) : roundTicks(xRange, xCount);
  const yTicks = roundTicks(yRange, Math.max(1, Math.floor(height / 32)));
  return (
    <>
      {scatter && <canvas ref={canvas} />}
      <svg
        ref={box}
        role="img"
        aria-label={[yLabel, xLabel].filter(Boolean).join(' by ')}
        style={{ cursor: onSelect ? 'crosshair' : drag ? 'grabbing' : 'grab' }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({ from: place(event), x: xRange, y: yRange });
        }}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setPointer(null)}
        onDoubleClick={() => setView(null)}
      >
        <clipPath id={clip}><rect x={MARGIN.left} y={0} width={width} height={MARGIN.top + height + 1} /></clipPath>
        {yTicks.map((tick) => (
          <g key={tick.at}>
            <line className="grid" x1={MARGIN.left} x2={MARGIN.left + width} y1={toY(tick.at)} y2={toY(tick.at)} />
            <text x={MARGIN.left - 8} y={toY(tick.at)} dy="0.35em" textAnchor="end">{tick.lines[0]}</text>
          </g>
        ))}
        <line className="axis" x1={MARGIN.left} x2={MARGIN.left + width} y1={MARGIN.top + height} y2={MARGIN.top + height} />
        {xTicks.map((tick) => (
          <g key={tick.at} transform={`translate(${toX(tick.at)} ${MARGIN.top + height})`}>
            <line className="axis" y2={4} />
            {tick.lines.map((line, i) => <text key={i} y={16 + 13 * i} textAnchor="middle">{line}</text>)}
          </g>
        ))}
        {xLabel && <text className="label" x={MARGIN.left + width / 2} y={size.height - 6} textAnchor="middle">{xLabel}</text>}
        <text className="label" transform={`translate(14 ${MARGIN.top + height / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>
        <g clipPath={`url(#${clip})`}>
          {marks.map((mark) => {
            if (mark.kind === 'points') return null;
            const ink = color(mark.group);
            const right = mark.kind === 'bars' ? mark.width : 0;
            const d = mark.kind === 'line'
              ? `M${mark.x.map((value, i) => `${toX(value)} ${toY(mark.y[i])}`).join('L')}`
              : mark.x.map((left, i) => (mark.y[i] ? `M${toX(left)} ${toY(0)}V${toY(mark.y[i])}H${toX(left + right)}V${toY(0)}` : '')).join('');
            // What the line usually is: a band for the usual range and a dashed line for the median, broken where it is not known.
            const usual = mark.kind === 'line' ? mark.usual : undefined;
            const runs: number[][] = [];
            usual?.median.forEach((median, i) => {
              if (median === null) return;
              if (runs.length && runs[runs.length - 1].at(-1) === i - 1) runs[runs.length - 1].push(i);
              else runs.push([i]);
            });
            const along = (run: number[], values: (number | null)[]) => run.map((i) => `${toX(mark.x[i])} ${toY(values[i] ?? 0)}`);
            // What the sample cannot tell: a band around a line, a whisker on a bar. No value is below zero.
            // Against a usual range that band would be one too many: the margin stays in the tooltip.
            const spread = !usual && mark.spread?.some((each) => each) ? mark.spread : null;
            const edge = (i: number, side: number) => toY(Math.max(0, mark.y[i] + side * (spread![i] ?? 0)));
            const doubt = !spread ? '' : mark.kind === 'line'
              ? `M${mark.x.map((value, i) => `${toX(value)} ${edge(i, 1)}`).join('L')}L${mark.x.map((value, i) => `${toX(value)} ${edge(i, -1)}`).reverse().join('L')}Z`
              : mark.x.map((left, i) => (spread[i] ? `M${toX(left + right / 2)} ${edge(i, -1)}V${edge(i, 1)}` : '')).join('');
            return (
              <g key={mark.group} className="series" data-group={mark.group} opacity={emphasis !== undefined && mark.group !== emphasis ? 0.15 : 1}>
                {usual && runs.map((run) => (
                  <g key={run[0]} className="usual">
                    <path d={`M${along(run, usual.high).join('L')}L${along(run, usual.low).reverse().join('L')}Z`} fill={ink} fillOpacity={0.16} />
                    <path d={`M${along(run, usual.median).join('L')}`} fill="none" stroke={ink} strokeOpacity={0.75} strokeWidth={1.2} strokeDasharray="4 3" />
                  </g>
                ))}
                {doubt && <path className="spread" d={doubt} fill={mark.kind === 'line' ? ink : 'none'} fillOpacity={0.16} stroke={mark.kind === 'line' ? 'none' : ink} strokeWidth={1.5} />}
                <path d={d} fill={mark.kind === 'bars' ? ink : 'none'} fillOpacity={0.18} stroke={ink} strokeWidth={mark.kind === 'bars' ? 1.2 : mark.group === emphasis ? 3 : 2} strokeLinejoin="round" />
                {mark.kind === 'line' && mark.x.length === 1 && <circle cx={toX(mark.x[0])} cy={toY(mark.y[0])} r={4} fill={ink} />}
              </g>
            );
          })}
          {bands?.map((band, i) => {
            const [from, to] = [toX(Math.max(band[0] ?? -Infinity, xRange[0])), toX(Math.min(band[1] ?? Infinity, xRange[1]))];
            return to > from && <rect key={i} className="band" x={from} y={MARGIN.top} width={to - from} height={height} />;
          })}
          {tip?.mark}
          {drag && pointer && onSelect && (
            <rect
              x={Math.min(inside(drag.from[0]), inside(pointer[0]))} y={MARGIN.top}
              width={Math.abs(inside(pointer[0]) - inside(drag.from[0]))} height={height}
              fill="#1a4d80" fillOpacity={0.15} stroke="#1a4d80"
            />
          )}
        </g>
        {marks.length > 1 && !name && marks.map((mark) => mark.kind === 'line' && (
          <text key={mark.group} className="number" x={MARGIN.left + width + 6} y={toY(mark.y[mark.y.length - 1])} dy="0.35em">{mark.group}</text>
        ))}
      </svg>
      {tip && (
        <div className="tip" role="tooltip" style={tip.x > size.width / 2 ? { right: size.width - tip.x + 14, top: 6 } : { left: tip.x + 14, top: 6 }}>
          {tip.body}
        </div>
      )}
    </>
  );
}
