import type { Routes } from './api';

/** Where the taxis on their way are at a moment, and their colours there, for a layer of points. */
export function taxisAt(routes: Routes, time: number): { length: number; positions: Float32Array; colors: Uint8Array } {
  const { startIndices, times, positions: path, colors: shade } = routes;
  const positions = new Float32Array(routes.count * 2);
  const colors = new Uint8Array(routes.count * 4);
  let length = 0;
  for (let route = 0; route < routes.count; ++route) {
    const [first, last] = [startIndices[route], startIndices[route + 1] - 1];
    if (time < times[first] || time > times[last]) continue;
    // The street it is on: the last point it has passed.
    let [low, high] = [first, last - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (times[middle] <= time) low = middle;
      else high = middle - 1;
    }
    const along = (time - times[low]) / (times[low + 1] - times[low] || 1);
    for (let c = 0; c < 2; ++c) positions[length * 2 + c] = path[low * 2 + c] + (path[low * 2 + 2 + c] - path[low * 2 + c]) * along;
    for (let c = 0; c < 4; ++c) colors[length * 4 + c] = shade[low * 4 + c] + (shade[low * 4 + 4 + c] - shade[low * 4 + c]) * along;
    ++length;
  }
  return { length, positions: positions.subarray(0, length * 2), colors: colors.subarray(0, length * 4) };
}
