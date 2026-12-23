// services/Azkar.qml + services/Quran.qml for the limbo Azkar tab.
// Azkar: catalog (assets/azkar/catalog.json) filtered by period (Asr passed ->
// evening), per-day tap counts in state/azkar/<day>.json, capped at each target.
// Quran: state/quran.json view, refreshed by `quran.py sync` every 2 min (it only
// reads zathura's bookmarks and writes state/quran.json).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createStore, every } from '@react-shell/services';
import { repoPath, shellPath, statePath } from './env.ts';
import { jsonFile, patchJson, runCmd } from './stores.ts';
import { prayer } from './services.ts';

export const azkarCatalog = jsonFile(join(shellPath, 'assets/azkar/catalog.json'), { schema_version: 1, source: '', items: [] as any[] }, 5000);
const pad = (n: number) => (n < 10 ? '0' : '') + n;
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayPath = (day: string) => join(statePath, 'azkar', day + '.json');
export const azkarDay = (day: string) => jsonFile(dayPath(day), { schema_version: 1, day, morning: {} as Record<string, number>, evening: {} as Record<string, number> });

export function azkarPeriod(): 'morning' | 'evening' {
  for (const p of prayer.get().prayers || []) {
    if (String(p.key || '').toLowerCase() !== 'asr') continue;
    return p.is_passed || Number(p.remaining_sec) <= 0 ? 'evening' : 'morning';
  }
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() >= 15 * 60 + 30 ? 'evening' : 'morning';
}
export const stripTashkeel = (s: string) => String(s || '').replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u0610-\u061A\u06DE]/g, '');
export function azkarView() {
  const period = azkarPeriod();
  const day = todayKey();
  const items = (azkarCatalog.get().data.items || []).filter((it: any) => it && (String(it.when || 'both') === 'both' || String(it.when) === period));
  const d = azkarDay(day).get().data as any;
  const counts: Record<string, number> = (period === 'evening' ? d.evening : d.morning) || {};
  const countOf = (id: string) => { const v = Number(counts[id] || 0); return Number.isFinite(v) ? v : 0; };
  const doneCount = items.filter((it: any) => countOf(it.id) >= Number(it.target || 1)).length;
  const textOf = (it: any) => stripTashkeel(period === 'evening' ? it.evening || it.morning || '' : it.morning || '');
  return { period, day, items, countOf, doneCount, textOf };
}
export function azkarBump(id: string, delta: number) {
  const v = azkarView();
  const item = v.items.find((it: any) => it && it.id === id);
  if (!item) return;
  const cap = Math.max(1, Number(item.target || 1));
  const d = azkarDay(v.day).get().data as any;
  const next = { ...((v.period === 'evening' ? d.evening : d.morning) || {}) };
  next[id] = Math.max(0, Math.min(cap, Number(next[id] || 0) + Number(delta || 0)));
  try { mkdirSync(join(statePath, 'azkar'), { recursive: true }); } catch {}
  patchJson(dayPath(v.day), { schema_version: 1, day: v.day, [v.period]: next });
}

export const quranFile = jsonFile(join(statePath, 'quran.json'), { view: null as any }, 5000);
export const quranSync = createStore({}, () => {
  const sync = () => void runCmd(['python3', join(repoPath, 'scripts/reading/quran.py'), 'sync']);
  sync();
  return every(sync, 120_000);
}, 2000);
