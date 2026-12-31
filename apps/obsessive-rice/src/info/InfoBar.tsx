// InfoBar.qml: the 1fr strip's panel. Left column: active timeblock, day grid
// (HourBars hourCols), task list; right: WorkstationsStrip; below: the prompt-duck
// strip and the info-workspace nav. Layout heights follow InfoBar.qml exactly.
import { NotiPanel } from '../popups/NotiCenter.tsx';
import { WorkstationsStrip } from './WorkstationsStrip.tsx';
import { VoiceInbox } from './VoiceInbox.tsx';
import { RecordingStrip } from './RecordingStrip.tsx';
import { StudySlot, useStudySlot } from './StudySlot.tsx';
import { focusFile, Machine, sessionOf, focusDriver } from '../rice/focus.ts';
import { ActiveTimeblock, CompactTimeblock } from './Timeblock.tsx';
import { voiceUi } from '../rice/voicemail.ts';
import { notif, notifState, unreadCount } from '../rice/notifications.ts';
import { chatCoverSecs, infobarCover, infobarPath } from './InfoChatCover.tsx';
import { BarContext } from '../ui/HoverPopup.tsx';
import { join } from 'node:path';
import { Image, Pressable, ScrollView, Surface, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { C, F, S, blockColor, withAlpha } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { TintIcon } from '../ui/TintIcon.tsx';
import { iconsPath, machineGet, shellPath, statePath } from '../rice/env.ts';
import { jsonFile, act, patchJson } from '../rice/stores.ts';
import { loadQmlJs } from '../rice/qmljs.ts';
import { dispatchLua, hypr } from '../rice/hypr.ts';
import { timeline, blockClock } from '../rice/timeline.ts';
import { clock, slotsFile, workstationForWorkspace, workstationsFile, policyFile, workspaceAllowed, monitorNameForRole, type Workstation } from '../rice/services.ts';
import { HourBars } from './HourBars.tsx';
import { Duration } from '../rice/painter.ts';
import { TaskList, lifeFile } from './TaskList.tsx';
import { plateTyping } from './PlateAdd.tsx';

const StoryRows = loadQmlJs<any>(`${shellPath}/services/storyRows.js`);
const layoutFile = jsonFile(join(statePath, 'infobar.json'), { timeblock: 'compact', show_timeline: false, timeline_height: 180, show_tasks: true });
const infoWsFile = jsonFile(join(statePath, 'info-workspaces.json'), { workspaces: [] as any[] });

// ── InfoWorkspaceNav.qml ────────────────────────────────────────────────────
function InfoWorkspaceNav({ output, width }: { output: string; width: number }) {
  const items = useStore(infoWsFile, (s) => s.data.workspaces).filter((i: any) => Number.isInteger(Number(i.workspace)) && Number(i.workspace) > 0);
  const activeWs = useStore(hypr, (s) => s.monitors.find((m) => m.name === output)?.activeWorkspace ?? 0);
  const n = Math.max(items.length, 1);
  const chatCover = useStore(infobarCover, (s) => !!s.data.chat_cover);
  const coverSecs = useStore(chatCoverSecs, (s) => s.n);
  const unread = useStore(notif, (s) => unreadCount(s));
  const silent = useStore(notifState, (s) => !!s.data.silent);
  const Dot = ({ color }: { color: string }) => <View style={{ position: 'absolute', top: 4, right: 4, width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />;
  return (
    <View style={{ width, height: S.infoWorkspaceNavHeight }}>
      <View style={{ height: 1, backgroundColor: C.overlay }} />
      <View style={{ flexDirection: 'row', height: S.infoWorkspaceNavHeight - 1 }}>
        {items.map((it: any) => {
          const ws = Number(it.workspace);
          const on = ws === activeWs;
          const raw = String(it.image || it.icon || '');
          const src = raw === '' ? '' : raw.startsWith('/') || raw.includes(':') ? raw : iconsPath + raw;
          return (
            // user intent -> already on Telegram: tap again to cover or uncover the leftover strip.
            <Pressable key={ws} onPress={() => (ws === 9002 && on ? patchJson(infobarPath, { chat_cover: !chatCover }) : dispatchLua(`obs.focus_workspace(${ws}, "info sidebar")`))} style={{ width: width / n, height: S.infoWorkspaceNavHeight - 1, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.text : 'transparent' }} className={on ? undefined : "hover:bg-[#181825]"}>
              {ws === 9002 && coverSecs > 0 ? (
                <T color={on ? C.base : C.text} family={F.mono} size={F.large} weight="bold">{String(coverSecs)}</T>
              ) : src ? (it.image ? <Image src={src} width={S.icon} height={S.icon} /> : <TintIcon src={src} color={on ? C.base : C.subtext} size={S.icon} />) : (
                <T color={on ? C.base : C.subtext} family={F.mono} size={F.large} weight={on ? 'bold' : 'normal'}>{String(((ws % 10) + 10) % 10)}</T>
              )}
              {!on ? <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1, backgroundColor: C.overlay }} /> : null}
              {ws === 9002 && chatCover && coverSecs <= 0 ? <Dot color={on ? C.base : C.subtext} /> : null}
              {ws === 9009 && !on && !silent && unread > 0 ? <Dot color={C.red} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const BOTTOM = process.env.RICE_PORT_INFO_BOTTOM === '1';

export function InfoBar({ output, width, screenHeight }: { output: string; width: number; screenHeight: number }) {
  const lay = useStore(layoutFile, (s) => s.data);
  useStore(focusDriver, () => 0);
  const centreOpen = useStore(notif, (s) => s.centreOpen);
  const vmOpen = useStore(voiceUi, (s) => s.open);
  const roles = useStore(workstationsFile, (s) => s.data.monitors);
  const list = useStore(workstationsFile, (s) => s.data.workstations);
  const mainName = monitorNameForRole(roles, 'main');
  const mainWs = useStore(hypr, (s) => s.monitors.find((m) => m.name === mainName)?.activeWorkspace ?? 0);
  const mainW = workstationForWorkspace(list, mainWs);
  const H = Math.round(screenHeight * 0.5 + S.infoWorkspaceNavHeight);
  const plateTypingHere = useStore(plateTyping, (s) => s.output === output);
  const mainPane = H - 26 - S.infoWorkspaceNavHeight;
  const leftW = width - S.infoBarStripWidth - 1;
  // user intent -> hyper focus must read from across the room: the timeline takes the
  // whole column; the timeblock row and tasks give up their space while it's on.
  const focusView = useStore(focusFile, (s) => Machine.isFocusView(sessionOf(s.data).state));
  const showTimeline = !!lay.show_timeline;
  const hyperOn = focusView && showTimeline;
  const showTimeblock = lay.timeblock !== 'hidden' && !hyperOn;
  const showTasks = lay.show_tasks !== false && !hyperOn;
  const compact = lay.timeblock !== 'full' && lay.timeblock !== 'hidden'; // InfoBarLayout: unknown -> compact
  const tbH = showTimeblock ? (compact ? S.compactBlockHeight : 34) : 0;
  // user intent -> only the studying workstation reserves the study slot, and only
  // while it has something to show (a block target or a daily Anki target).
  const showStudySlot = useStudySlot(!!mainW && (mainW as any).kind === 'study' && !hyperOn);
  const sepCount = (showTimeblock ? 1 : 0) + (showTimeline ? 1 : 0) + (showTasks && showTimeline ? 1 : 0) + (showStudySlot ? 1 : 0);
  const rest = Math.max(0, mainPane - tbH - (showStudySlot ? S.quickShareHeight : 0) - sepCount);
  const tlH = !showTimeline ? 0 : !showTasks ? rest : Math.max(0, Math.min(Math.max(120, lay.timeline_height || 180), rest - 96));
  const tasksH = !showTasks ? 0 : showTimeline ? Math.max(0, rest - tlH) : rest;
  const sep = <View style={{ width: leftW, height: 1, backgroundColor: C.overlay }} />;
  return (
    // RICE_PORT_INFO_BOTTOM=1 parks the panel at the screen bottom (no exclusive zone) so the
    // headless comparison can show it whole under the real InfoBar; normal runs anchor top.
    <BarContext.Provider value={{ output, width, height: H }}>
    <Surface namespace="obsessive-rice-infobar" output={output} layer={BOTTOM ? 'overlay' : 'top'} anchor={[BOTTOM ? 'bottom' : 'top', 'left', 'right']} height={H} exclusiveZone={BOTTOM ? 0 : H} keyboardInteractivity={plateTypingHere ? 'on_demand' : 'none'}>
      <View style={{ width, height: H, backgroundColor: C.base }}>
        <View style={{ flexDirection: 'row', height: mainPane }}>
          <View style={{ width: leftW, height: mainPane }}>
            {/* NotiPanel autoClose: the centre opens over the left column, from the bell. */}
            {/* VoiceInbox.qml: the voicemail inbox opens over the left column, from the strip. */}
            {vmOpen ? <View style={{ position: 'absolute', left: 0, top: 0, zIndex: 10 }}><VoiceInbox width={leftW} height={mainPane} /></View> : null}
            {centreOpen ? <View style={{ position: 'absolute', left: 0, top: 0, zIndex: 10 }}><NotiPanel width={leftW} height={mainPane} autoClose /></View> : null}
            {showTimeblock ? (compact ? <CompactTimeblock /> : <ActiveTimeblock showTimer={!showTimeline} />) : null}
            {showTimeblock ? sep : null}
            {showTimeline ? <HourBars width={leftW} height={tlH} workstation={mainW} /> : null}
            {showTimeline && showTasks ? sep : null}
            {showTasks ? <TaskList width={leftW} height={tasksH} workstation={mainW} mainOutput={mainName} output={output} /> : null}
            {showStudySlot ? sep : null}
            {showStudySlot ? <StudySlot width={leftW} /> : null}
          </View>
          <View style={{ width: 1, height: mainPane, backgroundColor: C.overlay }} />
          <WorkstationsStrip height={mainPane} activeId={mainW?.id ?? ''} />
        </View>
        <RecordingStrip />
        <InfoWorkspaceNav output={output} width={width} />
      </View>
    </Surface>
    </BarContext.Provider>
  );
}
