// End-to-end API smoke test against a running deployment.
// Usage: node scripts/smoke.mjs [baseUrl] [adminPassword]
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
let failures = 0;
const results = [];
async function call(method, path, body, headers = {}) {
  const started = Date.now();
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json', origin: base } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json')
    ? await res.json()
    : await res.arrayBuffer();
  return { res, data, ms: Date.now() - started };
}
function check(name, ok, detail = '') {
  results.push(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`,
  );
  if (!ok) failures++;
}

const health = await call('GET', '/api/health');
check(
  'health',
  health.res.ok && health.data.reports >= 9000,
  JSON.stringify(health.data),
);
const password = process.argv[3] || health.data.demo_admin;

for (const page of [
  '/',
  '/report',
  '/dashboard',
  '/compare',
  '/models',
  '/validation',
  '/sources',
  '/admin',
  '/drugs/metformin',
]) {
  const r = await fetch(base + page);
  check('page ' + page, r.ok, String(r.status));
}

const dolo = await call('GET', '/api/drugs/search?q=Dolo%20650&country=IN');
check(
  'brand search Dolo 650 → paracetamol',
  dolo.data.items?.[0]?.drug_ids?.includes('paracetamol'),
);
const combi = await call('GET', '/api/drugs/search?q=Combiflam&country=IN');
check(
  'combination Combiflam → 2 ingredients',
  combi.data.items?.[0]?.drug_ids?.length === 2,
  JSON.stringify(combi.data.items?.[0]?.drug_ids),
);

const trends = await call('GET', '/api/trends');
check(
  'trends KPIs',
  trends.data.kpis?.reports >= 9000 && Array.isArray(trends.data.series),
  `reports=${trends.data.kpis?.reports} signals=${trends.data.kpis?.signals}`,
);
const trendsFiltered = await call(
  'GET',
  '/api/trends?drug=paracetamol&age_group=18-39',
);
check(
  'trends filtered',
  trendsFiltered.res.ok,
  String(trendsFiltered.res.status),
);
const geo = await call('GET', '/api/geo/summary');
check(
  'geo summary',
  geo.data.states?.length >= 20,
  `${geo.data.states?.length} states`,
);
const cmp = await call('GET', '/api/compare?drug=metformin');
check('compare metformin', cmp.res.ok && cmp.data.confirmed_known?.length > 0);
const profile = await call('GET', '/api/drugs/metformin');
check('drug profile', profile.res.ok, String(profile.res.status));
const signals = await call('GET', '/api/signals?limit=5');
check(
  'signal feed',
  signals.data.items?.length > 0,
  `total=${signals.data.total}`,
);
const sid = signals.data.items?.[0]?.id;
const detail = await call('GET', '/api/signals/' + sid);
check(
  'signal detail',
  detail.res.ok && !!detail.data.table,
  String(detail.res.status),
);
const metrics = await call('GET', '/api/model-metrics');
check('model metrics', metrics.data.items?.length > 0);

const extract = await call('POST', '/api/symptoms/extract', {
  text: 'sir dard aur chakkar, ulti jaisa lag raha hai, skin pe rashes',
});
check(
  'Hinglish extraction',
  extract.data.items?.length >= 3,
  extract.data.items?.map((x) => x.pt).join(', '),
);

const before = trends.data.kpis.reports;
const report = {
  session_token: crypto.randomUUID(),
  medicines: [
    {
      drug_ids: ['paracetamol'],
      brand_id: dolo.data.items[0].brand_id,
      dose_value: 650,
      dose_unit: 'mg',
      route: 'oral',
      frequency: 'twice daily',
    },
  ],
  symptoms: ['dizziness', 'nausea'],
  onset_date: new Date().toISOString().slice(0, 10),
  severity: 'moderate',
  age: 34,
  sex: 'female',
  age_group: '18-39',
  state: 'Karnataka',
  city: 'Bengaluru',
  consent: true,
  is_simulated: true,
};
const submit = await call('POST', '/api/reports', report);
check(
  'submit report',
  submit.res.ok,
  submit.res.ok
    ? `id=${submit.data.id ?? submit.data.report_id}`
    : JSON.stringify(submit.data),
);
const after = await call('GET', '/api/trends');
check(
  'dashboard reflects new report',
  after.data.kpis?.reports === before + 1,
  `${before} → ${after.data.kpis?.reports}`,
);

const live = await call('GET', '/api/live');
check('real-time feed shows the new report', live.data.submitted >= 1 && live.data.latest?.length >= 1, `revision ${live.data.revision}`);
const grouped = await call('GET', '/api/signals?group=pair&limit=5');
check('signals grouped by drug–symptom pair', grouped.res.ok && grouped.data.total < signals.data.total, `${grouped.data.total} pairs`);
const anon = await call('GET', '/api/export/signals.csv');
check('anonymous export blocked', anon.res.status === 401);
if (password) {
  const login = await call('POST', '/api/admin/login', { password });
  const cookie = login.res.headers.get('set-cookie')?.split(';')[0];
  check('analyst login', login.res.ok && !!cookie);
  const h = { cookie };
  const csv = await call('GET', '/api/export/signals.csv', null, h);
  check(
    'CSV export',
    csv.res.ok,
    `${csv.res.headers.get('x-total-count')} rows`,
  );
  const pdf = await call(
    'GET',
    '/api/export/report-summary.pdf?id=' + sid,
    null,
    h,
  );
  check(
    'PDF dossier',
    pdf.res.ok && pdf.data.byteLength > 1000,
    `${pdf.data.byteLength} bytes`,
  );
  const review = await call(
    'PATCH',
    '/api/signals/' + sid,
    { status: 'under_review', analyst_note: 'Smoke test review' },
    h,
  );
  check('review signal', review.res.ok, JSON.stringify(review.data));
  const quality = await call('GET', '/api/admin/quality', null, h);
  check('admin quality', quality.res.ok);
  const labels = await call('POST', '/api/admin/labels', {}, h);
  check('FDA label refresh runs', labels.res.ok, `${labels.data.found}/${labels.data.checked} labels found${labels.data.errors ? ', ' + labels.data.errors + ' unreachable' : ''}`);
  const recompute = await call('POST', '/api/admin/recompute', {}, h);
  check(
    'full recompute',
    recompute.res.ok,
    `${recompute.ms} ms ${JSON.stringify(recompute.data).slice(0, 80)}`,
  );
}
console.log(results.join('\n'));
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
