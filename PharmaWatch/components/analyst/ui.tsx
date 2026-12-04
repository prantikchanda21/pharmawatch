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
    setResult(undefined);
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
  const current =
    result?.url === url && result?.revision === revision ? result : undefined;
  return {
    data: current?.value,
    error: current?.error,
    loading: !!url && !current,
    retry: () => setRetry((n) => n + 1),
  };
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
