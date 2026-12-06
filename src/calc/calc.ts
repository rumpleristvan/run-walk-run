/**
 * Run–walk–run (Galloway) calculator.
 *
 * Units: distance in metres, durations in seconds, pace in seconds per km.
 * Model: repeating cycles of `runSec` running at `runPace` then `walkSec` walking at `walkPace`,
 * starting with running, no other stops. The finish is simulated exactly: it can fall inside
 * a run or a walk segment, so the result is not just distance × average pace.
 */

export interface Plan {
  distance: number;   // m
  runSec: number;     // s per run segment
  walkSec: number;    // s per walk segment (0 = continuous running)
  runPace: number;    // s/km
  walkPace: number;   // s/km
}

export interface Finish {
  time: number;          // s
  avgPace: number;       // s/km
  runTime: number; walkTime: number;      // s
  runDistance: number; walkDistance: number; // m
  fullCycles: number;    // complete run+walk cycles before the finish
  endsIn: 'run' | 'walk';
  runShare: number;      // fraction of time spent running (0..1)
  cycleTime: number; cycleDistance: number;
  /** Repetitions to program on the watch so the workout does not run out before the finish. */
  watchRepeats: number;
}

export const HALF_MARATHON = 21097.5;
export const MARATHON = 42195;

const kmDist = (sec: number, pace: number) => (sec * 1000) / pace;

export function validatePlan(p: Plan): string | null {
  if (!(p.distance > 0)) return 'A táv legyen nagyobb nullánál.';
  if (!(p.runSec > 0)) return 'A futószakasz hossza legyen nagyobb nullánál.';
  if (!(p.walkSec >= 0)) return 'A sétaszakasz hossza nem lehet negatív.';
  if (!(p.runPace > 0)) return 'Adj meg futótempót.';
  if (p.walkSec > 0 && !(p.walkPace > 0)) return 'Adj meg sétatempót.';
  return null;
}

/** Exact finish of a plan. */
export function finish(p: Plan): Finish {
  const runD = kmDist(p.runSec, p.runPace);
  if (p.walkSec <= 0) {
    const time = (p.distance * p.runPace) / 1000;
    return {
      time, avgPace: p.runPace, runTime: time, walkTime: 0, runDistance: p.distance, walkDistance: 0,
      fullCycles: 0, endsIn: 'run', runShare: 1, cycleTime: time, cycleDistance: p.distance, watchRepeats: 1,
    };
  }
  const walkD = kmDist(p.walkSec, p.walkPace);
  const cycleD = runD + walkD, cycleT = p.runSec + p.walkSec;
  let n = Math.floor(p.distance / cycleD);
  let rem = p.distance - n * cycleD;
  if (rem < 1e-9 && n > 0) { n -= 1; rem = cycleD; } // finishing exactly at a cycle end = end of a walk
  let runTime = n * p.runSec, walkTime = n * p.walkSec, runDistance = n * runD, walkDistance = n * walkD;
  let endsIn: 'run' | 'walk';
  if (rem <= runD) {
    runTime += (rem * p.runPace) / 1000; runDistance += rem; endsIn = 'run';
  } else {
    runTime += p.runSec; runDistance += runD;
    const w = rem - runD;
    walkTime += (w * p.walkPace) / 1000; walkDistance += w; endsIn = 'walk';
  }
  const time = runTime + walkTime;
  return {
    time, avgPace: (time / p.distance) * 1000, runTime, walkTime, runDistance, walkDistance,
    fullCycles: n, endsIn, runShare: runTime / time, cycleTime: cycleT, cycleDistance: cycleD,
    watchRepeats: Math.ceil(time / cycleT),
  };
}

/** Time at which a given distance (m) is reached under the plan. */
export function timeAt(p: Plan, d: number): number {
  return d <= 0 ? 0 : finish({ ...p, distance: d }).time;
}

export interface Split { km: number; distance: number; split: number; cumulative: number }

/** Split per km (last split may be shorter). */
export function kmSplits(p: Plan): Split[] {
  const out: Split[] = [];
  let prev = 0;
  for (let d = 1000; ; d += 1000) {
    const dist = Math.min(d, p.distance);
    const t = timeAt(p, dist);
    out.push({ km: out.length + 1, distance: dist, split: t - prev, cumulative: t });
    prev = t;
    if (dist >= p.distance) break;
  }
  return out;
}

/**
 * Run pace needed to finish in `target` seconds (exact model, bisection).
 * Returns null when not reachable with a run pace between 2:00/km and the walking pace.
 */
export function requiredRunPace(p: Omit<Plan, 'runPace'>, target: number): number | null {
  let lo = 120, hi = p.walkSec > 0 ? Math.max(p.walkPace, 121) : 1800; // s/km; faster pace = smaller number
  const t = (pace: number) => finish({ ...p, runPace: pace }).time;
  if (t(lo) > target || t(hi) < target) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (t(mid) > target) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Share of running time needed for `target`, with both paces fixed (averaged model).
 * Returns the run seconds per `walkSec` of walking, or null if not reachable.
 * 'continuous' means even non-stop running at runPace is just enough or too slow.
 */
export function requiredRunSeconds(p: Omit<Plan, 'runSec'>, target: number): number | 'continuous' | null {
  const vr = 1000 / p.runPace, vw = 1000 / p.walkPace, v = p.distance / target;
  if (v >= vr) return v > vr * 1.0005 ? null : 'continuous';
  if (v <= vw) return 0;
  const f = (v - vw) / (vr - vw); // time share of running
  if (f >= 0.999) return 'continuous';
  return (f / (1 - f)) * p.walkSec;
}

export interface RatioRow { label: string; runSec: number; walkSec: number; f: Finish }

/** Compare common run:walk ratios at the given paces (walk segment = `walkSec`). */
export function ratioTable(p: Plan, ratios = [1, 2, 3, 4, 5, 9]): RatioRow[] {
  const w = p.walkSec > 0 ? p.walkSec : 60;
  const rows: RatioRow[] = ratios.map(r => ({
    label: `${fmtDur(r * w)} : ${fmtDur(w)}`, runSec: r * w, walkSec: w, f: finish({ ...p, runSec: r * w, walkSec: w }),
  }));
  rows.push({ label: 'folyamatos', runSec: p.runSec, walkSec: 0, f: finish({ ...p, walkSec: 0 }) });
  return rows;
}

// ---- parsing / formatting ----

/** "5:24" → 324, "1:03:47" → 3827, "90" → 90, "5,5" (minutes) → 330 when `minutesIfDecimal`. */
export function parseClock(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t);
  const m = t.match(/^(\d+):(\d{1,2}(?:\.\d+)?)(?::(\d{1,2}(?:\.\d+)?))?$/);
  if (!m) return null;
  const [a, b, c] = [parseFloat(m[1]), parseFloat(m[2]), m[3] !== undefined ? parseFloat(m[3]) : undefined];
  if (c === undefined) return b < 60 ? a * 60 + b : null;
  return b < 60 && c < 60 ? a * 3600 + b * 60 + c : null;
}

/** Pace input: "5:24" (min:s per km) or "5.4" (decimal minutes) → seconds per km. */
export function parsePace(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t) * 60;
  return parseClock(t);
}

/** Duration input for total time: "2:15" = 2 h 15 min, "2:15:30", or "135" (minutes). */
export function parseTotal(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t) * 60;
  const m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) return +m[1] * 3600 + +m[2] * 60;
  return parseClock(t);
}

export function fmtDur(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}

export const fmtPace = (secPerKm: number) => fmtDur(secPerKm);
