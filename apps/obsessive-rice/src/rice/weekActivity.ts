// services/WeekActivity.qml: seven days of ActivityWatch window/web activity, merged
// into readable blocks (flicker bridged, tiny blocks absorbed), top 12 keys + Other,
// each with an icon from week_icons.py. Same AW query, same 5 min refresh.
import { join } from 'node:path';
import { createStore, every } from '@react-shell/services';
import { Machine, shellPath } from './env.ts';
import { runCmd } from './stores.ts';

const days = 7, iconCache = '/tmp/qs-week-icons', flickS = 6, gapBridgeS = 90, blockMinS = 240, topKeys = 12;
const helper = join(shellPath, 'services/week_icons.py');
const appMap: Record<string, any> = {
  kitty: { label: 'kitty', icon: 'kitty' }, 'org.wezfurlong.wezterm': { label: 'WezTerm', icon: 'org.wezfurlong.wezterm' },
  'org.telegram.desktop': { label: 'Telegram', icon: 'org.telegram.desktop' }, anki: { label: 'Anki', icon: 'anki' },
  discord: { label: 'Discord', icon: 'discord' }, cursor: { label: 'Cursor', icon: 'cursor', fav: 'cursor.com' },
  'dev.zed.zed-preview': { label: 'Zed', icon: 'zed', fav: 'zed.dev' }, 'org.pwmt.zathura': { label: 'Zathura', icon: 'org.pwmt.zathura' },
  zathura: { label: 'Zathura', icon: 'org.pwmt.zathura' }, 'signal beta': { label: 'Signal', icon: 'signal-desktop' },
  'signal-desktop': { label: 'Signal', icon: 'signal-desktop' }, rustdesk: { label: 'RustDesk', icon: 'rustdesk', fav: 'rustdesk.com' },
  notion: { label: 'Notion', icon: 'notion', fav: 'notion.so' }, 'org.keepassxc.keepassxc': { label: 'KeePassXC', icon: 'keepassxc' },
};
const siteMap: Record<string, string> = {
  'youtube.com': 'YouTube', 'monkeytype.com': 'Monkeytype', 'soundcloud.com': 'SoundCloud', 'claude.ai': 'Claude', 'github.com': 'GitHub',
  'google.com': 'Google', 'reddit.com': 'Reddit', 'instagram.com': 'Instagram', 'x.com': 'X', 'twitter.com': 'X', 'mail.google.com': 'Gmail',
  'amazon.sa': 'Amazon', 'nextjs.org': 'Next.js',
};
const palette = ['#89b4fa', '#a6e3a1', '#f38ba8', '#fab387', '#cba6f7', '#74c7ec', '#f9e2af', '#94e2d5', '#f5c2e7', '#b4befe', '#eba0ac', '#89dceb'];
const isBrowser = (app: string) => { const a = (app || '').toLowerCase(); return a.includes('brave') || a === 'zen' || a.includes('chrome') || a.includes('firefox'); };
const gameOf = (a: string) => (a.indexOf('steam_app') === 0 || a === 'steam' || a.includes('minecraft') || a === 'emulator' ? { label: 'Gaming', icon: 'steam', fav: 'store.steampowered.com' } : null);
function appIdentity(app: string) {
  const a = (app || 'unknown').toLowerCase();
  const g = gameOf(a);
  if (g) return { key: 'Gaming', label: g.label, icon: g.icon, kind: 'app', fav: g.fav };
  const m = appMap[a] || appMap[app];
  if (m) return { key: m.label, label: m.label, icon: m.icon, kind: 'app', fav: m.fav };
  return { key: 'Other', label: 'Other', icon: '', kind: 'app' };
}
const domainOf = (url: string) => { const m = (url || '').match(/^[a-z]+:\/\/([^/]+)/i); return m ? m[1]!.replace(/^www\./, '') : ''; };
const titleKeys = [
  ['youtube', 'YouTube', 'youtube.com'], ['soundcloud', 'SoundCloud', 'soundcloud.com'], ['monkeytype', 'Monkeytype', 'monkeytype.com'],
  ['typeracer', 'TypeRacer', 'play.typeracer.com'], ['reddit', 'Reddit', 'reddit.com'], ['github', 'GitHub', 'github.com'],
  ['claude', 'Claude', 'claude.ai'], ['chatgpt', 'ChatGPT', 'chatgpt.com'], ['instagram', 'Instagram', 'instagram.com'],
  ['twitch', 'Twitch', 'twitch.tv'], ['whatsapp', 'WhatsApp', 'whatsapp.com'], ['gmail', 'Gmail', 'mail.google.com'],
  ['stack overflow', 'Stack Overflow', 'stackoverflow.com'], ['wikipedia', 'Wikipedia', 'wikipedia.org'], ['google search', 'Google', 'google.com'],
];
function titleSite(title: string) {
  const t = (title || '').toLowerCase();
  if (!t) return null;
  for (const e of titleKeys) if (t.includes(e[0]!)) return { key: e[1], label: e[1], icon: e[2], kind: 'web' };
  if (t.match(/\/ x( |-|$)/) || t.includes('twitter') || t.includes('xcancel') || t.includes('nitter')) return { key: 'X', label: 'X', icon: 'x.com', kind: 'web' };
  return null;
}
function siteIdentity(url: string, title: string): any {
  const host = domainOf(url);
  if (host && url.includes('://') && !url.includes('chrome://') && !url.includes('brave://')) {
    if (host.includes('nitter') || host.includes('xcancel') || host === 'x.com' || host.includes('twitter.com')) return { key: 'X', label: 'X', icon: 'x.com', kind: 'web' };
    const label = siteMap[host] || host;
    return { key: label, label, icon: host, kind: 'web' };
  }
  return titleSite(title) || { key: 'browsing', label: 'browsing', icon: 'brave.com', kind: 'web' };
}
const tabAt = (webs: any[], t: number) => { for (const w of webs) if (t >= w.s && t < w.e) return w.url; return ''; };
function mergeFlow(evs: any[]) {
  const blocks: any[] = [];
  for (const ev of evs) {
    const last = blocks[blocks.length - 1];
    const dur = (ev.e - ev.s) / 1000;
    if (last && ev.s - last.e <= gapBridgeS * 1000 && (ev.key === last.key || dur < flickS)) last.e = Math.max(last.e, ev.e);
    else blocks.push({ key: ev.key, s: ev.s, e: ev.e });
  }
  return blocks;
}
function blockify(blocks: any[]) {
  const minMs = blockMinS * 1000, gapMs = gapBridgeS * 1000;
  for (;;) {
    let idx = -1, smallest = Infinity;
    for (let i = 0; i < blocks.length; i++) { const d = blocks[i].e - blocks[i].s; if (d < minMs && d < smallest) { smallest = d; idx = i; } }
    if (idx < 0) break;
    const bl = blocks[idx], L = blocks[idx - 1], R = blocks[idx + 1];
    const okL = L && bl.s - L.e <= gapMs, okR = R && R.s - bl.e <= gapMs;
    let t = null;
    if (okL && okR) t = L.e - L.s >= R.e - R.s ? L : R; else if (okL) t = L; else if (okR) t = R;
    if (t) { t.s = Math.min(t.s, bl.s); t.e = Math.max(t.e, bl.e); }
    blocks.splice(idx, 1);
    for (let i = blocks.length - 1; i > 0; i--)
      if (blocks[i].key === blocks[i - 1].key && blocks[i].s - blocks[i - 1].e <= gapMs) { blocks[i - 1].e = Math.max(blocks[i - 1].e, blocks[i].e); blocks.splice(i, 1); }
  }
  return blocks;
}
const iconSpec = (meta: any) => (meta.kind === 'web' ? { type: 'fav', domain: meta.icon } : !meta.icon ? { type: 'app', name: 'application-x-executable' } : { type: 'app', name: meta.icon, fav: meta.fav });
const awQuery = [
  'ia = flood(query_bucket(find_bucket("input-activity")));', 'act = filter_keyvals(ia, "status", ["active"]);',
  'window = flood(query_bucket(find_bucket("aw-watcher-window_")));', 'window = filter_period_intersect(window, act);',
  'window = sort_by_timestamp(window);', 'web = flood(query_bucket(find_bucket("aw-watcher-web-brave_")));',
  'webz = flood(query_bucket(find_bucket("aw-watcher-web-zen_")));', 'RETURN = {"window": window, "web": web, "webz": webz};',
];
const pad = (n: number) => (n < 10 ? '0' : '') + n;
function dayBounds(daysAgo: number) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, start: d.toISOString(), end: next.toISOString() };
}

export interface WeekDay { date: string; blocks: { key: string; s: number; e: number }[] }
export const weekActivity = createStore({ loading: false, lastError: '', week: [] as WeekDay[], keys: {} as Record<string, { label: string; kind: string; color: string; icon: string }> }, () => {
  void refreshWeek();
  return every(() => void refreshWeek(), 5 * 60_000);
}, 10_000);
let running = false;
export async function refreshWeek() {
  if (running) return;
  running = true;
  weekActivity.set({ ...weekActivity.get(), loading: true });
  try {
    const bounds = Array.from({ length: days }, (_, i) => dayBounds(days - 1 - i));
    const r = await fetch(Machine.awApi + '/query/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ timeperiods: bounds.map((b) => b.start + '/' + b.end), query: awQuery }),
    });
    if (!r.ok) throw new Error('aw HTTP ' + r.status);
    const perDay: any[] = await r.json();
    const meta: Record<string, any> = {};
    const week: WeekDay[] = bounds.map((b, i) => {
      const d = perDay[i] || {};
      const webs = [...(d.web || []), ...(d.webz || [])].map((e: any) => ({ s: Date.parse(e.timestamp), e: Date.parse(e.timestamp) + e.duration * 1000, url: (e.data && e.data.url) || '' })).sort((a, c) => a.s - c.s);
      const evs = (d.window || []).map((e: any) => {
        const t = Date.parse(e.timestamp);
        const app = (e.data && e.data.app) || 'unknown';
        const id = isBrowser(app) ? siteIdentity(tabAt(webs, t + e.duration * 500), (e.data && e.data.title) || '') : appIdentity(app);
        meta[id.key] = { label: id.label, kind: id.kind, icon: id.icon, fav: id.fav };
        return { key: id.key, s: t, e: t + e.duration * 1000 };
      });
      return { date: b.date, blocks: blockify(mergeFlow(evs)) };
    });
    const total: Record<string, number> = {};
    for (const day of week) for (const b of day.blocks) total[b.key] = (total[b.key] || 0) + (b.e - b.s);
    const ranked = Object.keys(total).sort((a, b) => total[b]! - total[a]!);
    const keep: Record<string, boolean> = { Other: true };
    ranked.slice(0, topKeys).forEach((k) => (keep[k] = true));
    for (const day of week) {
      for (const b of day.blocks) if (!keep[b.key]) b.key = 'Other';
      for (let i = day.blocks.length - 1; i > 0; i--) if (day.blocks[i]!.key === day.blocks[i - 1]!.key) { day.blocks[i - 1]!.e = Math.max(day.blocks[i - 1]!.e, day.blocks[i]!.e); day.blocks.splice(i, 1); }
    }
    meta.Other = { label: 'Other', kind: 'other', icon: '' };
    const keys: Record<string, any> = {}, specs: Record<string, any> = {}, appNames: Record<string, boolean> = { 'application-x-executable': true }, favs: Record<string, boolean> = {};
    let ci = 0;
    for (const k of ranked) {
      if (!keep[k]) continue;
      const sp: any = iconSpec(meta[k]); specs[k] = sp;
      if (sp.type === 'app') { appNames[sp.name] = true; if (sp.fav) favs[sp.fav] = true; } else if (sp.domain) favs[sp.domain] = true;
      keys[k] = { label: meta[k].label, kind: meta[k].kind, color: k === 'Other' ? '#585b70' : palette[ci++ % palette.length], icon: '' };
    }
    if (!keys.Other) { keys.Other = { label: 'Other', kind: 'other', color: '#585b70', icon: '' }; specs.Other = { type: 'app', name: 'application-x-executable' }; }
    let res: any = { apps: {}, favs: {} };
    try { res = JSON.parse(await runCmd(['python3', helper, JSON.stringify({ apps: Object.keys(appNames), favs: Object.keys(favs), cache: iconCache })], { timeoutMs: 60_000 })); } catch {}
    for (const k in keys) {
      const sp = specs[k]; if (!sp) continue;
      let p = '';
      if (sp.type === 'fav') p = res.favs?.[sp.domain] || '';
      else p = res.apps?.[sp.name] || (sp.fav && res.favs?.[sp.fav]) || res.apps?.['application-x-executable'] || '';
      keys[k].icon = p;
    }
    weekActivity.set({ loading: false, lastError: '', week, keys });
  } catch (e) {
    weekActivity.set({ ...weekActivity.get(), loading: false, lastError: String((e as Error).message || e) });
  } finally {
    running = false;
  }
}
