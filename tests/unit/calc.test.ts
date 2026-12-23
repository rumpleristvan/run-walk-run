import { describe as suite, it, expect } from 'vitest';
import { finish, requiredRunPace, requiredRunSeconds, kmSplits, ratioTable, parsePace, parseTotal, parseClock, fmtDur, HALF_MARATHON } from '../../src/calc/calc';

const hm = { distance: HALF_MARATHON, runSec: 120, walkSec: 60, walkPace: 584 }; // 9:44/km

suite('finish', () => {
  it('continuous running is distance × pace', () => {
    expect(finish({ ...hm, walkSec: 0, runPace: 345 }).time).toBeCloseTo(HALF_MARATHON * 0.345, 6);
  });
  it('is within one cycle of the averaged model and splits run/walk time correctly', () => {
    for (const runPace of [324, 330, 345, 360, 375, 390]) {
      const f = finish({ ...hm, runPace });
      const cycleD = 120000 / runPace + 60000 / 584;
      const averaged = HALF_MARATHON / cycleD * 180;
      expect(Math.abs(f.time - averaged)).toBeLessThan(60);
      expect(f.runTime + f.walkTime).toBeCloseTo(f.time, 6);
      expect(f.runDistance + f.walkDistance).toBeCloseTo(HALF_MARATHON, 6);
    }
  });
  it('matches the hand-checked half-marathon table (2:1, 9:44 walk)', () => {
    // averaged-model values from the Galloway summary PDF; exact model finishes inside a run segment
    const expected: [number, string][] = [[324, '2:13:47'], [345, '2:20:28'], [360, '2:25:09'], [375, '2:29:43']];
    for (const [pace, avgModel] of expected) {
      const t = finish({ ...hm, runPace: pace }).time;
      const ref = parseClock(avgModel)!;
      expect(Math.abs(t - ref)).toBeLessThan(30);
    }
  });
  it('counts watch repetitions so the workout lasts until the finish', () => {
    const f = finish({ ...hm, runPace: 345 });
    expect(f.watchRepeats * 180).toBeGreaterThanOrEqual(f.time);
    expect((f.watchRepeats - 1) * 180).toBeLessThan(f.time);
  });
});

suite('solvers', () => {
  it('required run pace reproduces the target time', () => {
    for (const T of [9000, 8520, 8100, 7800]) {
      const rp = requiredRunPace(hm, T)!;
      expect(finish({ ...hm, runPace: rp }).time).toBeCloseTo(T, 0);
    }
  });
  it('reports unreachable targets', () => {
    expect(requiredRunPace(hm, 3000)).toBeNull();
  });
  it('required run seconds gives the target with the averaged model', () => {
    const rs = requiredRunSeconds({ distance: HALF_MARATHON, walkSec: 60, runPace: 345, walkPace: 584 }, 8100);
    expect(typeof rs).toBe('number');
    const f = finish({ distance: HALF_MARATHON, runSec: rs as number, walkSec: 60, runPace: 345, walkPace: 584 });
    expect(Math.abs(f.time - 8100)).toBeLessThan(40);
    expect(requiredRunSeconds({ distance: HALF_MARATHON, walkSec: 60, runPace: 345, walkPace: 584 }, 7000)).toBeNull();
  });
});

suite('tables', () => {
  it('km splits add up to the finish time', () => {
    const p = { ...hm, runPace: 345 };
    const s = kmSplits(p);
    expect(s).toHaveLength(22);
    expect(s[s.length - 1].cumulative).toBeCloseTo(finish(p).time, 6);
    expect(s.reduce((a, x) => a + x.split, 0)).toBeCloseTo(finish(p).time, 6);
  });
  it('more running gets faster, continuous is fastest', () => {
    const rows = ratioTable({ ...hm, runPace: 345 });
    const times = rows.map(r => r.f.time);
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeLessThan(times[i - 1]);
  });
});

suite('parsing', () => {
  it('reads paces, clocks and totals', () => {
    expect(parsePace('5:24')).toBe(324);
    expect(parsePace('5,5')).toBe(330);
    expect(parseTotal('2:15')).toBe(8100);
    expect(parseTotal('2:15:30')).toBe(8130);
    expect(parseTotal('135')).toBe(8100);
    expect(parseClock('1:03:47')).toBe(3827);
    expect(parseClock('5:75')).toBeNull();
    expect(fmtDur(8130)).toBe('2:15:30');
    expect(fmtDur(324)).toBe('5:24');
  });
  it('uses the distance to tell minutes:seconds from hours:minutes', () => {
    expect(parseTotal('25:00', 5000)).toBe(1500);
    expect(parseTotal('0:25:00', 5000)).toBe(1500);
    expect(parseTotal('58:30', 10000)).toBe(3510);
    expect(parseTotal('1:05', 10000)).toBe(3900);
    expect(parseTotal('0:25', 5000)).toBe(1500);
    expect(parseTotal('2:15', HALF_MARATHON)).toBe(8100);
    expect(parseTotal('6:30', 42195)).toBe(23400);
    expect(parseTotal('2:75', HALF_MARATHON)).toBeNull();
  });
  it('reads back the displayed finish time', () => {
    for (const distance of [1000, 5000, 10000, HALF_MARATHON])
      for (const runPace of [200, 345, 480]) {
        const t = Math.round(finish({ ...hm, distance, runPace }).time);
        expect(parseTotal(fmtDur(t), distance)).toBe(t);
      }
  });
});
