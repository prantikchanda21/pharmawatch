import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import type { Sql } from 'postgres';
import { sql as defaultSql, dbMode } from './db';
import { recomputeAffected } from './recompute';

const LOCK = 41416021;
const root = () => process.cwd();

async function migrationFiles() {
  const dir = path.join(root(), 'db');
  return (await fs.readdir(dir)).filter((x) => /^\d+.*\.sql$/.test(x)).sort();
}

/** Apply ordered SQL migrations once; refuses silently-edited migrations. */
export async function migrate(sql: Sql = defaultSql) {
  const applied: string[] = [];
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${LOCK})`;
    await tx`create table if not exists pharma_migrations(name text primary key,digest text not null,applied_at timestamptz default now())`;
    for (const name of await migrationFiles()) {
      const body = await fs.readFile(path.join(root(), 'db', name), 'utf8');
      const digest = createHash('sha256').update(body).digest('hex');
      const [previous] =
        await tx`select digest from pharma_migrations where name=${name}`;
      if (previous) {
        if (previous.digest !== digest)
          throw Error('Applied migration changed: ' + name);
        continue;
      }
      await tx.unsafe(body);
      await tx`insert into pharma_migrations(name,digest) values(${name},${digest})`;
      applied.push(name);
    }
  });
  return applied;
}

/**
 * Load the bundled sample release in one transaction. Idempotent: a repeat with
 * the same content digest is a no-op, and live (non-seed) reports and analyst
 * reviews survive a seed upgrade.
 */
export async function seed(
  sql: Sql = defaultSql,
  file = path.join(root(), 'data', 'sample', 'seed.sql.gz'),
) {
  const text = gunzipSync(await fs.readFile(file)).toString();
  const digest = createHash('sha256').update(text).digest('hex');
  let loaded = false;
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${LOCK})`;
    const [prior] = await tx`select digest from seed_state where id=1`;
    if (prior?.digest === digest) return;
    await tx`lock table reports in share row exclusive mode`;
    if (prior) {
      await tx`delete from reports using seed_report_ids where reports.id=seed_report_ids.id and reports.is_simulated`;
      await tx`delete from interaction_snapshot`;
      await tx`delete from known_effects`;
      await tx`delete from faers_background`;
      // Retain review history and stable URLs for retired cells, suppress them in screening.
      await tx`update signals set evidence_json=evidence_json||'{"archived":true}'::jsonb`;
    }
    for (const q of text.split('\n')) if (q.trim()) await tx.unsafe(q);
    const live =
      await tx`select distinct d.drug_id from report_drugs d where not exists(select 1 from seed_report_ids i where i.id=d.report_id) order by d.drug_id`;
    for (const { drug_id } of live)
      await recomputeAffected(tx as never, [drug_id], []);
    await tx`insert into seed_state values(1,${digest}) on conflict(id) do update set digest=excluded.digest`;
    loaded = true;
  });
  return loaded;
}

/** Seed digest recorded at build time, so warm checks avoid unpacking 24 MB. */
async function expectedSeedDigest(): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(
      await fs.readFile(
        path.join(root(), 'data', 'embedded', 'manifest.json'),
        'utf8',
      ),
    );
    return typeof manifest.seedDigest === 'string'
      ? manifest.seedDigest
      : undefined;
  } catch {
    return undefined;
  }
}

async function isCurrent(sql: Sql) {
  // Fast path for warm databases: every migration recorded and the current sample loaded.
  try {
    const [files, expected] = await Promise.all([
      migrationFiles(),
      expectedSeedDigest(),
    ]);
    const [row] = await sql`select
      (select count(*)::int from pharma_migrations) as migrations,
      (select digest from seed_state where id=1) as digest`;
    return (
      row.migrations >= files.length &&
      !!row.digest &&
      (!expected || row.digest === expected)
    );
  } catch {
    return false;
  }
}

export async function seedDigest(
  file = path.join(root(), 'data', 'sample', 'seed.sql.gz'),
) {
  const text = gunzipSync(await fs.readFile(file)).toString();
  return createHash('sha256').update(text).digest('hex');
}

type ReadyState = { promise?: Promise<void> };
const g = globalThis as typeof globalThis & { __pharmaReady?: ReadyState };
const state: ReadyState = (g.__pharmaReady ??= {});

/**
 * Make sure the database is migrated and the sample release is loaded. Runs at
 * most once per server instance; concurrent instances serialise on an advisory
 * lock. Set PW_AUTO_SETUP=0 to manage migrations yourself.
 */
export function ready(): Promise<void> {
  if (process.env.PW_AUTO_SETUP === '0') return Promise.resolve();
  if (!state.promise)
    state.promise = (async () => {
      const started = Date.now();
      if (await isCurrent(defaultSql)) return;
      const applied = await migrate(defaultSql);
      const loaded = await seed(defaultSql);
      console.log(
        `PharmaWatch database ready (${dbMode}): ${applied.length} migration(s), ` +
          `${loaded ? 'sample loaded' : 'sample current'}, ${Date.now() - started} ms`,
      );
    })().catch((error) => {
      state.promise = undefined;
      throw error;
    });
  return state.promise;
}
