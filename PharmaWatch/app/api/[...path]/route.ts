import { randomUUID } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { z } from 'zod';
import {
  cohortSchema,
  comparison,
  filtersSchema,
  geo,
  searchDrugs,
  trends,
} from '@/lib/analytics';
import {
  drugProfile,
  signalDetail,
  signalList,
  signalQuery,
  statusSchema,
} from '@/lib/signal-data';
import {
  requireAdmin,
  guardWrite,
  apiError,
  HttpError,
  jsonBody,
} from '@/lib/security';
import { db, sql } from '@/lib/db';
import { reports } from '@/db/schema';
import { recomputeAll } from '@/lib/recompute';
import { dossier } from '@/lib/dossier';
import { explainSignal } from '@/lib/explain';
import { liveFDA } from '@/lib/live';
import { ready } from '@/lib/bootstrap';
import { llmModel, llmProvider } from '@/lib/llm';
import { dbMode } from '@/lib/db';
import { ensureLabel, ensureLabels } from '@/lib/labels';
import { reportPOST } from '@/lib/handlers/reports';
import { loginPOST } from '@/lib/handlers/login';
import { logoutPOST } from '@/lib/handlers/logout';
import { extractPOST } from '@/lib/handlers/extract';
import { demoAdminPassword } from '@/lib/security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
type Context = { params: Promise<{ path: string[] }> };
const idSchema = z.string().min(1).max(160);
const notFound = () => new HttpError(404, 'Record or endpoint not found.');
const json = (value: unknown) =>
  Response.json(value, { headers: { 'Cache-Control': 'private, no-store' } });
function inputs(req: Request) {
  if (req.url.length > 4096) throw new HttpError(414, 'Query is too long.');
  return Object.fromEntries(new URL(req.url).searchParams);
}
const reviewSchema = z
  .object({
    status: statusSchema,
    analyst_note: z.string().trim().min(1).max(800),
    assignee: z.string().trim().max(50).optional(),
  })
  .strict();
async function review(ids: string[], body: z.infer<typeof reviewSchema>) {
  await sql.begin(async (tx) => {
    const rows =
      await tx`update signals set status=${body.status},assignee=coalesce(${body.assignee ?? null},assignee),last_updated=now() where id in ${tx(ids)} returning id`;
    if (rows.length !== new Set(ids).size) throw notFound();
    await tx`insert into signal_reviews(signal_id,analyst_note,status,assignee)
      select id,${body.analyst_note},${body.status},assignee from signals where id in ${tx(ids)}`;
  });
  revalidateTag('pharma-analytics');
  return json({ updated: new Set(ids).size, status: body.status });
}
const exportKeys = [
  'id',
  'generic_name',
  'meddra_pt',
  'scope_type',
  'scope_value',
  'cohort',
  'novelty',
  'n_reports',
  'prr',
  'prr_lower',
  'prr_chi2',
  'ror',
  'ror_ci_low',
  'ror_ci_high',
  'ic',
  'ic025',
  'ebgm',
  'eb05',
  'status',
  'first_seen',
  'last_updated',
];
function csvField(value: unknown) {
  const str = String(value ?? '');
  const safe =
    typeof value === 'string' && /^[\s]*[=+@-]/.test(str) ? "'" + str : str;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export async function GET(req: Request, context: Context) {
  try {
    const { path } = await context.params;
    const key = path.join('/'),
      f = inputs(req);
    await ready();
    if (key === 'health') {
      await db.select({ id: reports.id }).from(reports).limit(1);
      const [counts] =
        await sql`select (select count(*)::int from reports) as reports,(select count(*)::int from signals) as signals`;
      return json({
        status: 'ok',
        database: 'reachable',
        mode: dbMode,
        durable: dbMode === 'postgres',
        demo_admin: demoAdminPassword(),
        ai_provider: llmProvider(),
        ai_model: llmModel(),
        ...counts,
      });
    }
    if (key === 'live') {
      // Cheap change feed for real-time screens: revision + newest reports.
      const [[rev], latest, [counts]] = await Promise.all([
        sql`select database_id::text||'/'||revision::text as revision from dashboard_revision where id=1`,
        sql`select r.id,r.created_at,r.state,r.severity,r.is_simulated simulated,
            (select array_agg(d.generic_name order by d.generic_name) from report_drugs x join drugs d on d.id=x.drug_id where x.report_id=r.id) drugs,
            (select array_agg(y.meddra_pt order by y.meddra_pt) from report_symptoms rs join symptoms y on y.id=rs.symptom_id where rs.report_id=r.id) symptoms
          from reports r where not exists(select 1 from seed_report_ids i where i.id=r.id)
          ${f.simulated === 'exclude' ? sql`and not r.is_simulated` : sql``}
          order by r.created_at desc,r.id limit 8`,
        sql`select (select count(*)::int from reports ${f.simulated === 'exclude' ? sql`where not is_simulated` : sql``}) reports,
            (select count(*)::int from reports r where not exists(select 1 from seed_report_ids i where i.id=r.id)) submitted,
            (select count(*)::int from reports r where r.created_at > now() - interval '24 hours'
              and not exists(select 1 from seed_report_ids i where i.id=r.id)) last_24h,
            (select count(*)::int from label_cache where status='found') labels`,
      ]);
      return json({
        ...rev,
        ...counts,
        latest,
        server_time: new Date().toISOString(),
      });
    }
    if (key === 'drugs/search') {
      const { q, country } = z
        .object({
          q: z.string().trim().max(120).default(''),
          country: z
            .string()
            .length(2)
            .transform((x) => x.toUpperCase())
            .default('IN'),
        })
        .parse(f);
      return json({ items: q ? await searchDrugs(q, country) : [] });
    }
    if (path[0] === 'drugs' && path.length === 2) {
      const [match] =
        await sql`select id from drugs where id=${idSchema.parse(path[1])} or lower(generic_name)=lower(${path[1]}) limit 1`;
      if (match) await ensureLabels([match.id]);
      const item = await drugProfile(
        idSchema.parse(path[1]),
        cohortSchema.parse(f.simulated),
      );
      if (!item) throw notFound();
      return json(item);
    }
    if (key === 'trends') return json(await trends(filtersSchema.parse(f)));
    if (key === 'geo/summary') return json(await geo(filtersSchema.parse(f)));
    if (key === 'compare') {
      const id = idSchema.parse(f.drug);
      const [drug] =
        await sql`select id from drugs where id=${id} or lower(generic_name)=lower(${id}) limit 1`;
      if (!drug) throw notFound();
      await ensureLabels([drug.id]);
      return json(await comparison(drug.id, cohortSchema.parse(f.simulated)));
    }
    if (key === 'signals') return json(await signalList(signalQuery.parse(f)));
    if (path[0] === 'signals' && path.length === 2) {
      const admin = await requireAdmin(req).then(
        () => true,
        () => false,
      );
      const detail = await signalDetail(
        idSchema.parse(path[1]),
        admin,
        f.simulated === undefined ? undefined : cohortSchema.parse(f.simulated),
      );
      if (!detail) throw notFound();
      const s = detail.signal;
      if (llmProvider())
        s.explanation = await explainSignal(
          {
            ...detail.table,
            name: s.generic_name,
            pt: s.meddra_pt,
            prr: s.prr,
            novelty: s.novelty,
          },
          s.explanation,
        );
      return json(detail);
    }
    if (key === 'openfda/live')
      return json(await liveFDA(idSchema.parse(f.drug)));
    if (key === 'model-metrics') {
      const [items, lineage] = await Promise.all([
        sql`select * from ml_model_registry order by trained_at desc,name`,
        sql`select detail from source_lineage order by id`,
      ]);
      return json({ items, lineage: lineage.map((x) => x.detail) });
    }
    if (key === 'admin/session') {
      await requireAdmin(req);
      return json({ authenticated: true });
    }
    if (key === 'admin/quality') {
      await requireAdmin(req);
      const [result, items] = await Promise.all([
        trends(filtersSchema.parse(f)),
        sql`select id,brand_name,country,created_at from unmapped_brands where resolved_brand_id is null order by created_at desc limit 100`,
      ]);
      return json({ quality: result.quality, items });
    }
    if (path[0] === 'export') {
      await requireAdmin(req);
      if (key === 'export/report-summary.pdf' || key === 'export/signal.pdf') {
        const detail = await signalDetail(idSchema.parse(f.id), true);
        if (!detail) throw notFound();
        const file = await dossier(detail);
        return new Response(file.buffer as ArrayBuffer, {
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition':
              'attachment; filename="pharmawatch-signal-dossier.pdf"',
            'Cache-Control': 'private, no-store',
          },
        });
      }
      if (key === 'export/signals.csv' || key === 'export/signals.json') {
        const data = await signalList(signalQuery.parse(f), true),
          isCSV = key.endsWith('.csv');
        const content = isCSV
          ? [
              exportKeys.join(','),
              ...data.items.map((row) =>
                exportKeys.map((k) => csvField(row[k])).join(','),
              ),
            ].join('\r\n')
          : JSON.stringify(data);
        return new Response(content, {
          headers: {
            'Content-Type': isCSV
              ? 'text/csv; charset=utf-8'
              : 'application/json',
            'Content-Disposition':
              'attachment; filename="pharmawatch-signals.' +
              (isCSV ? 'csv' : 'json') +
              '"',
            'X-Total-Count': String(data.total),
            'Cache-Control': 'private, no-store',
          },
        });
      }
    }
    throw notFound();
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(req: Request, context: Context) {
  try {
    const { path } = await context.params;
    if (path[0] !== 'signals' || path.length !== 2) throw notFound();
    await ready();
    await requireAdmin(req);
    await guardWrite(req);
    return await review(
      [idSchema.parse(path[1])],
      reviewSchema.parse(await jsonBody(req)),
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(req: Request, context: Context) {
  try {
    const { path } = await context.params,
      key = path.join('/');
    if (key === 'admin/logout') return await logoutPOST(req);
    if (key === 'admin/login') return await loginPOST(req);
    if (key === 'symptoms/extract') return await extractPOST(req);
    await ready();
    if (key === 'reports') return await reportPOST(req);
    if (key === 'unmapped-brands') {
      await guardWrite(req);
      const b = z
        .object({
          brand_name: z
            .string()
            .trim()
            .min(2)
            .max(90)
            .regex(/^[\p{L}\p{M}\d .+-]+$/u)
            .refine((x) => !/\d{7}/.test(x)),
          country: z.string().regex(/^[A-Z]{2}$/),
        })
        .strict()
        .parse(await jsonBody(req));
      const id = 'queue:' + b.country + ':' + b.brand_name.toLowerCase();
      await sql`insert into unmapped_brands(id,brand_name,country) values (${id},${b.brand_name},${b.country}) on conflict (id) do nothing`;
      revalidateTag('pharma-analytics');
      return json({ queued: true });
    }
    if (
      ![
        'admin/recompute',
        'admin/reviews',
        'admin/brands',
        'admin/labels',
      ].includes(key)
    )
      throw notFound();
    await requireAdmin(req);
    await guardWrite(req);
    if (key === 'admin/labels') {
      // Refresh FDA label coverage for every ingredient (4 at a time).
      const ids = (await sql`select id from drugs order by id`).map(
        (x) => x.id as string,
      );
      const results: Awaited<ReturnType<typeof ensureLabel>>[] = [];
      for (let i = 0; i < ids.length; i += 4)
        results.push(
          ...(await Promise.all(
            ids.slice(i, i + 4).map((id) => ensureLabel(id, { force: true })),
          )),
        );
      revalidateTag('pharma-analytics');
      return json({
        checked: results.length,
        found: results.filter((r) => r.status === 'found').length,
        not_found: results.filter((r) => r.status === 'not_found').length,
        errors: results.filter((r) => r.status === 'error').length,
        terms: results.reduce((n, r) => n + r.matched, 0),
      });
    }
    if (key === 'admin/recompute') {
      const result = await recomputeAll();
      revalidateTag('pharma-analytics');
      return json(result);
    }
    if (key === 'admin/reviews') {
      const { ids, ...change } = reviewSchema
        .extend({ ids: z.array(idSchema).min(1).max(100) })
        .parse(await jsonBody(req));
      return await review(ids, change);
    }
    const body = z
      .object({
        id: idSchema,
        drug_ids: z.array(idSchema).min(1).max(8),
        strength: z.string().max(100).optional(),
        manufacturer: z.string().max(100).optional(),
      })
      .strict()
      .parse(await jsonBody(req));
    const brandId = await sql.begin(async (tx) => {
      const [entry] =
        await tx`select * from unmapped_brands where id=${body.id} for update`;
      if (!entry) throw notFound();
      if (entry.resolved_brand_id) return entry.resolved_brand_id;
      const ingredients = [...new Set(body.drug_ids)];
      const found =
        await tx`select id from drugs where id in ${tx(ingredients)}`;
      if (found.length !== ingredients.length)
        throw new HttpError(422, 'Unknown generic ingredient.');
      const id = randomUUID();
      await tx`insert into brands(id,brand_name,drug_ids,country,strength,manufacturer,source) values
      (${id},${entry.brand_name},${tx.array(ingredients)}::text[],${entry.country},${body.strength ?? null},${body.manufacturer ?? null},'analyst')`;
      await tx`update unmapped_brands set resolved_brand_id=${id} where id=${body.id}`;
      return id;
    });
    revalidateTag('pharma-analytics');
    return json({ brand_id: brandId });
  } catch (error) {
    return apiError(error);
  }
}
