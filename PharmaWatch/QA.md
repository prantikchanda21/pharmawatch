# Local release verification

The production-mode Next.js application was exercised against PostgreSQL with pg_trgm. These measurements use the bundled sample and a loopback connection. Network latency, region placement, connection-pool cold starts and Vercel function startup will change production results.

| Check | Result |
|---|---|
| Strict TypeScript, ESLint, production build | Passed |
| Vitest | 12 passing tests covering vocabulary, brand/country resolution, signal math, novelty, validation, privacy and authentication |
| Browser report-to-dashboard flow | Passed in headless Chromium. Selected Dolo 650, confirmed paracetamol, submitted a simulated dizziness report, received the receipt and verified the dashboard total increased. |
| Sample load | 9,000 cases after first import and again after repeat import |
| Combination and duplicate checks | Submitted a two-ingredient Combiflam case with two terms and received four ingredient–term comparisons. A repeat submission returned the same report ID. |
| Analyst controls | Anonymous export returned 401. Signed analyst session, review, recompute, CSV download and PDF generation succeeded. |
| Offline reproducibility | Regenerated the language index, simulated cases, screening statistics, severity and anomaly models. The validation JSON matched the bundled result. |
| Mobile Lighthouse audit of dashboard | 100/100 accessibility, 87/100 performance, 0.9 s largest contentful paint in a local production-mode run |
| Local warm API latency | Trends 6.1 ms, geography 6.8 ms, 20-item signal feed 115.7 ms, drug search 14.4 ms. Each value is the 24th ordered duration from 25 sequential requests. |
| Write and full recompute | A combination submission with synchronous scoring took 203 ms. Full analyst recompute took 1.18 s. These are individual observations. |

**Coverage boundary.** This release was exercised locally with optional services disabled. The complete external acquisition run, authenticated Anthropic and Redis integrations, Vercel deployment and performance over a public URL were not measured. The included workflows make these checks repeatable on the deployment database. No clinical or regulatory validation is claimed.

The final 360-pixel viewport check covered nine pages with no horizontal overflow or uncaught page errors. The dashboard KPI became visible 626 ms after navigation in that run.

## v1.1 release verification (4 Dec 2026)

| Check | Result |
|---|---|
| Strict TypeScript, ESLint, Vitest (12), production build | Passed |
| Zero-config build (no environment variables) | Build generates the embedded snapshot (9,000 reports, 15.5 MB) in ≈7 s; server ready, `/api/health` reports `mode: embedded` |
| Embedded cold start | Snapshot restore ≈1.2 s; first API response < 100 ms afterwards; ≈680 MB RSS |
| API smoke test (`npm run test:smoke`, 30 checks: all pages, search, combination brands, trends, geo, compare, signals, Hinglish extraction, report submission reflected on dashboard, anonymous export blocked, analyst login, CSV/PDF export, review, full recompute) | Passed in embedded mode, against an empty Postgres 16 (auto-migrated and seeded in 2.3 s), in `next dev`, and in a standalone build containing only traced files |
| Concurrency, embedded mode | 140 parallel mixed API requests, 0 mismatches against sequential results |
| Browser report-to-dashboard flow (Playwright) | Passed |
| 10 pages × desktop (1440 px) and mobile (390 px) | No uncaught errors, no horizontal overflow (the analyst page's session probe returns the expected 401 before sign-in) |
| Upgrade path | Database seeded by v1.0 recognised its migrations and re-seeded in place |
| Offline pipeline re-run (normaliser, simulation, signals, models, validation) | Simulated reports, interactions, planted-signal validation and severity model byte-identical; GPS prior and anomaly scores differ only by optimiser noise (~1e-7) under scikit-learn 1.9 / SciPy current |
| Symptom normaliser | End to end 93.9% on 114 independent phrases (v1.0: 68.4%); no false matches on 15 non-symptom sentences |

Not measured from this environment: a live Vercel deployment and latency over a public URL. Run `npm run test:smoke -- https://<your-domain>` after deploying.
