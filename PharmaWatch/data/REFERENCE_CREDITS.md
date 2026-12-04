# Reference asset credits

**Indian brands.** Brand names and formulations are a selected subset of the hand-checked Indian brand compositions from [medicinenutri.com (Satya Babu)](https://medicinenutri.com/data/), November 5, 2026 release, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes include selection of active ingredients and formulations, ingredient spelling normalization, splitting strength fields, and broad therapeutic classes assigned for this demo. In combinations, the strengths follow ingredient order. Manufacturer is the source's maker field, which may identify the marketer. Product packs and local prescribing information take precedence. Strength is descriptive product metadata. Multiple formulations can share a brand stem. Search for the exact formulation, especially when a name has suffixes such as P, T, M, or TZ.

**Geometry.** India administrative boundaries from [GeoDataViewer’s simplified India state boundaries](https://geodataviewer.com/datasets/boundaries/india-states-boundaries/), credited there to DataMeet ([CC BY 2.5 India](https://creativecommons.org/licenses/by/2.5/in/)) and the [geoBoundaries IND ADM1 distribution](https://www.geoboundaries.org/). State names received an additional Latin, accent-folded join key. Geometry depicts the source's boundary conventions. It is for visualization at national scale.

**Locations.** City centres are approximate. Weights are synthetic demo sampling weights adjusted to emphasize populous regions and cities. They are not census or population-at-risk denominators.

**Vocabulary.** Original patient-language aliases in English, Hindi and Romanized Hindi. English targets use reaction terminology seen in public drug safety data. No MedDRA release, hierarchy, code set, or license is included. Context-dependent phrases require reporter confirmation. For example, ghabrahat suggests anxiety, while racing heartbeat suggests palpitations.

**Reporting channels.** India's [Indian Pharmacopoeia Commission](https://ipc.gov.in/PvPI/adr.html) and the [2025 PvPI profile](https://ipc.gov.in/images/PvPI_Profile_-_19.9.2025.pdf) document the helpline and mobile application. The [FDA MedWatch program](https://www.fda.gov/safety/medwatch-fda-safety-information-and-adverse-event-reporting-program) links to its form for patients and health professionals. These channels accept safety reports. Medical emergencies require local emergency services.

**SIDER.** Kuhn M, Letunic I, Jensen LJ, Bork P. *The SIDER database of drugs and side effects*. Nucleic Acids Research 44(D1), D1075–D1079 (2016). SIDER 4.1 was released in 2015. Its data and adapted SIDER records carry CC BY-NC-SA 4.0 terms. Derived records are attributed individually in the reference snapshot. [SIDER downloads](https://sideeffects.embl.de/download/) · [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)

## v1.1 additions

- **PGlite** (ElectricSQL) — PostgreSQL compiled to WebAssembly, used as the zero-configuration embedded database. Apache License 2.0 / PostgreSQL License. https://github.com/electric-sql/pglite
- **Patient-language lexicon additions** (`data/symptom_lexicon_extra.json`) — editorial English, Hinglish and Devanagari aliases written for this release. Not derived from MedDRA or any licensed terminology.
- **Patient-phrase benchmark** (`data/eval/patient_phrases.json`) — written for this release as a development benchmark.
