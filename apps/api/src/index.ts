import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createAi } from './ai/index.js';
import { createMetrics } from './metrics.js';
import { createStorage } from './services/storage.js';
import { createMailer } from './services/mail.js';

// The API process. Configuration comes only from environment variables.
async function main() {
  const config = loadConfig(process.env);
  const db = createDb(config.DATABASE_URL, config.DB_POOL_MAX);
  const app = await buildApp({ config, db, ai: createAi(config), storage: createStorage(config), metrics: createMetrics('api'), mailer: createMailer(config) });

  // Kubernetes stops a pod with SIGTERM. Finish in-flight requests, then close the database pool.
  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await db.end();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
}

main().catch((err) => { console.error(err); process.exit(1); });
