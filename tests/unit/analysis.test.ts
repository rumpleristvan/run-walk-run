import { describe as suite, it, expect } from 'vitest';
import { parseFit } from '../../src/fit/fit';
import { analyzeRun } from '../../src/analysis/runwalk';
import { makeRun, cycles } from '../helpers/synth';

suite('analyzeRun (laps)', () => {
  it('finds a 2:1 run/walk workout and its paces', () => {
    const a = analyzeRun(parseFit(makeRun(cycles(10, 120, 60, 3.0, 1.7))));
    expect(a.source).toBe('laps');
    expect([a.runSec, a.walkSec]).toEqual([120, 60]);
    expect(a.cycles).toBe(10);
    expect(a.run.pace).toBeCloseTo(1000 / 3.0, 0);
    expect(a.walk.pace).toBeCloseTo(1000 / 1.7, 0);
    expect(a.extras).toHaveLength(0);
    expect(a.walkHrDrop!.avg).toBeGreaterThan(10);
  });
  it('keeps a final continuous stretch and a leftover lap out of the cycle paces', () => {
    const a = analyzeRun(parseFit(makeRun(cycles(8, 120, 60, 3.0, 1.7, [[400, 2.6], [47, 2.3], [1, 0.5]]))));
    expect(a.extras.map(e => Math.round(e.duration))).toEqual([400, 47]);
    expect(a.run.count).toBe(8);
    expect(a.run.pace).toBeCloseTo(1000 / 3.0, 0);
  });
  it('handles a 1:1 pattern with equal durations by speed', () => {
    const a = analyzeRun(parseFit(makeRun(cycles(6, 60, 60, 3.1, 1.6))));
    expect(a.run.count).toBe(6);
    expect(a.walk.count).toBe(6);
  });
});

suite('analyzeRun (stops)', () => {
  const half = cycles(5, 120, 60, 3.0, 1.7);
  const expectPaces = (a: ReturnType<typeof analyzeRun>) => {
    expect(a.run.pace).toBeCloseTo(1000 / 3.0, 0);
    expect(a.walk.pace).toBeCloseTo(1000 / 1.7, 0);
    expect([a.run.count, a.walk.count]).toEqual([10, 10]);
  };
  it.each([[45, 0], [60, 0.1], [60, 0.45], [30, 0.6], [120, 0]])('a %i s lap at %f m/s does not spoil the paces', (dur, v) => {
    const a = analyzeRun(parseFit(makeRun([...half, [dur, v], ...half])));
    expect([a.runSec, a.walkSec]).toEqual([120, 60]);
    expectPaces(a);
    expect(a.extras).toHaveLength(1);
  });
  it('handles several stops', () => {
    const a = analyzeRun(parseFit(makeRun([...half, [45, 0], [60, 0], ...half, [30, 0.1]])));
    expectPaces(a);
    expect(a.extras.map(e => e.standing)).toEqual([true, true, true]);
  });
  it('separates a stop from the walk before it without laps', () => {
    const a = analyzeRun(parseFit(makeRun([...half, [45, 0], ...half], { laps: false })));
    expect(a.extras).toHaveLength(1);
    expect(Math.abs(a.runSec - 120)).toBeLessThanOrEqual(8);
    expect(Math.abs(a.walkSec - 60)).toBeLessThanOrEqual(8);
    expect(Math.abs(a.walk.pace - 1000 / 1.7)).toBeLessThan(25);
  });
});

suite('analyzeRun (continuous running)', () => {
  const hilly: [number, number][] = [[330, 3.03], [370, 2.7], [345, 2.9], [300, 3.33], [335, 2.98], [330, 3.03], [120, 3]];
  it.each<[string, [number, number][], boolean]>([
    ['uneven km laps', hilly, true],
    ['identical laps', Array.from({ length: 6 }, () => [333, 3] as [number, number]), true],
    ['no laps, steady', [[2400, 3]], false],
    ['no laps, uneven', hilly, false],
  ])('%s are not reported as run/walk', (_, segs, laps) => {
    const a = analyzeRun(parseFit(makeRun(segs, { laps })));
    expect(a.continuous).toBe(true);
    expect([a.walk.count, a.walkSec, a.cycles]).toEqual([0, 0, 0]);
    expect(Number.isFinite(a.runSec)).toBe(true);
    expect(Math.abs(a.run.pace - a.avgPace)).toBeLessThan(3);
    expect(a.warnings.join(' ')).toMatch(/folyamatos futásként/);
  });
  it('keeps a stop out of a continuous run', () => {
    const a = analyzeRun(parseFit(makeRun([[333, 3], [333, 3], [60, 0], [333, 3], [333, 3]])));
    expect(a.continuous).toBe(true);
    expect(a.run.pace).toBeCloseTo(1000 / 3, 0);
    expect(a.extras).toHaveLength(1);
  });
  it('still finds run/walk under automatic km laps', () => {
    const file = parseFit(makeRun(cycles(12, 120, 60, 3.0, 1.6), { lapEvery: 1000 }));
    const a = analyzeRun(file);
    expect([a.source, a.continuous]).toEqual(['speed', false]);
    expect(Math.abs(a.runSec - 120)).toBeLessThanOrEqual(8);
    expect(Math.abs(a.walkSec - 60)).toBeLessThanOrEqual(8);
  });
  it('still accepts a small speed difference between timed laps', () => {
    const a = analyzeRun(parseFit(makeRun(cycles(8, 60, 60, 2.1, 1.7))));
    expect([a.source, a.continuous, a.run.count, a.walk.count]).toEqual(['laps', false, 8, 8]);
  });
});

suite('analyzeRun (no laps)', () => {
  it('falls back to speed-based segments', () => {
    const a = analyzeRun(parseFit(makeRun(cycles(8, 120, 60, 3.0, 1.6), { laps: false })));
    expect(a.source).toBe('speed');
    expect(a.run.count).toBeGreaterThanOrEqual(7);
    expect(Math.abs(a.runSec - 120)).toBeLessThanOrEqual(8);
    expect(a.warnings.join(' ')).toMatch(/sebességből/);
  });
});
