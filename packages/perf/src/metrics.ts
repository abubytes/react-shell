import { readFileSync } from 'node:fs';

export interface ProcessMetrics {
  timestampMs: number;
  rssKb: number;
  rssMb: number;
  cpuUserUs: number;
  cpuSystemUs: number;
  cpuTotalUs: number;
  source: 'proc' | 'fallback';
}

export interface PercentileStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  totalMs: number;
  fps: number;
}

export type BenchmarkStatus = 'pass' | 'skipped' | 'error';

export interface BenchmarkReportEntry {
  name: string;
  status: BenchmarkStatus;
  unit: 'ms' | 'us';
  stats: PercentileStats;
  opsPerSec: number;
  cpuPercent: number;
  rssMb: number;
  rssDeltaMb: number;
  throughputLabel?: string;
  details?: Record<string, unknown>;
  notes?: string;
}

export interface FormatPerfMarkdownOptions {
  title?: string;
  metadata?: Record<string, string | number | boolean>;
}

const VM_RSS_RE = /^VmRSS:\s+(\d+)\s+kB$/m;

/** Parses `VmRSS` in kB from Linux `/proc/<pid>/status` content, or returns null if absent. */
export function parseVmRssKb(statusContent: string): number | null {
  const match = VM_RSS_RE.exec(statusContent);
  if (!match?.[1]) return null;
  const kb = Number.parseInt(match[1], 10);
  return Number.isFinite(kb) ? kb : null;
}

/**
 * Samples current process RSS (from Linux `/proc/self/status` `VmRSS`) and
 * CPU usage (`process.cpuUsage()`), falling back to `process.memoryUsage().rss`
 * if `/proc/self/status` is unavailable.
 */
export function readProcessMetrics(procStatusPath = '/proc/self/status'): ProcessMetrics {
  const timestampMs = performance.now();
  const cpu = process.cpuUsage();

  let rssKb: number | null = null;
  let source: 'proc' | 'fallback' = 'proc';

  try {
    const raw = readFileSync(procStatusPath, 'utf8');
    rssKb = parseVmRssKb(raw);
  } catch {
    rssKb = null;
  }

  if (rssKb === null) {
    source = 'fallback';
    rssKb = Math.round(process.memoryUsage().rss / 1024);
  }

  return {
    timestampMs,
    rssKb,
    rssMb: rssKb / 1024,
    cpuUserUs: cpu.user,
    cpuSystemUs: cpu.system,
    cpuTotalUs: cpu.user + cpu.system,
    source,
  };
}

/**
 * Computes CPU utilization percentage (relative to one core = 100%) between
 * two `ProcessMetrics` snapshots.
 */
export function computeCpuPercent(start: ProcessMetrics, end: ProcessMetrics): number {
  const elapsedMs = end.timestampMs - start.timestampMs;
  if (!(elapsedMs > 0)) return 0;
  const cpuDeltaMs = (end.cpuTotalUs - start.cpuTotalUs) / 1000;
  if (cpuDeltaMs <= 0) return 0;
  return (cpuDeltaMs / elapsedMs) * 100;
}

function interpolateQuantile(sorted: readonly number[], percentile: number): number {
  const len = sorted.length;
  if (len === 0) return 0;
  if (len === 1) return sorted[0]!;

  const clamped = Math.min(100, Math.max(0, percentile));
  const pos = (clamped / 100) * (len - 1);
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sorted[lower]!;

  const weight = pos - lower;
  return sorted[lower]! * (1 - weight) + sorted[upper]! * weight;
}

/**
 * Computes summary statistics and percentiles (`min`, `max`, `mean`, `p50`,
 * `p95`, `p99`, `totalMs`, `fps`) from an array of millisecond samples.
 */
export function computePercentiles(samples: readonly number[]): PercentileStats {
  const valid: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const val = samples[i]!;
    if (Number.isFinite(val)) valid.push(val);
  }

  if (valid.length === 0) {
    return {
      count: 0,
      min: 0,
      max: 0,
      mean: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      totalMs: 0,
      fps: 0,
    };
  }

  valid.sort((a, b) => a - b);

  let totalMs = 0;
  for (let i = 0; i < valid.length; i++) {
    totalMs += valid[i]!;
  }

  const mean = totalMs / valid.length;
  const fps = mean > 0 ? 1000 / mean : 0;

  return {
    count: valid.length,
    min: valid[0]!,
    max: valid[valid.length - 1]!,
    mean,
    p50: interpolateQuantile(valid, 50),
    p95: interpolateQuantile(valid, 95),
    p99: interpolateQuantile(valid, 99),
    totalMs,
    fps,
  };
}

/** Collects timing samples and process CPU/RSS deltas for a single benchmark. */
export class MetricsCollector {
  readonly name: string;
  readonly unit: 'ms' | 'us';
  private readonly procStatusPath: string;
  private samples: number[] = [];
  private startMetrics: ProcessMetrics | null = null;

  constructor(name: string, options?: { unit?: 'ms' | 'us'; procStatusPath?: string }) {
    this.name = name;
    this.unit = options?.unit ?? 'ms';
    this.procStatusPath = options?.procStatusPath ?? '/proc/self/status';
  }

  reset(): void {
    this.samples = [];
    this.startMetrics = null;
  }

  start(): void {
    this.samples = [];
    this.startMetrics = readProcessMetrics(this.procStatusPath);
  }

  record(durationMs: number): void {
    if (Number.isFinite(durationMs) && durationMs >= 0) {
      this.samples.push(durationMs);
    }
  }

  measure<T>(fn: () => T): T {
    const t0 = performance.now();
    const result = fn();
    this.record(performance.now() - t0);
    return result;
  }

  async measureAsync<T>(fn: () => Promise<T>): Promise<T> {
    const t0 = performance.now();
    const result = await fn();
    this.record(performance.now() - t0);
    return result;
  }

  finish(extra?: {
    status?: BenchmarkStatus;
    opsPerSample?: number;
    throughputLabel?: string;
    details?: Record<string, unknown>;
    notes?: string;
  }): BenchmarkReportEntry {
    const endMetrics = readProcessMetrics(this.procStatusPath);
    const startMetrics = this.startMetrics ?? endMetrics;
    const stats = computePercentiles(this.samples);
    const opsPerSample = extra?.opsPerSample ?? 1;
    const opsPerSec = stats.mean > 0 ? (1000 / stats.mean) * opsPerSample : 0;

    return {
      name: this.name,
      status: extra?.status ?? 'pass',
      unit: this.unit,
      stats,
      opsPerSec,
      cpuPercent: computeCpuPercent(startMetrics, endMetrics),
      rssMb: endMetrics.rssMb,
      rssDeltaMb: endMetrics.rssMb - startMetrics.rssMb,
      throughputLabel: extra?.throughputLabel,
      details: extra?.details,
      notes: extra?.notes,
    };
  }
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function formatDuration(ms: number, unit: 'ms' | 'us'): string {
  if (unit === 'us') {
    const us = ms * 1000;
    if (us >= 100) return `${us.toFixed(1)} us`;
    if (us >= 10) return `${us.toFixed(2)} us`;
    return `${us.toFixed(3)} us`;
  }
  if (ms >= 100) return `${ms.toFixed(1)} ms`;
  if (ms >= 1) return `${ms.toFixed(2)} ms`;
  return `${ms.toFixed(4)} ms`;
}

function formatThroughput(entry: BenchmarkReportEntry): string {
  if (entry.status !== 'pass' || !(entry.opsPerSec > 0)) return '-';
  const label = entry.throughputLabel ?? 'ops/s';
  if (entry.opsPerSec >= 1000) {
    return `${Math.round(entry.opsPerSec).toLocaleString('en-US')} ${label}`;
  }
  return `${entry.opsPerSec.toFixed(1)} ${label}`;
}

/** Formats benchmark entries as a GitHub-flavored Markdown report with summary table. */
export function formatPerfMarkdown(
  entries: readonly BenchmarkReportEntry[],
  options?: FormatPerfMarkdownOptions,
): string {
  const lines: string[] = [];

  if (options?.title) {
    lines.push(`# ${options.title}`, '');
  }

  if (options?.metadata && Object.keys(options.metadata).length > 0) {
    const pairs = Object.entries(options.metadata).map(([k, v]) => `**${k}:** ${String(v)}`);
    lines.push(pairs.join(' | '), '');
  }

  lines.push(
    '| Benchmark | Status | Samples | Mean | p50 | p95 | p99 | Min | Max | Throughput | CPU % | RSS (MB) | Notes |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  );

  for (const entry of entries) {
    const hasSamples = entry.status === 'pass' && entry.stats.count > 0;
    const dur = (v: number) => (hasSamples ? formatDuration(v, entry.unit) : '-');
    const cpu = entry.status === 'skipped' ? '-' : `${entry.cpuPercent.toFixed(2)}%`;
    const rss = entry.status === 'skipped' ? '-' : entry.rssMb.toFixed(1);

    const row = [
      escapeCell(entry.name),
      entry.status,
      hasSamples ? String(entry.stats.count) : '-',
      dur(entry.stats.mean),
      dur(entry.stats.p50),
      dur(entry.stats.p95),
      dur(entry.stats.p99),
      dur(entry.stats.min),
      dur(entry.stats.max),
      formatThroughput(entry),
      cpu,
      rss,
      escapeCell(entry.notes ?? ''),
    ];
    lines.push(`| ${row.join(' | ')} |`);
  }

  return lines.join('\n');
}
