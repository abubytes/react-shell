// services/Anki.qml (the cache + refresh + status) and BlockPlan.qml (the block's study
// target). scripts/anki/sync.py refresh reads AnkiConnect and rewrites state/anki.json;
// it runs at start and every 30 s while something on screen reads it, like the QML.
// Not ported: block start/end snapshots (Timeline's Anki merge) and live throughput.
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createStore, every } from '@react-shell/services';
import { repoPath, statePath } from './env.ts';
import { jsonFile, runCmd } from './stores.ts';
import { timeline } from './timeline.ts';

const cachePath = join(statePath, 'anki.json');
export const ankiFile = jsonFile(cachePath, { version: 1, generated_at: '', source: {} as any, connection: {} as any, summary: {} as any, decks: [] as any[], active_block: null as any });
export const ankiBusy = createStore({ busy: false, lastError: '' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export async function ankiRefresh() {
  if (ankiBusy.get().busy) return false;
  ankiBusy.set({ busy: true, lastError: '' });
  const env = process.env;
  const cmd = [env.ANKI_PYTHON || '/usr/bin/python3', join(repoPath, 'scripts/anki/sync.py'), 'refresh', '--out', cachePath, '--targets-dir', env.ANKI_TARGETS_DIR || join(env.HOME || homedir(), 'GoogleDrive/anki-planning'), '--goal-source', env.ANKI_GOAL_SOURCE || 'target_file', '--date', today()];
  if (env.RICE_PORT_NO_ANKI === '1') { ankiBusy.set({ busy: false, lastError: '' }); return true; }
  await runCmd(cmd, { timeoutMs: 60_000 });
  ankiBusy.set({ busy: false, lastError: '' });
  return true;
}
export const ankiRefresher = createStore({}, () => { void ankiRefresh(); return every(() => void ankiRefresh(), 30_000); }, 2000);

export function ankiView() {
  const d = ankiFile.get().data;
  const { busy, lastError } = ankiBusy.get();
  const source = d.source ?? {}, connection = d.connection ?? {}, summary = d.summary ?? {};
  const decks: any[] = d.decks ?? [];
  const connected = !!connection.ankiconnect_ok;
  const noTargets = !!source.no_targets;
  const hasErrors = !!lastError || !!source.error || !!connection.error;
  let statusText: string;
  if (busy) statusText = 'syncing anki';
  else if (lastError) statusText = lastError;
  else if (source.error) statusText = 'anki target error';
  else if (noTargets) statusText = 'no daily anki target';
  else if (!connected) statusText = 'anki offline';
  else {
    const total = Number(summary.total_decks ?? decks.length), done = Number(summary.complete_decks ?? 0);
    statusText = `${done}/${total} decks  ${Number(summary.new_remaining ?? 0)}n ${Number(summary.learning_remaining ?? 0)}l ${Number(summary.review_due_remaining ?? 0)}r`;
  }
  return { source, connection, summary, decks, connected, noTargets, hasErrors, statusText, busy };
}

// ── Timeline.isAnkiBlock ──
const integration = (b: any) => { const v = b?.integrations?.anki; if (v === false) return 'disabled'; if (v === true) return 'enabled'; if (v && typeof v === 'object') return v.enabled === false ? 'disabled' : 'enabled'; return 'unset'; };
const hasAnkiAction = (b: any) => (b?.actions || []).some((a: any) => String(a.id ?? '').toLowerCase() === 'anki' || String(a.command ?? '').toLowerCase().includes('anki'));
const policyStudying = (p: any) => { const w = p && typeof p === 'object' ? p.workstations : null; if (!w || typeof w !== 'object' || w.mode === 'exclude') return false; return (w.ids || w.workstations || []).includes('studying'); };
export function isAnkiBlock(b: any) { if (!b) return false; const i = integration(b); if (i === 'disabled') return false; if (i === 'enabled') return true; return hasAnkiAction(b) || policyStudying(b.policy); }

// ── BlockPlan.qml ──
export function blockPlan() {
  const tl = timeline.get();
  const a = ankiView();
  const liveTodayReps = Number(a.summary.today_reps || 0);
  const active = tl.active;
  let planBlock: any = null;
  if (active && active.anki_target && isAnkiBlock(active)) planBlock = active;
  else {
    let bestEnd = -Infinity;
    for (const b of tl.blocks.filter((x: any) => x.ended_at != null || x.escaped)) {
      if (b.escaped || !b.anki_target || !isAnkiBlock(b) || !b.achievements?.anki) continue;
      const e = Number(b.ended_at || 0);
      if (e >= bestEnd) { bestEnd = e; planBlock = b; }
    }
  }
  const planIsLive = !!(planBlock && planBlock.started_at != null && planBlock.ended_at == null);
  const hasActivePlan = !!(active && active.anki_target && isAnkiBlock(active));
  const startReps = (b: any) => Number(b?.achievements?.anki?.summary_start?.today_reps || 0);
  const doneReps = (b: any, live: boolean) => Math.max(0, (live ? liveTodayReps : Number(b?.achievements?.anki?.summary_end?.today_reps || 0)) - startReps(b));
  const liveCounts = (name: string) => a.decks.find((d) => d && d.name === name)?.counts || null;
  const frozenEnd = (b: any, name: string) => (Array.isArray(b?.achievements?.anki?.decks) ? b.achievements.anki.decks : []).find((d: any) => d && d.name === name)?.end || null;
  let plan: any = null;
  const t = planBlock && planBlock.anki_target;
  if (t && typeof t === 'object') {
    if (t.reps != null) {
      const target = Number(t.reps) || 0, done = doneReps(planBlock, planIsLive), miss = Math.max(0, target - done);
      plan = { kind: 'reps', target, done, miss, met: miss === 0, live: planIsLive };
    } else if (t.decks && typeof t.decks === 'object') {
      const out: any[] = [];
      let total = 0;
      for (const name of Object.keys(t.decks)) {
        const tg = t.decks[name] || {};
        const c = planIsLive ? liveCounts(name) : frozenEnd(planBlock, name);
        if (!c) { out.push({ name, missing: true, miss: 0, met: false }); continue; }
        const newOver = tg.new != null ? Math.max(0, Number(c.new || 0) - Number(tg.new || 0)) : 0;
        const learnLeft = tg.learning != null ? Math.max(0, Number(c.learning || 0) - Number(tg.learning || 0)) : 0;
        const revLeft = tg.review_due != null ? Math.max(0, Number(c.review_due || 0) - Number(tg.review_due || 0)) : 0;
        const dm = newOver + learnLeft + revLeft;
        total += dm;
        out.push({ name, newOver, learnLeft, revLeft, miss: dm, met: dm === 0 });
      }
      plan = { kind: 'decks', decks: out, miss: total, met: total === 0, live: planIsLive };
    }
  }
  return { planBlock, planIsLive, hasActivePlan, plan };
}
export const fmtReps = (plan: any) => (!plan || plan.kind !== 'reps' ? '' : plan.met ? `${plan.done}/${plan.target} reps  met` : `${plan.done}/${plan.target} reps  (${plan.miss} to go)`);
