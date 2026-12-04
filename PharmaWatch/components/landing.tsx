'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Activity,
  BookOpenCheck,
  ChartNoAxesCombined,
  ClipboardPlus,
  MapPin,
  Orbit,
  Play,
  ScanLine,
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';

type Trends = {
  kpis: { reports: number; drugs: number; signals: number; states: number };
  series: { date: string; count: number }[];
};

function Trace({ series }: { series: Trends['series'] }) {
  if (!series.length)
    return <div className="trace-empty">No reports in this view</div>;
  const visible = series.slice(-32);
  const max = Math.max(1, ...visible.map((row) => row.count));
  const points = visible.map((row, index) => [
    4 + (index * 490) / Math.max(1, visible.length - 1),
    116 - (row.count * 108) / max,
  ]);
  const line = points
    .map(
      ([x, y], index) =>
        (index ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1),
    )
    .join(' ');
  return (
    <div className="pw-trace">
      <svg
        viewBox="0 0 500 125"
        role="img"
        aria-label={`Reported events, ${visible[0].date} to ${visible.at(-1)?.date}. Peak ${max} per period.`}
      >
        <defs>
          <linearGradient id="pw-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#58dbbd" stopOpacity=".38" />
            <stop offset="1" stopColor="#58dbbd" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[8, 44, 80, 116].map((y) => (
          <path
            key={y}
            d={`M0 ${y}H500`}
            stroke="#395461"
            strokeDasharray="3 6"
          />
        ))}
        <path
          d={line + ` L${points.at(-1)?.[0]} 122 L4 122 Z`}
          fill="url(#pw-fill)"
        />
        <path
          d={line}
          fill="none"
          stroke="#74efd1"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <circle
          cx={points.at(-1)?.[0]}
          cy={points.at(-1)?.[1]}
          r="4"
          fill="#a0f9df"
        />
      </svg>
      <div className="trace-axis">
        <span>{visible[0].date.slice(0, 10)}</span>
        <span>{visible.at(-1)?.date.slice(0, 10)}</span>
      </div>
    </div>
  );
}

export default function Landing() {
  const [demo, setDemo] = useState(true);
  const [result, setResult] = useState<Trends | null>(null);
  const [failure, setFailure] = useState(false);
  const [retry, setRetry] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const sync = () => setDemo(localStorage.getItem('pharma-demo') !== '0');
    sync();
    window.addEventListener('pharma-demo-change', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pharma-demo-change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  // Real time: re-read totals whenever the database changes.
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let last: string | undefined;
    const poll = async () => {
      if (document.hidden) return;
      const r = await fetch('/api/live', { cache: 'no-store' }).catch(
        () => null,
      );
      if (!r?.ok) return;
      const { revision } = (await r.json()) as { revision: string };
      if (last !== undefined && revision !== last) setRefresh((n) => n + 1);
      last = revision;
    };
    void poll();
    const t = setInterval(poll, 8000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setFailure(false);
    fetch(
      '/api/trends?granularity=week&simulated=' +
        (demo ? 'include' : 'exclude'),
      { signal: controller.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return r.json() as Promise<Trends>;
      })
      .then(setResult)
      .catch(() => {
        if (!controller.signal.aborted) setFailure(true);
      });
    return () => controller.abort();
  }, [demo, retry, refresh]);
  useEffect(() => setResult(null), [demo]);
  function toggle() {
    localStorage.setItem('pharma-demo', demo ? '0' : '1');
    window.dispatchEvent(new Event('pharma-demo-change'));
  }
  const items = [
    { key: 'reports', label: 'Reports received', Icon: ClipboardPlus },
    { key: 'drugs', label: 'Drugs monitored', Icon: BookOpenCheck },
    { key: 'signals', label: 'Signals flagged', Icon: Activity },
    { key: 'states', label: 'States represented', Icon: MapPin },
  ] as const;
  return (
    <main className="pw-home page">
      <section className="home-hero">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
        >
          <p className="pw-overline">
            <span className="pw-line" />
            Medicine safety observatory
          </p>
          <h1>
            Every side effect
            <br />
            has a <em>signal.</em>
          </h1>
          <p className="hero-deck">
            Report a side effect in your own words. See how it compares with
            published drug information and other reports across India.
          </p>
          <div className="pw-actions">
            <Link className="pw-primary" href="/report">
              <ClipboardPlus size={18} />
              Report a side effect
            </Link>
            <Link className="pw-secondary" href="/dashboard">
              Open signal dashboard
            </Link>
          </div>
        </motion.div>
        <div className="observatory">
          <div className="obs-top">
            <span>
              <Activity size={17} /> Reporting activity
            </span>
            <span className="obs-tag">
              {demo ? 'Demo included' : 'Public submissions'}
            </span>
          </div>
          <div className="obs-interior">
            <p className="obs-label">Reports over time</p>
            <div className="obs-count">
              {result
                ? Number(result.kpis.reports).toLocaleString('en-IN')
                : failure
                  ? 'Unavailable'
                  : 'Loading…'}
            </div>
            {result ? (
              <Trace series={result.series} />
            ) : (
              <div className="trace-empty" aria-live="polite">
                {failure ? (
                  <button onClick={() => setRetry((v) => v + 1)}>
                    Retry loading activity
                  </button>
                ) : (
                  'Retrieving the reporting timeline…'
                )}
              </div>
            )}
          </div>
          <div className="obs-foot">
            <span>
              <Orbit size={15} /> India reporting network
            </span>
            <span>Weekly totals</span>
          </div>
        </div>
      </section>
      <div className="demo-bar">
        <div>
          <strong>Simulated demo data</strong>
          <p>
            {demo
              ? 'Seeded demo reports are included in these totals.'
              : 'Showing submissions with the simulated flag switched off.'}
          </p>
        </div>
        <button
          className="pw-switch"
          type="button"
          role="switch"
          aria-label="Include simulated demo data"
          aria-checked={demo}
          onClick={toggle}
        >
          <span />
        </button>
      </div>
      <section className="home-kpis" aria-label="Summary">
        {items.map(({ key, label, Icon }) => (
          <div key={key}>
            <Icon size={19} />
            <strong>
              {result ? Number(result.kpis[key]).toLocaleString('en-IN') : '—'}
            </strong>
            <span>{label}</span>
          </div>
        ))}
      </section>
      <section className="home-steps">
        <div className="steps-heading">
          <div>
            <p className="pw-overline">From report to review</p>
            <h2>How it works</h2>
          </div>
          <Link className="pw-textlink" href="/report?tour=1">
            <Play size={16} />
            Judge mode
          </Link>
        </div>
        <div className="steps-grid">
          {[
            {
              Icon: ClipboardPlus,
              title: 'Describe your experience',
              detail:
                'Select a medicine by brand or ingredient, then describe what you noticed in English or Hinglish.',
            },
            {
              Icon: ScanLine,
              title: 'Check the references',
              detail:
                'See which symptoms appear in the available drug labels or SIDER records for each ingredient.',
            },
            {
              Icon: ChartNoAxesCombined,
              title: 'Explore the pattern',
              detail:
                'View clusters by time, age and location, with reporting ratios and uncertainty shown alongside each signal.',
            },
          ].map(({ Icon, title, detail }) => (
            <article key={title}>
              <Icon size={23} />
              <h3>{title}</h3>
              <p>{detail}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
