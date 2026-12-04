export function stats(a: number, b: number, c: number, d: number) {
  if (
    [a, b, c, d].some((n) => !Number.isSafeInteger(n) || n < 0) ||
    !(a + b && c + d)
  ) {
    throw new RangeError(
      'Both rows of the contingency table need measured report counts.',
    );
  }
  const correction = Math.min(a, b, c, d) === 0 ? 0.5 : 0;
  const [A, B, C, D] = [a, b, c, d].map((n) => n + correction);
  const prr = A / (A + B) / (C / (C + D));
  const prr_lower =
    prr *
    Math.exp(
      -1.96 * Math.sqrt(Math.max(0, 1 / A - 1 / (A + B) + 1 / C - 1 / (C + D))),
    );
  const ror = (A * D) / (B * C);
  const se = Math.sqrt(1 / A + 1 / B + 1 / C + 1 / D);
  const ror_ci_low = ror * Math.exp(-1.96 * se),
    ror_ci_high = ror * Math.exp(1.96 * se);
  const total = a + b + c + d;
  const denom = (a + b) * (c + d) * (a + c) * (b + d);
  const prr_chi2 = denom ? (total * (a * d - b * c) ** 2) / denom : 0;
  const expected = ((a + b) * (a + c)) / total;
  const shape = a + 0.5;
  const ic = Math.log2(shape / (expected + 0.5));
  const ic025 =
    ic +
    3 *
      Math.log2(
        Math.max(
          1e-9,
          1 - 1 / (9 * shape) - 1.959963984540054 / (3 * Math.sqrt(shape)),
        ),
      );
  const evans = a >= 3 && prr >= 2 && prr_chi2 >= 4;
  const ror_flag = ror_ci_low > 1,
    ic_flag = ic025 > 0;
  return {
    prr,
    prr_lower,
    prr_chi2,
    ror,
    ror_ci_low,
    ror_ci_high,
    ic,
    ic025,
    evans,
    ror_flag,
    ic_flag,
    flagged: a >= 3 && (evans || ror_flag || ic_flag),
    low_evidence: a < 10,
  };
}

export function novelty(sources: string[]) {
  if (sources.includes('label')) return 'known_on_label';
  if (sources.includes('sider')) return 'known_sider';
  return 'unlabelled';
}

// Lanczos log Gamma and regularised incomplete Gamma (series + continued fraction).
// Inputs to these routines are strictly positive posterior shapes.
function logGamma(z: number): number {
  const c = [
    676.5203681218851, -1259.1392167224028, 771.3234287776531,
    -176.6150291621406, 12.507343278686905, -0.13857109526572012,
    9.984369578019572e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5)
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const x = z - 1;
  let sum = 0.9999999999998099;
  for (let i = 0; i < c.length; i++) sum += c[i] / (x + i + 1);
  const t = x + c.length - 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum)
  );
}

function gammaCDF(shape: number, x: number) {
  if (x <= 0) return 0;
  const factor = Math.exp(-x + shape * Math.log(x) - logGamma(shape));
  if (x < shape + 1) {
    let term = 1 / shape,
      sum = term;
    for (let n = 1; n < 20000; n++) {
      term *= x / (shape + n);
      sum += term;
      if (Math.abs(term) <= Math.abs(sum) * 1e-13) break;
    }
    return sum * factor;
  }
  let b = x + 1 - shape,
    c = 1e30,
    d = 1 / b,
    h = d;
  for (let n = 1; n < 20000; n++) {
    const an = n * (shape - n);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-13) break;
  }
  return 1 - factor * h;
}

export function ebStats(
  a: number,
  expected: number,
  alpha: number,
  beta: number,
) {
  if (
    ![a, expected, alpha, beta].every(Number.isFinite) ||
    a < 0 ||
    expected < 0 ||
    alpha <= 0 ||
    beta <= 0
  )
    throw new RangeError('Invalid Gamma-Poisson inputs.');
  const shape = a + alpha,
    rate = expected + beta;
  let x = shape,
    psi = 0;
  while (x < 12) {
    psi -= 1 / x;
    x++;
  }
  const inv = 1 / x,
    inv2 = inv * inv;
  psi +=
    Math.log(x) - inv / 2 - inv2 * (1 / 12 - inv2 * (1 / 120 - inv2 / 252));
  let lo = 0,
    hi = shape + 8 * Math.sqrt(shape) + 8;
  for (let i = 0; i < 65; i++) {
    const mid = (lo + hi) / 2;
    if (gammaCDF(shape, mid) < 0.05) lo = mid;
    else hi = mid;
  }
  return { ebgm: Math.exp(psi) / rate, eb05: (lo + hi) / (2 * rate) };
}
