import model from '../data/models/severity.json';

export function seriousness(input: {
  age?: number | null;
  severity: string;
  concomitantCount?: number;
}) {
  const features: Record<keyof typeof model.coefficients, number> = {
    age_decades: (input.age ?? model.age_imputation) / 10,
    age_missing: Number(input.age == null),
    concomitant_count: input.concomitantCount ?? 0,
    moderate: Number(input.severity === 'moderate'),
    severe: Number(input.severity === 'severe'),
    life_threatening: Number(input.severity === 'life-threatening'),
  };
  const contributions = (
    Object.keys(features) as (keyof typeof features)[]
  ).map((feature) => ({
    feature,
    contribution: features[feature] * model.coefficients[feature],
  }));
  const logOdds = contributions.reduce(
    (v, x) => v + x.contribution,
    model.intercept,
  );
  return {
    probability: 1 / (1 + Math.exp(-logOdds)),
    contributions: contributions.sort(
      (a, b) => Math.abs(b.contribution) - Math.abs(a.contribution),
    ),
    endpoint: model.endpoint,
    disclaimer:
      'Research demonstration trained on simulated outcomes. Do not use this score to triage care.',
  };
}
