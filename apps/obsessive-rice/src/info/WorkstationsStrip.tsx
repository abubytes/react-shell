// modules/infoBar/WorkstationsStrip.qml + WorkstationDetailPopover.qml.
// The 50px column at the right of the InfoBar, top to bottom: lock (with the
// ActivityWatch red dot), low-Discord colour block, day stats (waste, waste %, slept,
// awake), bell, voicemail inbox, then one square per workstation.
// user intent (QML) -> a workstation the running locked block excludes is hidden
// (Timeline.allowedWorkstationIds, kept through inter-block limbo); one the workspace
// policy forbids is greyed with a slash and not clickable; each square shows today's
// real time from ActivityWatch; SUPER+Tab shows live step badges; hover shows the
// workstation's project card on the left.
import { useState } from 'react';
import { Pressable, ScrollView, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { join } from 'node:path';
import { C, F, S, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { Hover } from '../ui/HoverPopup.tsx';
import { iconsPath, statePath, repoPath } from '../rice/env.ts';
import { act, jsonFile } from '../rice/stores.ts';
import { dispatchLua } from '../rice/hypr.ts';
import { timeline } from '../rice/timeline.ts';
import { slotsFile, workstationsFile, policyFile, workspaceAllowed, type Workstation } from '../rice/services.ts';
import { awActivity, formatForWorkstation } from '../rice/awActivity.ts';
import { BellRow, InboxRow } from '../popups/NotiCenter.tsx';
import { Duration } from '../rice/painter.ts';
import { lifeFile, matchesW, projectSlugsFor } from './TaskList.tsx';
import { readFileSync } from 'node:fs';
import { ticker } from '../rice/stores.ts';

const cycleFile = jsonFile(join(statePath, 'runtime/workstation-cycle.json'), { active: false, cursor: 0, order: [] as string[] });
const pauseFile = jsonFile(join(statePath, 'policy-pause.json'), { paused_until: null as string | null, paused_until_epoch: 0 });

// LowDiscord.qml: three small files in /tmp written by low_discord.py and the numpad.
const readFlag = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
function parseLevel(raw: string): number {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(%|lufs|db)?\s*$/i.exec(raw || '');
  if (!m) return -45;
  const v = parseFloat(m[1]!);
  const unit = (m[2] || '').toLowerCase();
  if (v <= 0 && unit !== '%') return Math.max(-60, v);
  if (v > 0 && v <= 100 && (unit === '' || unit === '%')) return Math.max(-60, Math.round((-23 + 60 * Math.log10(v / 100)) * 10) / 10);
  return -45;
}
const env = process.env;
const lowDiscord = ticker(() => ({
  active: readFlag(env.LOW_DISCORD_STATE_FILE || '/tmp/low-discord-active').trim() === '1',
  muted: readFlag(env.DISCORD_MUTE_FILE || '/tmp/discord-mute').trim() === '1',
  level: parseLevel(readFlag(env.LOW_DISCORD_LEVEL_FILE || '/tmp/low-discord')),
}), 1000);

/** Timeline.allowedWorkstationIds: null = no filter. */
function allowedWorkstationIds(tl: any, paused: boolean, all: Workstation[]): string[] | null {
  if (paused) return null;
  const active = tl.active;
  let relevant: any = null;
  if (active?.policy?.mode === 'locked') relevant = active;
  else {
    const dayOpen = tl.loaded && !tl.asleep;
    const wasteLocked = dayOpen && !active && tl.lockout;
    const limbo = active?.policy?.mode === 'limbo';
    if (wasteLocked || limbo) {
      let bestEnd = -Infinity;
      for (const b of tl.blocks) {
        if (b?.policy?.mode !== 'locked' || b.ended_at == null) continue;
        if (Number(b.ended_at) > bestEnd) { bestEnd = Number(b.ended_at); relevant = b; }
      }
    }
  }
  const policy = relevant?.policy;
  if (!policy || policy.mode !== 'locked') return null;
  const clause = policy.workstations;
  const ids = clause && (clause.ids || clause.workspaces || clause.workstations);
  if (!ids || !ids.length) return null;
  const list = ids.map(String);
  if (clause.mode !== 'exclude') return list;
  return all.map((w) => w.id).filter((id) => !list.includes(id));
}

function FieldRow({ label, value, color = C.text }: { label: string; value: string; color?: string }) {
  if (!value) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ width: 76, alignItems: 'flex-end' }}><T color={C.subtext} family={F.mono} size={F.small}>{label}</T></View>
      <View style={{ flex: 1 }}><T color={color} family={F.mono} size={F.small} lines={2}>{value}</T></View>
    </View>
  );
}

/** WorkstationDetailPopover.qml */
function DetailPopover({ w }: { w: Workstation & Record<string, any> }) {
  const life = useStore(lifeFile, (s) => s.data);
  const tracked = useStore(slotsFile, (s) => Number(s.data.activity_seconds?.[w.id] ?? 0));
  const slugs = projectSlugsFor(w);
  const linked = slugs.length > 0;
  const tasks = (life.tasks ?? []).filter((t: any) => matchesW(t, w));
  const project = (life.projects ?? []).find((p: any) => slugs.includes(String(p?.slug ?? '').trim().toLowerCase())) ?? null;
  const val = (v: unknown) => (v == null ? '' : String(v).trim());
  const count = (st: string) => tasks.filter((t: any) => val(t?.status).toLowerCase() === st).length;
  const summary = () => {
    if (!tasks.length) return '0';
    const parts = [];
    if (count('in progress')) parts.push(count('in progress') + ' doing');
    if (count('todo')) parts.push(count('todo') + ' todo');
    if (count('blocked')) parts.push(count('blocked') + ' blocked');
    return tasks.length + (parts.length ? ' (' + parts.join(', ') + ')' : '');
  };
  const ids = project && Array.isArray(project.client_ids) ? project.client_ids : [];
  const client = ids.length === 0 ? '' : ids.length === 1 ? '1 relation' : ids.length + ' relations';
  const rate = !project || project.rate == null ? '' : project.rate + (val(project.rate_type) ? ' / ' + val(project.rate_type) : '');
  const trackedText = Number.isFinite(tracked) && tracked > 0
    ? String(Math.floor(tracked / 3600)).padStart(2, '0') + ':' + String(Math.floor(tracked / 60) % 60).padStart(2, '0') : '';
  const gen = (life as any).generated_at ? 'synced ' + (life as any).generated_at : '';
  return (
    <View style={{ width: 360, gap: 7 }}>
      <T color={C.text} family={F.mono} size={F.large} weight="bold" lines={2}>{val(w.label) || val(w.id) || 'workstation'}</T>
      <View style={{ height: 1, backgroundColor: C.overlay }} />
      <FieldRow label="kind" value={val(w.kind)} />
      <FieldRow label="project" value={linked ? slugs[0]! : 'not linked'} color={linked ? C.blue : C.muted} />
      <FieldRow label="project" value={val(project?.name)} />
      <FieldRow label="status" value={val(project?.status)} color={C.green} />
      <FieldRow label="tasks" value={linked ? summary() : ''} color={tasks.length ? C.text : C.subtext} />
      <FieldRow label="client" value={client} />
      <FieldRow label="deadline" value={val(project?.deadline)} color={C.orange} />
      <FieldRow label="rate" value={rate} />
      <FieldRow label="payment" value={val(project?.payment_status)} />
      <FieldRow label="tracked" value={trackedText} color={C.teal} />
      <FieldRow label="sync" value={gen} color={C.subtext} />
    </View>
  );
}

function WSBlock({ w, on, ok, size }: { w: Workstation & Record<string, any>; on: boolean; ok: boolean; size: number }) {
  const cyc = useStore(cycleFile, (s) => s.data);
  const time = useStore(awActivity, (s) => formatForWorkstation(s.secondsByLabel, w));
  const [hov, setHov] = useState(false);
  const order: string[] = cyc.order || [];
  const n = order.length;
  const idx = order.indexOf(w.id);
  const inCycle = cyc.active === true && idx >= 0;
  const previewed = cyc.active === true && cyc.cursor >= 0 && cyc.cursor < n && order[cyc.cursor] === w.id;
  const fwd = n && idx >= 0 ? (((idx - cyc.cursor) % n) + n) % n : 0;
  const steps = !cyc.active || !n || idx < 0 ? 0 : fwd <= n / 2 ? fwd : fwd - n;
  const themed = !!w.theme?.color;
  const theme = w.theme?.color || C.accent;
  const bg = !ok ? 'rgba(0,0,0,0.38)' : on ? (themed ? withAlpha(theme, 0.35) : C.surface) : hov ? C.overlay : 'transparent';
  const bc = previewed ? C.accent : inCycle ? C.subtext : !ok ? C.muted : on ? theme : 'transparent';
  const bw = previewed ? 2 : inCycle || !ok ? 1 : on ? 1 : 0;
  return (
    <Hover side="leftInScreen" widthHint={360} openMs={120} closeMs={0} disabled={!ok} popup={() => <DetailPopover w={w} />}>
      <Pressable
        onPress={() => ok && dispatchLua(`obs.focus_workstation("${w.id}", "${(w.label || w.id).replace(/"/g, '\\"')}")`)}
        onHoverChange={(h) => setHov(ok && h)}
        style={{ width: size, height: size, backgroundColor: bg, borderWidth: bw, borderColor: bc, alignItems: 'center', justifyContent: 'center' }}
      >
        <View style={{ width: size - 4, alignItems: 'center', gap: 2 }}>
          <T color={!ok ? C.muted : on ? C.text : C.subtext} family={F.mono} size={F.small} weight={on ? 'bold' : 'normal'} lines={1} style={{ opacity: ok ? 1 : 0.58, width: size - 4, textAlign: 'center' }}>{w.label || w.id}</T>
          <T color={ok ? C.subtext : C.muted} family={F.mono} size={9} lines={1} aa="subpixel" style={{ opacity: ok ? 1 : 0.48, width: size - 4, textAlign: 'center' }}>{time}</T>
        </View>
        {inCycle && !previewed ? (
          <View style={{ position: 'absolute', top: 2 - bw, right: 2 - bw, height: 13, minWidth: 13, paddingHorizontal: 4, borderRadius: 6.5, backgroundColor: C.surface, borderWidth: 1, borderColor: steps < 0 ? C.blue : C.subtext, alignItems: 'center', justifyContent: 'center' }}>
            <T color={steps < 0 ? C.blue : C.text} family={F.mono} size={9} weight="bold">{(steps < 0 ? '−' : '') + Math.abs(steps)}</T>
          </View>
        ) : null}
        {!ok ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: (size * (1 - 1.35)) / 2 - bw, top: size / 2 - bw, width: size * 1.35, height: 1, backgroundColor: C.muted, opacity: 0.9, transform: { rotateDeg: -35 } }} />
        ) : null}
        <View style={{ position: 'absolute', left: -bw, right: -bw, bottom: -bw, height: 1, backgroundColor: C.overlay }} />
      </Pressable>
    </Hover>
  );
}

function TipRow({ height, tip, width, onPress, bg, children }: { height: number; tip: string; width: number; onPress: () => void; bg?: (hov: boolean) => string; children?: React.ReactNode }) {
  const [hov, setHov] = useState(false);
  return (
    <Hover side="leftInScreen" widthHint={width} openMs={200} closeMs={0} popup={() => <T color={C.subtext} family={F.mono} size={F.small}>{tip}</T>}>
      <Pressable onPress={onPress} onHoverChange={setHov} style={{ width: S.infoBarStripWidth, height, alignItems: 'center', justifyContent: 'center', backgroundColor: bg ? bg(hov) : hov ? C.overlay : 'transparent' }}>
        {children}
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />
      </Pressable>
    </Hover>
  );
}

export function WorkstationsStrip({ height, activeId }: { height: number; activeId: string }) {
  const tl = useStore(timeline);
  const list = useStore(workstationsFile, (s) => s.data.workstations);
  const slots = useStore(slotsFile, (s) => s.data);
  const policy = useStore(policyFile, (s) => s.data.policy);
  const paused = useStore(pauseFile, (s) => Number(s.data.paused_until_epoch) > 0 && Date.now() < Number(s.data.paused_until_epoch) * 1000);
  const ld = useStore(lowDiscord);
  const aw = useStore(awActivity, (s) => s.serverReachable + ':' + s.watcherAlive);
  const [lockHov, setLockHov] = useState(false);
  // Workstations.sortedWorkstations: slotted first by slot, then by activity.
  const slotOf = (id: string) => {
    const a = slots.assignments.find((x) => x.workstation_id === id);
    return a ? Number(a.slot) : null;
  };
  const sorted = list
    .map((w, i) => ({ w, i, slot: slotOf(w.id), act: Number(slots.activity_seconds?.[w.id] ?? 0) }))
    .sort((l, r) => (l.slot != null) !== (r.slot != null) ? (l.slot != null ? -1 : 1) : l.slot != null ? l.slot - r.slot! || l.i - r.i : r.act - l.act || l.i - r.i)
    .map((x) => x.w);
  const allowedIds = allowedWorkstationIds(tl, paused, list);
  const visible = allowedIds ? sorted.filter((w) => allowedIds.includes(String(w.id))) : sorted;
  const allowed = (w: Workstation) => {
    if (!Number.isFinite(Number(w.decade))) return false;
    for (let i = 0; i < 10; i++) if (workspaceAllowed(policy, Number(w.decade) + i)) return true;
    return false;
  };
  const [serverOk, watcherOk] = aw.split(':').map((x) => x === 'true');
  const awBroken = !serverOk || !watcherOk;
  const awakeMs = tl.asleep || tl.lastWakeMs < 0 ? -1 : tl.nowMs - tl.lastWakeMs;
  const stats = [
    { v: Duration.mins(tl.wasteSinceWakeMins), c: C.red },
    { v: awakeMs > 0 ? String(Math.min(99, Math.round((tl.wasteSinceWakeMins * 60000) / awakeMs * 100))).padStart(2, '0') + '%' : '--%', c: C.red },
    { v: tl.lastSleptMins < 0 ? '--:--' : Duration.mins(tl.lastSleptMins), c: C.blue },
    { v: awakeMs < 0 ? '--:--' : Duration.mins(awakeMs / 60000), c: C.green },
  ];
  const sep = <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay }} />;
  const W = S.infoBarStripWidth;
  void repoPath;
  return (
    <View style={{ width: W, height }}>
      <Hover side="leftInScreen" widthHint={160} openMs={200} closeMs={0} popup={() => <T color={C.subtext} family={F.mono} size={F.small}>lock screen</T>}>
        <Pressable onPress={() => act('session lock', ['loginctl', 'lock-session'])} onHoverChange={setLockHov}
          style={{ width: W, height: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: lockHov ? C.overlay : 'transparent' }}>
          <TintIcon src={`${iconsPath}lock.svg`} color={lockHov ? C.text : C.subtext} size={12} />
          {sep}
        </Pressable>
      </Hover>
      {awBroken ? (
        <View style={{ position: 'absolute', left: 4, top: 3, width: 12, height: 12, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
          <Hover side="leftInScreen" widthHint={280} openMs={200} closeMs={0} popup={() => (
            <View style={{ gap: 4 }}>
              <T color={C.text} family={F.mono} size={F.small} weight="bold">aw-watcher-window-wayland</T>
              <T color={C.subtext} family={F.mono} size={F.small}>{!serverOk ? 'aw-server-rust unreachable (zellij aw-watchers session likely not running — start.sh)' : 'no recent events — watcher stalled or zellij aw-watchers session is down'}</T>
            </View>
          )}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.red }} />
          </Hover>
        </View>
      ) : null}
      <TipRow height={18} width={180} onPress={() => act('low discord toggle', ['python3', join(repoPath, 'scripts/runtime/low_discord.py'), 'toggle'])}
        tip={(ld.muted ? 'discord MUTED (numpad −)' : ld.active ? 'discord low · ' + ld.level + ' LUFS' : 'discord normal') + (ld.muted ? '' : ' (G4)')}
        bg={() => (ld.muted ? '#5a2329' : ld.active ? '#3e4a63' : C.blue)} />
      {stats.map((s, i) => (
        <View key={i} style={{ height: 20, alignItems: 'center', justifyContent: 'center' }}>
          <T color={s.c} family={F.mono} size={11} weight="bold" aa="subpixel">{s.v}</T>
          {sep}
        </View>
      ))}
      <BellRow width={W} />
      <InboxRow width={W} />
      <ScrollView style={{ width: W, flex: 1 }}>
        {visible.map((w) => <WSBlock key={w.id} w={w} on={w.id === activeId} ok={allowed(w)} size={W} />)}
      </ScrollView>
    </View>
  );
}
