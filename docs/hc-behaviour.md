# Behaviour parity: how the system drives Quickshell vs the port

The owner's session drives Quickshell in five ways. The port answers all five under the
same names.

## Inventory

| channel | where | port |
|---|---|---|
| `qs -p <rice>/quickshell ipc call T F ...` | `hypr/lib/paths.lua` `M.qs`, used by binds (SUPER+Y, SUPER+ALT+B fingerbite check; mouse:272 fingerbite click; limbo holdHide on release; SUPER+SHIFT+A promptduck; lock; zoom `\|\|` fallback), CTRL+SUPER+R restart, execs.lua autostart | `scripts/rs-qs` is a `qs` drop-in (`ipc call/show`, `kill`, `list`, start with `--no-duplicate`). The switch points `M.qs` at it. Same target/function names, same `Target not found.` / `Function not found.` errors |
| GlobalShortcuts (`hl.dsp.global("quickshell:NAME")`) | keybinds.lua: volumeUp/Down, snipOpen, limboHoldShow/Hide, limboToggle, pieMenu, launcherToggle, workstationLauncherToggle, clipboardToggle | native `hyprland-global-shortcuts-v1` client (`globalShortcut()` in core), the same 10 names under app id `quickshell` |
| IPC targets | Quickshell `IpcHandler`s | `rice/compatIpc.ts` + existing port handlers: volume, brightness, promptduck, plate, aiusage, weather, wequota, weekactivity, anki, azkar, quran, blockers, focusmode, policypause, headset, alarm/oalarm, timeline, limbo, notifications, popups, toasts, voicemail, focus, fingerbite, keyboard, pie, wastemusic |
| D-Bus notifications | qs owns `org.freedesktop.Notifications` | `scripts/notifd.py` owns it in production (queued, not replacing) |
| timeline side effects | Timeline.qml: sync-runtime, policy focus, auto actions, OBS accessory sync, work/break sounds, waste-time music | `rice/timelineEffects.ts` (same scripts, same mpv fades 3 s / 10 s) |
| sounds, caret | SoundBank (limbo hand), Timeline sounds; Qt caret (1000 ms flash, ComposeForm red 2 px, GuardPuzzle 3 px) | `rice/sound.ts` (`pw-play`), HandTab cue sites; core `Input` caretColor/caretWidth/caretFlashMs |

`qs -c ii` binds (studylock, qs-remind) belong to the old ii config and are unaffected.
`aw_watcher_quickshell_workstations.py` reads `state/workstations.json` and does not
depend on the shell.

## Not matched

- `scripts/remote/server.py` (pm2) runs the `qs` binary by name for `brightness`.
  After the switch it gets `No running instances`. Fixing it means editing
  obsessive-rice or putting a `qs` shim on pm2's PATH (`/usr/local/bin`, which needs
  root). Left as is.
- Anki block start snapshots (Timeline.qml) are logged, not taken.
- The earned-time toast sound and the Xiaomi DDC focus preset are not ported.
- `limbo show/hide` and `lock status`: see the table notes. Both are expected.

## Results

`HC_LANE=behav HC_CPUS=0,1 scripts/hc/behav.sh all`. ref = Quickshell, cand = the
port with the post-switch `paths.lua`, production mode (`RICE_PORT_DRY_RUN=0`, own
notifd). "screen changed" means SSIM against the side's own baseline was below 99.
`same?` means the replies are equal, the screens changed (or stayed) together, and the
ref-vs-cand SSIM is at least 80. Pixel distance belongs to the visual lanes.

Keys are sent through virtual-input with explicit `mods` (Hyprland matches binds on the
modifier state, which the virtual keyboard does not derive from key events). Before
that fix, every bind row read "no screen change" on both sides.

| item | qs | rs | same? |
|---|---|---|---|
| `ipc limbo toggle` | { "visible": true, "manual_visible": true, "hold_visible": false, "enforced_visible": false, "selectable": fal | { "visible": true, "manual_visible": true, "hold_visible": false, "enforced_visible": false, "selectable": fal | yes |
| `ipc limbo show/hide` | target limbo function toggle(): string function status(): string function screens(): string function setScreen | screen changed | no (screen changed only on rs; reply differs) — expected: `qs ipc call limbo show` hits the qs CLI built-in `show` (prints the function list); the binds use `holdShow`/`toggle`, which match |
| `ipc limbo holdShow/holdHide` | screen changed | screen changed (vs qs ssim 94.73) | yes |
| `ipc launcher toggle` | screen changed | screen changed (vs qs ssim 98.89) | yes |
| `ipc launcher open/close` | screen changed | screen changed (vs qs ssim 98.89) | yes |
| `ipc clipboard toggle` | screen changed | screen changed (vs qs ssim 99.35) | yes |
| `ipc workstationLauncher toggle` | screen changed | screen changed (vs qs ssim 99.35) | yes |
| `ipc pie openAt` | no screen change | no screen change | yes |
| `ipc snip toggle` | screen changed | screen changed (vs qs ssim 99.77) | yes |
| `ipc volume flash` | no screen change | no screen change | yes |
| `ipc volume up` | no screen change | no screen change | yes |
| `ipc oalarm toggle` | screen changed | screen changed (vs qs ssim 96.90) | yes |
| `ipc fingerbite check` | screen changed | screen changed (vs qs ssim 99.64) | yes |
| `ipc notifications toggle` | open=true; screen changed | open=true; screen changed (vs qs ssim 99.17) | yes |
| `ipc notifications centre open` | open=true; screen changed | open=true; screen changed (vs qs ssim 99.17) | yes |
| `ipc voicemail toggle` | open=true; screen changed | open=true; screen changed (vs qs ssim 99.51) | yes |
| `ipc focusmode toggle` | screen changed | screen changed (vs qs ssim 100.00) | yes |
| `ipc policypause toggle` | no screen change | no screen change | yes |
| `ipc promptduck toggle` | on; no screen change | on; no screen change | yes |
| `ipc keyboard togglepress` | no screen change | no screen change | yes |
| `ipc limbo status` | { "visible": false, "manual_visible": false, "hold_visible": false, "enforced_visible": false, "selectable": f | { "visible": false, "manual_visible": false, "hold_visible": false, "enforced_visible": false, "selectable": f | yes |
| `ipc limbo screens` | both; no screen change | both; no screen change | yes |
| `ipc timeline status` | {"now":"2026-12-31T14:30:00","asleep":false,"active":"b-576b1b530d","pool":94,"waste_min":739,"lockout":false, | {"now":"2026-12-31T14:30:00","asleep":false,"active":"b-576b1b530d","pool":94,"waste_min":739,"lockout":false, | yes |
| `ipc notifications status` | count=0 unread=0 silent=false tab=all rules=4 centre=closed lastSeenAt=2026-12-28T01:55:57.441Z byTab={"all":0 | count=0 unread=0 silent=false tab=all rules=4 centre=closed lastSeenAt=2026-12-28T01:55:57.441Z byTab={"all":0 | yes |
| `ipc notifications explain Telegram hi im` | {"mode":"persistent","timeoutMs":0}; no screen change | {"mode":"persistent","timeoutMs":0}; no screen change | yes |
| `ipc toasts status` | {"up":0,"hidden":0,"held":false,"cards":[]}; no screen change | {"up":0,"hidden":0,"held":false,"cards":[]}; no screen change | yes |
| `ipc popups status` | {"current":"","urgent":false,"queue":[]}; no screen change | {"current":"","urgent":false,"queue":[]}; no screen change | yes |
| `ipc blockers status` | {"open":0,"due":[],"snoozed":0,"nextWakeMs":0}; no screen change | {"open":0,"due":[],"snoozed":0,"nextWakeMs":0}; no screen change | yes |
| `ipc voicemail status` | open=false unread=0 items=0 dnd=false playing=null; no screen change | open=false unread=0 items=0 dnd=false playing=null; no screen change | yes |
| `ipc focus status` | {"state":"idle","runs":[]}; no screen change | {"state":"idle","runs":[]}; no screen change | yes |
| `ipc fingerbite status` | active=false onScreen=false running=true streak=94/318 reminders=98 lock=0 can_answer=false due_in=21600s next | active=false onScreen=false running=true streak=94/318 reminders=98 lock=0 can_answer=false due_in=21600s next | yes |
| `ipc oalarm status` | no screen change | no screen change | yes |
| `ipc brightness status` | laptop=50 xiaomi=0; no screen change | laptop=50 xiaomi=0; no screen change | yes |
| `ipc promptduck status` | enabled=false percent=90; no screen change | enabled=false percent=90; no screen change | yes |
| `ipc policypause status` | paused=false remaining= paused_until=2026-08-13T13:53:13.747Z; no screen change | paused=false remaining= paused_until=2026-08-13T13:53:13.747Z; no screen change | yes |
| `ipc focusmode status` | active=false laptop=eDP-1 dpms=on; no screen change | active=false laptop=eDP-1 dpms=on; no screen change | yes |
| `ipc headset status` | u2i=off q20i=off; no screen change | u2i=off q20i=off; no screen change | yes |
| `ipc volume status` | no screen change | no screen change | yes |
| `ipc wastemusic status` | enabled=true wanted=false anim=false wasteLocked=false playing=false gain=0.0 socket=false; no screen change | enabled=true wanted=false anim=false wasteLocked=false playing=false gain=0.0 socket=false; no screen change | yes |
| `ipc anki status` | { "status": "no daily anki target", "connected": false, "source": { "error": null, "goal_date": "2026-12-31",  | { "status": "no daily anki target", "connected": false, "source": { "error": null, "goal_date": "2026-12-31",  | yes |
| `ipc weather status` | no screen change | no screen change | yes |
| `ipc wequota status` | no screen change | no screen change | yes |
| `ipc aiusage status` | no screen change | no screen change | yes |
| `ipc weekactivity status` | no screen change | no screen change | yes |
| `ipc alarm status` | no screen change | no screen change | yes |
| `ipc keyboard status` | layout=EN show_pressed=true; no screen change | layout=EN show_pressed=true; no screen change | yes |
| `ipc pie state` | {"opened":false,"screen":"","node":"Menu","depth":0,"hovered":-1,"cx":0,"cy":0}; no screen change | {"opened":false,"screen":"","node":"Menu","depth":0,"hovered":-1,"cx":0,"cy":0}; no screen change | yes |
| `ipc lock status` | Function not found.; no screen change | {"locked":false,"reason":"","alarmState":"idle"}; no screen change | no (reply differs) — expected: the port adds `lock status`; qs has no such function |
| `ipc nosuch call` | Target not found.; no screen change | Target not found.; no screen change | yes |
| `global limboToggle` | screen changed | screen changed (vs qs ssim 94.73) | yes |
| `global limboHoldShow/Hide` | screen changed | screen changed (vs qs ssim 94.73) | yes |
| `global launcherToggle` | screen changed | screen changed (vs qs ssim 98.89) | yes |
| `global clipboardToggle` | screen changed | screen changed (vs qs ssim 99.35) | yes |
| `global workstationLauncherToggle` | screen changed | screen changed (vs qs ssim 99.35) | yes |
| `global snipOpen` | screen changed | screen changed (vs qs ssim 99.77) | yes |
| `global pieMenu` | no screen change | no screen change | yes |
| `global volumeUp` | no screen change | no screen change | yes |
| `global volumeDown` | no screen change | no screen change | yes |
| `bind SUPER+Y (fingerbite check)` | screen changed | screen changed (vs qs ssim 99.64) | yes |
| `bind SUPER+ALT+B (fingerbite check)` | screen changed | screen changed (vs qs ssim 99.64) | yes |
| `bind SUPER+ALT+L (limboToggle)` | screen changed | screen changed (vs qs ssim 94.73) | yes |
| `bind CTRL+ALT+G (limboToggle)` | screen changed | screen changed (vs qs ssim 94.73) | yes |
| `bind SUPER+P (launcher)` | screen changed | screen changed (vs qs ssim 98.89) | yes |
| `bind SUPER+V (clipboard)` | screen changed | screen changed (vs qs ssim 99.35) | yes |
| `bind SUPER+W (workstation launcher)` | screen changed | screen changed (vs qs ssim 99.35) | yes |
| `bind SUPER+SHIFT+S (snip)` | screen changed | screen changed (vs qs ssim 99.77) | yes |
| `bind SUPER+SHIFT+A (promptduck)` | no screen change | no screen change | yes |
| `bind hold CTRL+ALT (limbo peek)` | screen changed | screen changed (vs qs ssim 94.73) | yes |
| `bind CTRL+ALT released (peek hides)` | no screen change | no screen change | yes |

## Switch and undo

```
~/code/react-shell/scripts/switch-to-react-shell.sh [--plan]
~/code/react-shell/scripts/switch-to-quickshell.sh [BACKUP_DIR] [--plan]
```

The switch backs up `hypr/lib/paths.lua` (plus a manifest with sha256s) to
`~/.cache/rs-hc/backup/<ts>` (`latest` symlink). It then:
1. rewrites the one `M.qs` line to `scripts/rs-qs`, and checks the result with `luac -p`;
2. stops Quickshell (TERM, then KILL after 5 s) and reloads Hyprland;
3. starts the port the way execs.lua does (`bash -lc "rs-qs -p ... --no-duplicate | tee /tmp/qs-log"`,
   production: `NODE_ENV=production`, no DRY_RUN) and waits for its IPC.

Autostart, the IPC binds and CTRL+SUPER+R all go through `M.qs`, so they follow it.
On error the change is rolled back. The undo restores the byte-identical backup
(after checking its sha). If `paths.lua` was edited after the switch, the undo keeps
that copy as `paths.lua.at-undo`. It then stops the port, reloads, starts Quickshell
and waits for its IPC.

Tested only in the headless sandbox: `HC_LANE=behavsw HC_CPUS=0,1 scripts/hc/switch-test.sh`.
26/26 pass:
- the switch, one port, production env, backup;
- SUPER+Y reaches the port, SUPER+ALT+L toggles limbo;
- the execs.lua autostart expression starts the port, and `--no-duplicate` keeps one;
- CTRL+SUPER+R restarts it;
- the undo: byte-identical `paths.lua`, no port left, Quickshell answers and SUPER+Y reaches it;
- a second undo is harmless.

Not run on the live session.

Idle production port, headless, 60 s: **1.6 % of one core, RSS 183 MB, PSS 114 MB**
(notifd child PSS 15 MB).
