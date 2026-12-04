import net from 'node:net';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema';
import { embeddedEndpoint } from './embedded';

/** Accept the variable names used by Neon, Vercel Postgres and Supabase integrations. */
export function databaseUrl(): string | undefined {
  for (const key of [
    'DATABASE_URL',
    'POSTGRES_URL',
    'POSTGRES_PRISMA_URL',
    'NEON_DATABASE_URL',
    'SUPABASE_DB_URL',
  ]) {
    const value = process.env[key]?.trim();
    if (value && /^postgres(ql)?:\/\//.test(value)) return value;
  }
  return undefined;
}

export type DbMode = 'postgres' | 'embedded';
export const dbMode: DbMode = databaseUrl() ? 'postgres' : 'embedded';

function createClient() {
  const url = databaseUrl();
  if (url)
    // A small pool per warm function. Transaction poolers require unprepared queries.
    return postgres(url, {
      max: 2,
      prepare: false,
      idle_timeout: 15,
      connect_timeout: 10,
      onnotice: () => {},
    });
  // `socket` is a supported postgres.js option that is missing from its typings.
  // PGlite is single-session: one pipelined connection keeps protocol messages
  // from different queries from interleaving.
  const embedded = {
    max: 1,
    prepare: false,
    user: 'postgres',
    database: 'postgres',
    connect_timeout: 30,
    onnotice: () => {},
    socket: async () => {
      const { host, port } = await embeddedEndpoint();
      return net.connect(port, host);
    },
  };
  return postgres(
    embedded as unknown as postgres.Options<Record<string, never>>,
  );
}

// One client per process, even when several route bundles import this module.
const g = globalThis as typeof globalThis & {
  __pharmaSql?: ReturnType<typeof createClient>;
};
export const sql = (g.__pharmaSql ??= createClient());
export const db = drizzle(sql, { schema });
