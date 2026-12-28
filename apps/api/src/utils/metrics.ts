interface RouteMetric {
  count: number;
  errors: number;
  totalDurationMs: number;
}

class MetricsRegistry {
  private readonly routes = new Map<string, RouteMetric>();
  private readonly counters = new Map<string, number>();

  recordRequest(method: string, routeKey: string, statusCode: number, durationMs: number): void {
    const key = `${method} ${routeKey}`;
    const existing = this.routes.get(key) ?? { count: 0, errors: 0, totalDurationMs: 0 };
    existing.count += 1;
    if (statusCode >= 400) existing.errors += 1;
    existing.totalDurationMs += durationMs;
    this.routes.set(key, existing);
  }

  inc(name: string, by = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  snapshot(): {
    uptimeSeconds: number;
    memoryMb: number;
    counters: Record<string, number>;
    routes: Record<string, { count: number; errors: number; avgMs: number }>;
  } {
    const routesObj: Record<string, { count: number; errors: number; avgMs: number }> = {};
    for (const [k, v] of this.routes.entries()) {
      routesObj[k] = {
        count: v.count,
        errors: v.errors,
        avgMs: v.count > 0 ? Number((v.totalDurationMs / v.count).toFixed(2)) : 0,
      };
    }
    return {
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2)),
      counters: Object.fromEntries(this.counters.entries()),
      routes: routesObj,
    };
  }

  toPrometheus(): string {
    const lines: string[] = [
      '# HELP streamsphere_uptime_seconds Process uptime in seconds',
      '# TYPE streamsphere_uptime_seconds gauge',
      `streamsphere_uptime_seconds ${Math.round(process.uptime())}`,
      '# HELP streamsphere_http_requests_total Total HTTP requests handled',
      '# TYPE streamsphere_http_requests_total counter',
    ];
    for (const [k, v] of this.routes.entries()) {
      const [method, ...rest] = k.split(' ');
      const route = rest.join(' ');
      lines.push(`streamsphere_http_requests_total{method="${method}",route="${route}"} ${v.count}`);
      lines.push(`streamsphere_http_errors_total{method="${method}",route="${route}"} ${v.errors}`);
    }
    for (const [name, val] of this.counters.entries()) {
      lines.push(`# TYPE ${name} counter`);
      lines.push(`${name} ${val}`);
    }
    return `${lines.join('\n')}\n`;
  }
}

export const metrics = new MetricsRegistry();
