/**
 * Loadtest-side counters + p50/p95/p99 latency tracker.
 * The point isn't to replicate prom-client; we just need a quick summary
 * to print at the end of a run.
 */
export class Counters {
  private map = new Map<string, number>();
  inc(k: string, n = 1) {
    this.map.set(k, (this.map.get(k) ?? 0) + n);
  }
  get(k: string) {
    return this.map.get(k) ?? 0;
  }
  snapshot(): Record<string, number> {
    return Object.fromEntries([...this.map.entries()].sort());
  }
}

export class LatencyHistogram {
  private samples: number[] = [];
  push(ms: number) {
    this.samples.push(ms);
  }
  summary() {
    if (this.samples.length === 0) return { count: 0, p50: 0, p95: 0, p99: 0, max: 0 };
    const sorted = [...this.samples].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
    return {
      count: sorted.length,
      p50: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
      max: sorted[sorted.length - 1]!,
    };
  }
}
