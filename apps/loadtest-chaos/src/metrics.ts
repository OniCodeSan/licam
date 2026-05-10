/**
 * Per-scenario metric collector. Tracks counts + latency percentiles +
 * any anomalies so the report can compare runs over time.
 */
export class ScenarioMetrics {
  private latencies: number[] = [];
  private counters = new Map<string, number>();
  private startedAt = Date.now();

  inc(label: string, by = 1): void {
    this.counters.set(label, (this.counters.get(label) ?? 0) + by);
  }

  recordLatency(ms: number): void {
    this.latencies.push(ms);
  }

  snapshot(): {
    durationMs: number;
    counters: Record<string, number>;
    latency: { p50: number; p95: number; p99: number; n: number };
  } {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const pct = (p: number): number =>
      sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
    return {
      durationMs: Date.now() - this.startedAt,
      counters: Object.fromEntries(this.counters),
      latency: { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), n: sorted.length },
    };
  }
}
