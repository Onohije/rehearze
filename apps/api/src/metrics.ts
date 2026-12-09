import client from 'prom-client';

// Prometheus metrics. Prometheus will scrape /metrics on the API and on the worker,
// and Grafana will draw dashboards and alerts from them (roadmap step 7).
export function createMetrics(app: string) {
  const registry = new client.Registry();
  registry.setDefaultLabels({ app });
  client.collectDefaultMetrics({ register: registry });

  return {
    registry,
    httpDuration: new client.Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration in seconds',
      labelNames: ['method', 'route', 'status'] as const,
      buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
      registers: [registry],
    }),
    jobs: new client.Counter({
      name: 'jobs_processed_total',
      help: 'Background jobs processed',
      labelNames: ['type', 'outcome'] as const,
      registers: [registry],
    }),
    jobsQueued: new client.Gauge({
      name: 'jobs_queued',
      help: 'Jobs waiting to run',
      registers: [registry],
    }),
    aiRequests: new client.Counter({
      name: 'ai_requests_total',
      help: 'AI provider calls',
      labelNames: ['provider', 'kind', 'outcome'] as const,
      registers: [registry],
    }),
    aiTokens: new client.Counter({
      name: 'ai_tokens_total',
      help: 'AI tokens used',
      labelNames: ['provider', 'direction'] as const,
      registers: [registry],
    }),
    interviews: new client.Counter({
      name: 'interviews_started_total',
      help: 'Interviews started',
      registers: [registry],
    }),
    signups: new client.Counter({
      name: 'signups_total',
      help: 'Accounts created',
      registers: [registry],
    }),
  };
}

export type Metrics = ReturnType<typeof createMetrics>;
