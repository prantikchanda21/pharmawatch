'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from 'recharts';
import { Empty, number, useApi } from './ui';
import type { Count, Geo, Point, Trends } from './types';

const tick = { fill: 'var(--pw-muted)', fontSize: 11 };
const tip = {
  color: 'var(--pw-ink)',
  background: '#0a3a2e',
  border: '1px solid rgba(255,255,255,0.28)',
  borderRadius: 8,
};
export function Timeline({ data, marker }: { data: Point[]; marker?: string }) {
  if (!data.length) return <Empty>No reports in this time range.</Empty>;
  return (
    <div
      className="pw-chart"
      role="img"
      aria-label={
        'Reports over time: ' +
        number(data.reduce((s, v) => s + Number(v.count), 0)) +
        ' reports across ' +
        data.length +
        ' intervals.'
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 8, right: 16, bottom: 0, left: -16 }}
        >
          <CartesianGrid
            stroke="var(--pw-border)"
            strokeDasharray="3 5"
            vertical={false}
          />
          <XAxis
            dataKey="date"
            tick={tick}
            tickFormatter={(v) => String(v).slice(5, 10)}
            minTickGap={24}
          />
          <YAxis tick={tick} allowDecimals={false} />
          <Tooltip contentStyle={tip} />
          {marker && (
            <ReferenceLine
              x={data.find((p) => p.date >= marker)?.date}
              stroke="#a36519"
              strokeDasharray="5 3"
            />
          )}
          <Area
            name="Reports"
            dataKey="count"
            type="monotone"
            stroke="var(--pw-teal)"
            strokeWidth={2.5}
            fill="var(--pw-cyan)"
            fillOpacity={0.24}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
export function Breakdown({ data }: { data: Count[] }) {
  if (!data.length) return <Empty>No matching reports.</Empty>;
  return (
    <div
      className="pw-chart"
      role="img"
      aria-label={data.map((v) => v.name + ' ' + v.count).join(', ')}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 6, left: -18, right: 8, bottom: 12 }}
        >
          <CartesianGrid stroke="var(--pw-border)" vertical={false} />
          <XAxis dataKey="name" tick={tick} interval="preserveStartEnd" />
          <YAxis tick={tick} allowDecimals={false} />
          <Tooltip contentStyle={tip} />
          <Bar
            dataKey="count"
            name="Reports"
            fill="var(--pw-teal)"
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
export function Heatmap({ data }: { data: Trends['heatmap'] }) {
  if (!data.length)
    return <Empty>No drug–symptom pairs in this selection.</Empty>;
  const drugs = Array.from(new Set(data.map((x) => x.drug))).slice(0, 6),
    pts = Array.from(new Set(data.map((x) => x.symptom))).slice(0, 6);
  return (
    <div className="pw-scroll">
      <table className="pw-table pw-heat">
        <caption className="pw-help">
          Cell values show proportional reporting ratios. Blank cells have no
          estimate.
        </caption>
        <thead>
          <tr>
            <th>Medicine</th>
            {pts.map((p) => (
              <th key={p}>{p}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {drugs.map((d) => (
            <tr key={d}>
              <th scope="row">{d}</th>
              {pts.map((p) => {
                const pair = data.find((x) => x.drug === d && x.symptom === p);
                const prr = pair?.prr == null ? null : Number(pair.prr);
                return (
                  <td
                    key={p}
                    title={pair ? pair.count + ' reports' : 'No estimate'}
                    style={
                      prr == null
                        ? {}
                        : {
                            background:
                              'rgba(25, 144, 132,' +
                              Math.min(0.48, 0.08 + Math.log1p(prr) / 8) +
                              ')',
                          }
                    }
                  >
                    {number(prr, 1)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Feature = {
  properties: { state: string };
  geometry: { type: string; coordinates: number[][][] | number[][][][] };
};
export function IndiaMap({
  data,
  choose,
}: {
  data: Geo;
  choose?: (state: string) => void;
}) {
  const { data: geo, error } = useApi<{ features: Feature[] }>(
    '/india.geo.json',
  );
  const X = (lng: number) => (lng - 67) * 12,
    Y = (lat: number) => (38 - lat) * 13;
  const paths = useMemo(
    () =>
      geo?.features.map((f) => {
        const polys =
          f.geometry.type === 'MultiPolygon'
            ? (f.geometry.coordinates as number[][][][])
            : [f.geometry.coordinates as number[][][]];
        return {
          state: f.properties.state,
          d: polys
            .map((poly) =>
              poly
                .map(
                  (ring) =>
                    ring
                      .map(
                        ([lng, lat], i) =>
                          (i === 0 ? 'M' : 'L') +
                          X(lng).toFixed(1) +
                          ',' +
                          Y(lat).toFixed(1),
                      )
                      .join('') + 'Z',
                )
                .join(''),
            )
            .join(''),
        };
      }),
    [geo],
  );
  const max = Math.max(1, ...data.states.map((s) => s.count));
  return (
    <>
      <div className="pw-legend">
        <span>
          <i />
          State report volume
        </span>
        <span>
          <i style={{ background: '#e6a23d', borderRadius: '50%' }} />
          City reports
        </span>
      </div>
      {paths ? (
        <svg
          role="img"
          aria-label="India reporting volume by state and city"
          className="pw-map"
          viewBox="0 0 385 435"
        >
          {paths.map((f) => {
            const n =
              data.states.find(
                (s) => s.state.toLowerCase() === f.state.toLowerCase(),
              )?.count ?? 0;
            return (
              <path
                key={f.state}
                d={f.d}
                fill={
                  'rgba(126,232,193,' + (0.1 + 0.8 * Math.sqrt(n / max)) + ')'
                }
                onClick={() => choose?.(f.state)}
              >
                <title>
                  {f.state} · {number(n)} reports
                </title>
              </path>
            );
          })}
          {data.cities
            .filter(
              (c) =>
                Number.isFinite(Number(c.lat)) &&
                Number.isFinite(Number(c.lng)) &&
                c.lat != null &&
                c.lng != null,
            )
            .slice(0, 60)
            .map((c) => (
              <circle
                key={c.state + c.city}
                cx={X(c.lng)}
                cy={Y(c.lat)}
                r={Math.min(7, 1.5 + Math.sqrt(c.count / max) * 8)}
              >
                <title>
                  {c.city} · {number(c.count)} reports
                </title>
              </circle>
            ))}
        </svg>
      ) : (
        <p className="pw-help">
          {error
            ? 'Map geometry unavailable. State counts appear below.'
            : 'Loading state boundaries…'}
        </p>
      )}
      <details>
        <summary>State counts and share of reports</summary>
        <div className="pw-scroll">
          <table className="pw-table">
            <thead>
              <tr>
                <th>State</th>
                <th>Reports</th>
                <th>Share</th>
              </tr>
            </thead>
            <tbody>
              {data.states.map((s) => (
                <tr key={s.state}>
                  <td>
                    {choose ? (
                      <button onClick={() => choose(s.state)}>{s.state}</button>
                    ) : (
                      s.state
                    )}
                  </td>
                  <td>{number(s.count)}</td>
                  <td>
                    {number(
                      (s.count /
                        Math.max(
                          1,
                          data.states.reduce(
                            (sum, r) => sum + Number(r.count),
                            0,
                          ),
                        )) *
                        100,
                      1,
                    )}
                    %
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
export function SearchDrug({
  onPick,
  label = 'Find a medicine',
}: {
  onPick: (drug: import('./types').DrugHit) => void;
  label?: string;
}) {
  const [v, setV] = useState(''),
    [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(v.trim()), 180);
    return () => clearTimeout(timer);
  }, [v]);
  const { data, error, loading } = useApi<{
    items: import('./types').DrugHit[];
  }>(q.length >= 2 ? '/api/drugs/search?q=' + encodeURIComponent(q) : null);
  return (
    <div className="pw-search">
      <label>
        {label}
        <input
          autoComplete="off"
          value={v}
          placeholder="Brand or ingredient"
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setV('');
          }}
        />
      </label>
      {q.length >= 2 && v.trim().length >= 2 && (
        <ul aria-label="Matching medicines">
          {data?.items.slice(0, 9).map((d, i) => (
            <li key={d.id + '-' + i}>
              <button
                onClick={() => {
                  onPick(d);
                  setV('');
                  setQ('');
                }}
              >
                {d.brand || d.generics.join(' + ')} {d.strength}{' '}
                <small>{d.brand ? d.generics.join(' + ') : ''}</small>
              </button>
            </li>
          ))}
          {!data?.items.length && (
            <li className="pw-help">
              {loading ? 'Searching…' : error || 'No matches'}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
