'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  Download,
  Languages,
  LockKeyhole,
  Pill,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import locations from '@/data/locations.json';
import { reportSchema } from '@/lib/validation';
import channels from '@/data/channels.json';
import {
  extractText,
  Field,
  MedicineSearch,
  SymptomPicker,
  Tags,
} from './report-fields';
import type { Medicine, MedicineResult, Symptom } from './report-fields';

type Draft = {
  country: string;
  medicines: Medicine[];
  symptoms: Symptom[];
  narrative: string;
  severity: string;
  onset_date: string;
  outcome: string;
  dechallenge: string;
  rechallenge: string;
  age: string;
  age_group: string;
  sex: string;
  state: string;
  city: string;
  conditions: string[];
  allergies: string[];
  concomitants: MedicineResult[];
};
type Receipt = {
  id: string;
  feedback: {
    drug: string;
    pt: string;
    known: boolean;
    sources: string[];
    covered?: boolean;
  }[];
  seriousness: {
    probability: number;
    contributions: { feature: string; value?: number; contribution?: number }[];
  };
  duplicate: boolean;
};
function initial(): Draft {
  return {
    country: 'IN',
    medicines: [],
    symptoms: [],
    narrative: '',
    severity: 'mild',
    onset_date: '',
    outcome: '',
    dechallenge: '',
    rechallenge: '',
    age: '',
    age_group: '',
    sex: '',
    state: '',
    city: '',
    conditions: [],
    allergies: [],
    concomitants: [],
  };
}
const steps = [
  ['Medicine', 'दवा'],
  ['Symptoms', 'लक्षण'],
  ['About you', 'आपके बारे में'],
  ['Review', 'समीक्षा'],
];
const states = Array.from(new Set(locations.map((row) => row.state))).sort();
const severities = ['mild', 'moderate', 'severe', 'life-threatening'];
const severityHindi = ['हल्का', 'मध्यम', 'गंभीर', 'जान को खतरा'];
const ageGroups = ['0-17', '18-39', '40-59', '60+'];
const units = [
  'mg',
  'mcg',
  'g',
  'mL',
  'units',
  'tablet',
  'puffs',
  'drops',
  'IU',
  '%',
];
const routes = [
  'oral',
  'topical',
  'inhaled',
  'injection',
  'eye',
  'ear',
  'other',
];
const frequencies = [
  'once',
  'once daily',
  'twice daily',
  'three times daily',
  'as needed',
  'weekly',
  'other',
];
const outcomes = ['ongoing', 'recovering', 'recovered', 'unknown'];
const draftKey = 'pharma-report-v1';
const today = () => new Date().toISOString().slice(0, 10);
const hasUrgent = (symptoms: Symptom[]) =>
  symptoms.some((s) =>
    /anaphyla|chest pain|dyspnoea|throat swelling|respiratory distress/i.test(
      s.pt,
    ),
  );
function formatDose(d: Medicine) {
  return [d.dose_value, d.dose_unit, d.route, d.frequency]
    .filter(Boolean)
    .join(' · ');
}
function medName(m: MedicineResult) {
  return m.brand || m.generics.join(' + ');
}
function norm(value: string) {
  return value.slice(0, 1).toUpperCase() + value.slice(1);
}
function seedMedicine(match: MedicineResult): Medicine {
  const dose = match.strength?.match(/^(\d+(?:\.\d+)?)\s*(mg|mcg|g|mL)\b/i);
  return {
    match,
    dose_value: dose?.[1] || '',
    dose_unit:
      dose?.[2]?.toLowerCase() === 'ml'
        ? 'mL'
        : dose?.[2]?.toLowerCase() || 'mg',
    frequency: 'once daily',
    route: 'oral',
    indication: '',
    start_date: '',
    stop_date: '',
  };
}
export default function ReportWizard() {
  const [draft, setDraft] = useState<Draft>(initial);
  const [step, setStep] = useState(0);
  const [hindi, setHindi] = useState(false);
  const [ready, setReady] = useState(false);
  const [tour, setTour] = useState(false);
  const [consent, setConsent] = useState(false);
  const [simulated, setSimulated] = useState(false);
  const [consentError, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractMessage, setExtractMessage] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [save, setSave] = useState(false);
  const session = useRef('');
  const stepTitle = useRef<HTMLHeadingElement>(null);
  const demoPrepared = useRef(false);
  const submitted = useRef(false);
  const [restored, setRestored] = useState(false);
  const [analysisRevision, setAnalysisRevision] = useState(0);
  const [showMore, setShowMore] = useState(false);
  const [unknownName, setUnknownName] = useState('');
  const [unknownStatus, setUnknownStatus] = useState('');
  const t = (en: string, hi: string) => (hindi ? hi : en);
  useEffect(() => {
    const touring =
      new URLSearchParams(window.location.search).get('tour') === '1';
    setTour(touring);
    setSimulated(touring);
    try {
      let token = localStorage.getItem('pharma-session');
      if (!token) {
        token = crypto.randomUUID();
        localStorage.setItem('pharma-session', token);
      }
      session.current = token;
      setHindi(localStorage.getItem('pharma-language') === 'hi');
      const stored = localStorage.getItem(draftKey + (touring ? '-tour' : ''));
      if (stored) {
        const saved = JSON.parse(stored);
        if (
          saved.v === 1 &&
          Date.now() - saved.time < 86400000 &&
          Array.isArray(saved.draft?.medicines) &&
          Array.isArray(saved.draft?.symptoms)
        ) {
          setDraft({ ...initial(), ...saved.draft });
          setStep(Math.max(0, Math.min(3, Number(saved.step) || 0)));
          setRestored(true);
          setSimulated(touring || saved.simulated === true);
        }
      }
    } catch {
      session.current ||= crypto.randomUUID();
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready || receipt || submitted.current) return;
    const timer = setTimeout(() => {
      try {
        const safe = {
          ...draft,
          narrative: '',
          conditions: [],
          allergies: [],
          medicines: draft.medicines.map((m) => ({ ...m, indication: '' })),
        };
        localStorage.setItem(
          draftKey + (tour ? '-tour' : ''),
          JSON.stringify({
            v: 1,
            time: Date.now(),
            draft: safe,
            step,
            simulated,
          }),
        );
        setSave(true);
      } catch {
        setSave(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [ready, draft, receipt, step, tour, simulated]);
  useEffect(() => {
    if (
      !tour ||
      !ready ||
      draft.medicines.length ||
      restored ||
      demoPrepared.current
    )
      return;
    demoPrepared.current = true;
    fetch('/api/drugs/search?q=Dolo%20650&country=IN')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const row =
          data?.items?.find(
            (x: MedicineResult) => x.brand?.toLowerCase() === 'dolo 650',
          ) || data?.items?.[0];
        if (row)
          setDraft((prev) =>
            prev.medicines.length
              ? prev
              : {
                  ...prev,
                  medicines: [seedMedicine(row)],
                  onset_date: new Date().toISOString().slice(0, 10),
                  narrative:
                    'I felt dizzy and had a headache after the second tablet.',
                },
          );
      })
      .catch(() => {});
  }, [tour, ready, restored, draft.medicines.length]);
  useEffect(() => {
    if (!ready || step !== 1 || draft.narrative.trim().length < 8) return;
    let active = true;
    setExtractMessage('');
    const timer = setTimeout(async () => {
      if (!active) return;
      setExtracting(true);
      try {
        const suggestions = await extractText(draft.narrative);
        if (active) {
          setDraft((prev) => ({
            ...prev,
            symptoms: merge(prev.symptoms, suggestions),
          }));
          setExtractMessage(
            suggestions.length
              ? t(
                  'Matches added. Remove any that do not describe your experience.',
                  'मिलान जोड़े गए। जो सही नहीं हैं, उन्हें हटाएँ।',
                )
              : t(
                  'No clear match. Find and add symptoms below.',
                  'स्पष्ट मिलान नहीं मिला। नीचे लक्षण खोजें।',
                ),
          );
        }
      } catch {
        if (active)
          setExtractMessage(
            t(
              'Extraction is unavailable. Add symptoms with the search below.',
              'नीचे खोज से लक्षण जोड़ें।',
            ),
          );
      } finally {
        if (active) setExtracting(false);
      }
    }, 800);
    return () => {
      active = false;
      clearTimeout(timer);
      setExtracting(false);
    };
    // Only edits to the narrative or a requested retry trigger a new extraction.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.narrative, analysisRevision, ready, step]);
  function merge(arr: Symptom[], more: Symptom[]) {
    const result = [...arr];
    for (const item of more) {
      if (result.length >= 20) break;
      if (!result.some((s) => s.pt === item.pt)) result.push(item);
    }
    return result;
  }
  function patch<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setError('');
  }
  function medPatch(
    index: number,
    key: Exclude<keyof Medicine, 'match'>,
    value: string,
  ) {
    setDraft((prev) => ({
      ...prev,
      medicines: prev.medicines.map((m, i) =>
        i === index ? { ...m, [key]: value } : m,
      ),
    }));
    setError('');
  }
  function selectMedicine(match: MedicineResult) {
    if (
      draft.medicines.some(
        (m) =>
          (m.match.brand_id || m.match.id) === (match.brand_id || match.id),
      )
    )
      return;
    if (draft.medicines.length >= 5) {
      setError(
        t('Add up to five suspected medicines.', 'अधिकतम पाँच दवाएँ जोड़ें।'),
      );
      return;
    }
    patch('medicines', [...draft.medicines, seedMedicine(match)]);
  }
  function valid(s: number) {
    if (s === 0) {
      if (!draft.medicines.length)
        return t(
          'Choose a medicine from the search results.',
          'खोज परिणाम से दवा चुनें।',
        );
      if (
        draft.medicines.some(
          (m) => !(+m.dose_value > 0) || +m.dose_value > 100000,
        )
      )
        return t(
          'Enter a positive dose under or equal to 100,000 for each medicine.',
          'हर दवा की सही मात्रा दर्ज करें।',
        );
      if (
        draft.medicines.some(
          (m) => m.start_date && m.stop_date && m.stop_date < m.start_date,
        )
      )
        return t(
          'A medicine’s stop date must be on or after its start date.',
          'दवा बंद करने की तारीख जाँचें।',
        );
    }
    if (s === 1) {
      if (!draft.symptoms.length)
        return t(
          'Add at least one symptom and confirm the selected terms.',
          'कम से कम एक लक्षण जोड़ें।',
        );
      if (
        !draft.onset_date ||
        draft.onset_date > new Date().toISOString().slice(0, 10)
      )
        return t(
          'Choose a symptom onset date today or earlier.',
          'लक्षण शुरू होने की तारीख आज या उससे पहले चुनें।',
        );
    }
    if (
      s === 2 &&
      draft.age !== '' &&
      (!Number.isInteger(+draft.age) || +draft.age < 0 || +draft.age > 120)
    )
      return t(
        'Use a whole age from 0 to 120, or leave it blank.',
        'उम्र 0 से 120 वर्ष के बीच दर्ज करें।',
      );
    return '';
  }
  function navigate(i: number) {
    setStep(i);
    setError('');
    setTimeout(() => stepTitle.current?.focus(), 20);
  }
  function next() {
    const message = valid(step);
    if (message) {
      setError(message);
      return;
    }
    navigate(Math.min(3, step + 1));
  }
  async function submit() {
    for (let s = 0; s < 3; s++) {
      const error = valid(s);
      if (error) {
        navigate(s);
        setError(error);
        return;
      }
    }
    if (!consent) {
      setError(
        t(
          'Please confirm consent before submitting.',
          'कृपया रिपोर्ट भेजने से पहले सहमति दें।',
        ),
      );
      return;
    }
    if (submitted.current || busy) return;
    submitted.current = true;
    setBusy(true);
    setError('');
    const optional = (x: string) => x || undefined;
    const body = {
      session_token: session.current,
      consent: true,
      is_simulated: simulated || tour,
      medicines: draft.medicines.map((m) => ({
        drug_ids: m.match.drug_ids,
        brand_id: m.match.brand_id ?? null,
        dose_value: Number(m.dose_value),
        dose_unit: m.dose_unit,
        frequency: m.frequency,
        route: m.route,
        indication: optional(m.indication),
        start_date: optional(m.start_date),
        stop_date: optional(m.stop_date),
      })),
      symptoms: draft.symptoms.map((s) => s.pt),
      symptom_matches: draft.symptoms,
      free_text: draft.narrative,
      onset_date: draft.onset_date,
      severity: draft.severity,
      outcome: optional(draft.outcome),
      dechallenge: optional(draft.dechallenge),
      rechallenge: optional(draft.rechallenge),
      age: draft.age !== '' ? Number(draft.age) : undefined,
      age_group: draft.age ? undefined : optional(draft.age_group),
      sex: optional(draft.sex),
      state: optional(draft.state),
      city: optional(draft.city),
      conditions: draft.conditions,
      allergies: draft.allergies,
      concomitant_drug_ids: Array.from(
        new Set(draft.concomitants.flatMap((x) => x.drug_ids)),
      ),
    };
    try {
      const checked = reportSchema.safeParse(body);
      if (!checked.success)
        throw new Error(
          checked.error.issues
            .map((issue) => issue.path.join('.') + ' ' + issue.message)
            .join(' · '),
        );
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checked.data),
      });
      const json = await res.json();
      if (!res.ok)
        throw new Error(
          typeof json.error === 'string'
            ? json.error
            : t(
                'Submission failed. Check your selections and retry.',
                'रिपोर्ट नहीं भेजी जा सकी। फिर प्रयास करें।',
              ),
        );
      setReceipt(json);
      try {
        localStorage.removeItem(draftKey + (tour ? '-tour' : ''));
      } catch {}
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (e) {
      submitted.current = false;
      setError(
        e instanceof Error
          ? e.message
          : t('Unable to submit.', 'रिपोर्ट नहीं भेजी जा सकी।'),
      );
    } finally {
      setBusy(false);
    }
  }
  const changeLanguage = () => {
    setHindi(!hindi);
    try {
      localStorage.setItem('pharma-language', hindi ? 'en' : 'hi');
    } catch {}
  };
  async function sendUnknown() {
    if (!unknownName.trim()) return;
    try {
      const response = await fetch('/api/unmapped-brands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brand_name: unknownName.trim(),
          country: draft.country,
        }),
      });
      if (!response.ok) throw new Error();
      setUnknownStatus(
        t(
          'Sent for analyst review. Use the ingredient on your packet to continue.',
          'समीक्षा के लिए भेजा गया। आगे बढ़ने के लिए घटक खोजें।',
        ),
      );
      setUnknownName('');
    } catch {
      setUnknownStatus(
        t(
          'Could not send the brand. Try the generic ingredient instead.',
          'ब्रांड भेजा नहीं गया। घटक का नाम खोजें।',
        ),
      );
    }
  }
  if (receipt)
    return (
      <ReceiptView
        data={receipt}
        draft={draft}
        tour={tour}
        simulated={simulated}
        hindi={hindi}
      />
    );
  return (
    <main className="pw-report page" lang={hindi ? 'hi' : 'en'}>
      <div className="pw-report-head">
        <div>
          <p className="pw-overline">
            <span className="pw-line" />
            {t('Anonymous reporting', 'गुमनाम रिपोर्टिंग')}
          </p>
          <h1>{t('Report a side effect', 'दवा का दुष्प्रभाव बताएँ')}</h1>
        </div>
        <button className="pw-secondary pw-lang" onClick={changeLanguage}>
          <Languages size={16} />
          {hindi ? 'English' : 'हिन्दी'}
        </button>
      </div>
      {tour && (
        <aside className="pw-tour">
          <Sparkles size={19} />
          <div>
            <strong>
              {t('Judge mode · guided report', 'डेमो · निर्देशित रिपोर्ट')}
            </strong>
            <p>
              {
                [
                  t(
                    'Check the Dolo 650 ingredient mapping, confirm its dose, then continue.',
                    'Dolo 650 का घटक और मात्रा देखें।',
                  ),
                  t(
                    'Review the terms extracted from the example, then confirm the onset date.',
                    'उदाहरण से निकाले गए लक्षण और उनकी तारीख देखें।',
                  ),
                  t(
                    'Choose a state to see how a report contributes to regional trends.',
                    'क्षेत्रीय रिपोर्टिंग देखने के लिए राज्य चुनें।',
                  ),
                  t(
                    'Submit this simulated report to compare its symptoms with reference sources.',
                    'लक्षणों की तुलना देखने के लिए यह डेमो रिपोर्ट भेजें।',
                  ),
                ][step]
              }
            </p>
          </div>
        </aside>
      )}
      <div className="pw-flow">
        <aside className="pw-rail">
          <p className="pw-overline">
            {t('Report progress', 'रिपोर्ट की प्रगति')}
          </p>
          <ol>
            {steps.map(([en, hi], i) => (
              <li
                key={en}
                className={i === step ? 'current' : i < step ? 'done' : ''}
              >
                <button
                  disabled={i > step}
                  onClick={() => navigate(i)}
                  aria-current={i === step ? 'step' : undefined}
                >
                  <span>{i < step ? <Check size={16} /> : i + 1}</span>
                  {t(en, hi)}
                </button>
              </li>
            ))}
          </ol>
          <p className="pw-rail-note">
            <LockKeyhole size={18} />
            {t(
              'Please leave out names, contact details and street addresses.',
              'नाम, संपर्क और पूरा पता शामिल न करें।',
            )}
          </p>
        </aside>
        <section className="pw-card" aria-labelledby="pw-step-title">
          <div className="pw-stepmeta">
            <span>
              {t('Step', 'चरण')} {step + 1} / 4
            </span>
            {save && (
              <span>
                <Save size={14} />
                {t('Draft saved on this device', 'इस डिवाइस पर मसौदा सहेजा गया')}
              </span>
            )}
          </div>
          <div
            className="pw-progress"
            role="progressbar"
            aria-label={t('Report progress', 'रिपोर्ट की प्रगति')}
            aria-valuemin={0}
            aria-valuemax={4}
            aria-valuenow={step + 1}
          >
            <i style={{ width: (step + 1) * 25 + '%' }} />
          </div>
          <h2 id="pw-step-title" ref={stepTitle} tabIndex={-1}>
            {
              [
                t('Which medicine did you take?', 'आपने कौन सी दवा ली?'),
                t('What did you experience?', 'आपको क्या महसूस हुआ?'),
                t('About you', 'आपके बारे में'),
                t('Review your report', 'अपनी रिपोर्ट जाँचें'),
              ][step]
            }
          </h2>
          {restored && (
            <div className="pw-notice">
              {t(
                'Your saved draft has been restored. Free-text notes are excluded from saved drafts.',
                'आपका मसौदा बहाल हुआ। लिखे हुए नोट सहेजे नहीं जाते।',
              )}{' '}
              <button
                className="pw-inline"
                onClick={() => {
                  setDraft(initial());
                  setStep(0);
                  setRestored(false);
                  setConsent(false);
                  setError('');
                }}
              >
                {t('Clear draft', 'मसौदा हटाएँ')}
              </button>
            </div>
          )}
          {step === 0 && (
            <div className="pw-stack">
              <p className="pw-hint">
                {t(
                  'Choose the name printed on your medicine. Check the ingredients and strength against its package.',
                  'पैक पर लिखा नाम चुनें और उसके घटक व मात्रा की जाँच करें।',
                )}
              </p>
              <Field label={t('Country of purchase', 'खरीद का देश')}>
                <select
                  value={draft.country}
                  onChange={(e) => patch('country', e.target.value)}
                >
                  <option value="IN">{t('India', 'भारत')}</option>
                  <option value="US">{t('United States', 'अमेरिका')}</option>
                </select>
              </Field>
              <MedicineSearch
                country={draft.country}
                choose={selectMedicine}
                label={t('Search for a medicine', 'दवा खोजें')}
                hindi={hindi}
              />
              <details className="pw-missing">
                <summary>{t('Can’t find a brand?', 'ब्रांड नहीं मिला?')}</summary>
                <div className="pw-inlineform">
                  <Field label={t('Brand on the package', 'पैक पर लिखा ब्रांड')}>
                    <input
                      maxLength={80}
                      value={unknownName}
                      onChange={(e) => setUnknownName(e.target.value)}
                    />
                  </Field>
                  <button
                    className="pw-secondary"
                    onClick={sendUnknown}
                    disabled={unknownName.trim().length < 2}
                  >
                    {t('Send for review', 'समीक्षा के लिए भेजें')}
                  </button>
                </div>
                <small aria-live="polite">{unknownStatus}</small>
              </details>
              {draft.medicines.map((m, i) => (
                <article
                  className="pw-med"
                  key={m.match.brand_id || m.match.id}
                >
                  <div className="pw-medtitle">
                    <span>
                      <Pill size={17} />
                      {medName(m.match)}
                    </span>
                    <button
                      className="pw-iconbtn"
                      aria-label={
                        t('Remove medicine ', 'दवा हटाएँ ') + medName(m.match)
                      }
                      onClick={() =>
                        patch(
                          'medicines',
                          draft.medicines.filter((_, j) => i !== j),
                        )
                      }
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="pw-mapping">
                    {m.match.generics.map((g) => (
                      <span key={g} className="pw-chip">
                        <Check size={13} />
                        {norm(g)}
                      </span>
                    ))}
                    {m.match.strength && (
                      <span className="pw-strength">{m.match.strength}</span>
                    )}
                  </div>
                  <div className="pw-formgrid">
                    <Field label={t('Dose', 'खुराक')}>
                      <input
                        type="number"
                        min="0.000001"
                        step="any"
                        max={100000}
                        value={m.dose_value}
                        onChange={(e) =>
                          medPatch(i, 'dose_value', e.target.value)
                        }
                      />
                    </Field>
                    <Field label={t('Unit', 'इकाई')}>
                      <select
                        value={m.dose_unit}
                        onChange={(e) =>
                          medPatch(i, 'dose_unit', e.target.value)
                        }
                      >
                        {units.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('Frequency', 'कितनी बार')}>
                      <select
                        value={m.frequency}
                        onChange={(e) =>
                          medPatch(i, 'frequency', e.target.value)
                        }
                      >
                        {frequencies.map((v) => (
                          <option key={v} value={v}>
                            {norm(v)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('Route', 'दवा लेने का तरीका')}>
                      <select
                        value={m.route}
                        onChange={(e) => medPatch(i, 'route', e.target.value)}
                      >
                        {routes.map((v) => (
                          <option key={v} value={v}>
                            {norm(v)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field
                      label={t(
                        'Start date (optional)',
                        'शुरू करने की तारीख (वैकल्पिक)',
                      )}
                    >
                      <input
                        type="date"
                        max={today()}
                        value={m.start_date}
                        onChange={(e) =>
                          medPatch(i, 'start_date', e.target.value)
                        }
                      />
                    </Field>
                    <Field
                      label={t(
                        'Stop date (optional)',
                        'बंद करने की तारीख (वैकल्पिक)',
                      )}
                    >
                      <input
                        type="date"
                        min={m.start_date || undefined}
                        max={today()}
                        value={m.stop_date}
                        onChange={(e) =>
                          medPatch(i, 'stop_date', e.target.value)
                        }
                      />
                    </Field>
                  </div>
                  <Field
                    label={t(
                      'Reason for taking it (optional)',
                      'दवा लेने का कारण (वैकल्पिक)',
                    )}
                  >
                    <input
                      maxLength={100}
                      value={m.indication}
                      onChange={(e) =>
                        medPatch(i, 'indication', e.target.value)
                      }
                    />
                  </Field>
                </article>
              ))}
            </div>
          )}
          {step === 1 && (
            <div className="pw-stack">
              <Field
                label={t(
                  'Describe your symptoms (optional)',
                  'अपने लक्षण लिखें (वैकल्पिक)',
                )}
              >
                <textarea
                  rows={3}
                  maxLength={1200}
                  value={draft.narrative}
                  onChange={(e) => patch('narrative', e.target.value)}
                  placeholder={t(
                    'I felt dizzy and had red rashes after the second tablet.',
                    'दूसरी गोली के बाद मुझे चक्कर और लाल चकत्ते हुए।',
                  )}
                />
              </Field>
              <div className="pw-extract">
                <span role="status">
                  {extracting
                    ? t('Finding symptom matches…', 'लक्षण खोजे जा रहे हैं…')
                    : extractMessage}
                </span>
                {draft.narrative.trim().length >= 8 && (
                  <button
                    className="pw-inline"
                    disabled={extracting}
                    onClick={() => setAnalysisRevision((v) => v + 1)}
                  >
                    <Sparkles size={14} />
                    {t('Extract again', 'फिर से खोजें')}
                  </button>
                )}
              </div>
              <SymptomPicker
                hindi={hindi}
                add={(s) => patch('symptoms', merge(draft.symptoms, [s]))}
              />
              <div className="pw-selected">
                <strong>{t('Symptoms to report', 'चुने हुए लक्षण')}</strong>
                <div className="pw-chips">
                  {draft.symptoms.map((s) => (
                    <button
                      type="button"
                      className="pw-chip"
                      key={s.pt}
                      aria-label={t('Remove symptom ', 'लक्षण हटाएँ ') + s.pt}
                      onClick={() =>
                        patch(
                          'symptoms',
                          draft.symptoms.filter((x) => x.pt !== s.pt),
                        )
                      }
                    >
                      {norm(s.pt)}{' '}
                      <small>{Math.round(s.confidence * 100)}%</small>
                      <X size={12} />
                    </button>
                  ))}
                </div>
                <small>
                  {t(
                    'Percentages indicate text-match confidence. Remove any incorrect terms.',
                    'प्रतिशत शब्द-मिलान का अनुमान है। गलत लक्षण हटाएँ।',
                  )}
                </small>
              </div>
              <Field
                label={t('How severe did it feel?', 'लक्षण कितना गंभीर लगा?')}
              >
                <input
                  type="range"
                  min="0"
                  max="3"
                  step="1"
                  aria-valuetext={draft.severity}
                  value={severities.indexOf(draft.severity)}
                  onChange={(e) =>
                    patch('severity', severities[Number(e.target.value)])
                  }
                />
              </Field>
              <strong className="pw-severity">
                {t(
                  norm(draft.severity),
                  severityHindi[severities.indexOf(draft.severity)],
                )}
              </strong>
              <div className="pw-formgrid">
                <Field label={t('When did symptoms start?', 'लक्षण कब शुरू हुए?')}>
                  <input
                    type="date"
                    max={today()}
                    value={draft.onset_date}
                    onChange={(e) => patch('onset_date', e.target.value)}
                  />
                </Field>
                <Field label={t('Outcome (optional)', 'परिणाम (वैकल्पिक)')}>
                  <select
                    value={draft.outcome}
                    onChange={(e) => patch('outcome', e.target.value)}
                  >
                    <option value="">{t('Select', 'चुनें')}</option>
                    {outcomes.map((v) => (
                      <option key={v} value={v}>
                        {norm(v)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {(['dechallenge', 'rechallenge'] as const).map((k, i) => (
                <Field
                  key={k}
                  label={
                    i
                      ? t(
                          'Did symptoms return after restarting? (optional)',
                          'दोबारा दवा लेने पर लक्षण लौटे? (वैकल्पिक)',
                        )
                      : t(
                          'Did symptoms improve after stopping? (optional)',
                          'दवा रोकने पर लक्षण कम हुए? (वैकल्पिक)',
                        )
                  }
                >
                  <select
                    value={draft[k]}
                    onChange={(e) => patch(k, e.target.value)}
                  >
                    <option value="">{t('Select', 'चुनें')}</option>
                    <option value="yes">{t('Yes', 'हाँ')}</option>
                    <option value="no">{t('No', 'नहीं')}</option>
                    <option value="unknown">
                      {t('Unknown / does not apply', 'पता नहीं / लागू नहीं')}
                    </option>
                  </select>
                </Field>
              ))}
              {(hasUrgent(draft.symptoms) ||
                draft.severity === 'life-threatening') && (
                <p role="alert" className="pw-urgent">
                  {t(
                    'If you have severe breathing difficulty, chest pain or a suspected severe allergic reaction now, seek emergency care immediately.',
                    'यदि अभी साँस लेने में गंभीर कठिनाई, सीने में दर्द या तीव्र एलर्जी है, तुरंत आपात चिकित्सा लें।',
                  )}
                </p>
              )}
            </div>
          )}
          {step === 2 && (
            <div className="pw-stack">
              <p className="pw-hint">
                {t(
                  'These optional details help analysts look for patterns across age groups and regions. Only a city-level location is used.',
                  'ये वैकल्पिक विवरण उम्र और क्षेत्रों के रुझान समझने में मदद करते हैं। केवल शहर स्तर का स्थान उपयोग होता है।',
                )}
              </p>
              <div className="pw-formgrid">
                <Field label={t('Age in years', 'उम्र (वर्ष)')}>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    placeholder={t('Optional', 'वैकल्पिक')}
                    value={draft.age}
                    onChange={(e) => patch('age', e.target.value)}
                  />
                </Field>
                <Field label={t('Or age group', 'या आयु वर्ग')}>
                  <select
                    disabled={draft.age !== ''}
                    value={draft.age_group}
                    onChange={(e) => patch('age_group', e.target.value)}
                  >
                    <option value="">—</option>
                    {ageGroups.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </Field>
                <Field label={t('Sex', 'लिंग')}>
                  <select
                    value={draft.sex}
                    onChange={(e) => patch('sex', e.target.value)}
                  >
                    <option value="">{t('Prefer to skip', 'नहीं बताना')}</option>
                    {['female', 'male', 'other'].map((v, i) => (
                      <option key={v} value={v}>
                        {t(norm(v), ['महिला', 'पुरुष', 'अन्य'][i])}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label={t('State / union territory', 'राज्य / केंद्र शासित प्रदेश')}
                >
                  <input
                    list="pw-states"
                    value={draft.state}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        state: e.target.value,
                        city: '',
                      }));
                      setError('');
                    }}
                  />
                  <datalist id="pw-states">
                    {states.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </Field>
                <Field label={t('City', 'शहर')}>
                  <input
                    list="pw-cities"
                    disabled={!states.includes(draft.state)}
                    value={draft.city}
                    onChange={(e) => patch('city', e.target.value)}
                  />
                  <datalist id="pw-cities">
                    {locations
                      .filter((l) => l.state === draft.state)
                      .map((l) => (
                        <option key={l.city} value={l.city} />
                      ))}
                  </datalist>
                </Field>
              </div>
              <MedicineSearch
                country={draft.country}
                label={t(
                  'Other medicines taken around the same time',
                  'साथ में ली गई अन्य दवाएँ',
                )}
                hindi={hindi}
                choose={(m) => {
                  if (
                    !draft.concomitants.some((c) => c.id === m.id) &&
                    draft.concomitants.length < 10
                  )
                    patch('concomitants', [...draft.concomitants, m]);
                }}
              />
              <div className="pw-chips">
                {draft.concomitants.map((v) => (
                  <button
                    className="pw-chip"
                    key={v.id}
                    onClick={() =>
                      patch(
                        'concomitants',
                        draft.concomitants.filter((c) => c.id !== v.id),
                      )
                    }
                  >
                    {medName(v)} ×
                  </button>
                ))}
              </div>
              <button
                onClick={() => setShowMore((v) => !v)}
                className="pw-inline"
                aria-expanded={showMore}
              >
                <Plus size={15} />
                {t('Conditions and allergies', 'बीमारियाँ और एलर्जी')}
              </button>
              {showMore && (
                <div className="pw-formgrid">
                  <Tags
                    values={draft.conditions}
                    onChange={(v) => patch('conditions', v)}
                    label={t('Conditions', 'बीमारियाँ')}
                    hindi={hindi}
                  />
                  <Tags
                    values={draft.allergies}
                    onChange={(v) => patch('allergies', v)}
                    label={t('Allergies', 'एलर्जी')}
                    hindi={hindi}
                  />
                </div>
              )}
            </div>
          )}
          {step === 3 && (
            <div className="pw-stack">
              <div className="pw-review">
                {draft.medicines.map((m) => (
                  <div key={m.match.brand_id || m.match.id}>
                    <span>{medName(m.match)}</span>
                    <strong>
                      {m.match.generics.join(' + ')} · {formatDose(m)}
                    </strong>
                  </div>
                ))}
                {[
                  [
                    t('Symptoms', 'लक्षण'),
                    draft.symptoms.map((x) => norm(x.pt)).join(', '),
                  ],
                  [
                    t('Onset and severity', 'शुरुआत और गंभीरता'),
                    [draft.onset_date, draft.severity].join(' · '),
                  ],
                  [
                    t('Demographics', 'जनसांख्यिकी'),
                    [
                      draft.age ? draft.age + ' years' : draft.age_group,
                      draft.sex,
                      draft.city,
                      draft.state,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—',
                  ],
                  [
                    t('Other medicines', 'अन्य दवाएँ'),
                    draft.concomitants.map(medName).join(', ') || '—',
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
              <label className="pw-check">
                <input
                  type="checkbox"
                  checked={simulated || tour}
                  disabled={tour}
                  onChange={(e) => setSimulated(e.target.checked)}
                />
                <span>
                  {t(
                    'This is a simulated demo report.',
                    'यह एक काल्पनिक डेमो रिपोर्ट है।',
                  )}
                </span>
              </label>
              <label className="pw-check">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    setError('');
                  }}
                />
                <span>
                  {t(
                    'I consent to anonymous storage and analysis of this report. I have left out names, contact details and exact addresses.',
                    'मैं इस रिपोर्ट के गुमनाम संग्रहण और विश्लेषण की सहमति देता/देती हूँ। मैंने नाम, संपर्क और पूरा पता नहीं लिखा है।',
                  )}
                </span>
              </label>
              <p className="pw-notice">
                <ShieldCheck size={17} />
                {t(
                  'PharmaWatch receives this report. You can also report directly to a regulator using the links on your receipt.',
                  'यह रिपोर्ट PharmaWatch को मिलती है। रसीद के लिंक से आप नियामक को अलग से रिपोर्ट कर सकते हैं।',
                )}
              </p>
            </div>
          )}
          {consentError && (
            <p className="pw-urgent" role="alert">
              {consentError}
            </p>
          )}
          <div className="pw-formactions">
            {step > 0 ? (
              <button
                disabled={busy}
                className="pw-secondary"
                onClick={() => navigate(step - 1)}
              >
                <ChevronLeft size={15} />
                {t('Back', 'पीछे')}
              </button>
            ) : (
              <span />
            )}
            {step < 3 ? (
              <button
                className="pw-primary"
                disabled={!ready || extracting}
                onClick={() => {
                  if (
                    step === 2 &&
                    ((draft.state && !states.includes(draft.state)) ||
                      (draft.city &&
                        !locations.some(
                          (l) =>
                            l.state === draft.state && l.city === draft.city,
                        )))
                  ) {
                    setError(
                      t(
                        'Choose a listed state and city, or clear the location fields.',
                        'सूची का राज्य और शहर चुनें, या स्थान खाली रखें।',
                      ),
                    );
                    return;
                  }
                  next();
                }}
              >
                {t('Continue', 'आगे बढ़ें')}
              </button>
            ) : (
              <button className="pw-primary" disabled={busy} onClick={submit}>
                {busy
                  ? t('Submitting…', 'भेज रहे हैं…')
                  : t('Submit report', 'रिपोर्ट भेजें')}
              </button>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

function ReceiptView({
  data,
  draft,
  tour,
  simulated,
  hindi,
}: {
  data: Receipt;
  draft: Draft;
  tour: boolean;
  simulated: boolean;
  hindi: boolean;
}) {
  const t = (en: string, hi: string) => (hindi ? hi : en);
  const groups = draft.medicines.map(
    (m) =>
      medName(m.match) +
      ' (' +
      m.match.generics.join(' + ') +
      ') ' +
      formatDose(m),
  );
  // `covered === false`: the reference set has no entries for this medicine,
  // so "unlisted" would wrongly suggest the effect is not known.
  const status = (r: { known: boolean; covered?: boolean }) =>
    r.known
      ? t('Listed in source', 'स्रोत में सूचीबद्ध')
      : r.covered === false
        ? t(
            'No reference data for this medicine yet',
            'इस दवा के लिए संदर्भ डेटा अभी नहीं है',
          )
        : t('Unlisted in loaded sources', 'उपलब्ध स्रोतों में नहीं मिला');
  const statusClass = (r: { known: boolean; covered?: boolean }) =>
    r.known ? 'pw-listed' : r.covered === false ? 'pw-nodata' : 'pw-unlisted';
  function download() {
    const lines = [
      'PharmaWatch | Anonymous side-effect report',
      simulated ? 'Simulated demo report' : 'User submission',
      'Report ID: ' + data.id,
      'Onset date: ' + draft.onset_date,
      'Reported severity: ' + draft.severity,
      ...groups,
      '',
      'Reference comparison',
      ...data.feedback.map(
        (r) =>
          r.drug +
          ' / ' +
          r.pt +
          ' — ' +
          status(r) +
          (r.sources?.length ? ' (' + r.sources.join(', ') + ')' : ''),
      ),
      '',
      'An unlisted term may reflect incomplete source coverage. A spontaneous report does not establish causality.',
      'This receipt is for discussion with a clinician. PharmaWatch does not forward it to a regulator.',
      'India: ' + channels.pvpi.url,
      'United States: ' + channels.medwatch.url,
    ];
    const url = URL.createObjectURL(
        new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }),
      ),
      a = document.createElement('a');
    a.href = url;
    a.download = 'PharmaWatch-report-' + data.id + '.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  return (
    <main className="pw-receipt page" lang={hindi ? 'hi' : 'en'}>
      <div className="pw-success-icon">
        <CheckCircle2 size={30} />
      </div>
      <p className="pw-overline">{t('Anonymous receipt', 'गुमनाम रसीद')}</p>
      <h1>
        {data.duplicate
          ? t('Report already received', 'रिपोर्ट पहले ही प्राप्त हुई')
          : t('Report received', 'रिपोर्ट प्राप्त हुई')}
      </h1>
      <p className="pw-receipt-id">
        {t('Report ID', 'रिपोर्ट आईडी')} <code>{data.id}</code>
      </p>
      {(simulated || tour) && (
        <p className="pw-demo-pill">
          {t('Simulated demo data', 'काल्पनिक डेमो डेटा')}
        </p>
      )}
      <section className="pw-card">
        <p className="pw-overline">
          {t('Instant reference check', 'तुरंत स्रोत जाँच')}
        </p>
        <h2>{t('What the sources list', 'स्रोतों में दर्ज जानकारी')}</h2>
        <p className="pw-hint">
          {t(
            'Each symptom was compared with the references loaded for each ingredient. Missing entries can reflect incomplete coverage.',
            'हर लक्षण की तुलना प्रत्येक घटक के उपलब्ध स्रोतों से हुई। अधूरे स्रोतों के कारण कुछ लक्षण नहीं मिल सकते।',
          )}
        </p>
        <div className="pw-feedback">
          {data.feedback.map((r, i) => (
            <div key={r.drug + r.pt + i}>
              <div>
                <strong>{norm(r.pt)}</strong>
                <small>{r.drug}</small>
              </div>
              <div>
                <span className={statusClass(r)}>{status(r)}</span>
                <small>{r.sources?.join(' · ')}</small>
              </div>
            </div>
          ))}
        </div>
        <details className="pw-score">
          <summary>
            {t('Research seriousness estimate', 'अनुसंधान हेतु गंभीरता अनुमान')}
          </summary>
          <p>
            {t(
              'Estimated probability of the simulated serious-outcome endpoint',
              'काल्पनिक गंभीर परिणाम का अनुमान',
            )}{' '}
            <b>{Math.round(data.seriousness.probability * 100)}%</b>.{' '}
            {t(
              'Trained on simulated outcomes. Use this only to inspect the model; seek medical guidance for care decisions.',
              'यह मॉडल काल्पनिक परिणामों पर प्रशिक्षित है। चिकित्सा निर्णय के लिए विशेषज्ञ से बात करें।',
            )}
          </p>
          <ul>
            {data.seriousness.contributions.slice(0, 4).map((v) => (
              <li key={v.feature}>
                {v.feature.replaceAll('_', ' ')}{' '}
                <b>{Number(v.value ?? v.contribution ?? 0).toFixed(2)}</b>{' '}
                {t('log-odds contribution', 'लॉग-ऑड्स योगदान')}
              </li>
            ))}
          </ul>
        </details>
      </section>
      <section className="pw-card">
        <h2>
          {t('Care and official reporting', 'देखभाल और आधिकारिक रिपोर्टिंग')}
        </h2>
        <p>
          {t(
            'Seek emergency care for breathing difficulty, chest pain or a suspected severe allergic reaction. Seek prompt medical attention for new jaundice (yellow skin or eyes).',
            'साँस की तकलीफ़, सीने में दर्द या तीव्र एलर्जी होने पर तुरंत आपात चिकित्सा लें। त्वचा या आँखों में नया पीलापन हो तो शीघ्र चिकित्सक को दिखाएँ।',
          )}
        </p>
        <p>
          {t(
            'India’s official reporting options include',
            'भारत में आधिकारिक विकल्प हैं',
          )}{' '}
          <a href={channels.pvpi.url}>PvPI</a> ·{' '}
          <a href={'tel:' + channels.pvpi.phone.replaceAll('-', '')}>
            {channels.pvpi.phone}
          </a>{' '}
          · <a href={channels.pvpi.appSource}>{channels.pvpi.app}</a>.{' '}
          {t('In the United States, use', 'अमेरिका में उपयोग करें')}{' '}
          <a href={channels.medwatch.url}>{channels.medwatch.name}</a>.
        </p>
        <small>
          {t(
            'The PvPI helpline assists with reporting during working hours. This platform provides information, not medical advice.',
            'PvPI हेल्पलाइन कार्य समय में रिपोर्टिंग सहायता देती है। यह मंच चिकित्सा सलाह नहीं देता।',
          )}
        </small>
      </section>
      {tour && (
        <div className="pw-tour">
          <Sparkles size={18} />
          <p>
            {t(
              'Your simulated report is saved. Open the dashboard to inspect the updated totals and review a planted signal.',
              'डेमो रिपोर्ट सहेजी गई। नए कुल और संकेत की जानकारी के लिए डैशबोर्ड खोलें।',
            )}
          </p>
        </div>
      )}
      <div className="pw-actions">
        <Link
          className="pw-primary"
          href={
            tour
              ? '/dashboard?tour=1&simulated=1'
              : '/dashboard' + (simulated ? '?simulated=1' : '')
          }
        >
          {t('Open signal dashboard', 'सिग्नल डैशबोर्ड खोलें')}
        </Link>
        <button className="pw-secondary" onClick={download}>
          <Download size={16} />
          {t('Download report summary', 'रिपोर्ट सारांश डाउनलोड करें')}
        </button>
      </div>
    </main>
  );
}
