'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Activity,
  FlaskConical,
  MapPin,
  Radio,
  Download,
  Pause,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Badge,
  Empty,
  PageTitle,
  Problem,
  Skeleton,
  csvDownload,
  number,
  useApi,
  useLive,
  LiveBadge,
  ago,
  type LiveFeed,
} from './ui';
import { Breakdown, Heatmap, IndiaMap, SearchDrug, Timeline } from './charts';
import type { Geo, Signal, Trends } from './types';

const blank = {
  drug: '',
  atc_class: '',
  symptom: '',
  soc: '',
  age_group: '',
  sex: '',
  state: '',
  from: '',
  to: '',
  granularity: 'week',
  novelty: '',
  scope: '',
  status: '',
  min_score: '',
};
import manifest from '@/data/planted_signals.json';
export function Dashboard() {
  const [f, setF] = useState(blank),
    [drugLabel, setDrugLabel] = useState(''),
    [cohort, setCohort] = useState('include'),
    [tour, setTour] = useState(false);
  const [sort, setSort] = useState('emerging'),
    [page, setPage] = useState(1),
    [index, setIndex] = useState(0),
    [play, setPlay] = useState(false);
  useEffect(() => {
    const sync = () =>
      setCohort(
        localStorage.getItem('pharma-demo') === '0' ? 'exclude' : 'include',
      );
    sync();
    const q = new URLSearchParams(window.location.search);
    if (q.get('simulated') === '0') setCohort('exclude');
    if (q.get('simulated') === '1') setCohort('include');
    setTour(q.get('tour') === '1');
    window.addEventListener('pharma-demo-change', sync);
    return () => window.removeEventListener('pharma-demo-change', sync);
  }, []);
  const change = (k: keyof typeof blank, v: string) => {
    setF((old) => ({ ...old, [k]: v }));
    setPage(1);
    setIndex(0);
    setPlay(false);
  };
  const base = new URLSearchParams({
    simulated: cohort,
    demo: cohort === 'exclude' ? '0' : '1',
  });
  Object.entries(f).forEach(([k, v]) => {
    if (v) base.set(k, v);
  });
  const live = useLive(cohort ?? 'include');
  const trends = useApi<Trends>('/api/trends?' + base, live.tick),
    geo = useApi<Geo>('/api/geo/summary?' + base, live.tick);
  const query = new URLSearchParams(base);
  query.set('page', String(page));
  query.set('limit', '12');
  query.set('sort', sort);
  query.set('group', 'pair');
  const signals = useApi<{ items: Signal[]; total: number }>(
    '/api/signals?' + query,
    live.tick,
  );
  const series = trends.data?.series ?? [],
    showN = index || series.length;
  useEffect(() => {
    if (!play || !series.length) return;
    const timer = setInterval(() => {
      setIndex((old) => Math.min(series.length, (old || 0) + 1));
    }, 380);
    return () => clearInterval(timer);
  }, [play, series.length]);
  useEffect(() => {
    if (index >= series.length && play) setPlay(false);
  }, [index, series.length, play]);
  const k = trends.data?.kpis;
  const guide =
    signals.data?.items.find((s) =>
      manifest.signals.some(
        (p) =>
          p.generic_name === s.generic_name &&
          p.meddra_pt === s.meddra_pt &&
          p.scope_type === s.scope_type &&
          p.scope_value === s.scope_value,
      ),
    ) ?? signals.data?.items.find((s) => s.evidence_json?.emerging === true);
  const input = (key: keyof typeof blank, label: string, type = 'text') => (
    <label>
      {label}
      <input
        type={type}
        value={f[key]}
        onChange={(e) => change(key, e.target.value)}
      />
    </label>
  );
  const select = (
    key: keyof typeof blank,
    label: string,
    options: string[],
  ) => (
    <label>
      {label}
      <select value={f[key]} onChange={(e) => change(key, e.target.value)}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o.replaceAll('_', ' ')}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <main className="pw-work">
      <PageTitle
        title="Signal dashboard"
        path="Surveillance"
        actions={<LiveBadge online={live.online} seenAt={live.seenAt} />}
      >
        Explore medicine safety reports across India. Select a signal to inspect
        its evidence.
      </PageTitle>
      <div className="pw-col">
        {tour && (
          <section className="pw-guide">
            <strong>Judge tour · Explore the evidence</strong>
            <p>
              Your submission contributes to the dashboard. Judge-mode
              submissions carry the simulated flag.{' '}
              {guide && (
                <Link
                  href={'/signals/' + guide.id + '?tour=1&simulated=' + cohort}
                >
                  Open a signal and read why it was flagged
                </Link>
              )}
            </p>
          </section>
        )}
        <div className="pw-flex">
          <label>
            Report cohort
            <select
              value={cohort}
              onChange={(e) => {
                setCohort(e.target.value);
                setPage(1);
                setIndex(0);
                if (e.target.value !== 'only') {
                  localStorage.setItem(
                    'pharma-demo',
                    e.target.value === 'exclude' ? '0' : '1',
                  );
                  window.dispatchEvent(new Event('pharma-demo-change'));
                }
              }}
            >
              <option value="include">All reports, including simulated</option>
              <option value="exclude">Submitted reports only</option>
              <option value="only">Simulated reports only</option>
            </select>
          </label>
          {cohort !== 'exclude' && (
            <span className="pw-badge pw-amber">
              Simulated demo data included
            </span>
          )}
        </div>
        <Problem {...trends} />
        <div className="pw-kpis">
          {(
            [
              [Activity, 'Reports', k?.reports],
              [FlaskConical, 'Drugs monitored', k?.drugs],
              [Radio, 'Signals flagged', k?.signals],
              [MapPin, 'States covered', k?.states],
            ] as const
          ).map(([Icon, label, val]) => (
            <div key={label} className="pw-kpi">
              <Icon size={19} />
              <strong>{number(val, 0)}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <IncomingReports feed={live.feed} />
        <details className="pw-filters">
          <summary>
            <SlidersHorizontal
              size={15}
              style={{ display: 'inline', verticalAlign: 'middle' }}
            />{' '}
            Filters{' '}
            {Object.entries(f).filter(([key, v]) => v && key !== 'granularity')
              .length > 0 && '· active'}
          </summary>
          <div className="pw-fields">
            <SearchDrug
              onPick={(d) => {
                change('drug', d.drug_ids[0] || d.id);
                setDrugLabel(d.generics[0]);
              }}
            />
            {drugLabel && (
              <button
                onClick={() => {
                  change('drug', '');
                  setDrugLabel('');
                }}
              >
                Remove {drugLabel} ×
              </button>
            )}
            {input('atc_class', 'Drug class / ATC')}
            {input('symptom', 'Symptom')}
            {input('soc', 'System organ class')}
            {select(
              'age_group',
              'Age group',
              trends.data?.age_groups.map((x) => x.name) ?? [],
            )}
            {select('sex', 'Sex', ['female', 'male', 'other', 'unknown'])}
            {input('state', 'State')}
            {input('from', 'Start date', 'date')}
            {input('to', 'End date', 'date')}
            {select('scope', 'Signal scope', [
              'global',
              'age_group',
              'region',
              'sex',
            ])}
            {select('novelty', 'Novelty', [
              'known_on_label',
              'known_sider',
              'unlabelled',
            ])}
            {select('status', 'Review status', [
              'new',
              'under_review',
              'confirmed',
              'dismissed',
            ])}
            {input('min_score', 'Minimum PRR', 'number')}
          </div>
          <button
            onClick={() => {
              setF(blank);
              setDrugLabel('');
              setPage(1);
              setIndex(0);
            }}
          >
            Reset filters
          </button>
        </details>
        <div className="pw-two">
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Reports over time</h2>
              <label>
                Interval
                <select
                  value={f.granularity}
                  onChange={(e) => change('granularity', e.target.value)}
                >
                  {['day', 'week', 'month'].map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
            </div>
            {trends.loading ? (
              <Skeleton />
            ) : (
              <Timeline
                data={series.slice(0, showN)}
                marker={guide?.first_seen?.slice(0, 10)}
              />
            )}
            {series.length > 1 && (
              <div className="pw-flex">
                <button
                  onClick={() => {
                    if (play) setPlay(false);
                    else {
                      if (index === 0 || index >= series.length) setIndex(1);
                      setPlay(true);
                    }
                  }}
                >
                  {play ? <Pause size={14} /> : <Play size={14} />}{' '}
                  {play ? 'Pause' : 'Replay'}
                </button>
                <label>
                  Through {series[showN - 1]?.date.slice(0, 10)}
                  <input
                    type="range"
                    min="1"
                    max={series.length}
                    value={showN}
                    onChange={(e) => {
                      setPlay(false);
                      setIndex(+e.target.value);
                    }}
                  />
                </label>
              </div>
            )}
          </section>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Emerging signals</h2>
              <span className="pw-pill">
                {number(signals.data?.total, 0)} matches
              </span>
            </div>
            <Problem {...signals} />
            {signals.loading ? (
              <Skeleton />
            ) : signals.data?.items.length ? (
              <div className="pw-list">
                {signals.data.items.slice(0, 3).map((s) => (
                  <div key={s.id}>
                    <div className="pw-cardhead" style={{ marginBottom: 4 }}>
                      <Link href={'/signals/' + s.id + '?simulated=' + cohort}>
                        {s.generic_name} · {s.meddra_pt}
                      </Link>
                      <Badge value={s.novelty} />
                    </div>
                    <p className="pw-help">
                      {s.scope_type === 'global'
                        ? 'All reports'
                        : s.scope_value}
                      {(s.strata ?? 1) > 1 &&
                        ' (+' + ((s.strata ?? 1) - 1) + ' subgroups)'}{' '}
                      · {number(s.n_reports, 0)} reports · ROR lower bound{' '}
                      {number(s.ror_ci_low)}
                    </p>
                    <Spark signal={s} />
                  </div>
                ))}
              </div>
            ) : (
              <Empty>No signals meet these filters.</Empty>
            )}
          </section>
        </div>
        <div className="pw-two">
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Geographic distribution</h2>
              <MapPin size={18} />
            </div>
            <Problem {...geo} />
            {geo.loading ? (
              <Skeleton />
            ) : (
              geo.data && (
                <IndiaMap data={geo.data} choose={(v) => change('state', v)} />
              )
            )}
          </section>
          <div className="pw-col">
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Reports by age group</h2>
              </div>
              <Breakdown data={trends.data?.age_groups ?? []} />
            </section>
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Reporting regions</h2>
              </div>
              <div className="pw-gridlist">
                {trends.data?.regions.slice(0, 6).map((r) => (
                  <div key={r.name}>
                    <span className="pw-help">{r.name}</span>
                    <div className="pw-statline">
                      <strong>{number(r.count, 0)}</strong>
                      <progress
                        value={r.count}
                        max={Math.max(
                          1,
                          ...(trends.data?.regions ?? []).map((x) => x.count),
                        )}
                        aria-label={r.name + ' report volume'}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {trends.data?.regions.length === 0 && (
                <Empty>No region was supplied.</Empty>
              )}
            </section>
          </div>
        </div>
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Drug × symptom heatmap</h2>
          </div>
          <Heatmap data={trends.data?.heatmap ?? []} />
        </section>
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Signal register</h2>
            <div className="pw-actions">
              <label>
                Order
                <select
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value);
                    setPage(1);
                  }}
                >
                  {[
                    'emerging',
                    'n_reports',
                    'prr',
                    'ror',
                    'ic025',
                    'last_updated',
                  ].map((x) => (
                    <option key={x} value={x}>
                      {x.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={!signals.data?.items.length}
                onClick={() =>
                  csvDownload('pharmawatch-visible-signals.csv', [
                    [
                      'Drug',
                      'Symptom',
                      'Cohort',
                      'Reports',
                      'PRR',
                      'ROR',
                      'IC025',
                      'Novelty',
                    ],
                    ...(signals.data?.items ?? []).map((s) => [
                      s.generic_name,
                      s.meddra_pt,
                      cohort,
                      s.n_reports,
                      s.prr,
                      s.ror,
                      s.ic025,
                      s.novelty,
                    ]),
                  ])
                }
              >
                <Download size={15} /> Export page
              </button>
            </div>
          </div>
          <div className="pw-scroll">
            <table className="pw-table">
              <thead>
                <tr>
                  {[
                    'Drug / symptom',
                    'Scope',
                    'Reports',
                    'PRR',
                    'ROR (95% CI)',
                    'Novelty',
                    'Workflow',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {signals.data?.items.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={'/signals/' + s.id + '?simulated=' + cohort}>
                        {s.generic_name} · {s.meddra_pt}
                      </Link>
                    </td>
                    <td>
                      {s.scope_type === 'global' ? 'All' : s.scope_value}
                      {(s.strata ?? 1) > 1 && (
                        <span className="pw-help"> +{(s.strata ?? 1) - 1}</span>
                      )}
                    </td>
                    <td>{number(s.n_reports, 0)}</td>
                    <td>{number(s.prr)}</td>
                    <td>
                      {number(s.ror)} ({number(s.ror_ci_low)}–
                      {number(s.ror_ci_high)})
                    </td>
                    <td>
                      <Badge value={s.novelty} />
                    </td>
                    <td>
                      <Badge value={s.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pw-actions">
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <span>Page {page}</span>
            <button
              disabled={page * 12 >= (signals.data?.total ?? 0)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </section>
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Data quality</h2>
            <Link href="/admin">Analyst queue</Link>
          </div>
          <div className="pw-gridlist">
            {Object.entries(trends.data?.quality ?? {}).map(([key, v]) => (
              <div key={key}>
                <span className="pw-help">
                  {key.replaceAll('_', ' ').replace('pct', '').trim()}
                </span>
                <h3>
                  {number(v, 1)}
                  {key.endsWith('pct') ? '%' : ''}
                </h3>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
function Spark({ signal }: { signal: Signal }) {
  const weeks = signal.evidence_json?.week_series;
  if (!Array.isArray(weeks) || weeks.length < 2) return null;
  const values = weeks.slice(-12).map((w) => Number(w?.pairs) || 0),
    max = Math.max(1, ...values);
  return (
    <svg
      role="img"
      aria-label={'Weekly counts ' + values.join(', ')}
      width="100"
      height="22"
      viewBox="0 0 100 22"
    >
      <polyline
        fill="none"
        stroke="var(--pw-teal)"
        strokeWidth="2"
        points={values
          .map(
            (v, i) =>
              (i * 99) / (values.length - 1) + ',' + (21 - (v / max) * 18),
          )
          .join(' ')}
      />
    </svg>
  );
}

/** Newest reports as they arrive; new rows flash briefly. */
function IncomingReports({ feed }: { feed?: LiveFeed }) {
  const [seen, setSeen] = useState<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!feed) return;
    const ids = feed.latest.map((r) => r.id);
    if (seen) {
      const added = ids.filter((id) => !seen.has(id));
      if (added.length) {
        setFresh(new Set(added));
        const t = setTimeout(() => setFresh(new Set()), 4000);
        setSeen(new Set([...seen, ...ids]));
        return () => clearTimeout(t);
      }
    } else setSeen(new Set(ids));
  }, [feed, seen]);
  if (!feed) return null;
  return (
    <section className="pw-card">
      <div className="pw-cardhead">
        <h2>Incoming reports</h2>
        <span className="pw-help">
          {number(feed.submitted, 0)} submitted through PharmaWatch ·{' '}
          {number(feed.last_24h, 0)} in the last 24 h
        </span>
      </div>
      {feed.latest.length ? (
        <ul className="pw-feed">
          {feed.latest.slice(0, 6).map((r) => (
            <li key={r.id} className={fresh.has(r.id) ? 'fresh' : undefined}>
              <span className="pw-feed-time">
                {ago(r.created_at, new Date(feed.server_time).getTime())}
              </span>
              <span className="pw-feed-main">
                <strong>
                  {(r.drugs ?? []).join(' + ') || 'Unknown medicine'}
                </strong>
                {' · '}
                {(r.symptoms ?? []).join(', ')}
              </span>
              <span className="pw-feed-meta">
                {r.state ?? 'State not given'} · {r.severity}
                {r.simulated && <em> · demo</em>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>
          No reports have been submitted on this deployment yet.{' '}
          <Link href="/report">Submit one</Link> and it appears here within
          seconds.
        </Empty>
      )}
    </section>
  );
}
