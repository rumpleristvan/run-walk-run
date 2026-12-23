/**
 * Run–walk analysis of a running FIT file (e.g. Apple Watch custom workout exported from Strava).
 *
 * Primary source: laps. A custom "2 min run / 1 min walk" workout writes one lap per segment,
 * so the two most common lap durations are the run and walk segments; the faster one is running.
 * Laps of other durations (warm-up, a final continuous stretch, a leftover partial segment)
 * are reported separately and left out of the cycle statistics.
 * Stops (standing still) are left out as well, so they can't be taken for the walk segments.
 * Automatic distance laps (every km) are not run/walk segments: the speed decides there, and if no
 * clear alternation is found, the file is reported as a continuous run.
 * Fallback without laps: segments from smoothed speed with a two-cluster threshold.
 */
import { FIT_EPOCH, MSG, INVALID_U32, dataMessages, type FitFile } from '../fit/fit';

export type Kind = 'run' | 'walk';

export interface Segment {
  index: number;
  kind: Kind;
  standard: boolean;       // matches the dominant run/walk duration
  standing: boolean;       // a stop: never standard, left out of the paces
  start: number;           // FIT seconds
  duration: number;        // s
  distance: number;        // m
  pace: number;            // s/km (Infinity if no distance)
  hrAvg: number | null; hrMax: number | null;
  hrStart: number | null;  // HR at the start of the segment
  hrMin: number | null;
}

export interface PhaseStats { count: number; time: number; distance: number; pace: number; hrAvg: number | null }

export interface RunAnalysis {
  source: 'laps' | 'speed';
  continuous: boolean;     // no run/walk alternation: every moving segment counts as running, walkSec is 0
  start: number;           // Unix seconds
  distance: number;        // m (session)
  elapsed: number; timer: number; // s
  avgPace: number;         // s/km over timer time
  hrAvg: number | null; hrMax: number | null;
  runSec: number; walkSec: number; // dominant segment durations
  run: PhaseStats; walk: PhaseStats; // standard segments only
  extras: Segment[];       // non-standard segments
  cycles: number;          // standard run segments followed by a standard walk
  segments: Segment[];
  walkHrDrop: { avg: number; min: number; max: number; n: number } | null;
  /** Per-second heart rate for charts: [seconds from start, bpm]. */
  hrSeries: [number, number][];
  warnings: string[];
}

const SPEED = 6, ENH_SPEED = 73, HR = 3, DIST = 5, TS = 253;

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y), n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN;
}

/** Below this average speed (m/s) the runner is standing, not walking. */
const STANDING_SPEED = 0.5;

/**
 * Two-means split of 1-D values; returns the threshold between the clusters.
 * Tries every split of the sorted values (least squares), so a single outlier cannot
 * become a cluster of its own the way it can with an iterative search.
 */
function twoMeansThreshold(values: number[]): number {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (v.length < 2) return v[0] ?? 0;
  const total = v.reduce((s, x) => s + x, 0);
  let best = -Infinity, thr = v[0], sum = 0;
  for (let i = 1; i < v.length; i++) {
    sum += v[i - 1];
    if (v[i] === v[i - 1]) continue;
    // minimising the within-cluster squares = maximising this between-cluster term
    const score = sum ** 2 / i + (total - sum) ** 2 / (v.length - i);
    if (score > best) { best = score; thr = (sum / i + (total - sum) / (v.length - i)) / 2; }
  }
  return thr;
}

/** Run/walk speed threshold; standing is left out so stops don't count as the slow cluster. */
const runWalkThreshold = (speeds: number[]) => twoMeansThreshold(speeds.filter(v => v >= STANDING_SPEED));

type RawSegment = [start: number, duration: number, distance: number];
const speedOf = (s: RawSegment) => s[2] / s[1];

/** Run/walk speed ratio needed to believe in an alternation: timed laps, and segments guessed from speed. */
const MIN_RATIO_LAPS = 1.15, MIN_RATIO_SPEED = 1.3;

/** Ratio of the average speeds of the fast and slow segments (1 = no difference); stops are ignored. */
function speedRatio(segs: RawSegment[]): number {
  const moving = segs.filter(s => speedOf(s) >= STANDING_SPEED);
  const thr = twoMeansThreshold(moving.map(speedOf));
  const avg = (a: RawSegment[]) => a.reduce((s, x) => s + x[2], 0) / a.reduce((s, x) => s + x[1], 0);
  const fast = moving.filter(s => speedOf(s) > thr), slow = moving.filter(s => speedOf(s) <= thr);
  return fast.length && slow.length ? avg(fast) / avg(slow) : 1;
}

/** Laps of the same distance (automatic km laps); the last one may be shorter. */
function equalDistances(laps: RawSegment[]): boolean {
  const d = laps.slice(0, -1).map(l => l[2]), m = median(d);
  return m > 0 && d.every(x => Math.abs(x - m) <= 0.03 * m);
}

/** Join neighbouring moving segments (stops stay separate). */
function joinMoving(segs: RawSegment[]): RawSegment[] {
  const out: RawSegment[] = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    if (last && speedOf(last) >= STANDING_SPEED && speedOf(s) >= STANDING_SPEED) { last[1] = s[0] + s[1] - last[0]; last[2] += s[2]; }
    else out.push([...s]);
  }
  return out;
}

interface Rec { t: number; hr?: number; dist?: number; speed?: number }

function readRecords(file: FitFile): Rec[] {
  return dataMessages(file.msgs, MSG.RECORD).map(m => {
    const v = m.vals;
    const r: Rec = { t: v[TS] };
    if (v[HR] !== undefined && v[HR] !== 0 && v[HR] !== 255) r.hr = v[HR];
    if (v[DIST] !== undefined && v[DIST] !== INVALID_U32) r.dist = v[DIST] / 100;
    const sp = v[ENH_SPEED] !== undefined && v[ENH_SPEED] !== INVALID_U32 ? v[ENH_SPEED] : v[SPEED] !== 0xffff ? v[SPEED] : undefined;
    if (sp !== undefined) r.speed = sp / 1000;
    return r;
  }).filter(r => r.t !== undefined).sort((a, b) => a.t - b.t);
}

function hrStats(recs: Rec[], from: number, to: number) {
  const h = recs.filter(r => r.hr !== undefined && r.t >= from && r.t < to).map(r => r.hr!);
  if (!h.length) return { hrAvg: null, hrMax: null, hrStart: null, hrMin: null };
  return { hrAvg: h.reduce((s, x) => s + x, 0) / h.length, hrMax: Math.max(...h), hrStart: h[0], hrMin: Math.min(...h) };
}

function phase(segs: Segment[]): PhaseStats {
  const time = segs.reduce((s, x) => s + x.duration, 0), distance = segs.reduce((s, x) => s + x.distance, 0);
  const hrW = segs.filter(s => s.hrAvg !== null);
  const hrT = hrW.reduce((s, x) => s + x.duration, 0);
  return {
    count: segs.length, time, distance, pace: distance > 0 ? (time / distance) * 1000 : Infinity,
    hrAvg: hrT ? hrW.reduce((s, x) => s + x.hrAvg! * x.duration, 0) / hrT : null,
  };
}

/** Raw segments from laps: [start, duration, distance]. */
function lapSegments(file: FitFile): RawSegment[] {
  return dataMessages(file.msgs, MSG.LAP)
    .map(m => [m.vals[2], (m.vals[7] ?? 0) / 1000, m.vals[9] !== undefined && m.vals[9] !== INVALID_U32 ? m.vals[9] / 100 : 0] as RawSegment)
    .filter(([s, d]) => s !== undefined && d > 0);
}

/** Fallback: segments from smoothed speed. */
function speedSegments(recs: Rec[]): RawSegment[] {
  const sp = recs.filter(r => r.speed !== undefined);
  if (sp.length < 30) return [];
  const smooth = sp.map((r, i) => {
    const w = sp.slice(Math.max(0, i - 3), i + 4).map(x => x.speed!);
    return { t: r.t, v: w.reduce((s, x) => s + x, 0) / w.length };
  });
  const thr = runWalkThreshold(smooth.map(s => s.v));
  const level = (v: number) => (v < STANDING_SPEED ? 0 : v > thr ? 2 : 1); // standing, walking, running
  const raw: { start: number; end: number; level: number }[] = [];
  for (const s of smooth) {
    const lv = level(s.v), last = raw[raw.length - 1];
    if (last && last.level === lv) last.end = s.t; else raw.push({ start: s.t, end: s.t, level: lv });
  }
  // merge blips shorter than 15 s into the previous segment
  const merged: typeof raw = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && (r.end - r.start < 15 || last.level === r.level)) last.end = r.end; else merged.push({ ...r });
  }
  const distAt = (t: number) => {
    let d = 0;
    for (const r of recs) { if (r.t > t) break; if (r.dist !== undefined) d = r.dist; }
    return d;
  };
  return merged.map((m, i) => {
    const end = merged[i + 1]?.start ?? m.end;
    return [m.start, end - m.start, distAt(end) - distAt(m.start)] as RawSegment;
  }).filter(([, d]) => d > 0);
}

export function analyzeRun(file: FitFile): RunAnalysis {
  const warnings: string[] = [];
  const ses = dataMessages(file.msgs, MSG.SESSION)[0];
  const recs = readRecords(file);
  if (!recs.length) throw new Error('A fájlban nincsenek mérési pontok.');
  const start = ses?.vals[2] ?? recs[0].t;
  const elapsed = ses?.vals[7] !== undefined ? ses.vals[7] / 1000 : recs[recs.length - 1].t - start;
  const timer = ses?.vals[8] !== undefined ? ses.vals[8] / 1000 : elapsed;
  const lastDist = [...recs].reverse().find(r => r.dist !== undefined)?.dist ?? 0;
  const distance = ses?.vals[9] !== undefined && ses.vals[9] !== INVALID_U32 ? ses.vals[9] / 100 : lastDist;

  let raw = lapSegments(file);
  let source: 'laps' | 'speed' = 'laps';
  if (raw.length < 4) {
    raw = speedSegments(recs);
    source = 'speed';
    warnings.push('A fájlban nincsenek szakaszonkénti körök; a futás és a séta a sebességből becsült.');
  }
  const usable = (segs: RawSegment[]) => segs.filter(([, d, m]) => d >= 5 && m >= 0); // ignore 1-second leftover laps
  raw = usable(raw);
  let continuous = false;
  if (source === 'speed') {
    continuous = speedRatio(raw) < MIN_RATIO_SPEED;
    if (continuous) raw = joinMoving(raw);
  } else if (speedRatio(raw) < (equalDistances(raw) ? MIN_RATIO_SPEED : MIN_RATIO_LAPS)) {
    // the laps don't follow a run/walk pattern; it may still be there in the speed
    const bySpeed = usable(speedSegments(recs));
    const thrS = runWalkThreshold(bySpeed.map(speedOf));
    const walks = bySpeed.filter(s => speedOf(s) >= STANDING_SPEED && speedOf(s) <= thrS).length;
    if (walks >= 2 && speedRatio(bySpeed) >= MIN_RATIO_SPEED) {
      raw = bySpeed;
      source = 'speed';
      warnings.push('A körök nem futó- és sétaszakaszok (pl. kilométerenkénti körök); a futás és a séta a sebességből becsült.');
    } else continuous = true;
  }
  if (continuous) warnings.push('Nem látszik futás–séta váltakozás, ezért folyamatos futásként értékeltem.');
  const speed = speedOf;
  const moving = raw.filter(s => speed(s) >= STANDING_SPEED);
  if (moving.length < (continuous ? 1 : 2)) throw new Error('Nem található futó- és sétaszakasz a fájlban.');

  const thr = continuous ? 0 : runWalkThreshold(raw.map(speed)); // 0: everything that moves is running

  // dominant durations (rounded to whole seconds)
  const counts = new Map<number, number>();
  for (const [, d] of raw) counts.set(Math.round(d), (counts.get(Math.round(d)) ?? 0) + 1);
  const near = (a: number, b: number) => Math.abs(a - b) <= 3;
  const runDurs = moving.filter(s => speed(s) > thr).map(s => Math.round(s[1]));
  const walkDurs = moving.filter(s => speed(s) <= thr).map(s => Math.round(s[1]));
  const mode = (arr: number[]) => {
    const c = new Map<number, number>();
    for (const x of arr) c.set(x, (c.get(x) ?? 0) + 1);
    let best = NaN, n = 0;
    for (const [k, v] of c) if (v > n) { best = k; n = v; }
    return n >= 2 ? best : NaN;
  };
  const runSec = mode(runDurs), walkSec = mode(walkDurs);
  const useDurations = !continuous && source === 'laps' && Number.isFinite(runSec) && Number.isFinite(walkSec);

  const segments: Segment[] = raw.map(([s, d, m], i) => {
    let kind: Kind = speed([s, d, m]) > thr ? 'run' : 'walk';
    let standard = false;
    const standing = speed([s, d, m]) < STANDING_SPEED;
    if (standing) kind = 'walk';
    else if (useDurations) {
      if (near(d, runSec) && !near(runSec, walkSec)) { kind = 'run'; standard = kind === (speed([s, d, m]) > thr ? 'run' : 'walk'); }
      else if (near(d, walkSec) && !near(runSec, walkSec)) { kind = 'walk'; standard = kind === (speed([s, d, m]) > thr ? 'run' : 'walk'); }
      else if (near(runSec, walkSec) && near(d, runSec)) standard = true; // e.g. 1:1 with equal durations: speed decides
      if (!standard) kind = speed([s, d, m]) > thr ? 'run' : 'walk';
    } else standard = true;
    return { index: i + 1, kind, standard, standing, start: s, duration: d, distance: m, pace: m > 0 ? (d / m) * 1000 : Infinity, ...hrStats(recs, s, s + d) };
  });

  const std = segments.filter(s => s.standard);
  const run = phase(std.filter(s => s.kind === 'run')), walk = phase(std.filter(s => s.kind === 'walk'));
  let cycles = 0;
  for (let i = 0; i + 1 < segments.length; i++)
    if (segments[i].standard && segments[i].kind === 'run' && segments[i + 1].standard && segments[i + 1].kind === 'walk') cycles++;

  const drops = std.filter(s => s.kind === 'walk' && s.hrStart !== null && s.hrMin !== null).map(s => s.hrStart! - s.hrMin!);
  const hrAll = recs.filter(r => r.hr !== undefined).map(r => r.hr!);
  const extras = segments.filter(s => !s.standard);
  if (extras.length) warnings.push(`${extras.length} szakasz eltér a szokásos hossztól (pl. bemelegítés, folyamatos rész, megállás vagy maradék); ezek nem számítanak bele a futó- és sétatempóba.`);

  return {
    source, continuous, start: start + FIT_EPOCH, distance, elapsed, timer,
    avgPace: distance > 0 ? (timer / distance) * 1000 : Infinity,
    hrAvg: hrAll.length ? hrAll.reduce((s, x) => s + x, 0) / hrAll.length : null,
    hrMax: hrAll.length ? Math.max(...hrAll) : null,
    runSec: useDurations ? runSec : Math.round(median(std.filter(s => s.kind === 'run').map(s => s.duration))),
    walkSec: continuous ? 0 : useDurations ? walkSec : Math.round(median(std.filter(s => s.kind === 'walk').map(s => s.duration))),
    run, walk, extras, cycles, segments,
    walkHrDrop: drops.length ? { avg: drops.reduce((s, x) => s + x, 0) / drops.length, min: Math.min(...drops), max: Math.max(...drops), n: drops.length } : null,
    hrSeries: recs.filter(r => r.hr !== undefined).map(r => [r.t - start, r.hr!] as [number, number]),
    warnings,
  };
}
