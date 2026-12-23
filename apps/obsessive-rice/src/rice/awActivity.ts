// services/WorkstationActivity.qml: real per-workstation time today, from the
// aw-watcher-quickshell-workstations bucket of the local aw-server (rice.env AW_API),
// counted only while input-activity says "active"; plus whether the window watcher
// is alive (the strip's red dot). Same requests, same 30 s refresh, same formatting.
import { createStore } from '@react-shell/services';
import { Machine } from './env.ts';

const apiBase = Machine.awApi;
const livenessS = 60;

interface AwState { secondsByLabel: Record<string, number>; serverReachable: boolean; watcherAlive: boolean; lastSeen: number }
let buckets: { mapped: string; win: string; activity: string } | null = null;

const todayRange = () => {
  const now = new Date();
  const mid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return [mid.toISOString(), new Date(mid.getTime() + 86_400_000).toISOString()] as const;
};
async function getJson(path: string): Promise<any> {
  const r = await fetch(apiBase + path, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error('aw HTTP ' + r.status);
  return r.json();
}
function merge(iv: number[][]): number[][] {
  if (!iv.length) return [];
  iv.sort((a, b) => a[0]! - b[0]!);
  const out: number[][] = [];
  let [s, e] = iv[0] as [number, number];
  for (const [a, b] of iv.slice(1) as [number, number][]) {
    if (a <= e) { if (b > e) e = b; } else { out.push([s, e]); s = a; e = b; }
  }
  out.push([s, e]);
  return out;
}
function intersect(aS: number, aE: number, iv: number[][]): number {
  let t = 0;
  for (const [bS, bE] of iv as [number, number][]) {
    if (bE <= aS) continue;
    if (bS >= aE) break;
    const o = Math.min(aE, bE) - Math.max(aS, bS);
    if (o > 0) t += o;
  }
  return t;
}

export const awActivity = createStore<AwState>({ secondsByLabel: {}, serverReachable: false, watcherAlive: false, lastSeen: 0 }, () => {
  const set = (p: Partial<AwState>) => awActivity.set({ ...awActivity.get(), ...p });
  const reassess = () => { const ls = awActivity.get().lastSeen; set({ watcherAlive: !!ls && Date.now() - ls < livenessS * 1000 }); };
  async function refresh() {
    if (!apiBase) return;
    try {
      if (!buckets) {
        const data = await getJson('/buckets/');
        const keys = Object.keys(data);
        buckets = {
          mapped: keys.find((k) => k.startsWith('workstations_mapped_')) ?? '',
          win: keys.find((k) => k.startsWith('aw-watcher-window_')) ?? '',
          activity: keys.find((k) => k.startsWith('input-activity_')) ?? '',
        };
        set({ serverReachable: true });
      }
      const [from, to] = todayRange();
      const q = `/events?start=${encodeURIComponent(from)}&end=${encodeURIComponent(to)}`;
      if (buckets.mapped) {
        let notAfk: number[][] | null = null;
        if (buckets.activity) {
          try {
            const ev: any[] = await getJson('/buckets/' + buckets.activity + q);
            notAfk = merge(ev.filter((e) => e?.data?.status === 'active').map((e) => { const s = Date.parse(e.timestamp); return [s, s + Number(e.duration || 0) * 1000]; }).filter(([s, e]) => e! > s!));
          } catch { notAfk = null; }
        }
        const ev: any[] = await getJson('/buckets/' + buckets.mapped + q);
        const startMs = Date.parse(from), clampEnd = Math.min(Date.parse(to), Date.now());
        const totals: Record<string, number> = {};
        for (const e of ev) {
          const label = e?.data?.workstation;
          if (!label) continue;
          const s0 = Date.parse(e.timestamp);
          const a = Math.max(s0, startMs), b = Math.min(s0 + Number(e.duration || 0) * 1000, clampEnd);
          if (b <= a) continue;
          const secs = notAfk ? intersect(a, b, notAfk) / 1000 : (b - a) / 1000;
          if (secs > 0) totals[label] = (totals[label] || 0) + secs;
        }
        set({ secondsByLabel: totals, serverReachable: true });
      }
      if (buckets.win) {
        const ev: any[] = await getJson('/buckets/' + buckets.win + '/events?limit=1');
        const e = ev?.[0];
        set({ lastSeen: e ? Date.parse(e.timestamp) + Number(e.duration || 0) * 1000 : 0 });
        reassess();
      } else set({ watcherAlive: false });
    } catch {
      set({ serverReachable: false, watcherAlive: false });
    }
  }
  void refresh();
  const a = setInterval(refresh, 30_000);
  const b = setInterval(reassess, 5_000);
  return () => { clearInterval(a); clearInterval(b); };
});

export function formatSeconds(seconds: number): string {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s < 1) return '—';
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60), mm = m % 60;
  return h + 'h' + (mm < 10 ? '0' + mm : String(mm));
}
export const formatForWorkstation = (byLabel: Record<string, number>, ws: any) => {
  if (!ws) return '—';
  const s = byLabel[String(ws.label || ws.id || '')];
  return formatSeconds(Number.isFinite(s) ? s! : 0);
};
