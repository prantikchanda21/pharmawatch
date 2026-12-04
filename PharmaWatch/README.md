# PharmaWatch

An India-focused adverse drug reaction reporting and signal-review platform. A reporter can enter a formulation such as Dolo 650, describe symptoms in English or Hinglish, review the recognised terms, and receive an ingredient-specific comparison with published safety information. An analyst can open the underlying counts, compare cohorts, record a review decision, and export a dossier.

**Sample release.** 9,000 explicitly simulated cases across 21 named states/union territories, 544 Indian formulations, 757 English/Hinglish/Devanagari aliases for 56 symptom terms, 16 reference medicines and 245 measured drug–reaction background rows. The sample includes 121 known-effect source records. Its 2,820 eligible signal cells include overlapping global and demographic views. The default dashboard displays only flagged cells.

## Deploy to Vercel — zero configuration

PharmaWatch deploys with **no environment variables and no database setup**. When no Postgres URL is present it runs PostgreSQL inside the function (PGlite: Postgres compiled to WebAssembly, with pg_trgm), restored from a snapshot that `npm run build` creates already migrated and loaded with the 9,000-case sample. Cold start ≈ 1–2 s.

**Option A — Git (recommended).** Push this folder to a GitHub repository, then in Vercel choose *Add New → Project*, import the repository and press **Deploy**. Vercel detects Next.js from `vercel.json`; leave every setting at its default.

**Option B — CLI**, from the directory that contains package.json:

```sh
npx vercel login
npx vercel --prod
```

Open `/api/health` on the new domain: it reports `"mode":"embedded"` and 9,000 reports. Then try `/report?tour=1`, `/dashboard` and `/admin` (demo analyst password: `pharmawatch-demo`, shown on the sign-in card until you set your own).

### Make it durable (optional, 2 minutes)

The embedded database lives in each warm server instance: new submissions persist while that instance is warm and reset on redeploy. For permanent storage, add a Postgres database — in Vercel *Storage → Create → Neon* (free tier) or any Postgres URL — and redeploy. On first request the app creates the tables and loads the sample automatically, guarded by an advisory lock; nothing to run by hand. Accepted variable names: `DATABASE_URL`, `POSTGRES_URL`, `POSTGRES_PRISMA_URL`, `NEON_DATABASE_URL`, `SUPABASE_DB_URL`.

| Variable | Use |
|---|---|
| DATABASE_URL | Optional. Durable Postgres (use Neon's pooled TLS URL). Without it the embedded database is used. |
| ADMIN_PASSWORD | Recommended for public deployments. Replaces the demo analyst password; rotating it invalidates sessions. |
| NEXT_PUBLIC_APP_URL | Optional canonical origin. Vercel's own domains are trusted automatically. |
| OPENFDA_API_KEY | Optional higher quota for live openFDA lookups. |
| GROQ_API_KEY, GROQ_MODEL | Optional AI for symptom extraction fallback and signal wording, via Groq. Model defaults to `openai/gpt-oss-120b`. The dictionary and trained model always run locally first. |
| ANTHROPIC_API_KEY, ANTHROPIC_MODEL | Alternative AI provider, used only when GROQ_API_KEY is not set. |
| UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN | Distributed write limits when both are set. The default limiter applies per warm process. |
| PW_AUTO_SETUP=0 | Disable automatic migration/seeding if you manage the database yourself. |
| PW_DISABLE_DEMO_ADMIN=1 | Disable the demo analyst password when ADMIN_PASSWORD is unset. |

## Live data and real time

- **FDA labels for any medicine.** When a report, drug page or comparison needs an ingredient, PharmaWatch fetches its current US label from openFDA (`drug/label`). It matches adverse-event terms in the boxed warning, adverse reactions, warnings and "stop use" sections, and stores them as known effects linked to DailyMed. Signals for those pairs stop showing as "possible new". Lookups are cached for 30 days per ingredient, and `npm run build` prefetches all ingredients when openFDA is reachable. Analysts can force a refresh from the analyst page. Ingredients without a US label (for example domperidone) are shown as having no reference data, not as "unlisted".
- **Live FAERS counts** load automatically on each drug page.
- **Real-time dashboard.** `/api/live` returns the database revision and the newest genuine submissions. The dashboard and home page poll it every 5–8 seconds and refresh their figures without reloading. New reports appear in "Incoming reports" within seconds. Seeded demo reports are excluded from that feed.
- **One row per drug–symptom pair.** Signal lists group the overall and subgroup views of a pair (`?group=pair`), showing "+N subgroups" instead of repeating the pair.

## Run locally

Node 22.12+ and npm. No database required.

```sh
npm ci
npm run dev            # http://localhost:3000, embedded database
```

Production mode: `npm run build && npm start`. To use your own Postgres, `cp .env.example .env`, set DATABASE_URL, and start the app — it migrates and seeds itself (or run `npm run db:migrate && npm run data:sample` explicitly). Self-hosting in a container: `PW_STANDALONE=1 npm run build` produces `.next/standalone`.

Verify any running deployment end to end (reads, report submission, analyst login, exports, review, recompute):

```sh
npm run test:smoke -- https://your-app.vercel.app [admin-password]
```

## Architecture

```mermaid
flowchart TD
    A["FAERS and public labels"] --> P["Python acquisition and training"]
    B["SIDER, RxNorm and Indian formulations"] --> P
    P --> S["Versioned reference data, models and demo cases"]
    S --> D["PostgreSQL + pg_trgm: Neon, or embedded PGlite snapshot"]
    U["Reporter"] --> W["Next.js report wizard"]
    W --> R["Validated report transaction"]
    R --> D
    R --> I["Incremental signal calculations"]
    I --> D
    D --> V["Trends, maps and signal evidence"]
    V --> H["Analyst review and export"]
```

**Repository map.** app/ holds the App Router pages and HTTP handlers. components/ contains the report wizard, navigation and analyst views. lib/ contains the query layer, statistics, normalisation, authorisation and exports. db/ contains the Drizzle schema and ordered SQL migrations. scripts/ handles migration, import and pipeline orchestration. pipeline/ contains independently runnable acquisition and modelling stages. data/sample/ contains reference records, case and signal NDJSON, validation metrics and compressed executable seed SQL. data/models/ contains the Node-compatible models. REPOSITORY_TREE.txt lists individual paths.

## Data lineage and rebuilding

| Input | Acquisition and use |
|---|---|
| FAERS | fetch_openfda.py queries event.json for distinct report totals, top reaction buckets and global reaction totals over the same date range and upstream update. Counts cannot be added across different reactions. Raw responses are cached by URL and retried on throttling. Missing counts with unknown margins remain unavailable. |
| US prescribing information | fetch_labels.py fetches paginated label records; matches terms in adverse reactions and warning sections; stores the section and source URL. Optional model adjudication is bounded to extracted candidates. |
| SIDER 4.1 | load_sider.py joins PT rows and non-placebo frequency records on compound and term. It tracks STITCH and PubChem identifiers. The available low/high values span source observations and may cover different trial arms. |
| RxNav and Indian brands | build_brand_map.py caches drug, approximate-term, property and related-concept responses. Ambiguous matches do not automatically become ingredient mappings. India-market strengths and combination ingredients come from the attributed CSV. |
| Offline sample | The FAERS sample uses archived public openFDA-derived summaries in Pharmacopeia and aligned OpenPV tables for positive controls. Source and extraction metadata are in reference.json. Some sample rows have only same-drug margins and an extraction date. The label and SIDER samples are indexed excerpts, including published SIDER frequency tables. The live button queries openFDA directly. |
| Reports | simulate_reports.py samples observed PT profiles, generates demographic and outcome fields, and adds five predeclared clusters. The manifest records the plant, stratum, dates and count. Simulation weights are modelling assumptions. Coarse synthetic geography is unrelated to actual patients. |

The public sources and asset licences are linked on /sources and in data/REFERENCE_CREDITS.md. The compound and term subsets do not form a complete prescribing reference. The symptom grouping file is an editorial mapping for the demo; no licensed MedDRA hierarchy is distributed.

### Full acquisition

Install Python 3.11 alongside Node, activate a virtual environment and run:

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r pipeline/requirements.txt
npm run db:migrate
npm run data:all
```

Use `.venv\Scripts\activate` on Windows CMD. The full run targets 336 ingredient names and can take hours depending on public quotas. Upstream files must be reachable. The default FAERS receipt window is 2020–2025. To change it, call fetch_openfda.py with --start/--end and a separate cache directory for the derived outputs. Use --help on each stage. Individual acquisition stages support --max-drugs. The SIDER importer accepts a prepopulated --sider-dir. The download directory must contain meddra_all_se.tsv.gz, meddra_freq.tsv.gz and drug_names.tsv.

**Reproduce the bundled model experiment without external APIs**, using a fresh copy of the unzipped repository:

```sh
python pipeline/expand_lexicon.py
python pipeline/train_normalizer.py
python pipeline/simulate_reports.py --out data/sample
python pipeline/compute_signals.py --out data/sample
python pipeline/train_models.py --out data/sample
python pipeline/validate_signals.py --out data/sample
python pipeline/load_to_db.py --out data/sample --build-only
```

After retraining, rebuild/redeploy Next.js to ship the new model weights (the build regenerates the embedded database snapshot when the seed changes). `npm run train:normalizer` runs the lexicon merge, normaliser training and end-to-end benchmark in one step.

### Symptom normaliser (v1.1)

Patient text passes through four stages: the curated lexicon (exact, longest-match, negation-aware), spelling correction learned from the lexicon's own vocabulary (optimal-string-alignment distance ≤1, ≤2 for long words), a character n-gram TF-IDF nearest-alias model over filler-stripped phrases (English and Hinglish auxiliaries such as *ho raha hai*), and generic-term demotion so that *pet mein bahut dard* resolves to abdominal pain rather than pain. Corrected and model matches carry confidence below 1 and are shown to the reporter for confirmation. Hyper-parameters are chosen by 4-fold cross-validation inside the training aliases and the acceptance threshold is calibrated against non-symptom phrases (4.9% false-accept rate). The independent benchmark is `data/eval/patient_phrases.json`; `npm run eval:normalizer` prints remaining misses. Ablation: runtime stages alone lift end-to-end accuracy from 68.4% to 86.0%; the expanded lexicon and retrained index take it to 93.9%. The benchmark was written by the release authors, so treat it as a development benchmark rather than a field estimate. For production data refreshes, use a Neon branch to inspect the new source coverage, simulation manifest and metrics before switching the app's connection.

## Reading a signal

The local numerator counts unique reports mentioning a drug and term. Use local drug reports with and without that term as **a, b** and the same drug's FAERS reports with and without that term as **c, d**. A combination report contributes once to each ingredient and once to the overall report count. A receipt lists known status separately per ingredient. Local stratification changes a and b; the external same-drug comparator is unstratified.

**Worked example.** Twenty of 100 local reports and 50 of 1,000 external reports mention the symptom. With (a,b,c,d) = (20,80,50,950), PRR = (20/100)/(50/1,000) = **4.00** and ROR = (20×950)/(80×50) = **4.75**. The standard error of log ROR is √(1/20+1/80+1/50+1/950). Exponentiating log(4.75) ± 1.96 SE gives a 95% interval of approximately **2.70 to 8.37**.

- Evans screening requires at least three local cases, PRR ≥ 2 and Pearson χ² ≥ 4. ROR uses a lower 95% bound above 1. A 0.5 correction is used for ratios with a zero cell; cells under ten local cases carry low-evidence information.
- IC = log₂[(a+0.5)/(E+0.5)] with E from the pooled row/column margins. IC025 uses a Gamma lower-quantile approximation. This is a BCPNN-style shrinkage statistic.
- EBGM uses a single Gamma–Poisson prior fitted by marginal maximum likelihood across global measured cells. EB05 is the posterior fifth percentile, with screening at EB05 ≥ 2. The simplified prior and case-mix differences limit interpretation.
- The six-week emergence test conditions two Poisson counts on their total, giving a binomial tail indexed by the reporting volume in the two periods. Benjamini–Hochberg adjusts across eligible cells. Isolation Forest scores drug-week features separately.
- A known-effect hit has priority label → SIDER → unlisted in the loaded reference. Missing coverage and extraction errors can produce an unlisted result. Pair co-reporting with another medicine is an exploratory interaction hint.
- A new write updates the affected ingredients' observed pairs, including denominator changes for other terms. Scoring needs at least three cases and a measured reference denominator. A first report can therefore change charts immediately without producing a new flag. Offline training refreshes temporal adjustment, model fits and anomaly scores.

## Validation and limitations

| Experiment | Bundled result |
|---|---|
| Planted clusters detected in their exact demographic or regional stratum | 5/5 |
| Exact-stratum precision among the five highest-ranked flagged strata | 1/5 |
| Precision among the five highest-ranked distinct drug–term pairs | 5/5 |
| Historical FAERS positive controls with ROR lower 95% bound > 1 | 5/5 |
| Symptom extraction end to end on 114 independent free-text patient phrases (typos, Hinglish) | 93.9% correct (v1.0 extractor: 68.4%) |
| Symptom retrieval model on 295 held-out alias/typo queries | 68.5% top-1, 81.0% top-3 (v1.0 protocol; v1.0 model on the same split: 66.8% / 81.0%) |
| Synthetic hospitalisation model on 2,250 held-out cases | ROC-AUC 0.825 |

Several overlapping strata and the global result can describe the same cluster. Positive controls were prespecified. Their published reaction-specific PRR positions ranged from third for metformin/lactic acidosis to 345th for lisinopril/cough. The source's comparison set differs by reaction. Review validation.json and textbook_ranks.json for individual ranks and denominators. Severity is trained on synthetic outcomes generated partially from severity and age. It is unsuitable for clinical triage.

Reporting bias, stimulated reporting, confounding by indication, incomplete source coverage and missing exposure denominators constrain every comparison. Spontaneous reports cannot measure incidence or prove causality. The demo has no regulatory submission integration. The official PvPI and MedWatch links are separate actions.

## Privacy and access

The report transaction retains approved terms, structured fields, coarse geographic coordinates and a one-way session-token hash. Raw narratives are discarded. Indication, condition and allergy free text is reduced to recognised terms where possible. Local drafts omit raw narrative and free-text health fields. State and city are validated against a fixed directory. Public evidence examples come from simulated reports. Consent is required. Analysts should keep identifiers out of notes and unmapped-formulation submissions. A short-lived signed httpOnly cookie protects analyst routes. Production deployments should set the distributed limiter, keep database roles narrowly scoped and establish a retention and deletion policy before collecting real-world health reports.

## Demo script · three minutes

| Time | Action and narration |
|---|---|
| 0:00–0:25 | Open the home page. Toggle simulated data off and on. Explain where the 9,000 cases came from and why each simulated record is identifiable. |
| 0:25–1:05 | Start Judge mode. Show Dolo 650 resolving to paracetamol, the editable symptom chips and the review screen. Submit with consent. Open the receipt and point to the source-specific findings and official reporting channels. |
| 1:05–1:40 | Open the dashboard. Filter by ingredient, age or state; use the map and timeline to locate a reporting cluster. Show its regional denominator before interpreting the count. |
| 1:40–2:15 | Open an emerging pair. Show the two-by-two table, uncertainty, known-effect coverage and explanation. Ask what additional data an analyst would need before escalating. |
| 2:15–2:40 | In the analyst view, review a signal, add a note and export its dossier. Use recompute to update screening estimates from current reports. |
| 2:40–3:00 | Open Model & Validation. Contrast five recovered plants with one exact stratum in the top five, then show the historical positive controls. Close with the boundary between a lead for review and a clinical conclusion. |

### Six slide-ready points

1. **The reporting gap.** A patient knows a brand and a symptom; surveillance needs ingredients, terms and dates.
2. **The India workflow.** 544 brand formulations and 409 language aliases support combination products and Hinglish input.
3. **Comparable evidence.** Each signal exposes the local counts, FAERS reference, label/SIDER coverage and uncertainty.
4. **Measured recovery.** The detector recovered five of five planted strata in 9,000 simulated reports. Pair precision@5 was 100%, exact-stratum precision@5 was 20%.
5. **External check.** Five prespecified historical drug–reaction associations crossed the ROR confidence-bound threshold. Rankings vary substantially.
6. **Human review.** Signed analyst workflow, auditable notes and downloadable evidence turn a flag into a reviewable case.

## Acceptance checklist

| Required feature | Where to verify |
|---|---|
| Report medicine, dose and symptoms | /report and POST /api/reports |
| Map brand to all generic ingredients | /report; GET /api/drugs/search?q=Combiflam&country=IN |
| Compare reported with known effects | /drugs/metformin and /compare; GET /api/compare?drug=metformin |
| Flag unusual patterns and show evidence | /dashboard and /signals/[id]; GET /api/signals and /api/signals/[id] |
| Trends by drug, age and geography | /dashboard; GET /api/trends and /api/geo/summary |

Additional routes include /api/symptoms/extract, /api/openfda/live, /api/model-metrics, /api/admin/recompute, /api/export/signals.csv, /api/export/signals.json and /api/export/report-summary.pdf?id=SIGNAL_ID. Exports require the analyst cookie. Signals and trends accept simulated=include, exclude or only.

## Verification and further work

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm start & npm run test:smoke
```

The browser test submits a marked demo report. Use a test database for CI. The included workflow runs against a PostgreSQL service. QA.md documents local measurements and checks. A complete download of all 336 acquisition targets still requires verification against the live public sources.

Priorities for a real-world pilot include independent adjudication of patient language, prospective evaluation on consented real reports, reference coverage by Indian product and label date, age-matched external comparators, and multi-user access controls with retention auditing.
