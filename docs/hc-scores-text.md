# Text lane: full `hc.sh all` (lane `text`, head of `hc/text`)

Regenerate: `python3 scripts/hc/table.py ~/.cache/rs-hc/lanes/text/scenes --notes scripts/hc/scene-notes.tsv`.

| module | scene | ssim (primary) | px | same | notes |
|---|---|---|---|---|---|
| Alarm | `alarm` | 99.17 | 99.87 | 98.99 | KLAXON overlay (oalarm toggle) |
| Alarm | `alarm-list` | 99.05 | 99.81 | 98.63 | KLAXON with 3 waiting alarms (fixtures/alarms/waiting.json) |
| Alarm | `alarm-ringing` | 99.13 | 99.84 | 98.70 | ringing takeover (fixtures/alarms/ringing.json) |
| Alarm | `alarm-snoozed` | 98.99 | 99.81 | 98.67 | snoozed alarm, 2 snoozes 1 good nap |
| Background | `background` | 99.85 | 99.85 | 99.82 | wallpaper only |
| Clipboard | `clipboard` | 99.36 | 99.78 | 99.60 | cliphist (empty HOME: no entries) |
| FingerBite | `fingerbite` | 98.83 | 99.81 | 98.94 | check-in overlay (frozen lock countdown) |
| InfoBar | `focus-run` | 98.73 | 99.47 | 96.44 | FocusView with a running task (RunStrips under the hero) |
| InfoBar | `focus-view` | 98.81 | 99.49 | 96.54 | FocusView + RunStrips (focus on) |
| InfoBar | `infobar-default` | 97.52 | 99.38 | 94.00 | whole InfoBar column |
| InfoBar | `infobar-header` | 99.10 | 99.56 | 93.99 | Active/CompactTimeblock header + date row |
| InfoBar | `infobar-tabs` | 99.90 | 99.94 | 99.44 | InfoWorkspaceNav bottom tabs |
| InfoBar | `infotab-2` | 97.52 | 99.38 | 94.00 | tab 2 (Telegram ws 9002; chat cover) |
| InfoBar | `infotab-3` | 97.52 | 99.38 | 94.00 | tab 3 |
| InfoBar | `infotab-4` | 97.52 | 99.38 | 94.00 | tab 4 |
| InfoBar | `infotab-5` | 97.52 | 99.38 | 94.00 | tab 5 |
| InfoBar | `infotab-6` | 97.52 | 99.38 | 94.00 | tab 6 |
| InfoBar | `infotab-7` | 97.52 | 99.38 | 94.00 | tab 7 |
| InfoBar | `infotab-8` | 97.52 | 99.38 | 94.00 | tab 8 |
| InfoBar | `infotab-9` | 97.52 | 99.38 | 94.00 | tab 9 (bell) |
| InfoBar | `plate-typing` | 97.41 | 99.11 | 93.79 | PlateAdd open for typing (accent border, caret) |
| InfoBar | `plates` | 98.81 | 99.66 | 97.61 | TaskList + PlateAdd + ActionCell |
| InfoBar | `rec-dictate` | 99.58 | 99.70 | 97.75 | RecordingStrip, dictation (/tmp/dictate-recording) |
| InfoBar | `rec-noman` | 99.49 | 99.69 | 97.72 | RecordingStrip, voice note to Jilad (/tmp/noman-recording) |
| InfoBar | `task-popover` | 95.31 | 99.00 | 92.71 | TaskDetailPopover (click first plate row; it opens on the main screen left of the InfoBar) |
| InfoBar | `task-run` | 98.55 | 99.51 | 96.21 | RunStrips row over the plate (focus promote; frozen clock = 00:00) |
| InfoBar | `timeline-grid` | 95.92 | 98.96 | 89.65 | HourBars / DayTimeline hour grid |
| InfoBar | `workspace-times` | 98.85 | 99.46 | 92.93 | WorkstationsStrip column (times from the fixture aw-server) |
| InfoBar | `ws-popover` | 98.14 | 99.51 | 95.11 | WorkstationDetailPopover (hover a workstation) |
| Keyboard | `keyboard` | 98.53 | 99.72 | 97.56 | KeyboardPanel on info ws 9006 (tab 6), panel crop |
| Launcher | `launcher` | 99.71 | 99.81 | 99.37 | app launcher |
| Limbo | `limbo-calendar` | 95.57 | 98.93 | 91.78 | AppointmentsCalendar + upcoming (port has an extra LAST BLOCK card) |
| Limbo | `limbo-habits` | 96.73 | 99.44 | 95.24 | HabitsTab / HabitsList / chores |
| Limbo | `limbo-laptop` | 97.45 | 99.49 | 95.41 | LimboDashboard on the laptop |
| Limbo | `limbo-main` | 97.61 | 99.52 | 95.53 | LimboDashboard on main |
| Limbo | `week-pattern` | 96.70 | 99.37 | 93.37 | multi-day HourBars column (known: icons unrotated) |
| Lock | `lock` | 99.68 | 99.83 | 99.76 | session lock (port: not possible) |
| NotiCenter | `noticenter` | 99.88 | 99.95 | 99.51 | notification centre |
| PieMenu | `pie` | 99.70 | 99.92 | 99.51 | pie at laptop centre |
| Settings | `settings` | 98.54 | 99.64 | 96.36 | tab 10 = ws 9010 SettingsPanel (+ headset, brightness, numpad) |
| Snip | `snip` | 99.79 | 99.73 | 99.94 | snip overlay (port: not possible) |
| Toasts | `toast` | 99.83 | 99.85 | 97.58 | notify-send -a slack on the private bus (rules pop only chat apps/browsers); port owns the bus name (RICE_PORT_NOTIFY_DAEMON) |
| TopBar | `topbar-laptop` | 99.15 | 99.73 | 97.52 | laptop bar (eDP-1) |
| TopBar | `topbar-left` | 98.04 | 99.56 | 97.47 | workspace boxes + window list |
| TopBar | `topbar-main` | 97.65 | 99.45 | 95.21 | main screen bar, full width |
| TopBar | `topbar-right` | 97.25 | 99.34 | 92.96 | AI usage, WE quota, CPU/MEM/DSK, mic, idle, clock, date, prayer. Port lacks the "□ <1h 0% 4d" cell, so the AI-usage group shifts ~110 px |
| TopBar popups | `popup-aiusage` | 99.73 | 99.83 | 98.00 | AiUsagePopup (hover) |
| TopBar popups | `popup-clock` | 99.47 | 99.58 | 99.22 | Clock popup (hover) |
| TopBar popups | `popup-fingerbite` | 99.79 | 99.93 | 99.40 | FingerBitePopup (hover the laptop bar bell) |
| TopBar popups | `popup-prayer` | 98.74 | 99.50 | 98.51 | PrayerPopup (hover) |
| TopBar popups | `popup-prayer-da` | 99.11 | 99.81 | 98.80 | PrayerPopup for Deir Atiyah (hover, laptop bar) |
| TopBar popups | `popup-resource` | 99.63 | 99.79 | 98.90 | ResourcePopup (hover) |
| TopBar popups | `popup-weather` | 99.86 | 99.94 | 99.24 | WeatherPopup (hover; no network: blank both) |
| TopBar popups | `popup-wequota` | 99.89 | 99.96 | 99.53 | WeQuotaPopup (hover, laptop bar) |
| TopBar popups | `popup-ws` | 99.87 | 99.98 | 99.96 | workspace box hover |
| VoiceInbox | `voicemail` | 99.92 | 99.97 | 99.65 | voicemail inbox |
| VolumeOsd | `volume-osd` | 99.75 | 99.97 | 99.63 | volume flash (port: no ipc) |
| WorkstationLauncher | `wslauncher` | 99.48 | 99.79 | 99.25 | Super+W |
