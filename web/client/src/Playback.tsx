import { useEffect, useState, type RefObject } from 'react';
import type { Routes } from './api';
import type { MapHandle } from './MapView';
import { clockAt } from './time';

// Seconds of the trips in each second of the animation; the desktop's default is close to 200.
const SPEEDS = [60, 200, 600, 1800];
const TRAILS = [{ seconds: 30, label: '30 s' }, { seconds: 120, label: '2 min' }, { seconds: 600, label: '10 min' }];

interface Props {
  routes: Routes;
  start: string; // the time the routes count from
  map: RefObject<MapHandle | null>;
  trail: number; // seconds
  onTrail: (seconds: number) => void;
}

/** Plays the taxis along their routes: it holds the clock, and the map draws it. */
export function Playback({ routes, start, map, trail, onTrail }: Props) {
  const [time, setTime] = useState(routes.start);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(200);
  const end = routes.end + trail; // until the last trail fades

  useEffect(() => {
    setTime(routes.start);
    setPlaying(true);
  }, [routes]);
  useEffect(() => map.current?.setTime(time), [map, time, routes, trail]);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const elapsed = Math.min(0.1, (now - last) / 1000); // a tab in the background does not jump ahead
      last = now;
      setTime((before) => Math.min(end, before + elapsed * speed));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, end]);
  useEffect(() => {
    if (time >= end) setPlaying(false);
  }, [time, end]);

  return (
    <div className="playback" role="group" aria-label="Animation">
      <button
        type="button" aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => {
          if (!playing && time >= end) setTime(routes.start); // again from the start
          setPlaying(!playing);
        }}
      >
        {playing ? '❚❚' : '▶'}
      </button>
      <input
        type="range" aria-label="Time of the animation" min={routes.start} max={end} step={1} value={time}
        onChange={(e) => setTime(Number(e.target.value))}
      />
      <output>{clockAt(start, time)}</output>
      <label>
        Speed
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
          {SPEEDS.map((s) => <option key={s} value={s}>×{s}</option>)}
        </select>
      </label>
      <label>
        Trail
        <select value={trail} onChange={(e) => onTrail(Number(e.target.value))}>
          {TRAILS.map((t) => <option key={t.seconds} value={t.seconds}>{t.label}</option>)}
        </select>
      </label>
    </div>
  );
}
