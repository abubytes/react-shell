import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  computeCpuPercent,
  computePercentiles,
  formatPerfMarkdown,
  MetricsCollector,
  parseVmRssKb,
  readProcessMetrics,
  type BenchmarkReportEntry,
  type ProcessMetrics,
} from './index.ts';
import { DEFAULT_ARTIFACT_REPORT_PATH, parseBenchArgs } from './bench.ts';

describe('computePercentiles', () => {
  test('returns zeros for empty samples', () => {
    expect(computePercentiles([])).toEqual({
      count: 0,
      min: 0,
      max: 0,
      mean: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      totalMs: 0,
      fps: 0,
    });
  });

  test('computes exact values for single sample', () => {
    const stats = computePercentiles([4]);
    expect(stats).toEqual({
      count: 1,
      min: 4,
      max: 4,
      mean: 4,
      p50: 4,
      p95: 4,
      p99: 4,
      totalMs: 4,
      fps: 250,
    });
  });

  test('computes interpolated p50, p95, p99, min, max, mean, fps without mutating input', () => {
    const input = [10, 1, 5, 2, 8, 3, 9, 4, 7, 6];
    const snapshot = [...input];
    const stats = computePercentiles(input);

    expect(input).toEqual(snapshot);
    expect(stats.count).toBe(10);
    expect(stats.min).toBe(1);
    expect(stats.max).toBe(10);
    expect(stats.mean).toBeCloseTo(5.5, 6);
    expect(stats.totalMs).toBe(55);
    expect(stats.p50).toBeCloseTo(5.5, 6);
    expect(stats.p95).toBeCloseTo(9.55, 6);
    expect(stats.p99).toBeCloseTo(9.91, 6);
    expect(stats.fps).toBeCloseTo(1000 / 5.5, 6);
  });

  test('ignores non-finite values', () => {
    const stats = computePercentiles([2, Number.NaN, 4, Number.POSITIVE_INFINITY, 6]);
    expect(stats.count).toBe(3);
    expect(stats.min).toBe(2);
    expect(stats.max).toBe(6);
    expect(stats.mean).toBe(4);
    expect(stats.p50).toBe(4);
  });
});

describe('Linux /proc/self RSS and CPU metrics', () => {
  test('parseVmRssKb extracts VmRSS from /proc/self/status format', () => {
    const sample = [
      'Name:\tbun',
      'State:\tS (sleeping)',
      'VmPeak:\t  214520 kB',
      'VmSize:\t  182400 kB',
      'VmRSS:\t   49152 kB',
      'Threads:\t8',
    ].join('\n');

    expect(parseVmRssKb(sample)).toBe(49152);
    expect(parseVmRssKb('Name:\tbun\nThreads:\t1\n')).toBeNull();
  });

  test('readProcessMetrics reads live /proc/self/status on Linux', () => {
    const metrics = readProcessMetrics();
    expect(metrics.source).toBe('proc');
    expect(metrics.rssKb).toBeGreaterThan(0);
    expect(metrics.rssMb).toBeCloseTo(metrics.rssKb / 1024, 6);
    expect(metrics.cpuUserUs).toBeGreaterThanOrEqual(0);
    expect(metrics.cpuSystemUs).toBeGreaterThanOrEqual(0);
    expect(metrics.cpuTotalUs).toBe(metrics.cpuUserUs + metrics.cpuSystemUs);
  });

  test('readProcessMetrics parses custom status file and falls back when missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perf-proc-'));
    try {
      const mockPath = join(dir, 'status');
      writeFileSync(mockPath, 'Name:\ttest\nVmRSS:\t   32768 kB\n', 'utf8');
      const parsed = readProcessMetrics(mockPath);
      expect(parsed.source).toBe('proc');
      expect(parsed.rssKb).toBe(32768);
      expect(parsed.rssMb).toBe(32);

      const fallback = readProcessMetrics(join(dir, 'does-not-exist'));
      expect(fallback.source).toBe('fallback');
      expect(fallback.rssMb).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('computeCpuPercent computes utilization over wall window', () => {
    const start: ProcessMetrics = {
      timestampMs: 1000,
      rssKb: 10240,
      rssMb: 10,
      cpuUserUs: 100_000,
      cpuSystemUs: 50_000,
      cpuTotalUs: 150_000,
      source: 'proc',
    };
    const end: ProcessMetrics = {
      timestampMs: 2000,
      rssKb: 10240,
      rssMb: 10,
      cpuUserUs: 300_000,
      cpuSystemUs: 100_000,
      cpuTotalUs: 400_000,
      source: 'proc',
    };

    // 250,000 us = 250 ms CPU across 1000 ms wall = 25%
    expect(computeCpuPercent(start, end)).toBeCloseTo(25, 6);
    expect(computeCpuPercent(end, start)).toBe(0);
  });
});

describe('MetricsCollector & formatPerfMarkdown', () => {
  test('collects samples via measure() and formats markdown table', async () => {
    const collector = new MetricsCollector('Test Benchmark', { unit: 'ms' });
    collector.start();
    collector.record(1.2);
    collector.record(2.4);
    collector.measure(() => 42);
    await collector.measureAsync(async () => 'ok');

    const entry = collector.finish({
      throughputLabel: 'FPS',
      notes: 'sample | note',
    });

    expect(entry.status).toBe('pass');
    expect(entry.stats.count).toBe(4);
    expect(entry.rssMb).toBeGreaterThan(0);
    expect(entry.opsPerSec).toBeGreaterThan(0);

    const skipped: BenchmarkReportEntry = {
      name: 'Cairo + Pango Render',
      status: 'skipped',
      unit: 'ms',
      stats: computePercentiles([]),
      opsPerSec: 0,
      cpuPercent: 0,
      rssMb: 0,
      rssDeltaMb: 0,
      notes: '@react-shell/native not built',
    };

    const md = formatPerfMarkdown([entry, skipped], {
      title: 'Perf Summary',
      metadata: { Runtime: 'Bun', Mode: 'offscreen' },
    });

    expect(md).toContain('# Perf Summary');
    expect(md).toContain('**Runtime:** Bun | **Mode:** offscreen');
    expect(md).toContain('| Benchmark | Status | Samples | Mean | p50 | p95 | p99 | Min | Max | Throughput | CPU % | RSS (MB) | Notes |');
    expect(md).toContain('| Test Benchmark | pass | 4 |');
    expect(md).toContain('FPS');
    expect(md).toContain('sample \\| note');
    expect(md).toContain('| Cairo + Pango Render | skipped | - | - | - | - | - | - | - | - | - | - | @react-shell/native not built |');
  });

  test('formats microsecond entries accurately', () => {
    const entry: BenchmarkReportEntry = {
      name: 'Style Parser (tw cold)',
      status: 'pass',
      unit: 'us',
      stats: computePercentiles([0.002, 0.004]),
      opsPerSec: 333_333.33,
      cpuPercent: 12.5,
      rssMb: 48.2,
      rssDeltaMb: 0.4,
      throughputLabel: 'ops/s',
      notes: '10k cold parses',
    };

    const md = formatPerfMarkdown([entry]);
    expect(md).toContain('3.000 us');
    expect(md).toContain('333,333 ops/s');
    expect(md).toContain('12.50%');
    expect(md).toContain('48.2');
  });
});

describe('parseBenchArgs', () => {
  test('parses --json and --live-hyprland flags', () => {
    expect(parseBenchArgs([])).toEqual({
      jsonPath: undefined,
      liveHyprland: false,
    });

    expect(parseBenchArgs(['--live-hyprland', '--json'])).toEqual({
      jsonPath: DEFAULT_ARTIFACT_REPORT_PATH,
      liveHyprland: true,
    });

    const parsed = parseBenchArgs(['--json', 'artifacts/out.json']);
    expect(parsed.jsonPath?.endsWith('artifacts/out.json')).toBe(true);
    expect(parsed.liveHyprland).toBe(false);

    const parsedEq = parseBenchArgs(['--json=custom.json']);
    expect(parsedEq.jsonPath?.endsWith('custom.json')).toBe(true);
  });
});
