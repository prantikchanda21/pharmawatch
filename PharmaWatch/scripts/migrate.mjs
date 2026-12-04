import { migrate } from '../lib/bootstrap.ts';
import { sql, dbMode } from '../lib/db.ts';
if (dbMode !== 'postgres')
  throw Error(
    'Set DATABASE_URL in .env (the embedded database migrates itself).',
  );
try {
  const applied = await migrate(sql);
  for (const name of applied) console.log('Applied', name);
  if (!applied.length) console.log('Migrations are current.');
} finally {
  await sql.end();
}
