import { describe, expect, it } from 'vitest';
import { novelty, stats } from '../lib/stats';

describe('cross-source report counts', () => {
  it('matches the hand calculation with positive cells', () => {
    const s = stats(20, 80, 50, 950);
    expect(s.prr).toBeCloseTo(4, 10);
    expect(s.ror).toBeCloseTo(4.75, 10);
    expect(s.ic).toBeCloseTo(Math.log2(20.5 / ((100 * 70) / 1100 + 0.5)), 10);
    expect(s.evans).toBe(true);
  });
  it('uses finite estimates when a reference cell is zero', () => {
    const s = stats(3, 2, 0, 110);
    expect(Number.isFinite(s.ror_ci_high)).toBe(true);
    expect(s.low_evidence).toBe(true);
  });
  it('rejects a missing reference denominator', () =>
    expect(() => stats(5, 25, 0, 0)).toThrow());
  it('gives precedence to the current indexed label', () => {
    expect(novelty(['sider', 'label'])).toBe('known_on_label');
    expect(novelty(['sider'])).toBe('known_sider');
    expect(novelty([])).toBe('unlabelled');
  });
});
