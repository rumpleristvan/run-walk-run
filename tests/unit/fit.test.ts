import { describe as suite, it, expect } from 'vitest';
import { crc16, parseFit, dataMessages, MSG, FitError } from '../../src/fit/fit';
import { makeRun, T0 } from '../helpers/synth';

suite('crc16', () => {
  it('is 0 over data followed by its own CRC', () => {
    const data = Uint8Array.from([1, 2, 3, 250, 99]);
    const c = crc16(data);
    expect(crc16(Uint8Array.from([...data, c & 0xff, c >> 8]))).toBe(0);
  });
});

suite('parseFit', () => {
  it('reads records of a valid file', () => {
    const f = parseFit(makeRun([[10, 3]]));
    const recs = dataMessages(f.msgs, MSG.RECORD);
    expect(recs).toHaveLength(10);
    expect(recs[0].vals[253]).toBe(T0);
  });
  it('rejects a corrupted file', () => {
    const b = makeRun([[10, 3]]);
    b[30] ^= 1;
    expect(() => parseFit(b)).toThrow(FitError);
  });
  it('rejects non-FIT data', () => {
    expect(() => parseFit(new TextEncoder().encode('hello world, not a fit file'))).toThrow(/FIT/);
  });
});
