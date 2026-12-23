/**
 * Run–walk–run (Galloway) calculator.
 *
 * Units: distance in metres, durations in seconds, pace in seconds per km.
 * Model: a sequence of segments, starting with running, no other stops:
 *  - optional lead-in after the start: for each number k, k consecutive walk breaks are skipped
 *    (run (k+1)·run + k·walk seconds, then one walk), e.g. 3, 2, 1 → 11′ run, walk, 8′ run, walk, 5′ run, walk;
 *  - then repeating cycles of `runSec` running at `runPace` and `walkSec` walking at `walkPace`;
 *    with `skipEvery` = N, every N-th walk break is run through at `runPace`.
 * The finish is simulated exactly: it can fall inside a run or a walk segment.
 */

export interface Plan {
  distance: number;   // m
  runSec: number;     // s per run segment
  walkSec: number;    // s per walk segment (0 = continuous running)
  runPace: number;    // s/km
  walkPace: number;   // s/km
  /** Lead-in: numbers of consecutive walk breaks skipped after the start (e.g. [3, 2, 1]). */
  leadIn?: number[];
  /** Run pace during the lead-in (crowded start); defaults to runPace. */
  leadInPace?: number;
  /** Skip every N-th walk break in the main part (0/undefined = none). */
  skipEvery?: number;
}

export interface Finish {
  time: number;          // s
  avgPace: number;       // s/km
  runTime: number; walkTime: number;      // s
  runDistance: number; walkDistance: number; // m
  fullCycles: number;    // complete main-part cycles before the finish
  endsIn: 'run' | 'walk';
  runShare: number;      // fraction of time spent running (0..1)
  cycleTime: number; cycleDistance: number;
  leadInTime: number;    // s, planned length of the lead-in
  skippedWalks: number;  // walk breaks run through (lead-in + main part) before the finish
  /** Repetitions to program on the watch after the lead-in so the workout lasts until the finish. */
  watchRepeats: number;
}

export interface Step { kind: 'run' | 'walk'; sec: number; pace: number; phase: 'lead' | 'main'; skipped?: boolean }

export const HALF_MARATHON = 21097.5;
export const MARATHON = 42195;

const kmDist = (sec: number, pace: number) => (sec * 1000) / pace;

export function validatePlan(p: Plan): string | null {
  if (!(p.distance > 0)) return 'A táv legyen nagyobb nullánál.';
  if (!(p.runSec > 0)) return 'A futószakasz hossza legyen nagyobb nullánál.';
  if (!(p.walkSec >= 0)) return 'A sétaszakasz hossza nem lehet negatív.';
  if (!(p.runPace > 0)) return 'Adj meg futótempót.';
  if (p.walkSec > 0 && !(p.walkPace > 0)) return 'Adj meg sétatempót.';
  if (p.leadIn?.some(k => !Number.isInteger(k) || k < 0 || k > 50)) return 'A felvezetés számai 0 és 50 közötti egész számok legyenek.';
  if (p.leadInPace !== undefined && !(p.leadInPace > 0)) return 'Adj meg felvezető tempót, vagy hagyd üresen.';
  if (p.skipEvery !== undefined && p.skipEvery !== 0 && !(Number.isInteger(p.skipEvery) && p.skipEvery >= 2)) return 'A kihagyás gyakorisága legalább minden 2. séta legyen.';
  return null;
}

/** The plan's segments in order (endless; the caller stops at the finish). */
export function* steps(p: Plan): Generator<Step> {
  if (p.walkSec <= 0) { yield { kind: 'run', sec: Infinity, pace: p.runPace, phase: 'main' }; return; }
  const lp = p.leadInPace ?? p.runPace;
  for (const k of p.leadIn ?? []) {
    yield { kind: 'run', sec: (k + 1) * p.runSec + k * p.walkSec, pace: lp, phase: 'lead', skipped: k > 0 };
    yield { kind: 'walk', sec: p.walkSec, pace: p.walkPace, phase: 'lead' };
  }
  const n = p.skipEvery && p.skipEvery >= 2 ? p.skipEvery : 0;
  for (let i = 1; ; i++) {
    yield { kind: 'run', sec: p.runSec, pace: p.runPace, phase: 'main' };
    if (n && i % n === 0) yield { kind: 'run', sec: p.walkSec, pace: p.runPace, phase: 'main', skipped: true };
    else yield { kind: 'walk', sec: p.walkSec, pace: p.walkPace, phase: 'main' };
  }
}

export const leadInTime = (p: Plan) =>
  p.walkSec > 0 ? (p.leadIn ?? []).reduce((s, k) => s + (k + 1) * p.runSec + (k + 1) * p.walkSec, 0) : 0;

/** Exact finish of a plan. */
export function finish(p: Plan): Finish {
  let time = 0, covered = 0, runTime = 0, walkTime = 0, runDistance = 0, walkDistance = 0;
  let fullCycles = 0, skippedWalks = 0, endsIn: 'run' | 'walk' = 'run', guard = 0;
  for (const st of steps(p)) {
    if (++guard > 2_000_000) throw new Error('Túl sok szakasz.');
    const d = st.sec === Infinity ? Infinity : kmDist(st.sec, st.pace);
    const last = covered + d >= p.distance - 1e-9;
    const dd = last ? p.distance - covered : d;
    const tt = last ? (dd * st.pace) / 1000 : st.sec;
    time += tt; covered += dd;
    if (st.kind === 'run') { runTime += tt; runDistance += dd; } else { walkTime += tt; walkDistance += dd; }
    if (last) { endsIn = st.kind; break; }
    if (st.skipped && st.phase === 'main') skippedWalks++;
    if (st.phase === 'main' && (st.kind === 'walk' || st.skipped)) fullCycles++;
  }
  // lead-in skips that happened before the finish
  if (p.walkSec > 0) {
    let t = 0;
    for (const k of p.leadIn ?? []) { if (t + (k + 1) * p.runSec + k * p.walkSec > time) break; skippedWalks += k; t += (k + 1) * (p.runSec + p.walkSec); }
  }
  const cycleT = p.walkSec > 0 ? p.runSec + p.walkSec : time;
  const cycleD = p.walkSec > 0 ? kmDist(p.runSec, p.runPace) + kmDist(p.walkSec, p.walkPace) : p.distance;
  const lead = leadInTime(p);
  return {
    time, avgPace: (time / p.distance) * 1000, runTime, walkTime, runDistance, walkDistance,
    fullCycles, endsIn, runShare: runTime / time, cycleTime: cycleT, cycleDistance: cycleD,
    leadInTime: lead, skippedWalks,
    watchRepeats: p.walkSec > 0 ? Math.max(0, Math.ceil((time - lead) / cycleT)) : 1,
  };
}

/** Lead-in as a timeline of merged segments: [kind, from, to] in seconds from the start. */
export function leadInTimeline(p: Plan): { kind: 'run' | 'walk'; from: number; to: number }[] {
  const out: { kind: 'run' | 'walk'; from: number; to: number }[] = [];
  let t = 0;
  for (const st of steps(p)) {
    if (st.phase !== 'lead') break;
    out.push({ kind: st.kind, from: t, to: t + st.sec });
    t += st.sec;
  }
  return out;
}

/** Approximate gain of running through one walk break: [extra metres, seconds saved]. */
export function skippedWalkGain(p: Plan): [number, number] {
  if (p.walkSec <= 0) return [0, 0];
  const extra = p.walkSec * (1000 / p.runPace - 1000 / p.walkPace);
  return [extra, (extra * finish(p).avgPace) / 1000];
}

/** Effect of skipping every N-th walk (same lead-in): rows for N = none, 6..2. */
export function skipTable(p: Plan, ns = [0, 6, 5, 4, 3, 2]) {
  const base = finish({ ...p, skipEvery: 0 }).time;
  return ns.map(n => { const f = finish({ ...p, skipEvery: n }); return { n, f, gain: base - f.time }; });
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
 * Run seconds per run segment needed for `target`, with both paces and the walk length fixed.
 * Exact model (bisection on finish), so lead-in and skipping are taken into account.
 * Returns 0 if walking the whole distance is enough, 1 if even the shortest run segments are
 * (with a lead-in or skipped walks there is a lot of running anyway),
 * 'continuous' if even near-continuous running is just enough, null if not reachable.
 */
export function requiredRunSeconds(p: Omit<Plan, 'runSec'>, target: number): number | 'continuous' | null {
  const t = (rs: number) => finish({ ...p, runSec: rs } as Plan).time;
  if (finish({ ...p, runSec: 60, walkSec: 0 } as Plan).time > target + 0.5) return null;
  let lo = 1, hi = 3600;
  if (t(hi) > target) return 'continuous';
  if (kmDist(target, p.walkPace) >= p.distance) return 0;
  if (t(lo) <= target) return lo;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (t(mid) > target) lo = mid; else hi = mid; }
  return hi;
}

export interface RatioRow { label: string; runSec: number; walkSec: number; f: Finish }

/** Compare common run:walk ratios at the given paces (walk segment = `walkSec`). */
export function ratioTable(p: Plan, ratios = [1, 2, 3, 4, 5, 9]): RatioRow[] {
  const w = p.walkSec > 0 ? p.walkSec : 60;
  const rows: RatioRow[] = ratios.map(r => ({
    label: `${fmtDur(r * w)} : ${fmtDur(w)}`, runSec: r * w, walkSec: w, f: finish({ ...p, runSec: r * w, walkSec: w }),
  }));
  rows.push({ label: 'folyamatos', runSec: p.runSec, walkSec: 0, f: finish({ ...p, walkSec: 0, leadIn: [], skipEvery: 0 }) });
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

/** Slower than this (s/km), "a:bb" cannot be hours:minutes. */
const SLOWEST_PLAUSIBLE_PACE = 45 * 60;

/**
 * Duration input for total time: "2:15" = 2 h 15 min, "2:15:30", or "135" (minutes).
 * With the distance (m) known, "25:00" for 5 km is read as 25 min, because 25 hours would be
 * implausibly slow. This also reads back every time below one hour written by fmtDur().
 */
export function parseTotal(s: string, distance?: number): number | null {
  const t = s.trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t) * 60;
  const m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) {
    const a = +m[1], b = +m[2];
    if (b >= 60) return null;
    const hoursMinutes = a * 3600 + b * 60;
    const tooSlow = distance !== undefined && distance > 0 && (hoursMinutes / distance) * 1000 > SLOWEST_PLAUSIBLE_PACE;
    return tooSlow ? a * 60 + b : hoursMinutes;
  }
  return parseClock(t);
}

export function fmtDur(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}

export const fmtPace = (secPerKm: number) => fmtDur(secPerKm);
