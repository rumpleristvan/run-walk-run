import { describe as suite, it, expect } from 'vitest';
import { finish, leadInTimeline, leadInTime, requiredRunPace, requiredRunSeconds, skippedWalkGain, skipTable, validatePlan, HALF_MARATHON } from '../../src/calc/calc';

const p = { distance: HALF_MARATHON, runSec: 120, walkSec: 60, runPace: 345, walkPace: 584 };

suite('lead-in (skipped walks after the start)', () => {
  it('3, 2, 1 means 11′ run, walk, 8′ run, walk, 5′ run, walk', () => {
    const tl = leadInTimeline({ ...p, leadIn: [3, 2, 1] });
    expect(tl.map(s => [s.kind, s.from / 60, s.to / 60])).toEqual([
      ['run', 0, 11], ['walk', 11, 12], ['run', 12, 20], ['walk', 20, 21], ['run', 21, 26], ['walk', 26, 27],
    ]);
    expect(leadInTime({ ...p, leadIn: [3, 2, 1] })).toBe(27 * 60);
  });
  it('saves about one skipped-walk gain per skipped walk', () => {
    const base = finish(p), lead = finish({ ...p, leadIn: [3, 2, 1] });
    const [, perWalk] = skippedWalkGain(p);
    expect(lead.skippedWalks).toBe(6);
    expect(base.time - lead.time).toBeGreaterThan(6 * perWalk - 40);
    expect(base.time - lead.time).toBeLessThan(6 * perWalk + 40);
  });
  it('a slower lead-in pace costs time', () => {
    expect(finish({ ...p, leadIn: [3, 2, 1], leadInPace: 380 }).time).toBeGreaterThan(finish({ ...p, leadIn: [3, 2, 1] }).time);
  });
  it('watch repetitions cover the part after the lead-in', () => {
    const f = finish({ ...p, leadIn: [3, 2, 1] });
    expect(f.leadInTime + f.watchRepeats * 180).toBeGreaterThanOrEqual(f.time);
    expect(f.leadInTime + (f.watchRepeats - 1) * 180).toBeLessThan(f.time);
  });
});

suite('skip every N-th walk', () => {
  it('every 2nd walk skipped is the same as 5:1', () => {
    const a = finish({ ...p, skipEvery: 2 }).time, b = finish({ ...p, runSec: 300 }).time;
    expect(Math.abs(a - b)).toBeLessThan(60);
  });
  it('more skipping is faster; table gains are consistent', () => {
    const rows = skipTable(p);
    expect(rows[0].gain).toBe(0);
    for (let i = 1; i < rows.length; i++) expect(rows[i].f.time).toBeLessThan(rows[i - 1].f.time);
  });
  it('one skipped walk ≈ 71 m ≈ 28 s at 5:45 / 9:44', () => {
    const [m, s] = skippedWalkGain(p);
    expect(m).toBeCloseTo(71.2, 0);
    expect(s).toBeGreaterThan(25); expect(s).toBeLessThan(31);
  });
});

suite('solvers with advanced options', () => {
  const adv = { ...p, leadIn: [3, 2, 1], skipEvery: 4 };
  it('required run pace reproduces the target', () => {
    const rp = requiredRunPace(adv, 8100)!;
    expect(finish({ ...adv, runPace: rp }).time).toBeCloseTo(8100, 0);
  });
  it('required run seconds reproduce the target', () => {
    const rs = requiredRunSeconds({ ...adv }, 8300) as number;
    expect(finish({ ...adv, runSec: rs }).time).toBeLessThanOrEqual(8300 + 0.5);
    expect(finish({ ...adv, runSec: rs }).time).toBeGreaterThan(8300 - 5);
  });
  it('walking is enough only if walking the whole distance is', () => {
    const skip = { ...p, skipEvery: 2 };
    expect(finish({ ...p, runSec: 1, walkSec: 0, runPace: p.walkPace }).time).toBeGreaterThan(12300);
    expect(requiredRunSeconds(skip, 10500)).toBe(1); // 2:55 is not reachable by walking (3:25)
    expect(requiredRunSeconds(skip, 12400)).toBe(0);
    expect(requiredRunSeconds(p, 12400)).toBe(0);
  });
  it('validates options', () => {
    expect(validatePlan({ ...p, leadIn: [3, -1] })).toMatch(/felvezetés/);
    expect(validatePlan({ ...p, skipEvery: 1 })).toMatch(/2\./);
    expect(validatePlan({ ...p, leadIn: [3, 2, 1], skipEvery: 3 })).toBeNull();
  });
});
