import http from 'node:http';
import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createAi } from './ai/index.js';
import { createMetrics } from './metrics.js';
import { createStorage } from './services/storage.js';
import { onJobDead, runJob, type JobCtx } from './jobs.js';
import { claimJob, completeJob, failJob, queuedCount, recoverStuckJobs } from './services/queue.js';
import { NonRetryable } from './errors.js';
import { logger } from './log.js';

// Separate process from the API: it takes jobs off the queue and does the slow work (reading CVs, calling the AI).
// Scale it independently of the API by running more copies.
async function main() {
  const config = loadConfig(process.env);
  const log = logger(config);
  const db = createDb(config.DATABASE_URL, config.DB_POOL_MAX);
  const metrics = createMetrics('worker');
  const ctx: JobCtx = { config, db, ai: createAi(config), metrics, storage: createStorage(config) };

  // Tiny HTTP server so Prometheus can scrape the worker and Kubernetes can probe it.
  const server = http.createServer(async (req, res) => {
    if (req.url === '/health') { res.writeHead(200).end('ok'); return; }
    if (req.url === '/metrics') {
      metrics.jobsQueued.set(await queuedCount(db).catch(() => 0));
      res.writeHead(200, { 'content-type': metrics.registry.contentType }).end(await metrics.registry.metrics());
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(config.WORKER_METRICS_PORT);

  let stopping = false;
  const stop = () => { stopping = true; };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  log.info({ provider: ctx.ai.name }, 'worker started');
  let lastRecover = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastRecover > 60_000) {
        lastRecover = Date.now();
        const n = await recoverStuckJobs(db);
        if (n) log.warn({ n }, 'requeued stuck jobs');
      }
      const job = await claimJob(db);
      if (!job) { await new Promise((r) => setTimeout(r, config.WORKER_POLL_MS)); continue; }
      const started = Date.now();
      try {
        await runJob(ctx, job);
        await completeJob(db, job.id);
        metrics.jobs.inc({ type: job.type, outcome: 'ok' });
        log.info({ jobId: job.id, type: job.type, ms: Date.now() - started }, 'job done');
      } catch (err) {
        const msg = (err as Error).message;
        const dead = await failJob(db, job, msg, !(err instanceof NonRetryable));
        metrics.jobs.inc({ type: job.type, outcome: dead ? 'failed' : 'retry' });
        log.error({ jobId: job.id, type: job.type, attempt: job.attempts, dead, err: msg }, 'job failed');
        if (dead) await onJobDead(ctx, job, msg);
      }
    } catch (err) {
      log.error({ err }, 'worker loop error'); // e.g. database briefly unreachable: wait, then carry on
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  log.info('worker stopping');
  server.close();
  await db.end();
}

main().catch((err) => { console.error(err); process.exit(1); });
