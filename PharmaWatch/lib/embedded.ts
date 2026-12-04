import fs from 'node:fs';
import path from 'node:path';

/**
 * Zero-configuration database. When no Postgres URL is configured, PharmaWatch
 * starts PostgreSQL 17 compiled to WebAssembly (PGlite, with pg_trgm) inside the
 * server process and exposes it on a loopback socket so the normal postgres.js
 * client, Drizzle, transactions and SQL migrations all work unchanged.
 *
 * The bundled snapshot (data/embedded/pglite.tar.gz) is produced at build time
 * by scripts/build-embedded.mjs, already migrated and seeded, so a cold start
 * only has to unpack it. Data written in this mode lives for the lifetime of a
 * warm server instance. Set DATABASE_URL (Neon, Vercel Postgres, Supabase…) for
 * durable storage.
 */
type Endpoint = { host: string; port: number };
type EmbeddedState = { endpoint?: Promise<Endpoint> };
const g = globalThis as typeof globalThis & {
  __pharmaEmbedded?: EmbeddedState;
};
const state: EmbeddedState = (g.__pharmaEmbedded ??= {});

export const SNAPSHOT_PATH = path.join(
  process.cwd(),
  'data',
  'embedded',
  'pglite.tar.gz',
);

export function hasSnapshot() {
  return fs.existsSync(SNAPSHOT_PATH);
}

async function boot(): Promise<Endpoint> {
  const [{ PGlite }, { pg_trgm }, { PGLiteSocketServer }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('@electric-sql/pglite/contrib/pg_trgm'),
    import('@electric-sql/pglite-socket'),
  ]);
  const useSnapshot = hasSnapshot() && process.env.PW_EMBEDDED_FRESH !== '1';
  const db = await PGlite.create({
    extensions: { pg_trgm },
    ...(useSnapshot
      ? { loadDataDir: new Blob([fs.readFileSync(SNAPSHOT_PATH)]) }
      : {}),
  });
  if (useSnapshot)
    // Every instance restored from the same snapshot needs its own cache identity.
    await db.exec(
      `UPDATE dashboard_revision SET database_id=gen_random_uuid() WHERE id=1`,
    );
  const server = new PGLiteSocketServer({
    db,
    host: '127.0.0.1',
    port: 0,
    maxConnections: 16,
  });
  await server.start();
  const [host, port] = server.getServerConn().split(':');
  return { host, port: Number(port) };
}

export function embeddedEndpoint(): Promise<Endpoint> {
  if (!state.endpoint)
    state.endpoint = boot().catch((error) => {
      state.endpoint = undefined;
      throw error;
    });
  return state.endpoint;
}
