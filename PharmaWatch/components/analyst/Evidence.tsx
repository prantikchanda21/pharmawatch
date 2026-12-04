'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BookOpen, Download, FileJson, FlaskConical } from 'lucide-react';
import {
  Badge,
  Empty,
  PageTitle,
  Problem,
  Skeleton,
  display,
  number,
  useApi,
} from './ui';
import { Breakdown, Timeline } from './charts';
import type { Detail, Interaction, Signal } from './types';
export function Interactions({ items }: { items: Interaction[] }) {
  if (!items.length)
    return <Empty>No qualifying concomitant medicine pairs.</Empty>;
  return (
    <div className="pw-scroll">
      <table className="pw-table">
        <thead>
          <tr>
            <th>Concomitant pair</th>
            <th>Symptom</th>
            <th>Reports</th>
            <th>ROR (95% CI)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const x = item as Interaction & {
              concomitant_generic?: string;
              partner_name?: string;
              meddra_pt?: string;
              ror_ci_low?: number;
              ror_ci_high?: number;
            };
            return (
              <tr key={i}>
                <td>
                  {x.generic_name || x.drug_a || x.drug1} +{' '}
                  {x.concomitant_generic ||
                    x.partner_name ||
                    x.partner ||
                    x.drug_b ||
                    x.drug2}
                </td>
                <td>{display(x.meddra_pt)}</td>
                <td>{number(x.n_reports ?? x.count, 0)}</td>
                <td>
                  {number(x.ror)} ({number(x.ror_ci_low)}–
                  {number(x.ror_ci_high)})
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="pw-help">
        Co-reporting can reflect shared indications and prescribing patterns. A
        pair merits review for confounding.
      </p>
    </div>
  );
}
export function StatusForm({
  ids,
  bulk = false,
  onDone,
}: {
  ids: string[];
  bulk?: boolean;
  onDone: () => void;
}) {
  const [status, setStatus] = useState('under_review'),
    [note, setNote] = useState(''),
    [assignee, setAssignee] = useState(''),
    [msg, setMsg] = useState(''),
    [sending, setSending] = useState(false);
  return (
    <form
      className="pw-col"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ids.length || sending) return;
        setSending(true);
        setMsg('');
        try {
          const res = await fetch(
            bulk
              ? '/api/admin/reviews'
              : '/api/signals/' + encodeURIComponent(ids[0]),
            {
              method: bulk ? 'POST' : 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...(bulk ? { ids } : {}),
                status,
                analyst_note: note,
                assignee: assignee || undefined,
              }),
            },
          );
          if (!res.ok)
            throw Error(
              res.status === 401 || res.status === 403
                ? 'Sign in as an analyst to save a review.'
                : (await res.json()).error || 'Review could not be saved.',
            );
          setNote('');
          setMsg('Review saved.');
          onDone();
        } catch (err) {
          setMsg(err instanceof Error ? err.message : 'Request failed.');
        } finally {
          setSending(false);
        }
      }}
    >
      <div className="pw-fields">
        <label>
          Review status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {['new', 'under_review', 'confirmed', 'dismissed'].map((s) => (
              <option key={s} value={s}>
                {display(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Assigned analyst alias
          <input
            value={assignee}
            maxLength={50}
            onChange={(e) => setAssignee(e.target.value)}
            placeholder="Optional"
          />
        </label>
      </div>
      <label>
        Analyst note
        <textarea
          required
          minLength={3}
          maxLength={800}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Evidence supporting this decision"
        />
      </label>
      <div className="pw-actions">
        <button className="pw-primary" disabled={sending || !ids.length}>
          {sending
            ? 'Saving…'
            : bulk
              ? 'Update selected signals'
              : 'Save review'}
        </button>
        <span role="status">{msg}</span>
      </div>
    </form>
  );
}
export function Evidence({ id }: { id: string }) {
  const [revision, setRevision] = useState(0),
    [cohort, setCohort] = useState<string | null>(null),
    [tour, setTour] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setTour(p.get('tour') === '1');
    setCohort(
      p.get('simulated') ||
        (localStorage.getItem('pharma-demo') === '0' ? 'exclude' : 'include'),
    );
  }, []);
  const r = useApi<Detail>(
    cohort
      ? '/api/signals/' +
          encodeURIComponent(id) +
          '?simulated=' +
          encodeURIComponent(cohort)
      : null,
    revision,
  );
  const v = r.data,
    s = v?.signal;
  return (
    <main className="pw-work">
      <PageTitle
        path="Signal evidence"
        title={s ? s.generic_name + ' · ' + s.meddra_pt : 'Signal evidence'}
        actions={
          <Link className="pw-action" href="/dashboard">
            Dashboard
          </Link>
        }
      />
      <Problem {...r} />
      {(!cohort || r.loading) && <Skeleton />}
      {s && v && (
        <div className="pw-col">
          {tour && (
            <section className="pw-guide">
              <strong>Judge tour · Read the signal</strong>
              <p>
                Inspect the report counts, uncertainty bounds and time pattern
                below.{' '}
                <Link href="/models">View recovery of planted signals</Link>
              </p>
            </section>
          )}
          <div className="pw-flex">
            <Badge value={s.novelty} />
            <Badge value={s.status} />
            <span className="pw-pill">
              {display(s.scope_type)} · {display(s.scope_value)}
            </span>
            {cohort !== 'exclude' && (
              <span className="pw-badge pw-amber">
                Includes simulated demo data
              </span>
            )}
          </div>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Why this pair was flagged</h2>
              <FlaskConical size={18} />
            </div>
            <p className="pw-highlight">
              {s.explanation ||
                'The selected cohort contains ' +
                  number(s.n_reports, 0) +
                  ' reports for this pair. Its reporting ratios and uncertainty bounds are shown below.'}
            </p>
            <p className="pw-help" style={{ marginTop: 12 }}>
              First seen {s.first_seen?.slice(0, 10)} · Updated{' '}
              {s.last_updated?.slice(0, 10)} ·{' '}
              {s.n_reports < 10
                ? 'Few reports. Interpret estimates cautiously.'
                : 'Reporting signals require individual case assessment.'}
            </p>
          </section>
          <div className="pw-two">
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Disproportionality estimates</h2>
              </div>
              <div className="pw-scroll">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>Measure</th>
                      <th>Estimate</th>
                      <th>Uncertainty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['PRR', s.prr, 'Lower bound ' + number(s.prr_lower)],
                      [
                        'ROR',
                        s.ror,
                        number(s.ror_ci_low) +
                          '–' +
                          number(s.ror_ci_high) +
                          ' (95% CI)',
                      ],
                      [
                        'Information component',
                        s.ic,
                        'IC025 ' + number(s.ic025),
                      ],
                      ['Gamma–Poisson EBGM', s.ebgm, 'EB05 ' + number(s.eb05)],
                    ].map(([name, n, ci]) => (
                      <tr key={String(name)}>
                        <th>{name}</th>
                        <td>{number(n)}</td>
                        <td>{ci}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="pw-help">
                Chi-square {number(s.prr_chi2)} · Window anomaly score{' '}
                {number(s.anomaly_score)}.{' '}
                <Link href="/models">How the measures work</Link>
              </p>
              <IntervalPlot signal={s} />
            </section>
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Contingency table</h2>
              </div>
              <div className="pw-scroll">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>Report source</th>
                      <th>With symptom</th>
                      <th>Other reports</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th>Platform, selected drug</th>
                      <td>{number(v.table.a, 0)}</td>
                      <td>{number(v.table.b, 0)}</td>
                    </tr>
                    <tr>
                      <th>FAERS reference</th>
                      <td>{number(v.table.c, 0)}</td>
                      <td>{number(v.table.d, 0)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="pw-help">
                Cells contain report counts. Population incidence requires
                exposure denominators and follow-up.
              </p>
            </section>
          </div>
          <div className="pw-two">
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Weekly report timeline</h2>
              </div>
              <Timeline
                data={v.series ?? []}
                marker={
                  typeof s.evidence_json?.changepoint === 'string'
                    ? s.evidence_json.changepoint
                    : undefined
                }
              />
            </section>
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Age distribution</h2>
              </div>
              <Breakdown data={v.demographics?.age_groups ?? []} />
            </section>
          </div>
          <div className="pw-two">
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Location and sex</h2>
              </div>
              <div className="pw-gridlist">
                {[
                  ...(v.demographics?.regions ?? []),
                  ...(v.demographics?.sex ?? []),
                ].map((g, i) => (
                  <div key={i}>
                    <span className="pw-help">{g.name}</span>
                    <h3>{number(g.count, 0)}</h3>
                  </div>
                ))}
              </div>
            </section>
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Reference sources</h2>
                <BookOpen size={18} />
              </div>
              <div className="pw-list">
                {v.sources?.map((source, i) => {
                  const href = typeof source === 'string' ? source : source.url;
                  const label =
                    typeof source === 'string'
                      ? href
                      : source.label ||
                        source.source ||
                        (source as { name?: string }).name ||
                        href;
                  return href && /^https?:\/\//.test(href) ? (
                    <div key={i}>
                      <a target="_blank" rel="noreferrer" href={href}>
                        {label}
                      </a>
                      {typeof source !== 'string' && source.frequency_text && (
                        <p>Listed frequency · {source.frequency_text}</p>
                      )}
                    </div>
                  ) : null;
                })}
              </div>
              {!v.sources?.length && (
                <p className="pw-help">
                  No matching label or SIDER record in the loaded snapshot.
                </p>
              )}
              <Link href={'/drugs/' + encodeURIComponent(s.drug_id)}>
                Open drug profile
              </Link>
            </section>
          </div>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>De-identified examples</h2>
            </div>
            {v.examples?.length ? (
              <div className="pw-scroll">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>Reported</th>
                      <th>Age group</th>
                      <th>Severity</th>
                      <th>Outcome</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.examples.map((e, i) => (
                      <tr key={i}>
                        <td>
                          {String(e.created_at || e.onset_date || '—').slice(
                            0,
                            10,
                          )}
                        </td>
                        <td>{display(e.age_group)}</td>
                        <td>{display(e.severity)}</td>
                        <td>{display(e.outcome)}</td>
                        <td>
                          {e.is_simulated === true
                            ? 'Simulated'
                            : e.is_simulated === false
                              ? 'Submitted'
                              : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No examples available in this cohort.</Empty>
            )}
          </section>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Possible interaction signals</h2>
            </div>
            <Interactions items={v.interactions ?? []} />
          </section>
          <div className="pw-two">
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Related signal records</h2>
              </div>
              {v.similar?.length ? (
                <div className="pw-list">
                  {v.similar.slice(0, 6).map((o) => (
                    <div key={o.id}>
                      <Link href={'/signals/' + o.id + '?simulated=' + cohort}>
                        {o.generic_name} · {o.meddra_pt}
                      </Link>{' '}
                      <span className="pw-help">
                        {o.scope_type} {o.scope_value}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>No related signal records in this snapshot.</Empty>
              )}
            </section>
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Analyst review</h2>
                <Link href="/admin">Sign in</Link>
              </div>
              <StatusForm ids={[id]} onDone={() => setRevision((n) => n + 1)} />
              {v.reviews?.map((x, i) => (
                <div className="pw-highlight" key={i}>
                  <Badge value={x.status} />
                  <p>{x.analyst_note}</p>
                  <small>
                    {x.reviewed_at?.slice(0, 10)} {x.assignee || ''}
                  </small>
                </div>
              ))}
            </section>
          </div>
          <div className="pw-actions">
            <a
              className="pw-action"
              href={
                '/api/export/report-summary.pdf?id=' + encodeURIComponent(id)
              }
            >
              <Download size={16} /> Analyst PDF dossier
            </a>
            <a
              className="pw-action"
              href={
                '/api/signals/' +
                encodeURIComponent(id) +
                '?simulated=' +
                cohort
              }
              download="signal-evidence.json"
            >
              <FileJson size={16} /> Evidence JSON
            </a>
          </div>
        </div>
      )}
    </main>
  );
}
function IntervalPlot({ signal: s }: { signal: Signal }) {
  const low = Number(s.ror_ci_low),
    high = Number(s.ror_ci_high),
    mid = Number(s.ror);
  if (!(low > 0 && high >= low && mid > 0)) return null;
  const a = Math.log(Math.min(0.75, low) * 0.8),
    b = Math.log(Math.max(1.25, high) * 1.2),
    x = (n: number) => 20 + (240 * (Math.log(n) - a)) / (b - a);
  return (
    <figure style={{ margin: '12px 0 0' }}>
      <svg
        viewBox="0 0 285 41"
        width="100%"
        height="55"
        role="img"
        aria-label={
          'ROR ' +
          number(mid) +
          ' with 95% confidence interval ' +
          number(low) +
          ' to ' +
          number(high)
        }
      >
        <line x1="10" x2="275" y1="17" y2="17" stroke="var(--pw-border)" />
        <line
          x1={x(1)}
          x2={x(1)}
          y1="4"
          y2="29"
          stroke="var(--pw-muted)"
          strokeDasharray="2 2"
        />
        <text
          x={x(1)}
          y="40"
          fill="var(--pw-muted)"
          fontSize="9"
          textAnchor="middle"
        >
          1
        </text>
        <line
          x1={x(low)}
          x2={x(high)}
          y1="17"
          y2="17"
          stroke="var(--pw-teal)"
          strokeWidth="3"
        />
        <circle cx={x(mid)} cy="17" r="5" fill="var(--pw-teal)" />
      </svg>
      <figcaption className="pw-help">
        Reporting odds ratio and 95% interval, log scale.
      </figcaption>
    </figure>
  );
}
