import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrub } from '../lib/extraction';
import { extract } from '../lib/normalize';
import { medicineSchema } from '../lib/validation';
import { adminToken, requireAdmin } from '../lib/security';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('report safety controls', () => {
  it('scrubs contact identifiers before extraction', () => {
    const cleaned = scrub(
      'Dizzy. email person@example.com phone +91 98123 45678. My name is Jane Smith.',
    );
    expect(cleaned).toContain('Dizzy');
    expect(cleaned).not.toMatch(/person|example|98123|Jane Smith/);
  });
  it('retains affirmed symptoms beside a negation', () => {
    expect(extract('No rash or fever but headache').map((x) => x.pt)).toEqual([
      'headache',
    ]);
    expect(extract('No vomiting but chakkar aana').map((x) => x.pt)).toEqual([
      'dizziness',
    ]);
  });
  const medicine = {
    drug_ids: ['paracetamol'],
    dose_value: 650,
    dose_unit: 'mg',
    route: 'oral',
    frequency: 'once',
  };
  it('rejects invalid doses, impossible calendar days and reversed dates', () => {
    expect(medicineSchema.safeParse(medicine).success).toBe(true);
    for (const patch of [
      { dose_value: -1 },
      { dose_value: 100001 },
      { start_date: '2025-02-30' },
      { start_date: '2025-03-03', stop_date: '2025-03-02' },
    ]) {
      expect(medicineSchema.safeParse({ ...medicine, ...patch }).success).toBe(
        false,
      );
    }
  });
  it('rejects expired analyst credentials', async () => {
    vi.stubEnv('ADMIN_PASSWORD', 'test-only-secret');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const req = new Request('https://example.test/api/admin', {
      headers: { cookie: 'pw_admin=' + adminToken() },
    });
    await expect(requireAdmin(req)).resolves.toBeUndefined();
    vi.advanceTimersByTime(8 * 3600000 + 1);
    await expect(requireAdmin(req)).rejects.toMatchObject({ status: 401 });
  });
});
