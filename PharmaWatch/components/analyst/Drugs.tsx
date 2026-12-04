'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeftRight, Search, Database } from 'lucide-react';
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
import { SearchDrug } from './charts';
import { Interactions } from './Evidence';
import type { Diff, DiffRow, Profile } from './types';

function useCohort() {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    const sync = () =>
      setValue(
        localStorage.getItem('pharma-demo') === '0' ? 'exclude' : 'include',
      );
    sync();
    const q = new URLSearchParams(location.search).get('simulated');
    if (q === 'only' || q === 'exclude' || q === 'include') setValue(q);
    window.addEventListener('pharma-demo-change', sync);
    return () => window.removeEventListener('pharma-demo-change', sync);
  }, []);
  return value;
}
const groups: { key: keyof Diff; label: string }[] = [
  { key: 'confirmed_known', label: 'Listed and reported' },
  { key: 'known_but_not_reported', label: 'Listed only' },
  { key: 'reported_but_unlisted', label: 'Reported and unlisted' },
];
function EffectsTable({ rows }: { rows: DiffRow[] }) {
  return rows.length ? (
    <div className="pw-scroll" style={{ maxHeight: 360 }}>
      <table className="pw-table">
        <thead>
          <tr>
            <th>Preferred term</th>
            <th>Reports</th>
            <th>Source</th>
            <th>Reference frequency</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.meddra_pt + i}>
              <td>{r.meddra_pt}</td>
              <td>{number(r.count, 0)}</td>
              <td>{r.source || 'Not in loaded references'}</td>
              <td>{r.frequency_text || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>No terms in this group.</Empty>
  );
}
export function DrugProfile({ slug }: { slug: string }) {
  const cohort = useCohort(),
    [grp, setGrp] = useState<keyof Diff>('confirmed_known'),
    [search, setSearch] = useState('');
  const base = encodeURIComponent(slug),
    p = useApi<Profile>(
      cohort ? '/api/drugs/' + base + '?simulated=' + cohort : null,
    );
  const diff = useApi<Diff>(
    cohort ? '/api/compare?drug=' + base + '&simulated=' + cohort : null,
  );
  const [live, setLive] = useState(true);
  const fda = useApi<{
    results: { term: string; count: number }[];
    source: string;
    as_of: string;
  }>(
    live && p.data
      ? '/api/openfda/live?drug=' + encodeURIComponent(p.data.drug.generic_name)
      : null,
  );
  const v = p.data;
  return (
    <main className="pw-work">
      <PageTitle
        path="Drug profile"
        title={v?.drug.generic_name || 'Drug profile'}
        actions={
          <Link className="pw-action" href="/compare">
            <ArrowLeftRight size={16} /> Compare medicines
          </Link>
        }
      >
        Review reference effects, brand formulations and local reporting
        patterns.
      </PageTitle>
      <Problem {...p} />
      {p.loading && <Skeleton />}
      {v && (
        <div className="pw-col">
          <div className="pw-flex">
            <Badge value={v.drug.atc_class ?? 'class unavailable'} />
            {v.drug.rxcui && (
              <span className="pw-pill">RxCUI {v.drug.rxcui}</span>
            )}
            {cohort !== 'exclude' && (
              <span className="pw-badge pw-amber">
                Simulated demo data included
              </span>
            )}
          </div>
          <div className="pw-kpis">
            {[
              [v.report_count, 'Reports'],
              [v.brands.length, 'Brand formulations'],
              [
                new Set(v.known_effects.map((s) => s.meddra_pt)).size,
                'Known effects',
              ],
              [v.signals.length, 'Active signals shown'],
            ].map(([n, l]) => (
              <div className="pw-kpi" key={l}>
                <strong>{number(n, 0)}</strong>
                <span>{l}</span>
              </div>
            ))}
          </div>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Known versus reported</h2>
              <Database size={18} />
            </div>
            <div className="pw-actions" style={{ marginBottom: 14 }}>
              {groups.map((g) => (
                <button
                  key={g.key}
                  aria-pressed={grp === g.key}
                  className={grp === g.key ? 'pw-primary' : ''}
                  onClick={() => setGrp(g.key)}
                >
                  {g.label} · {number(diff.data?.[g.key]?.length, 0)}
                </button>
              ))}
            </div>
            <Problem {...diff} />
            {diff.loading ? (
              <Skeleton />
            ) : (
              diff.data && <EffectsTable rows={diff.data[grp]} />
            )}
            <p className="pw-help">
              Unlisted means the loaded reference sources lack a matched term.
              Label coverage, terminology and product formulation can affect
              this comparison.
            </p>
          </section>
          <div className="pw-two">
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Brand formulations</h2>
                <label>
                  <span>Find brand</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>
              <div className="pw-scroll" style={{ maxHeight: 360 }}>
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>Brand</th>
                      <th>Strength</th>
                      <th>Market</th>
                      <th>Manufacturer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.brands
                      .filter((b) =>
                        b.brand_name
                          .toLowerCase()
                          .includes(search.toLowerCase()),
                      )
                      .map((b, i) => (
                        <tr key={i}>
                          <td>{b.brand_name}</td>
                          <td>{display(b.strength)}</td>
                          <td>{display(b.country)}</td>
                          <td>{display(b.manufacturer)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Live FAERS · US FDA reports</h2>
                <button
                  onClick={() => {
                    setLive(true);
                    if (live) fda.retry();
                  }}
                >
                  <Search size={15} />
                  {live ? 'Refresh' : 'Fetch top reactions'}
                </button>
              </div>
              <Problem {...fda} />
              {fda.loading ? (
                <Skeleton />
              ) : fda.data ? (
                <>
                  <div className="pw-list">
                    {fda.data.results.slice(0, 8).map((r) => (
                      <div key={r.term} className="pw-cardhead">
                        <span>{r.term}</span>
                        <b>{number(r.count, 0)}</b>
                      </div>
                    ))}
                  </div>
                  <p className="pw-help">
                    Top reactions in real FDA adverse event reports, fetched
                    live from openFDA · data updated{' '}
                    {String(fda.data.as_of ?? '').slice(0, 10) || 'recently'}
                  </p>
                </>
              ) : (
                !live && (
                  <p>
                    Fetch public US adverse event counts for{' '}
                    {v.drug.generic_name}. This lookup uses the live openFDA
                    service.
                  </p>
                )
              )}
            </section>
          </div>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Reference records</h2>
            </div>
            {v.label?.status === 'found' && (
              <p className="pw-help">
                Includes {number(v.label.matched, 0)} terms found in the current
                FDA label{v.label.title ? ' (' + v.label.title + ')' : ''},
                checked {String(v.label.fetched_at).slice(0, 10)}
                {v.label.set_id && (
                  <>
                    {' · '}
                    <a
                      href={
                        'https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=' +
                        v.label.set_id
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      View on DailyMed
                    </a>
                  </>
                )}
              </p>
            )}
            {v.label?.status === 'not_found' && (
              <p className="pw-help">
                No US FDA label exists for this ingredient, so only the bundled
                references are shown.
              </p>
            )}
            {v.known_effects.length ? (
              <div className="pw-scroll" style={{ maxHeight: 360 }}>
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>Effect</th>
                      <th>Source</th>
                      <th>Frequency</th>
                      <th>Section</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.known_effects.map((k, i) => (
                      <tr key={i}>
                        <td>{k.meddra_pt}</td>
                        <td>
                          {k.url && /^https?:\/\//.test(k.url) ? (
                            <a href={k.url} target="_blank" rel="noreferrer">
                              {k.source === 'label' ? 'FDA label' : 'SIDER'}
                            </a>
                          ) : k.source === 'label' ? (
                            'FDA label'
                          ) : (
                            'SIDER'
                          )}
                        </td>
                        <td>
                          {k.frequency_text ||
                            (k.frequency_low != null && k.frequency_high != null
                              ? number(100 * k.frequency_low) +
                                '–' +
                                number(100 * k.frequency_high) +
                                '%'
                              : '—')}
                        </td>
                        <td>{display(k.label_section)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No known effects loaded for this ingredient.</Empty>
            )}
          </section>
          <div className="pw-two">
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Active signals</h2>
              </div>
              {v.signals.length ? (
                <div className="pw-list">
                  {v.signals.map((s) => (
                    <div key={s.id}>
                      <Link href={'/signals/' + s.id + '?simulated=' + cohort}>
                        {s.meddra_pt}
                      </Link>{' '}
                      <Badge value={s.novelty} />{' '}
                      <span className="pw-help">
                        {s.scope_type} · {s.scope_value}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>No active signals.</Empty>
              )}
            </section>
            <section className="pw-card">
              <div className="pw-cardhead">
                <h2>Possible interactions</h2>
              </div>
              <Interactions items={v.interactions} />
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
type Choice = { id: string; name: string };
export function Compare() {
  const [chosen, setChosen] = useState<Choice[]>([
      { id: 'aspirin', name: 'aspirin' },
      { id: 'metformin', name: 'metformin' },
    ]),
    cohort = useCohort();
  const [group, setGroup] = useState<keyof Diff>('confirmed_known');
  return (
    <main className="pw-work">
      <PageTitle path="Compare" title="Compare medicines">
        Select two to four ingredients to compare reference coverage, local
        reports and active signals.
      </PageTitle>
      <div className="pw-col">
        <section className="pw-card">
          <div className="pw-cardhead">
            <h2>Selected medicines</h2>
            {cohort !== 'exclude' && (
              <span className="pw-badge pw-amber">
                Simulated demo data included
              </span>
            )}
          </div>
          <div className="pw-actions">
            {chosen.map((d) => (
              <button
                key={d.id}
                aria-label={'Remove ' + d.name}
                onClick={() =>
                  setChosen((old) => old.filter((s) => s.id !== d.id))
                }
              >
                {d.name} ×
              </button>
            ))}
          </div>
          {chosen.length < 4 && (
            <SearchDrug
              label="Add a medicine"
              onPick={(d) =>
                setChosen((old) => {
                  const next = [...old];
                  d.drug_ids.forEach((id, i) => {
                    if (next.length < 4 && !next.some((s) => s.id === id))
                      next.push({ id, name: d.generics[i] || id });
                  });
                  return next;
                })
              }
            />
          )}
        </section>
        <div className="pw-actions">
          {groups.map((g) => (
            <button
              key={g.key}
              className={g.key === group ? 'pw-primary' : ''}
              onClick={() => setGroup(g.key)}
              aria-pressed={g.key === group}
            >
              {g.label}
            </button>
          ))}
        </div>
        {chosen.length < 2 && (
          <Empty>
            Choose at least two ingredients for a side-by-side comparison.
          </Empty>
        )}
        <div className="pw-two">
          {cohort &&
            chosen.map((d) => (
              <ComparisonCard key={d.id} d={d} group={group} cohort={cohort} />
            ))}
        </div>
      </div>
    </main>
  );
}
function ComparisonCard({
  d,
  group,
  cohort,
}: {
  d: Choice;
  group: keyof Diff;
  cohort: string;
}) {
  const diff = useApi<Diff>(
      '/api/compare?drug=' + encodeURIComponent(d.id) + '&simulated=' + cohort,
    ),
    p = useApi<Profile>(
      '/api/drugs/' + encodeURIComponent(d.id) + '?simulated=' + cohort,
    ),
    signals = useApi<{ total: number }>(
      '/api/signals?group=pair&drug=' +
        encodeURIComponent(d.id) +
        '&limit=1&simulated=' +
        cohort,
    );
  return (
    <section className="pw-card">
      <div className="pw-cardhead">
        <h2>
          <Link
            href={'/drugs/' + encodeURIComponent(d.id) + '?simulated=' + cohort}
          >
            {d.name}
          </Link>
        </h2>
      </div>
      <div className="pw-flex" style={{ margin: '10px 0 16px' }}>
        <span className="pw-pill">
          {number(p.data?.report_count, 0)} reports
        </span>
        <span className="pw-pill">
          {number(signals.data?.total, 0)} flagged reactions
        </span>
      </div>
      <Problem {...diff} />
      <Problem {...p} />
      <Problem {...signals} />
      {diff.loading ? (
        <Skeleton />
      ) : (
        diff.data && <EffectsTable rows={diff.data[group]} />
      )}
    </section>
  );
}
