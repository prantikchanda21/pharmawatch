import { seed } from '../lib/bootstrap.ts';
import { sql, dbMode } from '../lib/db.ts';
if (dbMode !== 'postgres')
  throw Error('Set DATABASE_URL in .env (the embedded database seeds itself).');
try {
  await seed(sql, process.argv[2]);
  console.log(
    'Seed ready.',
    ...(await sql`select count(*)::int as reports from reports`),
  );
} finally {
  await sql.end();
}
