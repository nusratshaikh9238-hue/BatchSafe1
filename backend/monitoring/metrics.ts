import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

interface HttpMetric { count: number; durationSeconds: number }

function label(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

export function isMetricsAuthorized(req: Request, expectedToken: string): boolean {
  const authorization = req.header('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(expectedToken);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

export function createHttpMetrics() {
  const metrics = new Map<string, HttpMetric>();
  return {
    middleware(req: Request, res: Response, next: NextFunction): void {
      const started = process.hrtime.bigint();
      res.once('finish', () => {
        const routePath = typeof req.route?.path === 'string' ? `${req.baseUrl}${req.route.path}` : 'unmatched';
        const key = JSON.stringify([req.method, routePath, res.statusCode]);
        const metric = metrics.get(key) ?? { count: 0, durationSeconds: 0 };
        metric.count += 1;
        metric.durationSeconds += Number(process.hrtime.bigint() - started) / 1_000_000_000;
        metrics.set(key, metric);
      });
      next();
    },
    render(databaseUp: boolean): string {
      const lines = [
        '# HELP batchsafe_http_requests_total Completed HTTP requests by method, route template, and status.',
        '# TYPE batchsafe_http_requests_total counter',
      ];
      for (const [key, metric] of metrics) {
        const [method, route, status] = JSON.parse(key) as [string, string, number];
        const labels = `method="${label(method)}",route="${label(route)}",status="${status}"`;
        lines.push(`batchsafe_http_requests_total{${labels}} ${metric.count}`);
      }
      lines.push(
        '# HELP batchsafe_http_request_duration_seconds_sum Total completed request duration in seconds.',
        '# TYPE batchsafe_http_request_duration_seconds_sum counter',
      );
      for (const [key, metric] of metrics) {
        const [method, route, status] = JSON.parse(key) as [string, string, number];
        const labels = `method="${label(method)}",route="${label(route)}",status="${status}"`;
        lines.push(`batchsafe_http_request_duration_seconds_sum{${labels}} ${metric.durationSeconds}`);
      }
      const memory = process.memoryUsage();
      lines.push(
        '# HELP batchsafe_database_up Whether the configured DataStore answered a ping.',
        '# TYPE batchsafe_database_up gauge',
        `batchsafe_database_up ${databaseUp ? 1 : 0}`,
        '# HELP process_uptime_seconds Node.js process uptime in seconds.',
        '# TYPE process_uptime_seconds gauge',
        `process_uptime_seconds ${process.uptime()}`,
        '# HELP nodejs_memory_usage_bytes Node.js process memory usage by type.',
        '# TYPE nodejs_memory_usage_bytes gauge',
        `nodejs_memory_usage_bytes{type="rss"} ${memory.rss}`,
        `nodejs_memory_usage_bytes{type="heapUsed"} ${memory.heapUsed}`,
      );
      return `${lines.join('\n')}\n`;
    },
  };
}
