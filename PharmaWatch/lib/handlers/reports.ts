import { randomUUID } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { reportSchema } from '@/lib/validation';
import {
  hash,
  apiError,
  guardWrite,
  HttpError,
  jsonBody,
} from '@/lib/security';
import { sql } from '@/lib/db';
import { hybridExtract } from '@/lib/extraction';
import { extract } from '@/lib/normalize';
import { recomputeAffected } from '@/lib/recompute';
import { seriousness } from '@/lib/severity';
import { ensureLabels } from '@/lib/labels';
import locations from '@/data/locations.json';
function controlled(input: string | undefined, choices: string[]) {
  const v = input?.trim().toLowerCase();
  if (!v) return null;
  if (!choices.includes(v))
    throw new HttpError(
      422,
      'Select a listed value for the structured fields.',
    );
  return v;
}
export async function reportPOST(req: Request) {
  try {
    await guardWrite(req);
    const data = reportSchema.parse(await jsonBody(req));
    const matches = data.symptoms.length
      ? []
      : await hybridExtract(data.free_text || '');
    const pts = [
      ...new Set(
        (data.symptoms.length ? data.symptoms : matches.map((x) => x.pt)).map(
          (x) => x.trim().toLowerCase(),
        ),
      ),
    ].sort();
    if (!pts.length)
      throw new HttpError(422, 'Choose at least one recognised symptom.');
    const drugs = [
      ...new Set(data.medicines.flatMap((m) => m.drug_ids)),
    ].sort();
    const others = [...new Set(data.concomitant_drug_ids || [])].filter(
      (x) => !drugs.includes(x),
    );
    const location = locations.find(
      (l) => l.state === data.state && l.city === data.city,
    );
    if (
      (data.state && !locations.some((l) => l.state === data.state)) ||
      (data.city && !location)
    )
      throw new HttpError(422, 'Select a state and city from the directory.');
    const sex = controlled(data.sex, [
      'male',
      'female',
      'other',
      'unknown',
      'prefer not to say',
    ]);
    const bands = ['0-17', '18-39', '40-59', '60+', 'unknown'];
    const age = data.age ?? null;
    const band =
      age === null
        ? controlled(data.age_group, bands)
        : age < 18
          ? bands[0]
          : age < 40
            ? bands[1]
            : age < 60
              ? bands[2]
              : bands[3];
    const cleaned = data.medicines.map((m) => ({
      ...m,
      route: controlled(m.route, [
        'oral',
        'topical',
        'inhaled',
        'injection',
        'eye',
        'ear',
        'other',
      ]),
      frequency: controlled(m.frequency, [
        'once',
        'once daily',
        'twice daily',
        'three times daily',
        'as needed',
        'weekly',
        'other',
      ]),
      indication: m.indication
        ? extract(m.indication)
            .map((x) => x.pt)
            .join(', ') || null
        : null,
    }));
    const outcome = controlled(data.outcome, [
      'ongoing',
      'recovered',
      'recovering',
      'unknown',
      'hospitalised',
      'hospitalized',
    ]);
    const challenge = (v?: string) => controlled(v, ['yes', 'no', 'unknown']);
    const session = hash(data.session_token),
      simulated = data.is_simulated === true;
    const decision = seriousness({
      age,
      severity: data.severity,
      concomitantCount: others.length,
    });
    const prediction = {
      ...decision,
      contributions: decision.contributions.map((x) => ({
        feature: x.feature,
        value: x.contribution,
      })),
    };
    // Check current FDA labels for these ingredients (bounded; soft-fails).
    await ensureLabels(drugs);
    const result = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('pw:session'),hashtext(${session}))`;
      const approved =
        await tx`select id from drugs where id in ${tx([...drugs, ...others])}`;
      if (approved.length !== drugs.length + others.length)
        throw new HttpError(422, 'Select a medicine from search results.');
      const recognized =
        await tx`select id from symptoms where id in ${tx(pts)}`;
      if (recognized.length !== pts.length)
        throw new HttpError(422, 'Choose symptom terms from the vocabulary.');
      for (const m of cleaned) {
        if (m.brand_id) {
          const [b] =
            await tx`select drug_ids from brands where id=${m.brand_id}`;
          if (
            !b ||
            [...b.drug_ids].sort().join('|') !==
              [...new Set(m.drug_ids)].sort().join('|')
          )
            throw new HttpError(
              422,
              'The selected formulation has different ingredients.',
            );
        }
      }
      const feedback =
        await tx`select d.id drug_id,d.generic_name drug,p.id pt,count(k.source)>0 known,coalesce(array_agg(k.source order by k.source) filter(where k.source is not null),'{}') sources,exists(select 1 from known_effects c where c.drug_id=d.id) covered from drugs d cross join symptoms p left join known_effects k on k.drug_id=d.id and k.symptom_id=p.id where d.id in ${tx(drugs)} and p.id in ${tx(pts)} group by d.id,p.id order by d.id,p.id`;
      const previous = await tx`select r.id,r.fingerprint,r.details,
    array(select symptom_id from report_symptoms where report_id=r.id order by symptom_id) symptoms
    from reports r where r.session_token=${session} and r.onset_date=${data.onset_date} and r.is_simulated=${simulated} and r.created_at>now()-interval '24 hours' and array(select drug_id from report_drugs where report_id=r.id order by drug_id)=${tx.array(drugs)}::text[]`;
      const duplicate = previous.find((r) => {
        const overlap = pts.filter((s) => r.symptoms.includes(s)).length;
        return overlap / new Set([...pts, ...r.symptoms]).size >= 0.85;
      });
      if (duplicate)
        return {
          id: duplicate.id,
          duplicate: true,
          feedback,
          seriousness: duplicate.details?.seriousness || prediction,
        };
      const id = randomUUID(),
        first = cleaned[0];
      const validTags = (input: string[] | undefined) => [
        ...new Set((input || []).flatMap((s) => extract(s).map((x) => x.pt))),
      ];
      // Only retain confirmed vocabulary terms. Raw narrative and arbitrary identifying strings never enter Postgres.
      await tx`insert into reports(id,session_token,onset_date,drug_id,brand_id,dose_value,dose_unit,route,frequency,indication,age,age_group,sex,state,city,lat,lng,severity,outcome,dechallenge,rechallenge,concomitant_drug_ids,free_text,is_simulated,fingerprint,low_confidence,conditions,allergies,details)
    values(${id},${session},${data.onset_date},${first.drug_ids[0]},${first.brand_id || null},${first.dose_value},${first.dose_unit},${first.route},${first.frequency},${first.indication},${age},${band},${sex},${data.state || null},${location?.city || null},${location?.lat ?? null},${location?.lng ?? null},${data.severity},${outcome},${challenge(data.dechallenge)},${challenge(data.rechallenge)},${tx.array(others)},${pts.join('; ')},${simulated},${hash(drugs.join('|') + pts.join('|'))},${[...matches, ...(data.symptom_matches || [])].some((x) => x.confidence < 0.75)},${tx.array(validTags(data.conditions))},${tx.array(validTags(data.allergies))},${JSON.stringify({ medicines: cleaned, seriousness: prediction })}::jsonb)`;
      await tx`insert into report_drugs ${tx(drugs.map((drug_id) => ({ report_id: id, drug_id })))}`;
      const symptomLinks = pts.map((symptom_id) => ({
        report_id: id,
        symptom_id,
        is_known_for_drug: feedback.some(
          (x) =>
            x.pt === symptom_id && x.known && x.drug_id === first.drug_ids[0],
        ),
      }));
      await tx`insert into report_symptoms ${tx(symptomLinks)}`;
      await recomputeAffected(tx, drugs, pts);
      return { id, duplicate: false, feedback, seriousness: prediction };
    });
    if (!result.duplicate) revalidateTag('pharma-analytics');
    return Response.json(result, {
      status: result.duplicate ? 200 : 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return apiError(err);
  }
}
