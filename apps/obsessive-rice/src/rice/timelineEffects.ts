// The side effects of services/Timeline.qml, services/Workstations.qml and
// services/WasteMusic.qml that the port's read-only timeline.ts left to the QML
// shell. Without them, switching to the port would stop policy enforcement.
// user intent (Timeline.qml) -> a newly started block places the user in its
// enforced workspace/workstation, launches its auto-start actions, snapshots
// Anki, re-syncs the accessory monitor, and cues a sound; ending a block's
// planned time cues the break sound. Same run keys as the QML, so a reload or a
// re-tick never replays one.
// Every world-changing step goes through act()/dispatchLua(), so RICE_PORT_DRY_RUN=1
// only logs (`[effects] ...` lines are for the behaviour tests).
import { connect } from 'node:net';
import { join } from 'node:path';
import { DRY_RUN, machineGet, repoPath } from './env.ts';
import { act } from './stores.ts';
import { dispatchLua } from './hypr.ts';
import { policyFile, slotsFile } from './services.ts';
import { pauseFile } from './limbo.ts';
import { timeline, runAction, Core } from './timeline.ts';
import { playFile } from './sound.ts';
import { ipcHandler } from './ipc.ts';
import { isAnkiBlock } from './anki.ts';

const log = (s: string) => console.log('[effects] ' + s);
// Anki.beginBlock + Timeline.mergeAnkiSnapshot (block start snapshots) are not ported
// (docs/hc-behaviour.md); only logged so the tests see when the QML would ask.
let ankiStartRunKey = '';
function requestAnkiStart(b: any) {
  const a = b?.achievements?.anki;
  const hasStart = !!a && (a.start_captured_at || a.connected_at_start !== undefined || (a.decks || []).some((d: any) => d.start));
  if (!isAnkiBlock(b) || hasStart) return;
  const key = b ? b.id + ':' + String(b.started_at) : '';
  if (!key || key === ankiStartRunKey) return;
  ankiStartRunKey = key;
  log('anki start snapshot (not ported) ' + key);
}
const luaString = (v: unknown) => '"' + String(v).split('\\').join('\\\\').split('\n').join('\\n').split('"').join('\\"') + '"';
const dispatch = (lua: string) => {
  log('dispatch ' + lua);
  if (DRY_RUN && process.env.RICE_PORT_EFFECTS !== '1') return;
  dispatchLua(lua);
};

// ── sync-runtime.mjs (Timeline.runtimeSync / Workstations.slotSync) ───────────────
let syncProc: ReturnType<typeof Bun.spawn> | null = null;
const syncScript = join(repoPath, 'scripts/runtime/sync-runtime.mjs');
function syncRuntimePolicy(after?: () => void) {
  log('sync-runtime');
  if (DRY_RUN) { act('sync-runtime', ['/usr/bin/env', 'node', syncScript]); after?.(); return; }
  // `running = false; running = true`: restart a sync already in flight
  if (syncProc && syncProc.exitCode === null) syncProc.kill();
  const p = Bun.spawn(['/usr/bin/env', 'node', syncScript], { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' });
  syncProc = p;
  void p.exited.then((code) => { if (code === 0 && syncProc === p) after?.(); });
}

// ── run keys ────────────────────────────────────────────────────────────────────
let autoActionRunKey = '', activeSyncRunKey = '', policyFocusRunKey = '';
let workSoundRunKey = '', plannedEndRunKey = '';
const parseIsoToMins = (iso: any) => {
  const ms = Core.toMs(iso);
  return ms == null ? null : Math.round((ms - timeline.get().anchorMs) / 60000);
};
const activeBlockKey = () => { const b = timeline.get().active; return b ? b.id + ':' + String(b.started_at) : ''; };
const blockRunKey = (b: any) => {
  if (!b || !b.id) return '';
  const started = typeof b.started_at === 'number' ? b.started_at : parseIsoToMins(b.started_at);
  return b.id + ':' + String(started ?? '');
};
const paused = () => { const e = Number(pauseFile.get().data.paused_until_epoch || 0); return e > 0 && Date.now() < e * 1000; };

function policyNeedsMonitorCorrect(policy: any) {
  if (!policy || typeof policy !== 'object' || policy.mode === 'free') return false;
  const ws = policy.workspaces;
  if (ws && typeof ws === 'object' && (ws.ids || ws.workspaces || []).length > 0) return true;
  const st = policy.workstations;
  if (st && typeof st === 'object' && (st.ids || st.workstations || []).length > 0) return true;
  return policy.mode === 'limbo' || policy.mode === 'locked';
}

function policyFocusIdentity() {
  const p = policyFile.get().data;
  const source = p.policy_source || 'none';
  const id = p.active_timeblock_id || '';
  if (!source || source === 'none') return '';
  if (source === 'timeline') {
    const b = timeline.get().active;
    return b ? 'timeline:' + (id || b.id) + ':' + String(b.started_at) : '';
  }
  if (source === 'alarm') {
    const ids = p.policy && p.policy.workspaces ? p.policy.workspaces.ids || [] : [];
    return 'alarm:' + (id || 'daydone-alarm') + ':' + (ids.length ? String(ids[0]) : '');
  }
  if (source === 'timeline-fallback') return 'timeline-fallback:' + (id || 'timeline-fallback');
  return source + ':' + id;
}
function policyFocusLabel(identity: string) {
  if (!identity) return '';
  const projected = policyFile.get().data.active_timeblock_label;
  if (projected) return projected;
  if (identity.startsWith('alarm:')) return 'Day-done alarm';
  const b = timeline.get().active;
  if (identity.startsWith('timeline:') && b) return b.label || b.id;
  if (identity.startsWith('timeline-fallback')) return 'Timeline';
  return '';
}
function focusActivePolicyTarget() {
  if (paused()) return; // PolicyPause: no focus yanks while enforcement is suspended
  const key = policyFocusIdentity();
  if (!key) { policyFocusRunKey = ''; return; }
  if (key.startsWith('timeline:')) {
    const b = timeline.get().active;
    if (!policyNeedsMonitorCorrect(b && b.policy) && !policyNeedsMonitorCorrect(policyFile.get().data.policy)) return;
  }
  if (policyFocusRunKey === key) return;
  policyFocusRunKey = key;
  dispatch('obs.focus_runtime_policy_target(' + luaString(policyFocusLabel(key)) + ')');
}
function runAutoActions() {
  const b = timeline.get().active;
  if (!b) { autoActionRunKey = ''; return; }
  const key = activeBlockKey();
  if (autoActionRunKey === key) return;
  autoActionRunKey = key;
  for (const a of b.actions || []) if (a.auto_start || a.launch_on_start) { log('auto action ' + (a.id ?? a.label ?? a.command)); runAction(a); }
}
const dispatchAccessorySync = () => dispatch('obs.sync_accessory_targets()');

// ── sounds (rice.env RICE_SOUNDS_DIR) ───────────────────────────────────────────
const soundsDir = machineGet('RICE_SOUNDS_DIR');
const workSlot = { proc: null as any }, breakSlot = { proc: null as any };
function maybePlayWorkSound() {
  const b = timeline.get().active;
  if (!b || !b.policy || b.policy.mode !== 'locked') return;
  const key = blockRunKey(b);
  if (!key || key === workSoundRunKey) return;
  workSoundRunKey = key;
  if (soundsDir) playFile(soundsDir + '/static_audio_alert-work.wav', 1, workSlot);
}
function maybePlayPlannedEndSound() {
  const t = timeline.get(), b = t.active;
  if (!b || b.started_at == null || !(b.planned_min > 0)) return;
  if (t.nowMins < b.started_at + b.planned_min) return;
  const key = blockRunKey(b);
  if (!key || key === plannedEndRunKey) return;
  plannedEndRunKey = key;
  if (soundsDir) playFile(soundsDir + '/static_audio_alert-short-break.wav', 1, breakSlot);
}

// ── wiring ──────────────────────────────────────────────────────────────────────
let lastActive = activeBlockKey();
let lastNowMins = timeline.get().nowMins;
let lastFocusKey = '';
let lastAccessoryToken = '';
let pauseWasActive = false;
function onActiveChanged() {
  const key = activeBlockKey();
  if (activeSyncRunKey !== key) { activeSyncRunKey = key; syncRuntimePolicy(() => { focusActivePolicyTarget(); runAutoActions(); }); }
  requestAnkiStart(timeline.get().active);
  dispatchAccessorySync();
  maybePlayWorkSound();
}
function onPolicyMaybeChanged() {
  const fk = policyFocusIdentity();
  if (fk !== lastFocusKey) { lastFocusKey = fk; focusActivePolicyTarget(); }
  const p = policyFile.get().data.policy;
  const token = JSON.stringify(p ? p.workspaces : null) + ':' + String(paused());
  if (token !== lastAccessoryToken) {
    lastAccessoryToken = token;
    dispatchAccessorySync();
    const now = paused();
    if (pauseWasActive && !now) { policyFocusRunKey = ''; focusActivePolicyTarget(); }
    pauseWasActive = now;
  }
}

export function startTimelineEffects() {
  // Component.onCompleted: syncRuntimePolicy(); requestAnkiStartForActive()
  activeSyncRunKey = lastActive;
  syncRuntimePolicy(() => { focusActivePolicyTarget(); runAutoActions(); });
  requestAnkiStart(timeline.get().active);
  // onActiveChanged compares the block object; a new started_at counts as a new block
  timeline.subscribe(() => {
    const t = timeline.get();
    const k = activeBlockKey();
    if (k !== lastActive) { lastActive = k; onActiveChanged(); }
    if (t.nowMins !== lastNowMins) { lastNowMins = t.nowMins; maybePlayPlannedEndSound(); }
    onPolicyMaybeChanged();
    wasteMusic.update();
  });
  policyFile.subscribe(onPolicyMaybeChanged);
  pauseFile.subscribe(onPolicyMaybeChanged);
  // Workstations.qml slotsFile onFileChanged -> slotSync
  let slotsSeen = JSON.stringify(slotsFile.get().data);
  slotsFile.subscribe(() => {
    const now = JSON.stringify(slotsFile.get().data);
    if (now !== slotsSeen) { slotsSeen = now; syncRuntimePolicy(); }
  });
  onPolicyMaybeChanged();
  maybePlayWorkSound();
  wasteMusic.update();
}

// ── WasteMusic.qml ──────────────────────────────────────────────────────────────
// user intent -> on a lockout day, sitting in waste plays Balatro's tracks low,
// shuffled, on repeat; stops when a block starts or lockout goes off. Fade in 3 s,
// out 10 s; never start on a blip (held 2 s).
const wasteMusic = (() => {
  const enabled = machineGet('RICE_BALATRO_DIR') !== '';
  const volume = Number(machineGet('RICE_WASTE_MUSIC_VOLUME', '25')) || 25;
  const sockPath = join(process.env.XDG_RUNTIME_DIR || '/tmp', 'rice-waste-music.sock');
  let wanted = false, gain = 0, player: ReturnType<typeof Bun.spawn> | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let fade: ReturnType<typeof setInterval> | null = null, fading = false;
  let sock: ReturnType<typeof connect> | null = null, sockOk = false, retry: ReturnType<typeof setInterval> | null = null;
  const wasteNow = () => {
    const t = timeline.get();
    return enabled && t.loaded && !t.asleep && !t.active && t.lockout; // Timeline.wasteLocked
  };
  const playing = () => !!player && player.exitCode === null;
  const push = () => { if (sockOk && sock) sock.write(JSON.stringify({ command: ['set_property', 'volume', Math.round(gain * 10) / 10] }) + '\n'); };
  const connectSock = () => {
    if (sockOk || !playing()) return;
    const s = connect(sockPath);
    s.on('connect', () => { sock = s; sockOk = true; if (retry) { clearInterval(retry); retry = null; } push(); });
    s.on('error', () => {});
    s.on('close', () => { if (sock === s) { sock = null; sockOk = false; } });
  };
  const start = () => {
    if (playing()) return;
    log('waste music play');
    if (DRY_RUN) { act('waste music', [join(repoPath, 'scripts/runtime/waste-music.sh'), 'play', '0']); return; }
    player = Bun.spawn([join(repoPath, 'scripts/runtime/waste-music.sh'), 'play', '0'], { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' });
    const me = player;
    void me.exited.then(() => { if (player === me) { gain = 0; sockOk = false; sock?.destroy(); sock = null; } });
    if (!retry) retry = setInterval(connectSock, 150);
  };
  process.on('exit', () => { try { player?.kill(); } catch {} });
  const stopPlayer = () => { log('waste music stop'); player?.kill(); player = null; sock?.destroy(); sock = null; sockOk = false; gain = 0; };
  const animate = (to: number, ms: number) => {
    if (fade) clearInterval(fade);
    const from = gain, t0 = Date.now(), dur = Math.max(1, ms);
    fading = true;
    fade = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / dur);
      gain = from + (to - from) * (-(Math.cos(Math.PI * k) - 1) / 2); // Easing.InOutSine
      push();
      if (k >= 1) { clearInterval(fade!); fade = null; fading = false; if (!wanted) stopPlayer(); }
    }, 100);
  };
  const sync = () => {
    if (wanted) { start(); animate(volume, 3000 * Math.max(0, 1 - gain / volume)); }
    else if (playing()) animate(0, Math.max(1, 10000 * Math.min(1, gain / volume)));
  };
  setInterval(() => { if (playing() && !wanted && !fading) sync(); }, 1000).unref?.();
  return {
    update() {
      const now = wasteNow();
      if (!now) {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        if (wanted) { wanted = false; sync(); }
      } else if (!wanted && !holdTimer) {
        holdTimer = setTimeout(() => { holdTimer = null; if (wasteNow() && !wanted) { wanted = true; sync(); } }, 2000);
      }
    },
    status: () => `enabled=${enabled} wanted=${wanted} anim=${fading} wasteLocked=${wasteNow()} playing=${playing()} gain=${gain.toFixed(1)} socket=${sockOk}`,
  };
})();

ipcHandler('wastemusic', { status: () => wasteMusic.status() });
