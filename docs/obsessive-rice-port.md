# obsessive-rice on react-shell: port and performance

The QML shell (`~/code/obsessive-rice/quickshell`, Quickshell) rebuilt as a react-shell
app in `apps/obsessive-rice`, to measure what react-shell costs on this laptop.
Branch `feat/obsessive-rice-port`, local only.

## Numbers

CPU is a share of one core (100% = one core busy), from `/proc/PID/stat` utime+stime
over 60 s. "With children" adds the scripts the shell runs (prayer CLI, `pactl`,
`curl`, …). Memory is PSS from `/proc/PID/smaps_rollup`; RSS is given beside it.
"Active" means the cursor sweeps along the bars every 50 ms and the workspace
changes every 2 s (`hyprctl dispatch`), for the whole 60 s.

| what | idle CPU | active CPU | PSS | RSS |
|---|---|---|---|---|
| his live Quickshell, as he used it (not idle-controlled, load 7–12) | 5.6% | — | 780 MB | 910 MB |
| Quickshell, full rice, headless Hyprland | 3.2–3.4% (4.6–4.8 with children) | 5.3–5.4% (6.7–7.1) | 562–594 MB | 711–743 MB |
| react-shell demo bar (`examples`), headless | 0.40% (0.52) | 3.4% (3.5) | 51–59 MB | 100–109 MB |
| react-shell port, top bars only | 0.50% (1.38) | — | 54 MB | 109 MB |
| react-shell port, full (2 top bars, InfoBar, OSD/toasts/launcher closed) | 1.15% (2.02) | 2.5–3.8% (3.4–4.7) | 78–89 MB | 135–146 MB |

The Quickshell and port idle runs and the first active run were measured in the same
60 s windows, side by side in one headless Hyprland. The raw log is in "Raw log" below.

### Method
- Headless instance: `bin/headless-hypr.sh up` from obsessive-rice (private KWin plus the
  Hyprland fork running the real `hypr/hyprland.lua`; outputs eDP-1 and HDMI-A-1 split
  into ~1/~2; a scratch copy of the tree and a state snapshot under
  `~/.cache/rs-port-hypr`). The headless Quickshell and the port both run there,
  inside bwrap with `--unshare-net`.
- The port ran against the same scratch tree and state (`RICE_ROOT`, `RICE_STATE_DIR`,
  `RICE_ENV_FILE`), with `RICE_PORT_DRY_RUN=1` so nothing it clicks takes effect.
- Everything ran under `nice -n 10 ionice -c3`. My builds were idle during every
  measurement. The machine's load average was 9–13 on 8 cores from his own work;
  that affects wall time, not the CPU time counted here.

### Where the comparison is not like for like
- **The QML shell does more.** It runs timeline sounds, runtime sync, the alarm,
  Anki, the finger-bite timers, the lock, clipboard history, global shortcuts and
  the notification daemon. The port runs none of these, and 99 of its QML files are
  not ported (table below). The port's numbers are for what is on screen, not for
  the whole shell.
- **Headless sandbox limits.** There is no network, PipeWire or session D-Bus.
  Weather, WE quota and ActivityWatch numbers are blank in both. Headless Quickshell
  also gets no UPower battery and an empty prayer cell, while the port reads sysfs
  and runs the prayer CLI, so the port does slightly *more* work there.
- **How files are read.** Quickshell spawns `cat` every second for the idle and
  flag files; the port reads them in-process.
- **The live figure is not comparable.** His live Quickshell (5.6%, 780 MB) was
  measured during normal use, with real data, network and notifications.
- **Where the active load comes from.** The port's active CPU comes mostly from
  workspace switches: it re-queries `j/monitors`, `j/clients` and `j/workspaces` on
  each event. Sweeping the cursor over Quickshell's bars instead of its own still
  cost the port 3.3%.

## Screenshots

`/tmp/react-shell-shots`, numbered:

| file | old (QML) | new (port) |
|---|---|---|
| 01-laptop-bar-{old,new,pair}.png | headless qs | port |
| 02-main-bar-{old,new,pair}.png | headless qs | port |
| 03-infobar-{old,new,pair}.png | headless qs (taken 12:2x) | port (12:4x) |
| 04-launcher-{old,new,pair}.png | headless qs | port |
| 05-volume-osd-new.png | — (no PipeWire in the sandbox, so the QML OSD never shows) | port, fixture rows |
| 06-toast-new.png | — (no session D-Bus in the sandbox) | port, fixture text |

`live/` holds crops of his real bars only: laptop bar, main bar and InfoBar.

## Visible differences that remain
- Top bars: the QML workstation name tag has a dark outline and the port's has none.
  Qt draws text a little heavier than Pango.
- InfoBar: task order follows `state/runtime/life.json` at the time it was read, and
  the headless qs read it before the file was rewritten. The order logic is the same
  code (`storyRows.js`). Sleep labels inside the day grid are fainter in the port.
  ActivityWatch minutes under each workstation show "—".
- Launcher: the app icons come from react-shell's icon lookup, so Discord Canary
  shows a different icon. Headless qs lists fewer apps because it does not see some
  `.desktop` files in the sandbox; the port's list follows `launcher-usage.json`
  ranking.
- Toasts: one card plus the "+N waiting" footer. There is no slide-in or flash, no
  voicemail, blocker or action buttons, and clicking only dismisses.
- Volume OSD: shows levels only. Volume keys stay with the QML GlobalShortcut.
- The port draws no hover popups on the bar (prayer, weather, AI usage, resources,
  battery, quota).

## Run it next to the real bar

```sh
cd ~/code/react-shell && RICE_PORT_DRY_RUN=1 nice -n 10 bun run apps/obsessive-rice/src/entry.wayland.tsx >/tmp/rice-port.log 2>&1 &
```
The port's bars stack directly under the QML ones on each screen. Its InfoBar sits
under the QML InfoBar, so windows on the info screen move down. `RICE_PORT_DRY_RUN=1`
makes every click only log to the log file; drop it to make clicks work. To show
just the bars, set `RICE_PORT_ONLY=topbar,infobar`. `kill -USR1 <pid>` toggles the
launcher.

Undo: `pkill -f 'obsessive-rice/src/entry.wayland'`

## Code map (`apps/obsessive-rice/src`)
- `rice/env.ts` resolves repo, state and `rice.env` (Machine.qml rules) from env or
  next to this checkout. Nothing is hard-coded.
- `rice/stores.ts`: JSON files watched with inotify, polled commands, `act()`
  (logs only under dry run).
- `rice/hypr.ts`: the Hyprland socket and events, and Lua dispatch.
- `rice/services.ts`: the bar data services.
- `rice/timeline.ts`: the read side of Timeline.qml, using `services/timeline/core.mjs`
  directly.
- `rice/qmljs.ts` loads the QML `.pragma library` JS as is (workspaceSlots.js,
  painter.js, duration.js, storyRows.js, notifText.js), so the logic is shared
  rather than copied.
- `bars/`, `info/`, `popups/`, `ui/`: the components.
- Framework change: `packages/services/src/vanilla.ts` exports `every`, `onWallClock`
  and `delay`.

## Components
| QML file | status | note |
|---|---|---|
| `lock-layouts/centered.qml` | not done |  |
| `modules/alarm/AlarmList.qml` | not done |  |
| `modules/alarm/AlarmOverlay.qml` | not done |  |
| `modules/alarm/AlarmTab.qml` | not done |  |
| `modules/alarm/ComposeForm.qml` | not done |  |
| `modules/alarm/GuardPuzzle.qml` | not done |  |
| `modules/alarm/GuardStayUp.qml` | not done |  |
| `modules/alarm/KlaxonDial.qml` | not done |  |
| `modules/alarm/KlaxonHero.qml` | not done |  |
| `modules/alarm/KlaxonTakeover.qml` | not done |  |
| `modules/alarm/KPicker.qml` | not done |  |
| `modules/alarm/PickArrow.qml` | not done |  |
| `modules/alarm/StickyAlarm.qml` | not done |  |
| `modules/background/Background.qml` | not done |  |
| `modules/clipboard/Clipboard.qml` | not done |  |
| `modules/common/Appearance.qml` | done | theme.ts |
| `modules/common/Config.qml` | done | rice/env.ts |
| `modules/common/Machine.qml` | done | rice/env.ts (rice.env parsing) |
| `modules/common/TipDebug.qml` | unused | not mounted by shell.qml |
| `modules/common/widgets/Card.qml` | not done |  |
| `modules/common/widgets/FastWheel.qml` | not done |  |
| `modules/common/widgets/HoverPopup.qml` | not done |  |
| `modules/common/widgets/IconButton.qml` | done | TaskList row buttons |
| `modules/common/widgets/Marquee.qml` | not done |  |
| `modules/common/widgets/NotchCounter.qml` | not done |  |
| `modules/common/widgets/PillBox.qml` | done | TopBar.tsx Pill |
| `modules/common/widgets/Tip.qml` | not done |  |
| `modules/fingerBite/FingerBiteOverlay.qml` | not done |  |
| `modules/headset/HeadsetPanel.qml` | not done |  |
| `modules/infoBar/ActiveTimeblock.qml` | partly | full/compact running-block row; action pills only log |
| `modules/infoBar/AnkiBlockHover.qml` | not done |  |
| `modules/infoBar/AnkiDeckRow.qml` | not done |  |
| `modules/infoBar/BlockAnkiPanel.qml` | not done |  |
| `modules/infoBar/BlockTargetRow.qml` | not done |  |
| `modules/infoBar/CompactTimeblock.qml` | not done |  |
| `modules/infoBar/DayTimeline.qml` | partly | hour-column view only |
| `modules/infoBar/FocusView.qml` | not done |  |
| `modules/infoBar/HourBars.qml` | done | info/HourBars.tsx (painter.js reused as is) |
| `modules/infoBar/InfoBar.qml` | done | info/InfoBar.tsx |
| `modules/infoBar/InfoChatCover.qml` | not done |  |
| `modules/infoBar/InfoWorkspaceNav.qml` | done | InfoBar.tsx |
| `modules/infoBar/LetterToggle.qml` | not done |  |
| `modules/infoBar/QuickSharePanel.qml` | not done |  |
| `modules/infoBar/RecordingStrip.qml` | partly | idle duck chip only; recording/voice states not |
| `modules/infoBar/StudyAnkiPanel.qml` | not done |  |
| `modules/infoBar/TaskDetailPopover.qml` | not done |  |
| `modules/infoBar/TaskList.qml` | partly | plate tab + block pins; other tabs, folding, detail popover not |
| `modules/infoBar/TimelineList.qml` | not done |  |
| `modules/infoBar/VoiceInbox.qml` | not done |  |
| `modules/infoBar/WorkstationDetailPopover.qml` | not done |  |
| `modules/infoBar/WorkstationNumpad.qml` | not done |  |
| `modules/infoBar/WorkstationsStrip.qml` | partly | AW activity shows "—", LowDiscord colour fixed, bell/inbox not live |
| `modules/keyboard/KeyboardBoard.qml` | not done |  |
| `modules/keyboard/KeyboardPanel.qml` | not done |  |
| `modules/launcher/Launcher.qml` | done | popups/Launcher.tsx (launch is dry-run under RICE_PORT_DRY_RUN) |
| `modules/limbo/AppointmentsCalendar.qml` | not done |  |
| `modules/limbo/AzkarTab.qml` | not done |  |
| `modules/limbo/DietGymPane.qml` | not done |  |
| `modules/limbo/HabitsList.qml` | not done |  |
| `modules/limbo/HabitsTab.qml` | not done |  |
| `modules/limbo/hand/CardItem.qml` | not done |  |
| `modules/limbo/hand/SoundBank.qml` | not done |  |
| `modules/limbo/HandTab.qml` | not done |  |
| `modules/limbo/LimboDashboard.qml` | not done |  |
| `modules/limbo/QuranWird.qml` | not done |  |
| `modules/limbo/WeekView.qml` | not done |  |
| `modules/lock/LockContext.qml` | not done |  |
| `modules/lock/Lock.qml` | not done |  |
| `modules/lock/LockSurface.qml` | not done |  |
| `modules/notiCenter/GroupHeader.qml` | not done |  |
| `modules/notiCenter/NotiCenter.qml` | not done |  |
| `modules/notiCenter/NotifButton.qml` | done | popups/Toasts.tsx (footer) |
| `modules/notiCenter/NotifCard.qml` | not done |  |
| `modules/notiCenter/NotifTile.qml` | done | popups/Toasts.tsx |
| `modules/notiCenter/NotiPanel.qml` | not done |  |
| `modules/notiCenter/ToastCard.qml` | partly | no voicemail/blocker/action buttons, no slide/flash animation |
| `modules/notiCenter/ToastLayer.qml` | partly | one toast + footer; watches Notify passively (dbus-monitor), no D-Bus daemon |
| `modules/pieMenu/PieMenu.qml` | not done |  |
| `modules/pieMenu/PieOverlay.qml` | not done |  |
| `modules/settings/BrightnessPane.qml` | not done |  |
| `modules/settings/PromptDuckPane.qml` | not done |  |
| `modules/settings/SettingsPanel.qml` | not done |  |
| `modules/settings/SettingsSlider.qml` | not done |  |
| `modules/settings/SettingsToggle.qml` | not done |  |
| `modules/snip/SnipOverlay.qml` | not done |  |
| `modules/topBar/TopBar.qml` | done | bars/TopBar.tsx |
| `modules/topBar/widgets/AiUsageIndicator.qml` | done | cells.tsx AiUsageCell |
| `modules/topBar/widgets/AiUsagePopup.qml` | not done |  |
| `modules/topBar/widgets/BatteryIndicator.qml` | partly | sysfs + `upower -e` count; no UPower charge state |
| `modules/topBar/widgets/BatteryPopup.qml` | not done |  |
| `modules/topBar/widgets/Clock.qml` | done | bars/Clock.tsx (digit flip) |
| `modules/topBar/widgets/FingerBitePopup.qml` | partly | not the popup; bar icon only |
| `modules/topBar/widgets/FocusBlockIndicator.qml` | done | cells.tsx |
| `modules/topBar/widgets/IdleIndicator.qml` | done | cells.tsx |
| `modules/topBar/widgets/KeyboardLayout.qml` | done | cells.tsx |
| `modules/topBar/widgets/MicIndicator.qml` | done | cells.tsx |
| `modules/topBar/widgets/PrayerPopup.qml` | not done |  |
| `modules/topBar/widgets/PrayerTime.qml` | done | cells.tsx |
| `modules/topBar/widgets/ResourceIndicator.qml` | done | cells.tsx |
| `modules/topBar/widgets/ResourcePopup.qml` | not done |  |
| `modules/topBar/widgets/StudyThroughputIndicator.qml` | unused | not mounted by shell.qml |
| `modules/topBar/widgets/WeatherIndicator.qml` | done | cells.tsx |
| `modules/topBar/widgets/WeatherPopup.qml` | not done |  |
| `modules/topBar/widgets/WeQuotaIndicator.qml` | done | cells.tsx |
| `modules/topBar/widgets/WeQuotaPopup.qml` | not done |  |
| `modules/topBar/widgets/WindowList.qml` | done | TopBar.tsx |
| `modules/topBar/widgets/WorkspaceBoxes.qml` | done | TopBar.tsx (workspaceSlots.js reused as is) |
| `modules/topBar/widgets/WorkstationIndicator.qml` | unused | not mounted by shell.qml |
| `modules/topBar/widgets/WorkstationNameTag.qml` | partly | no text outline |
| `modules/topBar/widgets/WorkstationTintZone.qml` | done | TopBar.tsx |
| `modules/volumeOsd/VolumeOsdCard.qml` | done | popups/VolumeOsd.tsx |
| `modules/volumeOsd/VolumeOsd.qml` | done | popups/VolumeOsd.tsx |
| `modules/workstationLauncher/WorkstationLauncher.qml` | not done |  |
| `proto/lock-sandbox.qml` | unused | not mounted by shell.qml |
| `sandbox-lock.qml` | unused | not mounted by shell.qml |
| `services/AiUsage.qml` | done | services.ts |
| `services/Alarm.qml` | not done |  |
| `services/Anki.qml` | not done |  |
| `services/AppList.qml` | done | Launcher.tsx (usage ranking, read only) |
| `services/Azkar.qml` | not done |  |
| `services/Battery.qml` | partly | see BatteryIndicator |
| `services/Blockers.qml` | not done |  |
| `services/BlockPlan.qml` | not done |  |
| `services/Brightness.qml` | not done |  |
| `services/Cliphist.qml` | not done |  |
| `services/FingerBite.qml` | partly | bar icon only (always idle) |
| `services/FocusMode.qml` | not done |  |
| `services/FocusSession.qml` | not done |  |
| `services/Headset.qml` | not done |  |
| `services/IdleActivity.qml` | done | services.ts |
| `services/InfoBarLayout.qml` | done | InfoBar.tsx |
| `services/InfoWorkspaces.qml` | done | InfoBar.tsx |
| `services/Keyboard.qml` | done | services.ts |
| `services/Life.qml` | partly | read side (plate rows) |
| `services/LowDiscord.qml` | not done |  |
| `services/Mic.qml` | done | services.ts (read side) |
| `services/Notifications.qml` | partly | passive monitor |
| `services/OAlarm.qml` | not done |  |
| `services/PolicyPause.qml` | not done |  |
| `services/Popups.qml` | not done |  |
| `services/PromptDuck.qml` | partly | read only |
| `services/QuickShare.qml` | not done |  |
| `services/Quran.qml` | not done |  |
| `services/Recording.qml` | not done |  |
| `services/ResourceUsage.qml` | done | services.ts |
| `services/ScheduleOverlay.qml` | not done |  |
| `services/SessionLock.qml` | not done |  |
| `services/Snip.qml` | not done |  |
| `services/TimeDial.qml` | not done |  |
| `services/Timeline.qml` | partly | read side via core.mjs |
| `services/Time.qml` | done | services.ts |
| `services/Toasts.qml` | partly | display only, no policy engine |
| `services/Voicemail.qml` | not done |  |
| `services/Volume.qml` | partly | levels via pactl; volume keys stay in QML |
| `services/WasteMusic.qml` | not done |  |
| `services/Weather.qml` | done | services.ts |
| `services/WeekActivity.qml` | not done |  |
| `services/WeQuota.qml` | done | services.ts |
| `services/WorkstationActivity.qml` | not done |  |
| `services/Workstations.qml` | partly | read side |
| `shell.qml` | not done |  |

Totals: 161 files: 38 done, 19 partly, 99 not done, 5 unused.

## Raw log

```
12:18 live qs (pid 71875) 60s as-used: cpu 5.58% own; PSS 780 MB RSS 910 MB (load 7-12)
12:21 headless qs idle (fingerbite dismissed): 2.73%; PSS 589 RSS 738
12:22 headless qs active (cursor sweep bars 50ms + ws switch 2s): 5.22%; PSS 594 RSS 743
12:24 demo idle: 0.40% (0.52 w/ children); PSS 51 RSS 100
12:25 demo active (sweep laptop bar y=340): 3.40% (3.52); PSS 59 RSS 109
12:47 full port idle (topbars x2 + infobar + osd/toasts/launcher closed), same window as qs: port 1.65% (2.58 w/ children) PSS 78 RSS 135 | qs 3.35% (4.77) PSS 574 RSS 723
12:48 active sweep port bars: port 3.78% (4.72) PSS 84 RSS 141 | qs (ws switches only) 5.43%
12:49 active sweep qs bars: qs 5.30% (6.68) PSS 575 | port (ws switches only) 3.27%
12:50 port topbars only idle: 0.50% (1.38) PSS 54 RSS 109
12:53 after ActiveTimeblock per-minute fix: port idle 1.15% (2.02) PSS 78 RSS 135 | qs 3.23% (4.60) PSS 562 RSS 711
12:53 port active (sweep port bars) after fix: cpu 2.48% (with child scripts 3.37%) over 60s; PSS 88.5 MB; RSS 146.2 MB
```
