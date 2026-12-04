'use client';
import Link from 'next/link';
import { useState, useEffect } from 'react';
import {
  Download,
  FileJson,
  RefreshCw,
  LockKeyhole,
  ShieldCheck,
} from 'lucide-react';
import { StatusForm } from './Evidence';
import { SearchDrug } from './charts';
import {
  Badge,
  Empty,
  PageTitle,
  Problem,
  Skeleton,
  number,
  useApi,
} from './ui';
import type { Signal, Trends } from './types';

type Quality = {
  items: {
    id: string;
    brand_name: string;
    country: string;
    created_at: string;
  }[];
  quality: Trends['quality'];
};
export function Admin() {
  const [auth, setAuth] = useState<'checking' | 'locked' | 'open'>('checking'),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string[]>([]),
    [status, setStatus] = useState('new'),
    [page, setPage] = useState(1),
    [demoPassword, setDemoPassword] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => {
        if (active && h?.demo_admin) setDemoPassword(String(h.demo_admin));
      })
      .catch(() => {});
    fetch('/api/admin/quality', { cache: 'no-store' })
      .then((r) => {
        if (active) setAuth(r.ok ? 'open' : 'locked');
      })
      .catch(() => {
        if (active) setAuth('locked');
      });
    return () => {
      active = false;
    };
  }, []);
  const quality = useApi<Quality>(
    auth === 'open' ? '/api/admin/quality' : null,
    revision,
  );
  const list = useApi<{ items: Signal[]; total: number }>(
    auth === 'open'
      ? '/api/signals?group=pair&limit=15&page=' + page + '&status=' + status
      : null,
    revision,
  );
  async function action(
    url: string,
    body: Record<string, unknown>,
    done: (v: Record<string, unknown>) => void,
  ) {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401) setAuth('locked');
        throw Error(
          typeof data.error === 'string' ? data.error : 'Request failed.',
        );
      }
      done(data);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="pw-work">
      <PageTitle
        path="Admin"
        title="Analyst workspace"
        actions={
          auth === 'open' && (
            <button
              onClick={() =>
                action('/api/admin/logout', {}, () => {
                  setAuth('locked');
                  setSelected([]);
                  setPassword('');
                })
              }
            >
              Sign out
            </button>
          )
        }
      >
        Review signal evidence, resolve medicine names and regenerate estimates.
      </PageTitle>
      {msg && (
        <p role="status" className="pw-highlight">
          {msg}
        </p>
      )}
      {auth === 'checking' ? (
        <Skeleton />
      ) : auth === 'locked' ? (
        <form
          style={{ maxWidth: 460 }}
          className="pw-card pw-col"
          onSubmit={(e) => {
            e.preventDefault();
            void action('/api/admin/login', { password }, () => {
              setAuth('open');
              setPassword('');
            });
          }}
        >
          <LockKeyhole size={22} />
          <h2>Analyst sign-in</h2>
          <label>
            Password
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button disabled={busy} className="pw-primary">
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          {demoPassword && (
            <p className="pw-help" style={{ margin: 0 }}>
              Demo deployment: use{' '}
              <button
                type="button"
                onClick={() => setPassword(demoPassword)}
                style={{
                  font: 'inherit',
                  background: 'none',
                  border: 0,
                  padding: 0,
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  color: 'inherit',
                }}
              >
                <code>{demoPassword}</code>
              </button>
              . Set ADMIN_PASSWORD to replace it.
            </p>
          )}
        </form>
      ) : (
        <div className="pw-col">
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Latest surveillance estimates</h2>
            </div>
            <div className="pw-actions">
              <button
                className="pw-primary"
                disabled={busy}
                onClick={() =>
                  action('/api/admin/recompute', {}, (d) => {
                    setMsg(
                      'Recompute complete. ' +
                        number(d.examined, 0) +
                        ' cohort cells examined.',
                    );
                    setRevision((n) => n + 1);
                  })
                }
              >
                <RefreshCw size={15} />
                {busy ? 'Working…' : 'Regenerate signals'}
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  action('/api/admin/labels', {}, (d) => {
                    setMsg(
                      'FDA labels checked for ' +
                        number(d.checked, 0) +
                        ' ingredients: ' +
                        number(d.found, 0) +
                        ' labels found, ' +
                        number(d.terms, 0) +
                        ' labelled terms matched' +
                        (d.errors
                          ? ', ' +
                            number(d.errors, 0) +
                            ' could not be reached.'
                          : '.'),
                    );
                    setRevision((r) => r + 1);
                  })
                }
              >
                <ShieldCheck size={15} />
                Refresh FDA labels
              </button>
              <a className="pw-action" href="/api/export/signals.csv" download>
                <Download size={16} /> CSV
              </a>
              <a className="pw-action" href="/api/export/signals.json" download>
                <FileJson size={16} /> JSON
              </a>
            </div>
            <p className="pw-help" style={{ marginTop: 10 }}>
              Dossiers are available from each signal’s evidence page.
            </p>
          </section>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Signal review queue</h2>
              <label>
                Queue status
                <select
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setSelected([]);
                    setPage(1);
                  }}
                >
                  {['new', 'under_review', 'confirmed', 'dismissed'].map(
                    (s) => (
                      <option key={s} value={s}>
                        {s.replace('_', ' ')}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
            <Problem {...list} />
            {list.loading ? (
              <Skeleton />
            ) : list.data?.items.length ? (
              <div className="pw-scroll">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Select all visible signals"
                          checked={
                            !!list.data.items.length &&
                            list.data.items.every((s) =>
                              selected.includes(s.id),
                            )
                          }
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? (list.data?.items.flatMap(
                                    (s) => s.stratum_ids ?? [s.id],
                                  ) ?? [])
                                : [],
                            )
                          }
                        />
                      </th>
                      <th>Drug · symptom</th>
                      <th>Population</th>
                      <th>Reports</th>
                      <th>Novelty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.data.items.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={
                              'Select ' +
                              s.generic_name +
                              ' ' +
                              s.meddra_pt +
                              ' ' +
                              s.scope_value
                            }
                            checked={selected.includes(s.id)}
                            onChange={(e) => {
                              const ids = s.stratum_ids ?? [s.id];
                              setSelected((old) =>
                                e.target.checked
                                  ? [...new Set([...old, ...ids])]
                                  : old.filter((x) => !ids.includes(x)),
                              );
                            }}
                          />
                        </td>
                        <td>
                          <Link href={'/signals/' + s.id}>
                            {s.generic_name} · {s.meddra_pt}
                          </Link>
                        </td>
                        <td>
                          {s.scope_type === 'global'
                            ? 'All reports'
                            : s.scope_value}
                          {(s.strata ?? 1) > 1 && (
                            <span className="pw-help">
                              {' '}
                              · +{(s.strata ?? 1) - 1} subgroup
                              {(s.strata ?? 1) > 2 ? 's' : ''}
                            </span>
                          )}
                        </td>
                        <td>{number(s.n_reports, 0)}</td>
                        <td>
                          <Badge value={s.novelty} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No signals in this queue.</Empty>
            )}
            <div className="pw-actions">
              <button
                disabled={page <= 1}
                onClick={() => {
                  setSelected([]);
                  setPage((n) => n - 1);
                }}
              >
                Previous
              </button>
              <span>Page {page}</span>
              <button
                disabled={page * 15 >= (list.data?.total ?? 0)}
                onClick={() => {
                  setSelected([]);
                  setPage((n) => n + 1);
                }}
              >
                Next
              </button>
            </div>
            <details style={{ marginTop: 16 }}>
              <summary>
                Bulk review · {selected.length} signal
                {selected.length === 1 ? '' : 's'} selected (subgroups included)
              </summary>
              <StatusForm
                ids={selected}
                bulk
                onDone={() => {
                  setRevision((n) => n + 1);
                  setSelected([]);
                }}
              />
            </details>
          </section>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Unmapped brand names</h2>
            </div>
            <Problem {...quality} />
            {quality.loading ? (
              <Skeleton />
            ) : quality.data?.items.length ? (
              <div className="pw-list">
                {quality.data.items.map((x) => (
                  <BrandResolution
                    key={x.id}
                    row={x}
                    onDone={() => setRevision((n) => n + 1)}
                  />
                ))}
              </div>
            ) : (
              <Empty>All submitted brand names are mapped.</Empty>
            )}
          </section>
          <section className="pw-card">
            <div className="pw-cardhead">
              <h2>Data quality</h2>
            </div>
            <div className="pw-gridlist">
              {Object.entries(quality.data?.quality ?? {}).map(([k, v]) => (
                <div key={k}>
                  <b>
                    {number(v, 1)}
                    {k.endsWith('pct') ? '%' : ''}
                  </b>
                  <p className="pw-help">
                    {k.replaceAll('_', ' ').replace('pct', '')}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
function BrandResolution({
  row,
  onDone,
}: {
  row: Quality['items'][number];
  onDone: () => void;
}) {
  const [ids, setIds] = useState<{ id: string; name: string }[]>([]),
    [msg, setMsg] = useState(''),
    [saving, setSaving] = useState(false);
  return (
    <div className="pw-col">
      <h3>
        {row.brand_name} · {row.country}
      </h3>
      <SearchDrug
        label="Find confirmed ingredient(s)"
        onPick={(d) =>
          setIds((old) => {
            const m = new Map(old.map((x) => [x.id, x]));
            d.drug_ids.forEach((id, i) =>
              m.set(id, { id, name: d.generics[i] || id }),
            );
            return [...m.values()];
          })
        }
      />
      <div className="pw-actions">
        {ids.map((d) => (
          <button
            key={d.id}
            onClick={() => setIds((old) => old.filter((x) => x.id !== d.id))}
          >
            {d.name} ×
          </button>
        ))}
        <button
          disabled={!ids.length || saving}
          onClick={async () => {
            setSaving(true);
            try {
              const r = await fetch('/api/admin/brands', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  id: row.id,
                  drug_ids: ids.map((x) => x.id),
                }),
              });
              const d = await r.json();
              if (!r.ok) throw Error(d.error || 'Could not resolve brand.');
              onDone();
            } catch (e) {
              setMsg(e instanceof Error ? e.message : 'Request failed.');
            } finally {
              setSaving(false);
            }
          }}
        >
          Save brand mapping
        </button>
      </div>
      <p role="status">{msg}</p>
    </div>
  );
}
