// modules/workstationLauncher/WorkstationLauncher.qml: Super+W two-pane master/detail.
//   LEFT : filterable rail of workstations (name · range · slot · time today · tasks), and
//          after them the windows matching the query (app / class / title / special name).
//   RIGHT: the selected workstation: header, niceties strip (zellij MOCK + project and task
//          summary), its 10 workspaces with the icons of what runs in each, a short task list.
// user intent -> Super+W reveals instantly on the ACTIVE monitor (never the 640 px info
// strip: fall back to main), the card is a movable float (drag the title bar, position
// kept and clamped), keys go straight to the search box, a click elsewhere hides it.
// Strategy here: one surface per non-info screen stays mapped; closed it draws nothing, so
// its input region is empty (click-through). Workspace, workstation and window jumps go to
// Lua (obs.focus_workspace / focus_workstation / focus_window), which owns the policy check.
import { useEffect, useRef, useState } from 'react';
import { Image, Input, Pressable, ScrollView, Surface, Text, View } from '@react-shell/core';
import { createStore, useApps, useStore, type AppEntry } from '@react-shell/services';
import { C, F, S } from '../theme.ts';
import { iconsPath, shellPath } from '../rice/env.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { dispatchLua, hypr, type HClient } from '../rice/hypr.ts';
import { ipcHandler } from '../rice/ipc.ts';
import { qtIconPath } from '../rice/icons.ts';
import { baseWorkspace, monitorNameForRole, policyFile, slotsFile, workspaceAllowed, workstationForWorkspace, workstationsFile, type Workstation } from '../rice/services.ts';
import { awActivity, formatForWorkstation } from '../rice/awActivity.ts';
import { lifeFile, matchesW, projectSlugsFor } from '../info/TaskList.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { existsSync } from 'node:fs';

const WS = loadQmlJs<any>(`${shellPath}/services/workspaceSlots.js`);
const CARD_W = 940;
const CARD_H = 668;

interface LState { open: boolean; screen: string; query: string; selected: number; x: number; y: number; placed: boolean }
const ui = createStore<LState>({ open: false, screen: '', query: '', selected: 0, x: 0, y: 0, placed: false });
const patch = (p: Partial<LState>) => ui.set({ ...ui.get(), ...p });

// Workstations.qml helpers
const luaString = (v: unknown) => '"' + String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/"/g, '\\"') + '"';
const slotFor = (id: string) => {
  const a = slotsFile.get().data.assignments.find((x) => x.workstation_id === id);
  const n = a ? Number(a.slot) : NaN;
  return Number.isFinite(n) ? n : null;
};
function sortedList(): Workstation[] {
  const list = workstationsFile.get().data.workstations as Workstation[];
  const act = slotsFile.get().data.activity_seconds || {};
  return list
    .map((w, index) => ({ w, index, slot: slotFor(w.id), activity: Number(act[w.id]) || 0 }))
    .sort((l, r) => {
      const la = l.slot !== null;
      const ra = r.slot !== null;
      if (la !== ra) return la ? -1 : 1;
      if (la) return l.slot! - r.slot! || l.index - r.index;
      return r.activity - l.activity || l.index - r.index;
    })
    .map((e) => e.w);
}
function slotPresentation(w: Workstation | null, slot: number) {
  const entry = WS.slotAt(w ? w.workspaces : null, slot);
  const icon = WS.resolveIcon((entry && (entry.image || entry.icon)) || '', iconsPath);
  return { label: String(entry.label || ''), iconPrimary: String(icon.primary || ''), iconFallback: String(icon.fallback || ''), tint: WS.shouldTint(entry) as boolean };
}
const slotNamesHay = (w: Workstation) => { let b = ''; for (let i = 1; i <= 10; i++) { const l = slotPresentation(w, i).label; if (l) b += ' ' + l; } return b; };
const stationAllowed = (w: Workstation) => {
  const d = Number(w.decade);
  if (!Number.isFinite(d)) return false;
  const pol = policyFile.get().data;
  for (let i = 0; i < 10; i++) if (workspaceAllowed(pol, d + i)) return true;
  return false;
};
const activateStation = (w: Workstation) => {
  if (!stationAllowed(w) || !w.id) return;
  dispatchLua(`obs.focus_workstation(${luaString(w.id)}, ${luaString(w.label || w.id)})`);
};

// class -> desktop-entry name / icon (DesktopEntries.heuristicLookup stand-in: desktop id,
// then its last dotted part, then the entry name, case-insensitive).
let appsRef: readonly AppEntry[] = [];
const entryCache = new Map<string, AppEntry | null>();
function entryFor(cls: string): AppEntry | null {
  if (!cls) return null;
  const hit = entryCache.get(cls);
  if (hit !== undefined) return hit;
  const stable = cls.replace(/\._[0-9a-f]{8,}$/i, '').toLowerCase();
  const id = (a: AppEntry) => a.id.replace(/\.desktop$/, '').toLowerCase();
  const e = appsRef.find((a) => id(a) === stable) ?? appsRef.find((a) => id(a).split('.').pop() === stable.split('.').pop()) ?? appsRef.find((a) => a.name.toLowerCase() === stable) ?? null;
  if (appsRef.length) entryCache.set(cls, e);
  return e;
}
const appNameFor = (cls: string) => entryFor(cls)?.name || cls.replace(/\._[0-9a-f]{8,}$/i, '');
const iconCache = new Map<string, string>();
function iconFor(cls: string) {
  if (!cls) return '';
  const hit = iconCache.get(cls);
  if (hit !== undefined) return hit;
  const url = qtIconPath(cls) || qtIconPath(cls.toLowerCase()) || qtIconPath(entryFor(cls)?.icon || '') || qtIconPath('application-x-executable');
  if (appsRef.length) iconCache.set(cls, url);
  return url;
}

function statusColor(s: unknown) {
  const v = String(s || '').toLowerCase();
  return v === 'in progress' ? C.blue : v === 'done' ? C.green : v === 'blocked' ? C.red : v === 'todo' ? C.subtext : C.muted;
}
function taskSummary(ts: any[]) {
  if (!ts.length) return 'no tasks';
  const by: Record<string, number> = {};
  for (const t of ts) { const s = String(t?.status || '').toLowerCase(); by[s] = (by[s] || 0) + 1; }
  const parts: string[] = [];
  if (by['in progress']) parts.push(by['in progress'] + ' doing');
  if (by['todo']) parts.push(by['todo'] + ' todo');
  if (by['blocked']) parts.push(by['blocked'] + ' blocked');
  return ts.length + (parts.length ? ' (' + parts.join(', ') + ')' : '');
}
// user intent -> later: `zellij list-sessions` by workstation slug. For now deterministic
// mock data keyed off the decade, so the layout is real and only the numbers are fake.
function zellijInfo(w: Workstation | null) {
  if (!w) return null;
  const idx = Math.floor((w.decade - 1) / 10);
  const running = idx % 4 !== 0;
  return { session: w.id || '', running, tabs: running ? 1 + (idx % 5) : 0, claudes: running ? idx % 3 : 0 };
}

interface Win { addr: string; cls: string; title: string; app: string; wsId: number | null; wsName: string; special: boolean; specialName: string; station: Workstation | null }
const stationForWs = (list: Workstation[], id: number | null) => (id === null ? null : list.find((s) => { const b = baseWorkspace(id); return b >= s.decade && b <= s.decade + 9; }) ?? null);

function focusedScreen() {
  const ms = hypr.get().monitors;
  const roles = workstationsFile.get().data.monitors;
  const f = ms.find((m) => m.focused);
  const info = monitorNameForRole(roles, 'info');
  if (!f || f.name === info) return monitorNameForRole(roles, 'main') || ms[0]?.name || '';
  return f.name;
}
function show() {
  const list = sortedList();
  const active = workstationForWorkspace(list, hypr.get().focusedWorkspace);
  const idx = Math.max(0, list.findIndex((s) => s.id === active?.id));
  patch({ open: true, query: '', selected: idx, screen: focusedScreen() });
}
const hide = () => patch({ open: false });
const toggle = () => (ui.get().open ? hide() : show());
ipcHandler('workstationLauncher', { toggle: () => { toggle(); return ''; }, open: () => { show(); return ''; }, close: () => { hide(); return ''; } });

const focusWorkspace = (id: number) => { hide(); dispatchLua(`obs.focus_workspace(${id}, "workstation launcher")`); };
const focusWindow = (w: { addr: string; app?: string; cls?: string }) => {
  if (!w.addr) return;
  hide();
  dispatchLua(`obs.focus_window(${luaString(w.addr)}, ${luaString('window ' + (w.app || w.cls || w.addr))})`);
};

const mono = (size: number, color: string, extra: any = {}) => ({ fontFamily: F.mono, fontSize: size, color, ...extra });
const Dot = ({ d = 6, color }: { d?: number; color: string }) => <View style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: color }} />;

export function WorkstationLauncher({ output, width, height }: { output: string; width: number; height: number }) {
  const s = useStore(ui, (v) => v);
  const here = s.open && s.screen === output;
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <Surface output={output} namespace="workstationLauncher" layer="overlay" anchor={{ top: true, bottom: true, left: true, right: true }} exclusiveZone={0} keyboardInteractivity={here ? 'on_demand' : 'none'} onPressOutside={here ? hide : undefined}>
      {/* the surface keeps out of the bars' exclusive zones (QML default exclusionMode): centre in what is left */}
      <View style={{ flex: 1 }} onLayout={(r) => { if (r.width !== box.w || r.height !== box.h) setBox({ w: r.width, h: r.height }); }}>
        {here && box.h > 0 ? <Card sw={box.w} sh={box.h} s={s} /> : null}
      </View>
    </Surface>
  );
}

function Card({ sw, sh, s }: { sw: number; sh: number; s: LState }) {
  const apps = useApps();
  appsRef = apps.apps;
  useStore(slotsFile, (v) => v.data);
  const list = useStore(workstationsFile, (v) => v.data.workstations) as Workstation[];
  const clients = useStore(hypr, (v) => v.clients);
  const focusedWs = useStore(hypr, (v) => v.focusedWorkspace);
  const life = useStore(lifeFile, (v) => v.data);
  const aw = useStore(awActivity, (v) => v.secondsByLabel);
  const all = sortedList();
  const activeId = workstationForWorkspace(list, focusedWs)?.id ?? '';
  const activeWsBase = baseWorkspace(focusedWs);

  // First reveal centres; later reveals keep the last drag position, clamped to this screen.
  const maxX = Math.max(0, sw - CARD_W);
  const maxY = Math.max(0, sh - CARD_H);
  const x = s.placed ? Math.max(0, Math.min(maxX, s.x)) : Math.round(maxX / 2);
  const y = s.placed ? Math.max(0, Math.min(maxY, s.y)) : Math.round(maxY / 2);
  useEffect(() => { if (!s.placed) patch({ x, y, placed: true }); }, [s.placed]);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  const q = s.query.trim().toLowerCase();
  const stations = q === '' ? all : all.filter((w) => {
    const d = w.decade;
    return ((w.label || '') + ' ' + (w.id || '') + ' ' + d + ' ws ' + d + '-' + (d + 9) + slotNamesHay(w)).toLowerCase().includes(q);
  });
  // Every query token must hit app/class, title or special name; keep the best partial
  // coverage so a stray word doesn't empty the list. App-name hits outrank title hits.
  const windowHits: Win[] = (() => {
    if (q === '') return [];
    const wins: Win[] = clients.filter((c) => c.address).map((c: HClient) => {
      const special = c.wsName.startsWith('special:');
      const wsId = special ? null : c.workspace;
      return { addr: '0x' + c.address, cls: c.cls, title: c.title, app: appNameFor(c.cls), wsId, wsName: c.wsName, special, specialName: special ? c.wsName.slice(8) : '', station: special ? null : stationForWs(all, wsId) };
    });
    const toks = q.split(/\s+/).filter(Boolean);
    let best = 0;
    const scored: { w: Win; hit: number; score: number }[] = [];
    for (const w of wins) {
      const appHay = (w.app + ' ' + w.cls).toLowerCase();
      const titleHay = w.title.toLowerCase();
      const specialHay = w.special ? ('special ' + w.wsName).toLowerCase() : '';
      let hit = 0;
      let score = 0;
      for (const tk of toks) {
        if (appHay.includes(tk)) { hit++; score += appHay.indexOf(tk) === 0 ? 4 : 3; }
        else if (titleHay.includes(tk)) { hit++; score += 1; }
        else if (specialHay && specialHay.includes(tk)) { hit++; score += 1; }
      }
      if (!hit) continue;
      best = Math.max(best, hit);
      scored.push({ w, hit, score });
    }
    return scored.filter((e) => e.hit === best).sort((a, b) => b.score - a.score || a.w.app.localeCompare(b.w.app)).slice(0, 30).map((e) => e.w);
  })();
  const entries: ({ kind: 'station'; station: Workstation } | { kind: 'window'; win: Win })[] = [
    ...stations.map((st) => ({ kind: 'station' as const, station: st })),
    ...windowHits.map((w) => ({ kind: 'window' as const, win: w })),
  ];
  const selected = Math.min(s.selected, Math.max(0, entries.length - 1));
  const selEntry = entries[selected] ?? null;
  const selWin = selEntry && selEntry.kind === 'window' ? selEntry.win : null;
  const sel = !selEntry ? null : selEntry.kind === 'station' ? selEntry.station : selEntry.win.station;

  const winsByWs: Record<number, { cls: string; title: string; addr: string }[]> = {};
  for (const c of clients) {
    if (c.wsName.startsWith('special:')) continue;
    const b = baseWorkspace(c.workspace);
    (winsByWs[b] ??= []).push({ cls: c.cls, title: c.title || c.cls, addr: '0x' + c.address });
  }
  const winsFor = (id: number) => winsByWs[id] ?? [];
  const tasksFor = (w: Workstation | null) => (w ? (life.tasks || []).filter((t: any) => matchesW(t, w)) : []);
  const projectFor = (w: Workstation | null) => {
    if (!w) return null;
    const slugs = projectSlugsFor(w);
    return slugs.length ? (life.projects || []).find((p: any) => slugs.includes(String(p?.slug ?? '').trim().toLowerCase())) ?? null : null;
  };

  const move = (d: number) => { if (entries.length) patch({ selected: Math.max(0, Math.min(entries.length - 1, selected + d)) }); };
  const activateSelected = () => {
    if (!selEntry) return;
    if (selEntry.kind === 'window') { focusWindow(selEntry.win); return; }
    hide();
    activateStation(selEntry.station);
  };
  // user intent -> a leading digit teleports to that numpad slot, like KP_1..9 do.
  const onQuery = (t: string) => {
    if (t.length && t[0]! >= '1' && t[0]! <= '9') {
      const slot = Number(t[0]);
      const w = all.find((st) => slotFor(st.id) === slot);
      if (w) { hide(); activateStation(w); return; }
      patch({ query: '', selected: 0 });
      return;
    }
    patch({ query: t, selected: 0 });
  };

  const proj = projectFor(sel);
  const zj = zellijInfo(sel);
  const selTasks = tasksFor(sel);
  const fmt = (w: Workstation) => formatForWorkstation(aw, w);

  return (
    <View
      style={{ position: 'absolute', left: x, top: y, width: CARD_W, height: CARD_H, backgroundColor: C.base }}
      onPointerMove={(e) => { if (drag.current) patch({ x: Math.max(0, Math.min(maxX, e.x - drag.current.dx)), y: Math.max(0, Math.min(maxY, e.y - drag.current.dy)) }); }}
      onPointerUp={() => { drag.current = null; }}
    >
      {/* title bar — drag to move */}
      <View
        style={{ height: 28, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderBottomWidth: 1, borderColor: C.overlay }}
        onPointerDown={(e) => { drag.current = { dx: e.x - x, dy: e.y - y }; }}
      >
        <Text style={{ flex: 1, ...mono(F.small, C.subtext) }}>workstations</Text>
        <Text style={mono(F.small, C.muted)}>drag to move   Super+W hide</Text>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', paddingHorizontal: 12, paddingBottom: 12, columnGap: 12 }}>
        {/* LEFT: rail */}
        <View style={{ width: 264, rowGap: 8 }}>
          <View style={{ height: 22, flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, fontFamily: F.sans, fontSize: F.title, fontWeight: 'bold', color: C.text }}>workstations</Text>
            <Text style={mono(F.small, C.muted)}>{stations.length + (windowHits.length ? ' · ' + windowHits.length + ' win' : '')}</Text>
          </View>
          <View style={{ height: 24, backgroundColor: C.surface, borderWidth: 1, borderColor: C.accent, justifyContent: 'center', paddingHorizontal: 4 }}>
            <Input
              value={s.query}
              autoFocus
              placeholder="workstation or window…"
              onChangeText={onQuery}
              onSubmit={activateSelected}
              onKeyDown={(e: any) => {
                const k = String(e.key);
                if (k === 'Escape') hide();
                else if (k === 'ArrowUp') move(-1);
                else if (k === 'ArrowDown') move(1);
              }}
              style={{ height: 20, fontFamily: F.mono, fontSize: F.base, color: C.text }}
            />
          </View>
          <ScrollView style={{ flex: 1 }}>
            {entries.map((e, i) => {
              const isSel = i === selected;
              if (e.kind === 'window') {
                const w = e.win;
                return (
                  <View key={'w' + w.addr}>
                    {i === stations.length ? <View style={{ height: 22, justifyContent: 'flex-end', paddingLeft: 4, paddingBottom: 3 }}><Text style={mono(F.small, C.muted)}>windows</Text></View> : null}
                    <Pressable onHoverIn={() => patch({ selected: i })} onPress={() => focusWindow(w)} style={{ height: 42, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, columnGap: 8, backgroundColor: isSel ? C.surface : 'transparent' }} className={isSel ? undefined : 'hover:bg-[#313244]'}>
                      {iconFor(w.cls) ? <Image src={iconFor(w.cls)} width={20} height={20} /> : <View style={{ width: 20 }} />}
                      <View style={{ flex: 1, rowGap: 2 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text numberOfLines={1} style={{ flex: 1, ...mono(F.base, isSel ? C.text : C.subtext, { fontWeight: 'medium' }) }}>{w.app || w.cls || 'window'}</Text>
                          <Text style={mono(F.small, w.special ? C.peach : C.teal)}>{w.special ? '✦ ' + w.specialName : 'ws ' + w.wsId}</Text>
                        </View>
                        <Text numberOfLines={1} style={mono(F.small, C.muted)}>{w.title}</Text>
                      </View>
                      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay, opacity: 0.5 }} />
                    </Pressable>
                  </View>
                );
              }
              const st = e.station;
              const isActive = activeId === st.id;
              const slot = slotFor(st.id);
              const taskN = tasksFor(st).length;
              return (
                <Pressable key={'s' + st.id} onHoverIn={() => patch({ selected: i })} onPress={() => { hide(); activateStation(st); }} style={{ height: 52, justifyContent: 'center', paddingLeft: 12, paddingRight: 10, backgroundColor: isSel ? C.surface : 'transparent' }} className={isSel ? undefined : 'hover:bg-[#313244]'}>
                  {isActive ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, backgroundColor: C.accent }} /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text numberOfLines={1} style={{ flex: 1, ...mono(F.base, isActive ? C.text : C.subtext, { fontWeight: isActive ? 'bold' : 'medium' }) }}>{st.label || st.id}</Text>
                    <Text style={mono(F.small, C.teal)}>{fmt(st)}</Text>
                  </View>
                  <View style={{ height: 2 }} />
                  <Text numberOfLines={1} style={mono(F.small, C.muted)}>{`ws ${st.decade}–${st.decade + 9}` + (slot ? ' · num ' + slot : '') + (taskN > 0 ? ` · ${taskN} task${taskN === 1 ? '' : 's'}` : '')}</Text>
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay, opacity: 0.5 }} />
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
        <View style={{ width: 1, backgroundColor: C.overlay }} />
        {/* RIGHT: detail */}
        <View style={{ flex: 1 }}>
          {!sel && selWin ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, rowGap: 6 }}>
              <Text style={mono(F.title, C.peach, { fontWeight: 'bold' })}>{selWin.wsName}</Text>
              <Text numberOfLines={1} style={mono(F.base, C.subtext)}>{selWin.title}</Text>
              <Text style={mono(F.small, C.muted)}>⏎ shows the special workspace and focuses it</Text>
            </View>
          ) : null}
          {sel ? (
            <View style={{ flex: 1, rowGap: 10 }}>
              <View style={{ height: 30, flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ flex: 1, fontFamily: F.sans, fontSize: F.title, fontWeight: 'bold', color: C.text }}>{sel.label || sel.id}</Text>
                <Text style={mono(F.small, C.subtext)}>{(() => {
                  const slot = slotFor(sel.id);
                  let wins = 0;
                  for (let i = 0; i < 10; i++) wins += winsFor(sel.decade + i).length;
                  return `ws ${sel.decade}–${sel.decade + 9}` + (slot ? '   num ' + slot : '') + '   ' + wins + ' win   ⏱ ' + fmt(sel);
                })()}</Text>
              </View>
              <View style={{ height: 54, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, columnGap: 18 }}>
                <View style={{ flex: 50, rowGap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: 6 }}>
                    <Dot color={zj && zj.running ? C.green : C.muted} />
                    <Text style={mono(F.base, C.text)}>{'zellij: ' + (zj ? zj.session : '—')}</Text>
                    <Text style={mono(8, C.peach)}>mock</Text>
                  </View>
                  <Text style={mono(F.small, C.subtext)}>{zj && zj.running ? `${zj.tabs} tabs   ◆ ${zj.claudes} claude` : 'no session'}</Text>
                </View>
                <View style={{ width: 1, height: 32, backgroundColor: C.overlay }} />
                <View style={{ flex: 42, rowGap: 3 }}>
                  <Text numberOfLines={1} style={mono(F.base, proj ? C.text : C.muted)}>{proj ? 'project: ' + proj.name : 'project: not linked'}</Text>
                  <Text numberOfLines={1} style={mono(F.small, C.subtext)}>{(proj && proj.status ? proj.status + ' · ' : '') + taskSummary(selTasks)}</Text>
                </View>
                <View style={{ flex: 8 }} />
              </View>
              <Text style={mono(F.small, C.muted)}>workspaces</Text>
              <View>
                {Array.from({ length: 10 }, (_, i) => {
                  const wsId = sel.decade + i;
                  const wins = winsFor(wsId);
                  const isActiveWs = wsId === activeWsBase;
                  const isTarget = !!selWin && selWin.wsId !== null && baseWorkspace(selWin.wsId) === wsId;
                  const meta = slotPresentation(sel, i + 1);
                  const src = meta.iconPrimary && existsSync(meta.iconPrimary) ? meta.iconPrimary : meta.iconFallback && existsSync(meta.iconFallback) ? meta.iconFallback : '';
                  return (
                    <Pressable key={wsId} onPress={() => focusWorkspace(wsId)} style={{ height: 27, flexDirection: 'row', alignItems: 'center', paddingLeft: 4, columnGap: 8, backgroundColor: isTarget ? C.surface : 'transparent' }} className="hover:bg-[#313244]">
                      <View style={{ width: 108, flexDirection: 'row', alignItems: 'center', columnGap: 5 }}>
                        {isActiveWs ? <Dot d={5} color={C.accent} /> : null}
                        {src ? (meta.tint ? <TintIcon src={src} color={isActiveWs ? C.text : C.subtext} size={S.icon} /> : <Image src={src} width={S.icon} height={S.icon} />) : null}
                        <Text numberOfLines={1} style={{ flex: 1, ...mono(F.small, isActiveWs ? C.text : C.subtext, { fontWeight: isActiveWs ? 'bold' : 'normal' }) }}>{meta.label || 'ws ' + wsId}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: 3 }}>
                        {wins.slice(0, 18).map((w, k) => (
                          <Pressable key={k} onPress={() => focusWindow(w)} style={{ width: 20, height: 20, opacity: 0.9 }} className="hover:opacity-100">
                            {iconFor(w.cls) ? <Image src={iconFor(w.cls)} width={20} height={20} /> : null}
                          </Pressable>
                        ))}
                        {wins.length === 0 ? <Text style={mono(F.small, C.muted, { opacity: 0.5 })}>—</Text> : null}
                      </View>
                      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.overlay, opacity: 0.35 }} />
                    </Pressable>
                  );
                })}
              </View>
              {selTasks.length ? <Text style={mono(F.small, C.muted)}>tasks</Text> : null}
              <View style={{ rowGap: 4 }}>
                {selTasks.slice(0, 4).map((t: any, k: number) => (
                  <View key={k} style={{ flexDirection: 'row', alignItems: 'center', columnGap: 7 }}>
                    <Dot color={statusColor(t.status)} />
                    <Text numberOfLines={1} style={{ flex: 1, ...mono(F.small, C.subtext) }}>{t.title || '(untitled)'}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          <Text style={{ position: 'absolute', right: 0, bottom: 0, ...mono(F.small, C.muted) }}>type an app to find its window   ↑↓ pick   ⏎ go   Super+W/esc hide</Text>
        </View>
      </View>
      {/* QML Rectangle border: over the content, which it does not inset */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 1, borderColor: C.border }} />
    </View>
  );
}
