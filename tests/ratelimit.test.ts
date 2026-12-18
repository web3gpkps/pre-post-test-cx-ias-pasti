import { describe, expect, it } from 'vitest';
import { overLimit } from '../server/http';

describe('batas laju per IP', () => {
  it('300 permintaan per menit lolos, berikutnya ditolak, lalu pulih setelah jendela habis', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 300; i++) expect(overLimit('1.2.3.4', t0)).toBe(0);
    expect(overLimit('1.2.3.4', t0 + 1000)).toBeGreaterThan(0);
    expect(overLimit('5.6.7.8', t0 + 1000)).toBe(0); // IP lain tidak terpengaruh
    expect(overLimit('1.2.3.4', t0 + 61_000)).toBe(0);
  });
});
