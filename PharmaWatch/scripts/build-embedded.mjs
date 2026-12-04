// Builds the zero-config database snapshot used when no DATABASE_URL is set.
// Runs automatically before `next build` (see package.json "prebuild").
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { migrate, seed, seedDigest } from '../lib/bootstrap.ts';

const outDir = path.join(process.cwd(), 'data', 'embedded');
const snapshot = path.join(outDir, 'pglite.tar.gz');
const manifestPath = path.join(outDir, 'manifest.json');
const started = Date.now();

const pgliteVersion = JSON.parse(
  readFileSync('node_modules/@electric-sql/pglite/package.json', 'utf8'),
).version;
const migrations = createHash('sha256');
for (const name of (await fs.readdir('db'))
  .filter((x) => x.endsWith('.sql'))
  .sort())
  migrations.update(name).update(await fs.readFile(path.join('db', name)));
const wanted = {
  seedDigest: await seedDigest(),
  migrationsDigest: migrations.digest('hex'),
  pgliteVersion,
};

if (
  existsSync(snapshot) &&
  existsSync(manifestPath) &&
  !process.argv.includes('--force')
) {
  const current = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (Object.entries(wanted).every(([k, v]) => current[k] === v)) {
    console.log('Embedded database snapshot is current.');
    process.exit(0);
  }
}

const db = await PGlite.create({ extensions: { pg_trgm } });
const server = new PGLiteSocketServer({
  db,
  host: '127.0.0.1',
  port: 0,
  maxConnections: 4,
});
await server.start();
const [host, port] = server.getServerConn().split(':');
const sql = postgres({
  max: 1,
  prepare: false,
  user: 'postgres',
  database: 'postgres',
  onnotice: () => {},
  socket: () => net.connect(Number(port), host),
});
try {
  await migrate(sql);
  await seed(sql);
  const [{ reports }] = await sql`select count(*)::int as reports from reports`;
  await sql`vacuum analyze`;
  await sql.end();
  await server.stop();
  const blob = await db.dumpDataDir('gzip');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(snapshot, Buffer.from(await blob.arrayBuffer()));
  await fs.writeFile(
    manifestPath,
    JSON.stringify(
      { ...wanted, reports, builtAt: new Date().toISOString() },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `Embedded database snapshot built: ${reports} reports, ` +
      `${(blob.size / 1e6).toFixed(1)} MB, ${Date.now() - started} ms`,
  );
} finally {
  await db.close().catch(() => {});
}
process.exit(0);
