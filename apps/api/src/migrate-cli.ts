import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { migrate } from './migrate.js';

// Run on its own: `npm run migrate`. In Kubernetes this becomes a one-off Job before each deploy.
const config = loadConfig();
const db = createDb(config.DATABASE_URL, 2);
try {
  const applied = await migrate(db, (m) => console.log(m));
  console.log(applied.length ? `Done. ${applied.length} migration(s) applied.` : 'Database is up to date.');
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await db.end();
}
