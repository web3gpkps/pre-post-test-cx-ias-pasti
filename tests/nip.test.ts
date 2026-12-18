import { describe, expect, it } from 'vitest';
import { maskName, nipRelated } from '../src/domain/identity';

describe('nipRelated', () => {
  it('6 digit terakhir berkerabat dengan nomor lengkap', () => {
    expect(nipRelated('456789', '123456789')).toBe(true);
    expect(nipRelated('123456789', '456789')).toBe(true);
  });
  it('sama persis, beda ekor, atau terlalu pendek → tidak berkerabat', () => {
    expect(nipRelated('123456', '123456')).toBe(false);
    expect(nipRelated('123456', '654321')).toBe(false);
    expect(nipRelated('56789', '123456789')).toBe(false);
  });
});

describe('maskName', () => {
  it('menyamarkan tiap kata', () => {
    expect(maskName('Budi Santoso')).toBe('Bu••• Sa•••');
    expect(maskName('  Al  Rizki ')).toBe('A• Ri•••');
  });
});
