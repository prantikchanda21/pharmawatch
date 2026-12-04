'use client';
import { PageTitle, Problem, Skeleton, number, display, useApi } from './ui';
import type { Metric } from './types';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  ReferenceLine,
} from 'recharts';
const percent = (x: unknown) =>
  x == null ? '—' : number(Number(x) * 100, 1) + '%';
export function Models() {
  const r = useApi<{ items: Metric[] }>('/api/model-metrics');
  const items = r.data?.items ?? [],
    get = (n: string) => items.find((x) => x.name === n)?.metrics_json ?? {},
    valid = get('planted-validation'),
    severity = get('severity-logistic'),
    sym = get('symptom-normalizer'),
    e2e = (sym.end_to_end ?? {}) as Record<string, number>,
    anomaly = get('window-isolation-forest');
  const text = Array.isArray(valid.textbook)
      ? (valid.textbook as Record<string, unknown>[])
      : [],
    roc = Array.isArray(severity.roc_curve)
      ? (severity.roc_curve as { fpr: number; tpr: number }[])
      : [],
    matrix = Array.isArray(severity.confusion_matrix)
      ? (severity.confusion_matrix as number[][])
      : [],
    features =
      severity.features && typeof severity.features === 'object'
        ? Object.entries(severity.features)
        : [];
  return (
    <main className="pw-work">
      <PageTitle path="Model & validation" title="Model & validation">
        Measured performance, data lineage and the assumptions behind each
        signal.
      </PageTitle>
      <Problem {...r} />
      {r.loading && <Skeleton />}
      <div className="pw-col">
        <div className="pw-kpis">
          {[
            [percent(valid.recall), 'Planted signal recall'],
            [
              percent(valid.precision_at_k),
              'Precision at ' + number(valid.k, 0),
            ],
            [number(severity.roc_auc, 3), 'Severity ROC-AUC'],
            [
              number(valid.textbook_detected, 0) +
                ' / ' +
                number(valid.textbook_evaluable, 0),
              'Textbook pairs meeting criterion / evaluable',
            ],
          ].map(([v, l]) => (
            <div className="pw-kpi" key={l}>
              <strong>{v}</strong>
              <span>{l}</span>
            </div>
          ))}
        </div>
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Planted cluster recovery</h2>
            <span className="pw-badge pw-amber">Simulated validation set</span>
          </div>
          <p className="pw-highlight">
            {number(valid.detected, 0)} of {number(valid.total, 0)} deliberately
            planted strata were recovered in {number(valid.reports, 0)}{' '}
            synthetic reports. Precision at {number(valid.k, 0)} counts exact
            ingredient, term and stratum matches. Related global signals can
            rank above a planted regional signal.
          </p>
          {Array.isArray(valid.ranked) && (
            <details>
              <summary>Inspect ranked evidence</summary>
              <div className="pw-scroll" style={{ maxHeight: 320 }}>
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Pair</th>
                      <th>Scope</th>
                      <th>Exact plant</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(valid.ranked as Record<string, unknown>[])
                      .slice(0, 40)
                      .map((x, i) => (
                        <tr key={i}>
                          <td>{display(x.rank)}</td>
                          <td>
                            {display(x.generic_name)} · {display(x.meddra_pt)}
                          </td>
                          <td>
                            {display(x.scope_type)} · {display(x.scope_value)}
                          </td>
                          <td>{x.planted ? 'Yes' : 'No'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </section>
        <div className="pw-two">
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Severity model</h2>
            </div>
            <p className="pw-help">
              {display(severity.positive_label)} ·{' '}
              {display(severity.training_source)}
            </p>
            {roc.length > 0 && (
              <div
                className="pw-chart"
                aria-label="Receiver operating characteristic curve"
                role="img"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={roc}
                    margin={{ bottom: 20, left: 0, right: 20, top: 16 }}
                  >
                    <XAxis
                      type="number"
                      dataKey="fpr"
                      domain={[0, 1]}
                      label={{
                        value: 'False positive rate',
                        position: 'insideBottom',
                        offset: -12,
                        fontSize: 12,
                      }}
                    />
                    <YAxis
                      domain={[0, 1]}
                      label={{
                        value: 'True positive rate',
                        angle: -90,
                        fontSize: 12,
                        position: 'insideLeft',
                      }}
                    />
                    <CartesianGrid stroke="var(--pw-border)" />
                    <Tooltip />
                    <ReferenceLine
                      segment={[
                        { x: 0, y: 0 },
                        { x: 1, y: 1 },
                      ]}
                      stroke="var(--pw-muted)"
                      strokeDasharray="4 4"
                    />
                    <Area
                      dataKey="tpr"
                      stroke="var(--pw-teal)"
                      fill="var(--pw-cyan)"
                      fillOpacity={0.2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            {matrix.length === 2 && (
              <table className="pw-table">
                <caption>
                  Held-out confusion matrix at threshold{' '}
                  {number(severity.decision_threshold)}
                </caption>
                <thead>
                  <tr>
                    <th>Actual / predicted</th>
                    <th>Negative</th>
                    <th>Positive</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row, i) => (
                    <tr key={i}>
                      <th>{i ? 'Positive' : 'Negative'}</th>
                      {row.map((v, j) => (
                        <td key={j}>{number(v, 0)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>What influences the score</h2>
            </div>
            <p className="pw-help">
              Logistic coefficients change the model’s log odds when a feature
              increases by one unit. Approximate contributions for a report
              multiply each feature by its coefficient.
            </p>
            <div className="pw-list">
              {features
                .sort((a, b) => Math.abs(Number(b[1])) - Math.abs(Number(a[1])))
                .map(([k, v]) => (
                  <div className="pw-statline" key={k}>
                    <span>{display(k)}</span>
                    <meter
                      min="0"
                      max={Math.max(
                        ...features.map((f) => Math.abs(Number(f[1]))),
                      )}
                      value={Math.abs(Number(v))}
                    />
                    <b>{number(v, 3)}</b>
                  </div>
                ))}
            </div>
          </section>
        </div>
        <div className="pw-two">
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Symptom normalisation</h2>
            </div>
            <p>
              A curated English, Hinglish and Devanagari lexicon,
              lexicon-learned spelling correction and a character n-gram
              retrieval model map patient wording to preferred terms. Users can
              correct extracted terms before submitting.
            </p>
            {sym.end_to_end != null && (
              <p className="pw-highlight">
                End-to-end on {number(e2e.n, 0)} free-text patient phrases:{' '}
                {percent(e2e.top1)} correct (v1.0: {percent(e2e.v1_0_top1)})
              </p>
            )}
            <p className={sym.end_to_end != null ? undefined : 'pw-highlight'}>
              Retrieval model on {number(sym.n, 0)} held-out aliases: top-1{' '}
              {percent(sym.top1)} · top-3 {percent(sym.top3)}
              {sym.lexicon_aliases != null &&
                ' · ' + number(sym.lexicon_aliases, 0) + ' aliases indexed'}
            </p>
            {sym.evaluation != null && (
              <p className="pw-help">{display(sym.evaluation)}</p>
            )}
          </section>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Window anomalies</h2>
            </div>
            <p>
              The Isolation Forest scores drug–week features including volume,
              severity, age and region mix. An outlying window prioritises
              analyst review.
            </p>
            <p className="pw-highlight">
              {number(anomaly.n_windows, 0)} windows · threshold{' '}
              {number(anomaly.threshold, 3)}
            </p>
          </section>
        </div>
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Textbook positive controls</h2>
          </div>
          <p className="pw-help">
            Ranks are available only when the reference contains the required
            counts. Missing margins make a pair unevaluable.
          </p>
          <div className="pw-scroll">
            <table className="pw-table">
              <thead>
                <tr>
                  <th>Drug</th>
                  <th>Term</th>
                  <th>Rank</th>
                  <th>ROR lower bound</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {text.map((x, i) => (
                  <tr key={i}>
                    <td>{display(x.generic_name)}</td>
                    <td>{display(x.meddra_pt)}</td>
                    <td>{number(x.rank, 0)}</td>
                    <td>{number(x.ror_ci_low)}</td>
                    <td>
                      {display(
                        x.assessment ??
                          (x.matched ? 'Matched' : 'Outside threshold'),
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="pw-card pw-doc">
          <div className="pw-cardhead">
            <h2>Reading the statistics</h2>
          </div>
          <p>
            Among platform reports for a drug, <b>a</b> mention the symptom and{' '}
            <b>b</b> do not. Among FAERS reports for the same drug, <b>c</b>{' '}
            mention it and <b>d</b> do not. Scope filters apply to the platform
            cohort. The external reference is unstratified.
          </p>
          <div className="pw-scroll">
            <table className="pw-table">
              <thead>
                <tr>
                  <th>Measure</th>
                  <th>Calculation</th>
                  <th>Review criterion</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>PRR</td>
                  <td>[a / (a+b)] ÷ [c / (c+d)]</td>
                  <td>a ≥ 3, PRR ≥ 2, Pearson χ² ≥ 4</td>
                </tr>
                <tr>
                  <td>ROR</td>
                  <td>(a × d) / (b × c), log-scale 95% CI</td>
                  <td>Lower bound &gt; 1</td>
                </tr>
                <tr>
                  <td>IC</td>
                  <td>log₂[(a+0.5)/(E+0.5)], E = (a+b)(a+c)/N</td>
                  <td>Posterior lower bound IC025 &gt; 0</td>
                </tr>
                <tr>
                  <td>EBGM</td>
                  <td>
                    exp[ψ(a+α)] / (Eref+β), Gamma prior fit across reference
                    cells
                  </td>
                  <td>Posterior fifth percentile EB05 ≥ 2</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="pw-help">
            Cells with zero counts receive a 0.5 correction for ratio estimates.
            The platform stores flaggable pairs with at least three reports and
            an aligned reference.
          </p>
        </section>
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Data lineage</h2>
          </div>
          <div className="pw-three">
            <div>
              <h3>Reference profiles</h3>
              <p className="pw-help">
                openFDA event counts supply denominators. FDA labels and SIDER
                supply known effects and source-specific frequencies.
              </p>
            </div>
            <div>
              <h3>Local observations</h3>
              <p className="pw-help">
                Indian brand seeds and RxNorm map medicine names to ingredients.
                Submitted and simulated reports carry separate provenance.
              </p>
            </div>
            <div>
              <h3>Reviewable evidence</h3>
              <p className="pw-help">
                The pipeline records reference counts, shrinkage estimates and
                validation results. Analysts inspect evidence and record
                decisions.
              </p>
            </div>
          </div>
        </section>
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Limits of interpretation</h2>
          </div>
          <p>
            Reporting behaviour, duplicates, co-medication, age and indication
            can alter reporting ratios. Many overlapping strata increase the
            chance of spurious findings. Spontaneous reports lack population
            exposure denominators and cannot establish incidence or causality.
            Synthetic benchmarks measure pipeline recovery under planted
            conditions. A severity score trained on simulation requires external
            validation before clinical use.
          </p>
        </section>
      </div>
    </main>
  );
}
