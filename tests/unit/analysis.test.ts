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

suite('analyzeRun (no laps)', () => {
  it('falls back to speed-based segments', () => {
    const a = analyzeRun(parseFit(makeRun(cycles(8, 120, 60, 3.0, 1.6), { laps: false })));
    expect(a.source).toBe('speed');
    expect(a.run.count).toBeGreaterThanOrEqual(7);
    expect(Math.abs(a.runSec - 120)).toBeLessThanOrEqual(8);
    expect(a.warnings.join(' ')).toMatch(/sebességből/);
  });
});
