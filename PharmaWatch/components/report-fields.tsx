'use client';

import { useEffect, useId, useRef, useState } from 'react';
import synonyms from '@/data/symptom_synonyms.json';
import { LoaderCircle, Search } from 'lucide-react';

export type MedicineResult = {
  id: string;
  brand: string | null;
  brand_id: string | null;
  drug_ids: string[];
  generics: string[];
  match_type: string;
  confidence: number;
  strength?: string | null;
};
export type Medicine = {
  match: MedicineResult;
  dose_value: string;
  dose_unit: string;
  frequency: string;
  route: string;
  indication: string;
  start_date: string;
  stop_date: string;
};
export type Symptom = { phrase: string; pt: string; confidence: number };

export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="pw-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function MedicineSearch({
  country,
  choose,
  label,
  hindi,
}: {
  country: string;
  choose: (value: MedicineResult) => void;
  label: string;
  hindi: boolean;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MedicineResult[]>([]);
  const [status, setStatus] = useState('idle');
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      setStatus('idle');
      return;
    }
    const abort = new AbortController();
    setResults([]);
    setStatus('loading');
    setActive(-1);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          '/api/drugs/search?' +
            new URLSearchParams({ q: query.trim(), country }),
          { signal: abort.signal },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.items)) throw new Error();
        if (!abort.signal.aborted) {
          setResults(data.items);
          setStatus('ready');
        }
      } catch {
        if (!abort.signal.aborted) setStatus('error');
      }
    }, 190);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, country]);
  function pick(row: MedicineResult) {
    choose(row);
    setQuery('');
    setOpen(false);
    ref.current?.focus();
  }
  const shown = open && query.trim().length >= 2;
  return (
    <div
      className="pw-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOpen(false);
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="pw-search">
        <Search size={18} />
        <input
          id={id}
          ref={ref}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={id + '-list'}
          aria-activedescendant={
            shown && active >= 0 ? id + '-' + active : undefined
          }
          placeholder={
            hindi
              ? 'उदाहरण: Dolo 650, Crocin'
              : 'e.g. Dolo 650, Crocin, metformin'
          }
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActive((v) => Math.min(results.length - 1, v + 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((v) => Math.max(0, v - 1));
            }
            if (e.key === 'Enter' && shown && active >= 0 && results[active]) {
              e.preventDefault();
              pick(results[active]);
            }
          }}
        />
        {shown && status === 'loading' && (
          <LoaderCircle className="pw-spin" size={16} />
        )}
      </div>
      {shown && (
        <>
          <ul role="listbox" aria-label={label} id={id + '-list'}>
            {results.map((r, i) => (
              <li
                role="option"
                aria-selected={i === active}
                id={id + '-' + i}
                key={(r.brand_id || r.id) + ':' + i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(r)}
              >
                <strong>{r.brand || r.generics.join(' + ')}</strong>
                <span>
                  {r.generics.join(' + ')} {r.strength}
                </span>
              </li>
            ))}
          </ul>
          {status === 'ready' && !results.length && (
            <small role="status">
              {hindi
                ? 'कोई मिलान नहीं। दवा के घटक का नाम आज़माएँ।'
                : 'No match. Try the ingredient printed on the package.'}
            </small>
          )}
          {status === 'error' && (
            <small role="alert">
              {hindi
                ? 'खोज उपलब्ध नहीं है। फिर प्रयास करें।'
                : 'Search is unavailable. Edit the query to retry.'}
            </small>
          )}
        </>
      )}
    </div>
  );
}

export async function extractText(text: string): Promise<Symptom[]> {
  const res = await fetch('/api/symptoms/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error('Extraction unavailable');
  const body = await res.json();
  if (!Array.isArray(body.items))
    throw new Error('Unexpected extraction result');
  return body.items;
}

export function SymptomPicker({
  hindi,
  add,
}: {
  hindi: boolean;
  add: (s: Symptom) => void;
}) {
  const [query, setQuery] = useState('');
  const token = query.trim().toLowerCase();
  const options =
    token.length >= 2
      ? Object.entries(synonyms)
          .filter(([alias, pt]) => alias.includes(token) || pt.includes(token))
          .sort(
            ([a], [b]) =>
              Number(b === token) - Number(a === token) ||
              Number(b.startsWith(token)) - Number(a.startsWith(token)) ||
              a.length - b.length,
          )
      : [];
  const seen = new Set<string>();
  const rows: Symptom[] = [];
  for (const [phrase, pt] of options) {
    if (!seen.has(pt)) {
      seen.add(pt);
      rows.push({ phrase, pt, confidence: 1 });
    }
    if (rows.length === 8) break;
  }
  const status = token.length >= 2 && rows.length === 0 ? 'empty' : 'ready';
  return (
    <div>
      <Field label={hindi ? 'लक्षण खोजें' : 'Find a symptom'}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            hindi ? 'चक्कर, ulti, headache' : 'e.g. chakkar aana, headache'
          }
        />
      </Field>
      <div className="pw-chips" aria-live="polite">
        {rows.map((s) => (
          <button
            className="pw-option"
            type="button"
            key={s.pt}
            onClick={() => {
              add(s);
              setQuery('');
            }}
          >
            + {s.pt}
          </button>
        ))}
        {status === 'empty' && (
          <small>
            {hindi
              ? 'दूसरा शब्द आज़माएँ।'
              : 'Try another spelling or a related term.'}
          </small>
        )}
      </div>
    </div>
  );
}

export function Tags({
  values,
  onChange,
  label,
  hindi,
}: {
  values: string[];
  onChange: (v: string[]) => void;
  label: string;
  hindi: boolean;
}) {
  const [text, setText] = useState('');
  function add() {
    const value = text.trim();
    if (value && values.length < 8 && !values.includes(value))
      onChange([...values, value]);
    setText('');
  }
  return (
    <div>
      <Field label={label}>
        <input
          maxLength={60}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
      </Field>
      <button
        type="button"
        className="pw-inline"
        disabled={!text.trim() || values.length >= 8}
        onClick={add}
      >
        {hindi ? 'जोड़ें' : 'Add'}
      </button>
      <div className="pw-chips">
        {values.map((v) => (
          <button
            key={v}
            type="button"
            className="pw-chip"
            aria-label={'Remove ' + v}
            onClick={() => onChange(values.filter((x) => x !== v))}
          >
            {v} ×
          </button>
        ))}
      </div>
    </div>
  );
}
