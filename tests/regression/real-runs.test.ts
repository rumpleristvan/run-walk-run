/**
 * Real Apple Watch run/walk files. Personal FIT files are NOT in the repository:
 * put them under tests/fixtures/personal/ locally to run this.
 */
import { describe as suite, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseFit } from '../../src/fit/fit';
import { analyzeRun } from '../../src/analysis/runwalk';
import { fmtDur } from '../../src/calc/calc';

const CASES = [
  { file: 'run_2026-11-18.fit', cycles: 21, run: '5:24', walk: '9:44', runM: 7774, walkM: 2157, extras: 1 },
  { file: 'run_2026-11-09.fit', cycles: 19, run: '5:47', walk: '9:32', runM: 6917, walkM: 1994, extras: 2 },
];
for (const c of CASES) {
  const url = new URL(`../fixtures/personal/${c.file}`, import.meta.url);
  suite.skipIf(!existsSync(url))(`real run ${c.file}`, () => {
    it('matches the hand-checked segment analysis', () => {
      const a = analyzeRun(parseFit(new Uint8Array(readFileSync(url))));
      expect([a.runSec, a.walkSec]).toEqual([120, 60]);
      expect(a.cycles).toBe(c.cycles);
      expect(fmtDur(a.run.pace)).toBe(c.run);
      expect(fmtDur(a.walk.pace)).toBe(c.walk);
      expect(Math.round(a.run.distance)).toBe(c.runM);
      expect(Math.round(a.walk.distance)).toBe(c.walkM);
      expect(a.extras).toHaveLength(c.extras);
    });
  });
}
