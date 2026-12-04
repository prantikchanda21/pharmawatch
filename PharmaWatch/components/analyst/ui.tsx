'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, ChevronRight, RefreshCw } from 'lucide-react';
import './analyst.css';

export function useApi<T>(url: string | null, revision = 0) {
  const [result, setResult] = useState<{
    url: string;
    revision: number;
    value?: T;
    error?: string;
  }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    // A new URL shows a loading state; a live refresh of the same URL keeps
    // the current data on screen until the new data arrives.
    setResult((old) => (old?.url === url ? old : undefined));
    fetch(url, { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok)
          throw new Error(
            typeof data.error === 'string'
              ? data.error
              : 'Request failed (' + r.status + ')',
          );
        if (!controller.signal.aborted)
          setResult({ url, revision, value: data as T });
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted)
          setResult({ url, revision, error: e.message });
      });
    return () => controller.abort();
  }, [url, revision, retry]);
  const current = result?.url === url ? result : undefined;
  return {
    data: current?.value,
    error: current?.error,
    loading: !!url && !current,
    retry: () => setRetry((n) => n + 1),
  };
}

export type LiveFeed = {
  revision: string;
  reports: number;
  submitted: number;
  last_24h: number;
  labels: number;
  server_time: string;
  latest: {
    id: string;
    created_at: string;
    state: string | null;
    severity: string;
    simulated: boolean;
    drugs: string[] | null;
    symptoms: string[] | null;
  }[];
};
/**
 * Poll the change feed every few seconds while the tab is visible. `tick`
 * increments whenever the data changes, for use as a useApi revision.
 */
export function useLive(simulated = 'include', everyMs = 5000) {
  const [feed, setFeed] = useState<LiveFeed>();
  const [tick, setTick] = useState(0);
  const [seenAt, setSeenAt] = useState<number>();
  const [online, setOnline] = useState(true);
  useEffect(() => {
    let last: string | undefined;
    let stop = false;
    async function poll() {
      if (document.hidden) return;
      try {
        const r = await fetch('/api/live?simulated=' + simulated, {
          cache: 'no-store',
        });
        if (!r.ok) throw new Error();
        const data = (await r.json()) as LiveFeed;
        if (stop) return;
        setFeed(data);
        setOnline(true);
        setSeenAt(Date.now());
        if (last !== undefined && data.revision !== last) setTick((n) => n + 1);
        last = data.revision;
      } catch {
        if (!stop) setOnline(false);
      }
    }
    void poll();
    const timer = setInterval(poll, everyMs);
    const wake = () => !document.hidden && void poll();
    document.addEventListener('visibilitychange', wake);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [simulated, everyMs]);
  return { feed, tick, seenAt, online };
}

export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return s + 's ago';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}

export function LiveBadge({
  online,
  seenAt,
}: {
  online: boolean;
  seenAt?: number;
}) {
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className={'pw-live' + (online ? '' : ' off')} role="status">
      <i aria-hidden />
      {online ? 'Live' : 'Reconnecting'}
      {seenAt && online && (
        <small> · updated {ago(new Date(seenAt).toISOString())}</small>
      )}
    </span>
  );
}

export function Problem({
  error,
  retry,
}: {
  error?: string;
  retry?: () => void;
}) {
  return error ? (
    <div role="alert" className="pw-problem">
      <AlertTriangle size={18} />
      <span>{error}</span>
      {retry && (
        <button onClick={retry}>
          <RefreshCw size={15} /> Retry
        </button>
      )}
    </div>
  ) : null;
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="pw-empty">
      <Activity size={20} />
      <p>{children}</p>
    </div>
  );
}
export function Skeleton() {
  return (
    <div aria-label="Loading results" role="status" className="pw-skeleton" />
  );
}
export function PageTitle({
  title,
  children,
  path,
  actions,
}: {
  title: string;
  path: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="pw-head">
      <nav aria-label="Breadcrumb">
        <Link href="/">PharmaWatch</Link>
        <ChevronRight size={13} />
        {path}
      </nav>
      <div className="pw-headline">
        <h1>{title}</h1>
        {actions}
      </div>
      {children && <p>{children}</p>}
    </header>
  );
}
export const display = (val: unknown) =>
  val == null || val === '' ? '—' : String(val).replace(/_/g, ' ');
export function number(val: unknown, digits = 2) {
  return val == null || !Number.isFinite(Number(val))
    ? '—'
    : Number(val).toLocaleString('en-IN', { maximumFractionDigits: digits });
}
export function Badge({ value }: { value: string | null | undefined }) {
  const name =
    value === 'unlabelled'
      ? 'Possible new'
      : value === 'known_on_label'
        ? 'Known on label'
        : value === 'known_sider'
          ? 'Known in SIDER'
          : display(value);
  return (
    <span
      className={
        'pw-badge ' +
        (value === 'unlabelled' || value === 'new' ? 'pw-amber' : '')
      }
    >
      {name}
    </span>
  );
}
export function csvDownload(
  filename: string,
  rows: (string | number | null | undefined)[][],
) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => {
          const raw = String(cell ?? '');
          const safe = /^[=+@\-\t\r]/.test(raw) ? "'" + raw : raw;
          return '"' + safe.replaceAll('"', '""') + '"';
        })
        .join(','),
    )
    .join('\r\n');
  const url = URL.createObjectURL(
    new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
