/** Synthetic running FIT shaped like an Apple Watch custom run/walk workout exported from Strava. */
import { concat, encodeDefinition, buildFile, u16le, u32le, MSG } from '../../src/fit/fit';

const HEADER = Uint8Array.from([14, 0x20, ...u16le(2100), 0, 0, 0, 0, ...'.FIT'.split('').map(c => c.charCodeAt(0)), 0, 0]);
export const T0 = 1163000000;

/** segments: [durationSec, speedMps]; one lap per segment, 1 Hz records with distance, speed, HR. */
export function makeRun(segments: [number, number][], opts: { laps?: boolean; lapEvery?: number } = {}) {
  const laps = opts.laps ?? true;
  const parts: Uint8Array[] = [];
  let t = T0, d = 0;
  const lapRows: [number, number, number][] = [];
  const recs: Uint8Array[] = [];
  let hr = 110, autoT = T0, autoD = 0; // lapEvery: automatic distance laps instead of one per segment
  for (const [dur, v] of segments) {
    const s = t, d0 = d;
    for (let i = 0; i < dur; i++) {
      hr += v > 2 ? 0.35 : -0.4; hr = Math.max(100, Math.min(170, hr));
      recs.push(Uint8Array.from([1, ...u32le(t), Math.round(hr), ...u32le(Math.round(d * 100)), ...u32le(Math.round(v * 1000))]));
      t++; d += v;
      if (opts.lapEvery && d - autoD >= opts.lapEvery) { lapRows.push([autoT, t - autoT, d - autoD]); autoT = t; autoD = d; }
    }
    if (!opts.lapEvery) lapRows.push([s, dur, d - d0]);
  }
  if (opts.lapEvery && t > autoT) lapRows.push([autoT, t - autoT, d - autoD]);
  parts.push(encodeDefinition(0, MSG.FILE_ID, [[0, 1, 0], [1, 2, 132], [4, 4, 134]]));
  parts.push(Uint8Array.from([0, 4, ...u16le(265), ...u32le(t)]));
  parts.push(encodeDefinition(0, MSG.SESSION, [[253, 4, 134], [2, 4, 134], [7, 4, 134], [8, 4, 134], [9, 4, 134], [5, 1, 0]]));
  parts.push(Uint8Array.from([0, ...u32le(t), ...u32le(T0), ...u32le((t - T0) * 1000), ...u32le((t - T0) * 1000), ...u32le(Math.round(d * 100)), 1]));
  if (laps) {
    parts.push(encodeDefinition(0, MSG.LAP, [[253, 4, 134], [2, 4, 134], [7, 4, 134], [9, 4, 134]]));
    for (const [s, dur, dist] of lapRows) parts.push(Uint8Array.from([0, ...u32le(s + dur), ...u32le(s), ...u32le(dur * 1000), ...u32le(Math.round(dist * 100))]));
  }
  parts.push(encodeDefinition(1, MSG.RECORD, [[253, 4, 134], [3, 1, 2], [5, 4, 134], [73, 4, 134]]));
  parts.push(...recs);
  return buildFile(HEADER, concat(parts));
}

/** n cycles of run/walk with given durations and speeds, plus optional extra segments at the end. */
export function cycles(n: number, runSec: number, walkSec: number, vRun: number, vWalk: number, extra: [number, number][] = []) {
  const s: [number, number][] = [];
  for (let i = 0; i < n; i++) s.push([runSec, vRun], [walkSec, vWalk]);
  return [...s, ...extra];
}
