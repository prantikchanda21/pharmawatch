import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { signalDetail } from './signal-data';

type Detail = NonNullable<Awaited<ReturnType<typeof signalDetail>>>;
function printable(value: unknown) {
  return String(value ?? 'unavailable')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, ' ');
}
function numeric(value: unknown) {
  return value == null ? 'unavailable' : Number(value).toFixed(2);
}
export async function dossier(detail: Detail) {
  const doc = await PDFDocument.create(),
    regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle('PharmaWatch signal dossier');
  doc.setCreator('PharmaWatch');
  let page = doc.addPage([595, 842]),
    y = 786;
  function line(text: string, size = 11, strong = false) {
    if (y < 60) {
      page = doc.addPage([595, 842]);
      y = 786;
    }
    page.drawText(printable(text), {
      x: 44,
      y,
      size,
      font: strong ? bold : regular,
      color: rgb(0.08, 0.18, 0.24),
    });
    y -= size * 1.5;
  }
  function paragraph(value: unknown, size = 11) {
    let current = '';
    for (const word of printable(value).split(/\s+/)) {
      const next = (current + ' ' + word).trim();
      if (regular.widthOfTextAtSize(next, size) > 495 && current) {
        line(current, size);
        current = word;
      } else current = next;
    }
    if (current) line(current, size);
    y -= 8;
  }
  const s = detail.signal,
    t = detail.table;
  line('PharmaWatch', 26, true);
  line('Signal assessment dossier', 18, true);
  line(new Date().toISOString(), 9);
  paragraph(`${s.generic_name} / ${s.meddra_pt}`, 16);
  paragraph(
    `Scope: ${s.scope_type} (${s.scope_value}) | Review: ${s.status} | Novelty: ${s.novelty}`,
  );
  paragraph(
    s.cohort === 'exclude'
      ? 'Community-submitted reports only.'
      : s.cohort === 'only'
        ? 'SIMULATED DEMO DATA ONLY.'
        : 'Includes SIMULATED DEMO DATA.',
  );
  line('Evidence and uncertainty', 14, true);
  paragraph(
    `2 x 2 counts: local with symptom ${t.a}, local without ${t.b}, same-drug FAERS with ${t.c}, FAERS without ${t.d}.`,
  );
  paragraph(
    `PRR ${numeric(s.prr)} (lower 95% ${numeric(s.prr_lower)}); Pearson chi-squared ${numeric(s.prr_chi2)}. ROR ${numeric(s.ror)} (95% CI ${numeric(s.ror_ci_low)} to ${numeric(s.ror_ci_high)}).`,
  );
  paragraph(
    `Information component ${numeric(s.ic)} (IC025 ${numeric(s.ic025)}); EBGM ${numeric(s.ebgm)} (EB05 ${numeric(s.eb05)}).`,
  );
  paragraph(s.explanation);
  line('Known effects and source coverage', 14, true);
  if (!detail.known_effects.length)
    paragraph(
      'No matching term in the loaded label or SIDER records. Source coverage is incomplete.',
    );
  for (const row of detail.known_effects)
    paragraph(
      `${row.source}: ${row.frequency_text || 'frequency unavailable'}`,
    );
  for (const source of detail.sources)
    paragraph(`${source.name} - ${source.url}`, 9);
  line('Assessment history', 14, true);
  for (const row of detail.reviews.slice(0, 10))
    paragraph(`${row.status} / ${row.reviewed_at}: ${row.analyst_note}`);
  paragraph(
    'Spontaneous reports cannot measure incidence or establish causation. Clinical review is required. This dossier is not a regulatory filing or medical advice.',
  );
  return new Uint8Array(await doc.save());
}
