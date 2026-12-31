// The rest of the QML shell's `qs ipc call` targets (IpcHandler) and every
// GlobalShortcut, with the same names, arguments and replies, so the Hyprland binds,
// bin/ scripts and agents drive the port exactly like Quickshell.
// Targets that already live next to their component (limbo, launcher, clipboard,
// pie, snip, lock, oalarm, fingerbite, focus, keyboard, notifications, toasts,
// voicemail, workstationLauncher, popups) are only completed here where a function
// was missing. Effects go through act()/patchJson like the components do.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { globalShortcut } from '@react-shell/core';
import { DRY_RUN, repoPath, statePath } from './env.ts';
import { act, patchJson, runCmd } from './stores.ts';
import { callIpc, ipcHandler } from './ipc.ts';
import { aiUsageFile, weQuota, weather } from './services.ts';
import { ankiFile, ankiRefresh, ankiBusy, ankiView } from './anki.ts';
import { azkarBump } from './azkar.ts';
import { blockers } from './voicemail.ts';
import { focusModeFile, toggleFocusMode, pauseFile, limboScreens, setLockout } from './limbo.ts';
import { addPlateTasks, setOnPlate } from './life.ts';
import { refreshWeek, weekActivity } from './weekActivity.ts';
import { timeline, startBlock, endBlock, runCli, Core } from './timeline.ts';
import { Alarm } from './lock.ts';
import { brightness, refreshBrightness, setLaptopBrightness, setXiaomiBrightness, headset, headsetCmd } from '../settings/SettingsPanel.tsx';
import { flashVolumeOsd, readVolumeNow } from '../popups/VolumeOsd.tsx';
import { notif, centreItems } from './notifications.ts';
import { Config, Machine } from './env.ts';

const bool = (v: string) => v === 'true' || v === '1';
// `function status(): void { console.info(...) }`: qs prints nothing, the shell log has the line
const reply = (s: string): void => { console.info(s); };

// ── volume (services/Volume.qml) ────────────────────────────────────────────────
const EXCLUDED = ['mac-sink', 'MacMicPlay', 'MacMicBuiltinPlay', 'MacMicExternalPlay', 'phone_wifi_mic_clock'];
const STEP = 5;
let targets: Record<string, number> = {};
let settle: ReturnType<typeof setTimeout> | null = null;
async function sinks(): Promise<{ name: string; pct: number; muted: boolean }[]> {
  let list: any[] = [];
  try { list = JSON.parse(await runCmd(['pactl', '-f', 'json', 'list', 'sinks'], { timeoutMs: 3000 })); } catch { return []; }
  return list.filter((s) => !EXCLUDED.includes(String(s.name))).map((s) => {
    const ch = Object.values(s.volume ?? {}) as any[];
    const pct = ch.length ? Math.round(ch.reduce((a, c) => a + parseInt(String(c.value_percent), 10), 0) / ch.length) : 0;
    return { name: String(s.name), pct, muted: !!s.mute };
  });
}
async function stepBy(dir: number) {
  const outs = await sinks();
  const next = { ...targets };
  for (const n of outs) {
    const base = next[n.name] !== undefined ? next[n.name]! : n.pct;
    const p = Math.max(0, Math.min(100, base + dir * STEP));
    next[n.name] = p;
    if (p !== n.pct) act('volume ' + n.name, ['pactl', 'set-sink-volume', n.name, p + '%']);
  }
  targets = next;
  if (settle) clearTimeout(settle);
  settle = setTimeout(() => { targets = {}; readVolumeNow(); }, 800);
  readVolumeNow();
  flashVolumeOsd();
}
ipcHandler('volume', {
  up: () => { void stepBy(1); return ''; },
  down: () => { void stepBy(-1); return ''; },
  flash: () => { flashVolumeOsd(); return ''; },
  status: async () => (await sinks()).map((o) => o.name + '=' + o.pct + (o.muted ? '(muted)' : '')).join(' '),
});

// ── brightness (services/Brightness.qml) ────────────────────────────────────────
ipcHandler('brightness', {
  laptop: () => String(brightness.get().laptop),
  xiaomi: () => String(brightness.get().xiaomi),
  setLaptop: (v) => { setLaptopBrightness(Number(v)); return ''; },
  setXiaomi: (v) => { setXiaomiBrightness(Number(v)); return ''; },
  refresh: () => { void refreshBrightness(); return ''; },
  status: () => `laptop=${brightness.get().laptop} xiaomi=${brightness.get().xiaomi}`,
});

// ── promptduck (services/PromptDuck.qml) ────────────────────────────────────────
const duckPath = join(statePath, 'prompt-duck.json');
// read synchronously: an await between reading and writing lets two `toggle` calls
// read the same value and lose one (the QML toggle has no await either)
const duckState = () => { try { return JSON.parse(readFileSync(duckPath, 'utf8')); } catch { return {}; } };
const clampPct = (v: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0; };
ipcHandler('promptduck', {
  status: () => { const d = duckState(); const fb = Number(process.env.PROMPT_DUCK_PERCENT ?? 30); return `enabled=${d.enabled !== false} percent=${d.percent == null ? clampPct(Number.isFinite(fb) ? fb : 30) : clampPct(d.percent)}`; },
  setEnabled: (on) => { patchJson(duckPath, { schema_version: 1, enabled: bool(on) }); return ''; },
  toggle: () => { const on = !(duckState().enabled !== false); patchJson(duckPath, { schema_version: 1, enabled: on }); return on ? 'on' : 'off'; },
  setPercent: (v) => { patchJson(duckPath, { schema_version: 1, percent: clampPct(Number(v)) }); return ''; },
});

// ── plate (services/Life.qml) ───────────────────────────────────────────────────
ipcHandler('plate', {
  add: (...words) => String(addPlateTasks(words.join(' '))),
  pick: (id, on) => String(!!setOnPlate(id ?? '', bool(on ?? ''))),
});

// ── read-only services with status/refresh ──────────────────────────────────────
ipcHandler('aiusage', {
  status: () => {
    const p = aiUsageFile.get().data.providers || {};
    const ok = (k: string) => !!(p[k] && p[k].ok);
    return reply(`[AiUsage] updatedAt=${aiUsageFile.get().data.updated_at} openrouterOk=${ok('openrouter')} claudeOk=${ok('claude')} geminiOk=${ok('gemini')} antigravityOk=${ok('antigravity')} cursorOk=${ok('cursor')} grokOk=${ok('grok')} kimiOk=${ok('kimi')} elevenlabsOk=${ok('elevenlabs')} error=`);
  },
  refresh: () => {
    if (DRY_RUN) return void console.log('[dry-run] aiusage POST /refresh');
    void fetch(Config.aiUsageApiBase + '/refresh', { method: 'POST', signal: AbortSignal.timeout(10_000) }).catch(() => {});
  },
});
ipcHandler('weather', {
  status: () => { const w: any = weather.get(); return reply(`[Weather] ${Config.weatherCity} available=${!!w.available} temp=${w.tempC} code=${w.code} hourly=${(w.hourly ?? []).length} updatedAt=${w.updatedAt ?? ''} error=${w.lastError ?? ''}`); },
  refresh: () => { (weather as any).refresh?.(); },
});
ipcHandler('wequota', {
  status: () => { const q: any = weQuota.get(); return reply(`[WeQuota] available=${!!q.available} remaining=${q.totalRemaining} days=${q.daysRemaining} quotas=${(q.quotas ?? []).length} error=${q.lastError ?? ''}`); },
  refresh: () => { (weQuota as any).refresh?.(); },
});
ipcHandler('weekactivity', {
  status: () => { const w = weekActivity.get(); return reply(`[WeekActivity] days=${w.week.length} keys=${Object.keys(w.keys).length} loading=${w.loading} err=${w.lastError}`); },
  refresh: () => { void refreshWeek(); },
});
ipcHandler('anki', {
  refresh: () => { void ankiRefresh(); },
  status: () => {
    const a: any = ankiFile.get().data;
    const v = ankiView();
    // JsonAdapter objects come back with their keys sorted
    const sorted = (o: any) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])) : o);
    const text = JSON.stringify({ status: v.statusText, connected: v.connected, source: sorted(a.source), connection: sorted(a.connection), summary: sorted(a.summary), decks: (a.decks || []).length, lastError: ankiBusy.get().lastError }, null, 2);
    console.info('[Anki] ' + text);
    return text;
  },
  snapshot: () => { console.info('[Anki] snapshot failed'); return 'snapshot failed'; }, // not ported (docs/hc-behaviour.md)
});
ipcHandler('azkar', { bump: (id) => { azkarBump(id ?? '', 1); }, undo: (id) => { azkarBump(id ?? '', -1); } });
ipcHandler('quran', { sync: () => { act('quran sync', ['python3', join(repoPath, 'scripts/reading/quran.py'), 'sync']); } });
ipcHandler('blockers', {
  status: () => JSON.stringify({ open: blockers.get().open, due: blockers.get().due.map((b: any) => b.id), snoozed: Math.max(0, blockers.get().open - blockers.get().due.length), nextWakeMs: 0 }),
});

// ── focusmode / policypause ─────────────────────────────────────────────────────
ipcHandler('focusmode', {
  toggle: () => { toggleFocusMode(); },
  arm: () => { if (!focusModeFile.get().data.active) toggleFocusMode(); },
  release: () => { if (focusModeFile.get().data.active) toggleFocusMode(); },
  status: () => `active=${!!focusModeFile.get().data.active} laptop=${Machine.monLaptop} dpms=${focusModeFile.get().data.active ? 'off' : 'on'}`,
});
const pausePath = join(statePath, 'policy-pause.json');
const isPaused = () => { const e = Number(pauseFile.get().data.paused_until_epoch || 0); return e > 0 && Date.now() < e * 1000; };
const pause = () => { const until = new Date(Date.now() + 15 * 60000); patchJson(pausePath, { paused_until: until.toISOString(), paused_until_epoch: Math.floor(until.getTime() / 1000) }); };
const resume = () => patchJson(pausePath, { paused_until: null, paused_until_epoch: 0 });
ipcHandler('policypause', {
  toggle: () => { isPaused() ? resume() : pause(); },
  pause: () => { pause(); },
  resume: () => { resume(); },
  status: () => {
    const d = pauseFile.get().data;
    let rem = '';
    if (isPaused()) { const s = Math.max(0, Math.round((Number(d.paused_until_epoch) * 1000 - Date.now()) / 1000)); const m = Math.floor(s / 60), sec = s % 60; rem = (m < 10 ? '0' + m : m) + ':' + (sec < 10 ? '0' + sec : sec); }
    return `paused=${isPaused()} remaining=${rem} paused_until=${d.paused_until ? d.paused_until : ''}`;
  },
});

// ── headset (services/Headset.qml) ──────────────────────────────────────────────
ipcHandler('headset', {
  a2dp: () => { headsetCmd(['a2dp']); },
  hfp: () => { headsetCmd(['hfp']); },
  toggle: () => { headsetCmd(['toggle']); },
  link: () => { headsetCmd(['link']); },
  status: () => (headset.get().devices || []).map((d: any) => !d.connected ? d.id + '=off' : d.id + '=' + (d.hq ? 'audio' : d.hfp ? 'mic' : d.profile || '?') + '/' + (d.linked ? 'linked' : 'unlinked') + (d.muted ? '/muted' : '')).join(' '),
  audioOn: (id) => { headsetCmd(['a2dp', String(id || '')]); },
  micOn: (id) => { headsetCmd(['hfp', String(id || '')]); },
  // toggleMute(id): the headset's PipeWire sink (its MAC, with underscores, in the node name)
  mute: async (id) => {
    const dev = (headset.get().devices || []).find((d: any) => d.id === id);
    const key = String(dev?.mac || '').replace(/:/g, '_');
    if (!key) return;
    const out = await runCmd(['pactl', 'list', 'short', 'sinks']);
    const sink = out.split('\n').map((l) => l.split('\t')[1] || '').find((n) => n.includes(key));
    if (sink) act('headset mute ' + id, ['pactl', 'set-sink-mute', sink, 'toggle']);
  },
});

// ── alarm (services/Alarm.qml, run through qmlSingleton in lock.ts) ──────────────
ipcHandler('alarm', {
  status: () => reply(`[Alarm] state=${Alarm.alarmState} ringAt=${Alarm.ringAt} error=${Alarm.lastError}`),
  sleep6: () => { Alarm.sleepChoice('6h', '', null); },
  sleep7: () => { Alarm.sleepChoice('7h', '', null); },
  sleep8: () => { Alarm.sleepChoice('8h', '', null); },
  set: (time) => { Alarm.setAlarm(time, null); },
  snooze: () => { Alarm.snoozeAlarm(null); },
  ritualStart: () => { Alarm.startRitual(null); },
  ritualTimeout: () => { Alarm.timeoutRitual(null); },
  ritualComplete: () => { Alarm.completeRitual(null); },
  forceDismiss: () => { Alarm.forceDismiss(null); },
});

// ── timeline (services/Timeline.qml) ────────────────────────────────────────────
ipcHandler('timeline', {
  start: (id) => { startBlock(id ?? ''); },
  end: (id, outcome) => { endBlock(id ?? '', outcome ?? ''); },
  lockout: (state) => { setLockout(state === 'on'); },
  extend: () => {}, // the port's view window is fixed (3 days back .. projection end)
  sleep: () => { runCli(['sleep']); },
  wake: () => { runCli(['wake']); },
  retime: (id, start, end) => { runCli(end ? ['retime', id!, '--start', start!, '--end', end] : ['retime', id!, '--start', start!]); },
  status: () => {
    const t = timeline.get();
    return JSON.stringify({ now: Core.toIso(t.nowMs), asleep: t.asleep, active: t.active ? t.active.id : null, pool: t.pool.length, waste_min: t.wasteMins, lockout: t.lockout, error: '' });
  },
});
ipcHandler('limbo', { screens: () => limboScreens() });
ipcHandler('notifications', {
  dump: () => JSON.stringify(centreItems(notif.get()).map((n: any) => ({ id: n.id, app: n.appName, summary: n.summary, body: n.body, urgency: n.urgency }))),
});

// ── GlobalShortcut { appid: "quickshell"; name } ─────────────────────────────────
// Hyprland binds `hl.dsp.global("quickshell:<name>")` (hypr/hyprland/keybinds.lua,
// custom/keybinds.lua, custom/pie_chord.lua) reach these.
const shortcut = (name: string, description: string, target: string, fn: string) =>
  globalShortcut(name, { description, onPressed: () => { console.log(`[shortcut] ${name}`); void callIpc(target, fn); } });
shortcut('volumeUp', 'Raise every local output by 5%', 'volume', 'up');
shortcut('volumeDown', 'Lower every local output by 5%', 'volume', 'down');
shortcut('snipOpen', 'Screen snip', 'snip', 'toggle');
shortcut('limboHoldShow', 'Show limbo dashboard while CTRL+ALT is held (screens follow left/right arrows)', 'limbo', 'holdShow');
shortcut('limboHoldHide', 'Hide limbo dashboard on CTRL+ALT release', 'limbo', 'holdHide');
shortcut('limboToggle', 'Toggle limbo dashboard', 'limbo', 'toggle');
shortcut('pieMenu', 'Pie menu at the cursor (left+right mouse chord)', 'pie', 'toggle');
shortcut('launcherToggle', 'Toggle the app launcher', 'launcher', 'toggle');
shortcut('workstationLauncherToggle', 'Toggle the workstation launcher', 'workstationLauncher', 'toggle');
shortcut('clipboardToggle', 'Toggle clipboard history', 'clipboard', 'toggle');
