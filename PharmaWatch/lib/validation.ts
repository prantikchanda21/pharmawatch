import { z } from 'zod';
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + 'T00:00:00Z');
    return (
      Number.isFinite(+d) &&
      d.toISOString().slice(0, 10) === s &&
      s <= new Date().toISOString().slice(0, 10)
    );
  }, 'Enter a valid date up to today.');
const short = z.string().trim().max(100);
const ids = z.array(z.string().min(1).max(160)).max(12);
export const medicineSchema = z
  .object({
    drug_ids: ids.min(1),
    brand_id: short.nullish(),
    dose_value: z.coerce.number().positive().max(100000),
    dose_unit: z.enum([
      'mg',
      'g',
      'mcg',
      'µg',
      'mL',
      'ml',
      'units',
      'IU',
      'tablet',
      'tablets',
      'drops',
      'puffs',
      'puff',
      'drop',
      'capsule',
      '%',
    ]),
    route: short,
    frequency: short,
    indication: short.optional(),
    start_date: day.optional(),
    stop_date: day.optional(),
  })
  .refine((m) => !m.start_date || !m.stop_date || m.start_date <= m.stop_date, {
    message: 'Stop date precedes start date.',
  });
export const reportSchema = z
  .object({
    session_token: z.string().uuid(),
    medicines: z.array(medicineSchema).min(1).max(8),
    symptoms: z.array(short.min(1)).max(20),
    symptom_matches: z
      .array(z.object({ pt: short, confidence: z.number().min(0).max(1) }))
      .max(20)
      .optional(),
    free_text: z.string().max(1200).optional(),
    onset_date: day,
    severity: z.enum(['mild', 'moderate', 'severe', 'life-threatening']),
    outcome: short.optional(),
    dechallenge: short.optional(),
    rechallenge: short.optional(),
    age: z.number().int().min(0).max(120).nullish(),
    age_group: short.optional(),
    sex: short.optional(),
    state: short.optional(),
    city: short.optional(),
    conditions: z.array(short).max(10).optional(),
    allergies: z.array(short).max(10).optional(),
    concomitant_drug_ids: ids.optional(),
    consent: z.literal(true),
    is_simulated: z.boolean().optional(),
  })
  .refine((r) => r.symptoms.length || r.free_text?.trim(), {
    message: 'Describe at least one symptom.',
  });
export const extractSchema = z.object({
  text: z.string().trim().min(1).max(1200),
});
