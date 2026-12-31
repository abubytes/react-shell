| module | scene | ssim (primary) | px | same | notes |
|---|---|---|---|---|---|
| Alarm | `alarm` | 99.17 | 99.87 | 99.00 | KLAXON overlay (oalarm toggle) |
| Alarm | `alarm-list` | 99.05 | 99.81 | 98.63 | KLAXON with 3 waiting alarms (fixtures/alarms/waiting.json) |
| Alarm | `alarm-ringing` | 99.08 | 99.83 | 98.69 | ringing takeover (fixtures/alarms/ringing.json) |
| Alarm | `alarm-snoozed` | 99.04 | 99.82 | 98.68 | snoozed alarm, 2 snoozes 1 good nap |
| Background | `background` | 99.85 | 99.85 | 99.82 | wallpaper only |
| Clipboard | `clipboard` | 99.37 | 99.79 | 99.60 | cliphist (empty HOME: no entries) |
| FingerBite | `fingerbite` | 98.83 | 99.81 | 98.94 | check-in overlay (frozen lock countdown) |
| InfoBar | `focus-run` | 98.73 | 99.47 | 96.44 | FocusView with a running task (RunStrips under the hero) |
| InfoBar | `focus-view` | 98.81 | 99.49 | 96.54 | FocusView + RunStrips (focus on) |
| InfoBar | `infobar-default` | 98.94 | 99.60 | 95.79 | whole InfoBar column |
| InfoBar | `infobar-header` | 99.10 | 99.56 | 93.99 | Active/CompactTimeblock header + date row |
| InfoBar | `infobar-tabs` | 99.90 | 99.94 | 99.44 | InfoWorkspaceNav bottom tabs |
| InfoBar | `infotab-2` | 98.94 | 99.60 | 95.79 | tab 2 (Telegram ws 9002; chat cover) |
| InfoBar | `infotab-3` | 98.94 | 99.60 | 95.79 | tab 3 |
| InfoBar | `infotab-4` | 98.94 | 99.60 | 95.79 | tab 4 |
| InfoBar | `infotab-5` | 98.94 | 99.60 | 95.79 | tab 5 |
| InfoBar | `infotab-6` | 98.94 | 99.60 | 95.79 | tab 6 |
| InfoBar | `infotab-7` | 98.94 | 99.60 | 95.79 | tab 7 |
| InfoBar | `infotab-8` | 98.94 | 99.60 | 95.79 | tab 8 |
| InfoBar | `infotab-9` | 98.94 | 99.60 | 95.79 | tab 9 (bell) |
| InfoBar | `plate-typing` | 98.35 | 99.23 | 94.03 | PlateAdd open for typing (accent border, caret) |
| InfoBar | `plates` | 99.26 | 99.72 | 97.72 | TaskList + PlateAdd + ActionCell |
| InfoBar | `rec-dictate` | 99.50 | 99.65 | 97.65 | RecordingStrip, dictation (/tmp/dictate-recording) |
| InfoBar | `rec-noman` | 99.50 | 99.69 | 97.73 | RecordingStrip, voice note to Jilad (/tmp/noman-recording) |
| InfoBar | `task-popover` | 99.18 | 99.45 | 94.18 | TaskDetailPopover (click first plate row; it opens on the main screen left of the InfoBar) |
| InfoBar | `task-run` | 98.94 | 99.55 | 96.31 | RunStrips row over the plate (focus promote; frozen clock = 00:00) |
| InfoBar | `timeline-grid` | 98.43 | 99.44 | 93.27 | HourBars / DayTimeline hour grid |
| InfoBar | `workspace-times` | 98.85 | 99.46 | 92.93 | WorkstationsStrip column (times from the fixture aw-server) |
| InfoBar | `ws-popover` | 99.15 | 99.65 | 95.99 | WorkstationDetailPopover (hover a workstation) |
| Keyboard | `keyboard` | 98.53 | 99.72 | 97.56 | KeyboardPanel on info ws 9006 (tab 6), panel crop |
| Launcher | `launcher` | 99.74 | 99.82 | 99.38 | app launcher |
| Limbo | `limbo-calendar` | 96.08 | 99.01 | 92.45 | AppointmentsCalendar + upcoming (port has an extra LAST BLOCK card) |
| Limbo | `limbo-habits` | 98.05 | 99.66 | 95.82 | HabitsTab / HabitsList / chores |
| Limbo | `limbo-laptop` | 98.27 | 99.56 | 95.11 | LimboDashboard on the laptop |
| Limbo | `limbo-main` | 98.36 | 99.59 | 95.67 | LimboDashboard on main |
| Limbo | `week-pattern` | 98.01 | 99.36 | 91.52 | multi-day HourBars column (known: icons unrotated) |
| Lock | `lock` | 99.68 | 99.83 | 99.76 | session lock (port: not possible) |
| NotiCenter | `noticenter` | 99.88 | 99.95 | 99.51 | notification centre |
| PieMenu | `pie` | 99.70 | 99.92 | 99.52 | pie at laptop centre |
| Settings | `settings` | 99.23 | 99.74 | 97.07 | tab 10 = ws 9010 SettingsPanel (+ headset, brightness, numpad) |
| Snip | `snip` | 99.79 | 99.73 | 99.95 | snip overlay (port: not possible) |
| Toasts | `toast` | 99.83 | 99.85 | 97.64 | notify-send -a slack on the private bus (rules pop only chat apps/browsers); port owns the bus name (RICE_PORT_NOTIFY_DAEMON) |
| TopBar | `topbar-laptop` | 99.19 | 99.71 | 97.29 | laptop bar (eDP-1) |
| TopBar | `topbar-left` | 99.42 | 99.71 | 97.72 | workspace boxes + window list |
| TopBar | `topbar-main` | 98.48 | 99.53 | 95.30 | main screen bar, full width |
| TopBar | `topbar-right` | 97.54 | 99.35 | 92.88 | AI usage, WE quota, CPU/MEM/DSK, mic, idle, clock, date, prayer. Port lacks the "□ <1h 0% 4d" cell, so the AI-usage group shifts ~110 px |
| TopBar popups | `popup-aiusage` | 99.73 | 99.83 | 98.00 | AiUsagePopup (hover) |
| TopBar popups | `popup-clock` | 99.48 | 99.58 | 99.23 | Clock popup (hover) |
| TopBar popups | `popup-fingerbite` | 99.79 | 99.93 | 99.43 | FingerBitePopup (hover the laptop bar bell) |
| TopBar popups | `popup-prayer` | 98.76 | 99.50 | 98.52 | PrayerPopup (hover) |
| TopBar popups | `popup-prayer-da` | 99.10 | 99.82 | 98.84 | PrayerPopup for Deir Atiyah (hover, laptop bar) |
| TopBar popups | `popup-resource` | 99.65 | 99.79 | 98.91 | ResourcePopup (hover) |
| TopBar popups | `popup-weather` | 99.85 | 99.94 | 99.28 | WeatherPopup (hover; no network: blank both) |
| TopBar popups | `popup-wequota` | 99.88 | 99.96 | 99.56 | WeQuotaPopup (hover, laptop bar) |
| TopBar popups | `popup-ws` | 100.00 | 100.00 | 99.99 | workspace box hover |
| VoiceInbox | `voicemail` | 99.92 | 99.97 | 99.65 | voicemail inbox |
| VolumeOsd | `volume-osd` | 99.75 | 99.97 | 99.63 | volume flash (port: no ipc) |
| WorkstationLauncher | `wslauncher` | 99.49 | 99.79 | 99.25 | Super+W |

## Final (lead, merged feat/rs-hillclimb, lane `final`)
56 of 58 scenes ≥ 98 ssim. Below:
- `limbo-calendar` 96.08: Arabic shaping and Qt's elide ("…") of long Arabic titles, Latin glyph weight (Qt vs Pango rasteriser).
- `topbar-right` 97.54: clock glyph positions 0.2–0.3 px off, Arabic glyph rendering.
Note: in one `hc.sh all` run `alarm`/`alarm-list` read 86.7/79.0 (state left by an earlier scene); after `reset` they score 99.17/99.05.
Pairs (ref left | cand right): ~/.cache/rs-hc/final/<scene>.png.
