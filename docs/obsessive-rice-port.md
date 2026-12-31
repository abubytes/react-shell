# obsessive-rice on react-shell: port and performance

The QML shell (`~/code/obsessive-rice/quickshell`, Quickshell) rebuilt as a react-shell
app in `apps/obsessive-rice`, to measure what react-shell costs on this laptop.
Branch `feat/obsessive-rice-port`, local only.

## Numbers

CPU is a share of one core (100% = one core busy), from `/proc/PID/stat` utime+stime.
"With children" adds the scripts the shell runs (prayer CLI, `pactl`, `curl`, …).
Memory is PSS from `/proc/PID/smaps_rollup`; RSS is given beside it.

### Final: everything visible ported (15:42–15:45)
Both shells in their own headless Hyprland, same state copy, same pieces shown (two top
bars, InfoBar, nothing else open), measured in the same 60 s windows. The port figure
is the bun process plus its `notifd.py` helper, which does what Quickshell's built-in
notification server does.

| what | Quickshell | react-shell port |
|---|---|---|
| idle, 60 s | 2.2% (3.4 with children), PSS 806 MB, RSS 961 MB | 1.5% (3.2 with children), PSS 136 MB, RSS 222 MB |
| scripted scene, 62 s (`scene.sh`: workspace switches, two windows, InfoBar tabs, list scrolling, launcher with typing, a test notification on a private D-Bus, cursor over the bars) | mean 6.8%, PSS 793 MB (peak 807) | mean 6.4%, PSS 138 MB (peak 170) |
| the same scene for the comparison video, earlier | 7.6%, 819 MB | 5.3%, 139 MB |

Under load the two cost about the same CPU; the port uses about one sixth of the memory.

### Earlier, with only the bars ported (12:18–12:53)
| what | idle CPU | active CPU | PSS | RSS |
|---|---|---|---|---|
| his live Quickshell, as he used it (not idle-controlled, load 7–12) | 5.6% | — | 780 MB | 910 MB |
| Quickshell, full rice, headless Hyprland | 3.2–3.4% (4.6–4.8 with children) | 5.3–5.4% (6.7–7.1) | 562–594 MB | 711–743 MB |
| react-shell demo bar (`examples`), headless | 0.40% (0.52) | 3.4% (3.5) | 51–59 MB | 100–109 MB |
| react-shell port, top bars only | 0.50% (1.38) | — | 54 MB | 109 MB |
| react-shell port, bars + InfoBar | 1.15% (2.02) | 2.5–3.8% (3.4–4.7) | 78–89 MB | 135–146 MB |

"Active" there means the cursor sweeping the bars every 50 ms and a workspace change
every 2 s.

### Method
- Two headless instances from obsessive-rice's `bin/headless-hypr.sh` (private KWin plus
  the Hyprland fork running the real `hypr/hyprland.lua`; outputs eDP-1 and HDMI-A-1
  split into ~1/~2; a scratch copy of the tree and a state snapshot). A runs Quickshell
  (`~/.cache/rs-port-hypr`), B runs the port (`~/.cache/rs-port-hypr2`). Both in bwrap
  with a private `/tmp` and `/run/user`, and a private D-Bus session with a test
  notification sender.
- The port runs with `RICE_PORT_DRY_RUN=1`: every action (power, network, alarms,
  sending, deleting, brightness, headset, Lua dispatch of real moves) is only logged.
  The alarm daemon is read with GETs only; its writes are dry runs.
- Fixture data for alarms, clipboard, voicemail and notifications in both sandboxes.
  The sandbox copy of `hypr/hyprland/rules.lua` has the clipboard `no_screen_share`
  rule commented out, or both clipboards capture black.
- Everything ran under `nice`/`ionice -c3`, my builds idle. Load average 6–9 on 8 cores
  from his own work.

### Where the comparison is not like for like
- **The QML shell did a little more** at the time of these numbers: the waste-time music and
  Quickshell's global shortcuts (both ported since, on hc/behav). Quickshell also keeps every
  popup built and hidden; the port builds a popup when it opens, so its idle number does not
  include them.
- **Sandbox data.** No network: weather, WE quota and ActivityWatch are blank in both.
  The Xiaomi DDC reads 0 in A (no i2c in its sandbox).
- **Age.** Headless Quickshell had run for about two hours with several hot reloads;
  the port had been restarted a minute before the idle run.

## Screenshots

Side-by-side pairs (Quickshell left, port right) in `/tmp/react-shell-shots/pairs/`,
one per piece: top bar (`tb-*`), InfoBar (`info-*`, `tabs-*`, `timeline-*`,
`study-slot`, `focus-*`, `task-popover`, `ws-popover*`, `strip`, `voice-*`, `rec-*`),
notifications (`toast-*`, `centre*`), limbo tabs (`limbo-*`), finger-bite (`fb-*`,
`fingerbite`), alarms (`alarm-*`, `guard-puzzle`, `limbo-alarm`), clipboard, launcher,
settings (`settings-*`), keyboard, chat cover (`chatcover*`), pie menu (`pie-*`) and
the Super+W launcher (`wslauncher`). Earlier single shots are in
`/tmp/react-shell-shots`; `live/` holds crops of his real bars only.

## Visible differences that remain
- Qt draws some text a little heavier than Pango. Text is unhinted grayscale-subpixel in
  both now (`REACT_SHELL_TEXT_HINT=none`), so the `--` ligature sits on the same rows.
- Text caret and sounds: ported on hc/behav (the caret blinks like Qt's; SoundBank and the
  timeline cues play through `pw-play`). See docs/hc-behaviour.md.
- No 140 ms glide on a day flip in the hour grid; no Anki block snapshots or live
  throughput; focus mode does not apply the Xiaomi DDC preset; the headset list is the
  catalog plus `bt-headset.py status`, not live BT/PipeWire nodes.
- Super+W window search finds apps by desktop id and name, not `StartupWMClass`.
- The Super+W card centres on first reveal; Quickshell keeps the position from the
  screen it was first shown on, so the two can sit at different heights.

## Run it next to the real bar

```sh
cd ~/code/react-shell && RICE_PORT_DRY_RUN=1 nice -n 10 bun run apps/obsessive-rice/src/entry.wayland.tsx >/tmp/rice-port.log 2>&1 &
```
`RICE_PORT_DRY_RUN=1` makes every click only log; drop it to make clicks work.
`RICE_PORT_ONLY=topbar,infobar,…` mounts only the named pieces (`background`,
`infobar`, `toasts`, `noticenter`, `settings`, `keyboard`, `chatcover`, `topbar`,
`limbo`, `alarm`, `wslauncher`, `osd`, `launcher`, `clipboard`, `pie`, `fingerbite`).
IPC like `qs ipc call`: `scripts/rs-qs ipc call <target> <function> [args]` (or
`bun apps/obsessive-rice/scripts/ipc.ts ...`); every QML IpcHandler target and function exists,
and the ten `quickshell:*` GlobalShortcuts are registered (hyprland-global-shortcuts-v1).

## Switch his session to the port, and back

```sh
~/code/react-shell/scripts/switch-to-react-shell.sh --plan   # what it would do
~/code/react-shell/scripts/switch-to-react-shell.sh          # switch (backup in ~/.cache/rs-hc/backup/)
~/code/react-shell/scripts/switch-to-quickshell.sh           # exact undo
```
The switch edits one line, `M.qs` in obsessive-rice's `hypr/lib/paths.lua`, to run
`scripts/rs-qs` (a `qs` drop-in that starts the port in production and forwards `ipc call`).
The autostart, the `Paths.qs ... ipc call` binds and CTRL+SUPER+R all read M.qs; the
`global quickshell:*` binds need no change. Tested only in the headless sandbox
(`scripts/hc/switch-test.sh`). Details and results: docs/hc-behaviour.md.

Undo: `pkill -f 'obsessive-rice/src/entry.wayland'`

Tests: run `env -u WAYLAND_DISPLAY bun test packages`. With `WAYLAND_DISPLAY` set, the
core tests open real surfaces on the live desktop.

## Code map (`apps/obsessive-rice/src`)
- `rice/env.ts` resolves repo, state and `rice.env` (Machine.qml rules) from env or
  next to this checkout. Nothing is hard-coded.
- `rice/stores.ts`: JSON files watched with inotify, polled commands, `act()`
  (logs only under dry run), `patchJson()` for view-state files.
- `rice/hypr.ts`: the Hyprland socket and events, and Lua dispatch.
- `rice/qmljs.ts` loads the QML `.pragma library` JS as is (workspaceSlots.js,
  painter.js, storyRows.js, hand.js, focusMachine.js, keymaps.js, layout.js, …), and
  `rice/qmlSingleton.ts` runs a whole QML Singleton's properties and functions as is
  (used for `OAlarm.qml`), so the logic is shared rather than copied.
- `rice/ipc.ts`: IpcHandler targets on a unix socket.
- `bars/`, `info/`, `limbo/`, `alarm/`, `popups/`, `settings/`, `ui/`: the components.
- `textdefaults.ts` (imported first) sets the text rendering env through libc `setenv`,
  because Bun's `process.env` does not reach C `getenv`.

### Framework changes (`packages/`, 11 files, +153 lines)
Pango markup in `Text` (`markup`), `pointerEvents` (`none` / `box-none`), `onLayout`
with the surface-local rect, per-surface `renderScale` (draw small, let the compositor
stretch), `REACT_SHELL_TEXT_HINT` in the native text path, and `every` / `onWallClock` /
`delay` exported from services. Qt-style icon lookup (`rice/icons.ts`) and font loading
through FFI (`rice/fonts.ts`) live in the app. The pie menu and Super+W launcher rely on
react-shell's existing rule that a surface's input region is what it draws, so they stay
mapped with nothing drawn and take no clicks until opened.

### Lock screen and snip (added on hc/lock)
- **Session lock**: `<Surface layer="lock" output=…>` is an `ext_session_lock_surface_v1`
  (native `RS_LAYER_LOCK`). The first one locks the session; when none is left (checked once
  per poll, so a re-created surface never unlocks in between) it unlocks. A client that dies
  leaves the session locked, as the protocol wants. `useSessionLockState()` reports
  pending / locked / finished. Lock surfaces are never committed without a buffer.
- **Screen copy**: `captureOutput(name)` copies an output through `zwlr_screencopy_manager_v1`
  into a pinned in-memory picture (`capture.src` works as an `<Image src>`, `savePng()`,
  `release()`); the image cache never evicts it.
- The live lock (`LateLock.qml` → `modules/lock/Lock.qml` + `LockSurface.qml`) has no
  password: it is the day gate (OPEN corner, sleep/wake, alarm ritual). So no PAM helper was
  needed; `SessionLock.qml` and `Alarm.qml` run through `qmlSingleton`, daemon POSTs and the
  timeline CLI are dry-run under `RICE_PORT_DRY_RUN`. IPC: `lock activate|deactivate|
  forceDeactivate|dayDone|status`, `snip open|close|toggle`.
- Snip copies each screen before its overlay maps, then shows the freeze under the dim, the
  four slabs and the accent frame; the crop goes through `scripts/runtime/snip-encode.sh`
  (`/tmp/screenshot.png` + `wl-copy`) like Quickshell.
- Scenes: `scripts/hc-lock/hc.sh` (on the shared harness). The snip scenes need the
  `quickshell:screenshot` `no_screen_share` rule off in the scratch config, or every grab of
  the overlay is black; `snip-card*` put the same picture under it on both sides.

### What react-shell still cannot do
- **Shader effects**: no fragment shaders, so card shaders and the distance-field blur
  are drawn with plain fills.
- No `xdg_popup`; popups are layer surfaces.

## Components
| QML file | status | port |
|---|---|---|
| `lock-layouts/centered.qml` | unused | only loaded by `sandbox-lock.qml`, a prototype run by hand; not reached from shell.qml |
| `modules/alarm/AlarmList.qml` | done | alarm/AlarmList.tsx, alarm/AlarmOverlay.tsx |
| `modules/alarm/AlarmOverlay.qml` | done | alarm/AlarmOverlay.tsx, entry.wayland.tsx |
| `modules/alarm/AlarmTab.qml` | done | alarm/AlarmTab.tsx, alarm/AlarmOverlay.tsx |
| `modules/alarm/ComposeForm.qml` | done | alarm/ComposeForm.tsx, alarm/AlarmOverlay.tsx |
| `modules/alarm/GuardPuzzle.qml` | done | alarm/GuardPuzzle.tsx, alarm/AlarmOverlay.tsx |
| `modules/alarm/GuardStayUp.qml` | done | alarm/AlarmOverlay.tsx |
| `modules/alarm/KlaxonDial.qml` | done | alarm/KlaxonDial.tsx, alarm/KlaxonHero.tsx |
| `modules/alarm/KlaxonHero.qml` | done | alarm/KlaxonHero.tsx, alarm/AlarmOverlay.tsx |
| `modules/alarm/KlaxonTakeover.qml` | done | alarm/AlarmOverlay.tsx |
| `modules/alarm/KPicker.qml` | done | alarm/ComposeForm.tsx |
| `modules/alarm/PickArrow.qml` | done | alarm/ComposeForm.tsx (KPicker) |
| `modules/alarm/StickyAlarm.qml` | done | alarm/AlarmOverlay.tsx |
| `modules/background/Background.qml` | done | desktop/Background.tsx, entry.wayland.tsx |
| `modules/clipboard/Clipboard.qml` | done | popups/Clipboard.tsx, entry.wayland.tsx |
| `modules/common/Appearance.qml` | done | info/InfoChatCover.tsx, settings/KeyboardPanel.tsx |
| `modules/common/Config.qml` | done | bars/popups.tsx, info/TaskList.tsx |
| `modules/common/duration.js` | done | bars/Clock.tsx, info/InfoChatCover.tsx |
| `modules/common/Machine.qml` | done | info/HourBars.tsx, info/InfoBar.tsx |
| `modules/common/TipDebug.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `modules/common/wheelnotch.js` | partly | own notch counting (wheel delta summed per 15 units), not the shared JS |
| `modules/common/wheelnotch.test.mjs` | unused | test, tool or prototype, or not reached from shell.qml |
| `modules/common/widgets/Card.qml` | done | limbo/HandTab.tsx, popups/Clipboard.tsx |
| `modules/common/widgets/FastWheel.qml` | done | ui/ListBox.tsx |
| `modules/common/widgets/HoverPopup.qml` | done | ui/HoverPopup.tsx, bars/TopBar.tsx |
| `modules/common/widgets/IconButton.qml` | done | popups/NotiCenter.tsx, ui/notif.tsx |
| `modules/common/widgets/Marquee.qml` | done | ui/Marquee.tsx, info/FocusView.tsx |
| `modules/common/widgets/NotchCounter.qml` | done | limbo/LimboDashboard.tsx |
| `modules/common/widgets/PillBox.qml` | done | bars/TopBar.tsx |
| `modules/common/widgets/Tip.qml` | done | ui/Tip.tsx, info/FocusView.tsx |
| `modules/fingerBite/FingerBiteOverlay.qml` | done | entry.wayland.tsx, popups/FingerBite.tsx |
| `modules/headset/HeadsetPanel.qml` | partly | settings/SettingsPanel.tsx; catalog + bt-headset.py status, no live BT/PipeWire nodes |
| `modules/infoBar/ActiveTimeblock.qml` | done | info/InfoBar.tsx, info/Timeblock.tsx |
| `modules/infoBar/AnkiBlockHover.qml` | done | info/AnkiBlockHover.tsx, info/HourBars.tsx |
| `modules/infoBar/AnkiDeckRow.qml` | done | info/StudySlot.tsx |
| `modules/infoBar/BlockAnkiPanel.qml` | done | info/StudySlot.tsx |
| `modules/infoBar/BlockTargetRow.qml` | done | info/StudySlot.tsx |
| `modules/infoBar/CompactTimeblock.qml` | done | info/InfoBar.tsx, info/Timeblock.tsx |
| `modules/infoBar/DayTimeline.qml` | done | info/HourBars.tsx (hours / hourCols; canvas mode unused) |
| `modules/infoBar/FocusView.qml` | done | info/FocusView.tsx, info/HourBars.tsx |
| `modules/infoBar/HourBars.qml` | partly | info/HourBars.tsx; no 140 ms glide on a day flip |
| `modules/infoBar/InfoBar.qml` | done | info/InfoBar.tsx, entry.wayland.tsx |
| `modules/infoBar/InfoChatCover.qml` | done | info/InfoChatCover.tsx, entry.wayland.tsx |
| `modules/infoBar/InfoWorkspaceNav.qml` | done | info/InfoBar.tsx |
| `modules/infoBar/LetterToggle.qml` | done | info/TaskList.tsx |
| `modules/infoBar/QuickSharePanel.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `modules/infoBar/RecordingStrip.qml` | done | info/RecordingStrip.tsx, info/InfoBar.tsx |
| `modules/infoBar/StudyAnkiPanel.qml` | done | info/StudySlot.tsx |
| `modules/infoBar/TaskDetailPopover.qml` | done | info/TaskDetailPopover.tsx, info/TaskList.tsx |
| `modules/infoBar/TaskList.qml` | done | info/TaskList.tsx, info/FocusView.tsx |
| `modules/infoBar/TimelineList.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `modules/infoBar/timeline/painter.js` | done | rice/painter.ts, info/FocusView.tsx |
| `modules/infoBar/VoiceInbox.qml` | done | info/VoiceInbox.tsx, info/InfoBar.tsx |
| `modules/infoBar/WorkstationDetailPopover.qml` | done | info/WorkstationsStrip.tsx |
| `modules/infoBar/WorkstationNumpad.qml` | done | settings/SettingsPanel.tsx |
| `modules/infoBar/WorkstationsStrip.qml` | done | info/WorkstationsStrip.tsx, info/InfoBar.tsx |
| `modules/keyboard/KeyboardBoard.qml` | done | settings/KeyboardPanel.tsx |
| `modules/keyboard/KeyboardPanel.qml` | done | settings/KeyboardPanel.tsx, entry.wayland.tsx |
| `modules/keyboard/keymaps.js` | done | settings/KeyboardPanel.tsx |
| `modules/launcher/Launcher.qml` | done | popups/Launcher.tsx, entry.wayland.tsx |
| `modules/limbo/AppointmentsCalendar.qml` | done | limbo/LimboDashboard.tsx, limbo/panes.tsx |
| `modules/limbo/AzkarTab.qml` | done | limbo/AzkarTab.tsx, limbo/LimboDashboard.tsx |
| `modules/limbo/DietGymPane.qml` | done | limbo/LimboDashboard.tsx, limbo/panes.tsx |
| `modules/limbo/HabitsList.qml` | done | limbo/LimboDashboard.tsx, limbo/panes.tsx |
| `modules/limbo/HabitsTab.qml` | done | limbo/HabitsTab.tsx, limbo/LimboDashboard.tsx |
| `modules/limbo/hand/CardItem.qml` | done | limbo/HandTab.tsx |
| `modules/limbo/hand/hand.js` | done | limbo/HandTab.tsx, limbo/LimboDashboard.tsx |
| `modules/limbo/hand/SoundBank.qml` | done | rice/sound.ts, limbo/HandTab.tsx (pw-play, two voices per cue) |
| `modules/limbo/HandTab.qml` | done | limbo/HandTab.tsx, limbo/LimboDashboard.tsx |
| `modules/limbo/LimboDashboard.qml` | done | limbo/LimboDashboard.tsx, entry.wayland.tsx |
| `modules/limbo/QuranWird.qml` | done | limbo/AzkarTab.tsx |
| `modules/limbo/WeekView.qml` | done | limbo/WeekView.tsx, limbo/LimboDashboard.tsx |
| `modules/lock/LockContext.qml` | done | lock/Lock.tsx (its signals are empty in the QML) |
| `modules/lock/Lock.qml` | done | lock/Lock.tsx, rice/lock.ts, entry.wayland.tsx |
| `modules/lock/LockSurface.qml` | done | lock/LockSurface.tsx |
| `modules/notiCenter/GroupHeader.qml` | done | alarm/AlarmList.tsx, popups/NotiCenter.tsx |
| `modules/notiCenter/NotiCenter.qml` | done | popups/NotiCenter.tsx, entry.wayland.tsx |
| `modules/notiCenter/NotifButton.qml` | done | popups/NotiCenter.tsx, popups/Toasts.tsx |
| `modules/notiCenter/NotifCard.qml` | done | popups/NotiCenter.tsx |
| `modules/notiCenter/notifText.js` | done | ui/notif.tsx |
| `modules/notiCenter/NotifTile.qml` | done | popups/NotiCenter.tsx, popups/Toasts.tsx |
| `modules/notiCenter/NotiPanel.qml` | done | info/InfoBar.tsx, popups/NotiCenter.tsx |
| `modules/notiCenter/ToastCard.qml` | done | popups/Toasts.tsx |
| `modules/notiCenter/ToastLayer.qml` | done | entry.wayland.tsx, popups/Toasts.tsx |
| `modules/pieMenu/layout.js` | done | info/HourBars.tsx, info/VoiceInbox.tsx |
| `modules/pieMenu/PieMenu.qml` | done | popups/PieMenu.tsx, entry.wayland.tsx |
| `modules/pieMenu/PieOverlay.qml` | done | entry.wayland.tsx, popups/PieMenu.tsx |
| `modules/settings/BrightnessPane.qml` | done | settings/SettingsPanel.tsx |
| `modules/settings/PromptDuckPane.qml` | done | settings/SettingsPanel.tsx |
| `modules/settings/SettingsPanel.qml` | done | settings/SettingsPanel.tsx, entry.wayland.tsx |
| `modules/settings/SettingsSlider.qml` | done | settings/SettingsPanel.tsx |
| `modules/settings/SettingsToggle.qml` | done | settings/SettingsPanel.tsx |
| `modules/snip/SnipOverlay.qml` | done | snip/SnipOverlay.tsx, rice/snip.ts |
| `modules/topBar/TopBar.qml` | done | bars/TopBar.tsx, bars/cells.tsx |
| `modules/topBar/widgets/AiUsageIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/AiUsagePopup.qml` | done | bars/TopBar.tsx, bars/popups.tsx |
| `modules/topBar/widgets/BatteryIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/BatteryPopup.qml` | done | bars/TopBar.tsx, bars/popups.tsx |
| `modules/topBar/widgets/Clock.qml` | done | bars/Clock.tsx, bars/TopBar.tsx |
| `modules/topBar/widgets/FingerBitePopup.qml` | done | bars/TopBar.tsx, bars/popups.tsx |
| `modules/topBar/widgets/FocusBlockIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/IdleIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/KeyboardLayout.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/MicIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/PrayerPopup.qml` | done | bars/TopBar.tsx, bars/popups.tsx |
| `modules/topBar/widgets/PrayerTime.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/ResourceIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/ResourcePopup.qml` | done | bars/TopBar.tsx, bars/popups.tsx |
| `modules/topBar/widgets/StudyThroughputIndicator.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `modules/topBar/widgets/WeatherIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/WeatherPopup.qml` | done | bars/TopBar.tsx, bars/popups.tsx |
| `modules/topBar/widgets/WeQuotaIndicator.qml` | done | bars/cells.tsx |
| `modules/topBar/widgets/WeQuotaPopup.qml` | done | bars/TopBar.tsx, bars/popups.tsx |
| `modules/topBar/widgets/WindowList.qml` | done | bars/TopBar.tsx |
| `modules/topBar/widgets/WorkspaceBoxes.qml` | done | bars/TopBar.tsx |
| `modules/topBar/widgets/WorkstationIndicator.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `modules/topBar/widgets/WorkstationNameTag.qml` | done | bars/TopBar.tsx |
| `modules/topBar/widgets/WorkstationTintZone.qml` | done | theme.ts |
| `modules/volumeOsd/VolumeOsdCard.qml` | done | popups/VolumeOsd.tsx |
| `modules/volumeOsd/VolumeOsd.qml` | done | popups/VolumeOsd.tsx, entry.wayland.tsx |
| `modules/workstationLauncher/WorkstationLauncher.qml` | done | popups/WorkstationLauncher.tsx, entry.wayland.tsx |
| `proto/lock-sandbox.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `sandbox-lock.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `services/AiUsage.qml` | done | rice/services.ts |
| `services/Alarm.qml` | not possible | only feeds the lock screen (ext-session-lock) |
| `services/Anki.qml` | partly | rice/anki.ts; no block start/end snapshots, no live throughput |
| `services/AppList.qml` | done | popups/Launcher.tsx |
| `services/Azkar.qml` | done | rice/azkar.ts |
| `services/Battery.qml` | done | rice/services.ts |
| `services/Blockers.qml` | done | rice/voicemail.ts |
| `services/BlockPlan.qml` | done | rice/anki.ts |
| `services/Brightness.qml` | done | settings/SettingsPanel.tsx |
| `services/Cliphist.qml` | done | popups/Clipboard.tsx |
| `services/FingerBite.qml` | done | popups/FingerBite.tsx, rice/fingerbite.ts |
| `services/focusMachine.js` | done | info/FocusView.tsx, rice/focus.ts |
| `services/FocusMode.qml` | partly | rice/limbo.ts; laptop DPMS yes, Xiaomi DDC preset not ported |
| `services/FocusSession.qml` | done | rice/focus.ts |
| `services/Headset.qml` | partly | settings/SettingsPanel.tsx; see HeadsetPanel |
| `services/IdleActivity.qml` | done | rice/services.ts idle |
| `services/InfoBarLayout.qml` | done | info/InfoBar.tsx, info/InfoChatCover.tsx |
| `services/InfoWorkspaces.qml` | done | info/InfoBar.tsx |
| `services/Keyboard.qml` | done | settings/KeyboardPanel.tsx, bars/popups.tsx |
| `services/Life.qml` | done | rice/life.ts, info/TaskList.tsx |
| `services/LowDiscord.qml` | done | info/WorkstationsStrip.tsx |
| `services/Mic.qml` | done | rice/recording.ts, rice/services.ts |
| `services/Notifications.qml` | done | rice/notifications.ts |
| `services/notifications/rules.mjs` | done | limbo/panes.tsx, rice/notifications.ts |
| `services/OAlarm.qml` | done | rice/oalarm.ts, alarm/AlarmList.tsx |
| `services/PolicyPause.qml` | done | rice/limbo.ts |
| `services/Popups.qml` | done | popups/FingerBite.tsx, rice/popups.ts |
| `services/popups/queue.mjs` | done | info/TaskList.tsx, limbo/panes.tsx |
| `services/PromptDuck.qml` | done | info/RecordingStrip.tsx, settings/SettingsPanel.tsx |
| `services/QuickShare.qml` | unused | test, tool or prototype, or not reached from shell.qml |
| `services/Quran.qml` | done | limbo/AzkarTab.tsx, rice/azkar.ts |
| `services/Recording.qml` | done | rice/recording.ts |
| `services/ResourceUsage.qml` | done | rice/services.ts |
| `services/ScheduleOverlay.qml` | done | rice/schedule.ts |
| `services/SessionLock.qml` | not possible | needs ext-session-lock / wlr-screencopy |
| `services/Snip.qml` | not possible | needs ext-session-lock / wlr-screencopy |
| `services/storyRows.js` | done | info/FocusView.tsx, info/InfoBar.tsx |
| `services/TimeDial.qml` | done | info/Timeblock.tsx |
| `services/timeline/core.mjs` | done | alarm/AlarmList.tsx, alarm/AlarmOverlay.tsx |
| `services/Timeline.qml` | done | rice/timeline.ts, rice/timelineEffects.ts (runtime sync, focus, auto actions, sounds), bars/TopBar.tsx |
| `services/Time.qml` | done | popups/Toasts.tsx, rice/services.ts |
| `services/Toasts.qml` | done | popups/Toasts.tsx, rice/toasts.ts |
| `services/Voicemail.qml` | done | rice/voicemail.ts |
| `services/Volume.qml` | done | popups/VolumeOsd.tsx, rice/compatIpc.ts (keys, `volume up/down/flash/status`) |
| `services/WasteMusic.qml` | done | rice/timelineEffects.ts (mpv over its IPC socket, 3 s / 10 s fades) |
| `services/Weather.qml` | done | bars/popups.tsx, rice/services.ts |
| `services/WeekActivity.qml` | done | rice/weekActivity.ts |
| `services/WeQuota.qml` | done | rice/services.ts |
| `services/workspaceSlots.js` | done | bars/TopBar.tsx, popups/WorkstationLauncher.tsx |
| `services/WorkstationActivity.qml` | done | rice/awActivity.ts |
| `services/Workstations.qml` | done | info/WorkstationsStrip.tsx, popups/WorkstationLauncher.tsx |
| `shell.qml` | done | entry.wayland.tsx |

Totals: 175 files: 150 done, 7 partly, 9 unused/test/tool, 8 not possible in react-shell, 1 sound only.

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
15:42 FINAL idle 60s (A qs pid 1464094 | B bun 2264050 + notifd 2264070): qs cpu 2.23% (3.42 w/ children) PSS 806.1 RSS 960.6 | port 1.48% (3.20) PSS 136.2 RSS 221.6 (load 6.6)
15:44 FINAL scene.sh A+B together, 62 one-second samples: qs mean 6.83% PSS mean 793 peak 807 | port mean 6.36% PSS mean 138 peak 170 (load 7.0)
```
