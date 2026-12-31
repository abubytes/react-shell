# Baseline scores: Quickshell (ref) vs react-shell port (cand)

Run: `scripts/hc/hc.sh all` on 2026-12-31 at 6da63ab (port = `feat/rs-hillclimb` + harness),
frozen clock `2026-12-31 14:30:00` Africa/Cairo, same frozen state on both sides.
Pairs and diffs: `~/.cache/rs-hc/scenes/<scene>/{ref,cand,diff}.png`.
Regenerate this table: `python3 scripts/hc/table.py ~/.cache/rs-hc/scenes --notes scripts/hc/scene-notes.tsv --noise ~/.cache/rs-hc/noise`.

**Primary metric: `ssim`** (luma SSIM, 8x8 windows, %). `px` = 100·(1 − mean|Δ|/255) over RGB, `same` = % pixels
with max channel Δ ≤ 8. See `docs/hc-harness.md`.

## Noise floor
- Same image scored twice: 100.00 / 100.00 / 100.00.
- Ref vs a fresh ref rerun (instance torn down, state re-copied, every scene shot again): 46 of 48 scenes
  100.00 ssim; worst `fingerbite` 99.93, `clipboard` 99.99. Treat anything under ~0.1 as noise.
- Sources removed to get there: wall clock (`lib/hctime.so`), CPU/MEM (`fixtures/proc`), disk (`fixtures/bin/df`),
  brightness, the finger-bite nag (pushed 6 h past the frozen clock), cursor (hidden), scene order (`all` resets first;
  toast / finger-bite / lock restart the shell after).

## Lowest first
- `limbo-calendar` 40.92 ( AppointmentsCalendar + upcoming (port has an extra LAST BLOCK card) )
- `topbar-right` 67.94 (port lacks the "□ <1h 0% 4d" cell; the AI-usage group shifts ~110 px)
- `lock` 71.05 ( session lock (port: not possible) )
- `topbar-main` 74.21 ( main screen bar, full width )
- `popup-aiusage` 75.66 ( AiUsagePopup (hover) )
- `popup-wequota` 75.72 ( WeQuotaPopup (hover) )
- `plates` 78.38 ( TaskList + PlateAdd + ActionCell (known: add field and icons missing, order) )
- `topbar-left` 80.69 ( workspace boxes + window list )
- `infobar-header` 81.80 ( Active/CompactTimeblock header + date row )
- `limbo-main` 82.14 ( LimboDashboard on main )

## All scenes
| module | scene | ssim (primary) | px | same | ref rerun ssim | notes |
|---|---|---|---|---|---|---|
| Alarm | `alarm` | 95.86 | 99.57 | 97.94 | 100.00 | KLAXON overlay (oalarm toggle) |
| Background | `background` | 99.85 | 99.85 | 99.82 | 100.00 | wallpaper only |
| Clipboard | `clipboard` | 98.77 | 99.72 | 99.35 | 99.99 | cliphist (empty HOME: no entries) |
| FingerBite | `fingerbite` | 98.68 | 99.79 | 98.84 | 99.93 | check-in overlay (frozen lock countdown) |
| InfoBar | `focus-view` | 86.19 | 98.01 | 81.48 | 100.00 | FocusView + RunStrips (focus on) |
| InfoBar | `infobar-default` | 83.36 | 98.13 | 86.98 | 100.00 | whole InfoBar column |
| InfoBar | `infobar-header` | 81.80 | 97.40 | 89.00 | 100.00 | Active/CompactTimeblock header + date row |
| InfoBar | `infobar-tabs` | 98.18 | 99.73 | 98.81 | 100.00 | InfoWorkspaceNav bottom tabs |
| InfoBar | `infotab-2` | 83.36 | 98.13 | 86.98 | 100.00 | tab 2 (Telegram ws 9002; chat cover) |
| InfoBar | `infotab-3` | 83.36 | 98.13 | 86.98 | 100.00 | tab 3 |
| InfoBar | `infotab-4` | 83.36 | 98.13 | 86.98 | 100.00 | tab 4 |
| InfoBar | `infotab-5` | 83.36 | 98.13 | 86.98 | 100.00 | tab 5 |
| InfoBar | `infotab-6` | 83.36 | 98.13 | 86.98 | 100.00 | tab 6 |
| InfoBar | `infotab-7` | 83.36 | 98.13 | 86.98 | 100.00 | tab 7 |
| InfoBar | `infotab-8` | 83.36 | 98.13 | 86.98 | 100.00 | tab 8 |
| InfoBar | `infotab-9` | 83.36 | 98.13 | 86.98 | 100.00 | tab 9 (bell) |
| InfoBar | `plates` | 78.38 | 98.03 | 92.84 | 100.00 | TaskList + PlateAdd + ActionCell (known: add field and icons missing, order) |
| InfoBar | `task-popover` | 83.25 | 98.13 | 86.78 | 100.00 | TaskDetailPopover (click first plate row) |
| InfoBar | `timeline-grid` | 84.61 | 98.08 | 76.52 | 100.00 | HourBars / DayTimeline hour grid |
| InfoBar | `workspace-times` | 88.56 | 98.07 | 89.31 | 100.00 | WorkstationsStrip column (both '—': no ActivityWatch headless) |
| InfoBar | `ws-popover` | 84.54 | 98.30 | 88.54 | 100.00 | WorkstationDetailPopover (hover a workstation) |
| Keyboard | `keyboard` | 91.26 | 99.01 | 93.13 | 100.00 | keyboard panel toggle |
| Launcher | `launcher` | 98.42 | 99.68 | 98.93 | 100.00 | app launcher |
| Limbo | `limbo-calendar` | 40.92 | 93.63 | 73.42 | 100.00 | AppointmentsCalendar + upcoming (port has an extra LAST BLOCK card) |
| Limbo | `limbo-habits` | 88.75 | 99.14 | 93.45 | 100.00 | HabitsTab / HabitsList / chores |
| Limbo | `limbo-laptop` | 82.73 | 98.23 | 87.24 | 100.00 | LimboDashboard on the laptop |
| Limbo | `limbo-main` | 82.14 | 98.17 | 86.34 | 100.00 | LimboDashboard on main |
| Limbo | `week-pattern` | 82.58 | 98.21 | 77.49 | 100.00 | multi-day HourBars column (known: icons unrotated) |
| Lock | `lock` | 71.05 | 92.51 | 0.50 | 100.00 | session lock (port: not possible) |
| NotiCenter | `noticenter` | 99.10 | 99.85 | 99.17 | 100.00 | notification centre |
| PieMenu | `pie` | 99.35 | 99.88 | 99.34 | 100.00 | pie at laptop centre |
| Settings | `settings` | 86.13 | 98.70 | 89.52 | 100.00 | tab 10 = ws 9010 SettingsPanel (+ headset, brightness, numpad) |
| Snip | `snip` | 95.75 | 97.18 | 84.04 | 100.00 | snip overlay (port: not possible) |
| Toasts | `toast` | 84.90 | 98.12 | 81.32 | 100.00 | notify-send on the private bus |
| TopBar | `topbar-laptop` | 89.54 | 98.62 | 93.48 | 100.00 | laptop bar (eDP-1) |
| TopBar | `topbar-left` | 80.69 | 96.48 | 83.05 | 100.00 | workspace boxes + window list |
| TopBar | `topbar-main` | 74.21 | 96.66 | 84.56 | 100.00 | main screen bar, full width |
| TopBar | `topbar-right` | 67.94 | 96.85 | 86.08 | 100.00 | AI usage, WE quota, CPU/MEM/DSK, mic, idle, clock, date, prayer. Port lacks the "□ <1h 0% 4d" cell, so the AI-usage group shifts ~110 px |
| TopBar popups | `popup-aiusage` | 75.66 | 96.78 | 77.59 | 100.00 | AiUsagePopup (hover) |
| TopBar popups | `popup-clock` | 98.15 | 99.45 | 98.82 | 100.00 | Clock popup (hover) |
| TopBar popups | `popup-prayer` | 94.37 | 99.10 | 96.91 | 100.00 | PrayerPopup (hover) |
| TopBar popups | `popup-resource` | 92.18 | 99.09 | 96.27 | 100.00 | ResourcePopup (hover) |
| TopBar popups | `popup-weather` | 94.99 | 99.47 | 97.51 | 100.00 | WeatherPopup (hover; no network: blank both) |
| TopBar popups | `popup-wequota` | 75.72 | 96.80 | 77.87 | 100.00 | WeQuotaPopup (hover) |
| TopBar popups | `popup-ws` | 98.46 | 99.94 | 99.71 | 100.00 | workspace box hover |
| VoiceInbox | `voicemail` | 99.41 | 99.90 | 99.41 | 100.00 | voicemail inbox |
| VolumeOsd | `volume-osd` | 99.45 | 99.94 | 99.51 | 100.00 | volume flash (port: no ipc) |
| WorkstationLauncher | `wslauncher` | 92.86 | 99.28 | 95.07 | 100.00 | Super+W |

## Notes on the baseline
- `lock`, `snip`: the port has neither (react-shell lacks ext-session-lock-v1 / wlr-screencopy); cand shows the plain desktop.
- `volume-osd`: the port has no `volume flash` ipc, cand shows nothing; ref's OSD is small, so the score is high anyway.
- `infotab-2..9`: the tabs switch the info workspace on both sides, but those workspaces are empty headless, so the
  shots differ from `infobar-default` only by the highlighted tab. Real clients would be needed for chat-cover states.
- `workspace-times`: '—' on both sides (no ActivityWatch headless); the score reflects layout only.
- `keyboard`: `keyboard togglepress` shows no panel on either side; needs a better trigger.
- High scores on overlays with little content (`pie`, `voicemail`, `noticenter`, `background`) mostly measure wallpaper;
  tighten their crops when climbing them.

## InfoBar lane (`hc/infobar`)
Lane `infobar`, cores 2,3. Before = baseline above (or the first shot of a new scene), after = last run.
Reference side unchanged; the AW fixture (`scripts/hc/fixtures/aw-server.py`, `AW_API` on each
sandbox's loopback) is shared by both sides.

| scene | before | after | why not ≥ 98 |
|---|---|---|---|
| `plates` | 78.38 | 98.15 | |
| `infobar-tabs` | 98.18 | 99.80 | |
| `noticenter` | 99.10 | 99.17 | |
| `task-run` (new) | 97.01 | 97.37 | glyph rasterisation (Qt grey AA vs Cairo/Pango hinting) |
| `rec-noman` (new) | 91.74 | 97.30 | rasterisation + the pulsing dot's opacity is time-dependent |
| `rec-dictate` (new) | 67.14 | 97.24 | same |
| `plate-typing` (new) | 96.03 | 96.03 | rasterisation; caret 1-2px apart |
| `ws-popover` | 84.54 | 95.41 | timeline-grid residue under the popover |
| `focus-view` | 86.19 | 95.00 | text widths: port ceils every Pango width, Qt keeps fractions (1px drift after each text) |
| `focus-run` (new) | 94.56 | 94.84 | same |
| `infobar-default`, `infotab-2..9` | 83.36 | 94.67 | sum of the column's residues (timeline labels, strip, header) |
| `task-popover` | 83.25 | 94.53 | the popover opens on the main screen (outside the crop): measures the column |
| `infobar-header` | 81.80 | 92.12 | ceil'd text widths shift every chip/pill after a text by ~1px |
| `toast` | 84.90 | 92.01 | no toast card appears on either side headless; scene measures the InfoBar top |
| `timeline-grid` | 84.61 | 91.49 | rotated block labels sit 1-3px apart along the bar; glyph rasterisation |
| `workspace-times` | 88.56 | 88.29* | centred 9-11px labels land 1-2px apart (ceil'd widths); *baseline had no times, now both render |

Finding for the lead: measuring text with fractional widths (drop the `Math.ceil` in
`packages/core/src/nodes.ts` measureContent and the `ceil(e->w)` in `rs_measure_text_ex`) took
`infobar-header` 92.12 -> 94.79 but cost `rec-noman` -1.0 and `focus-view` -0.2 here; it touches every
lane, so it is not in this branch.
Also fixed on the way: `onWallClock` tasks never ran while `Date.now()` stood still (frozen harness
clock; also a stalled wall clock), so every `ticker` store (e.g. the dictation flag) froze at boot.
## Lane `topbar` (hc/topbar)
| scene | baseline | now |
|---|---|---|
| `topbar-main` | 74.21 | 96.57 |
| `topbar-left` | 80.69 | 97.64 |
| `topbar-right` | 67.94 | 95.49 |
| `topbar-laptop` | 89.54 | 98.92 |
| `popup-aiusage` | 75.66 | 99.02 |
| `popup-wequota` | 75.72 | 99.84 (scene now hovers the laptop bar's WE cell; it was hovering the AI cell) |
| `popup-resource` | 92.18 | 98.94 |
| `popup-clock` | 98.15 | 99.39 |
| `popup-prayer` | 94.37 | 98.59 |
| `popup-weather` | 94.99 | 99.67 |
| `popup-ws` | 98.46 | 99.87 |
| `popup-fingerbite` | new | 99.67 |
| `popup-prayer-da` | new | 99.13 |

Under 98:
- `topbar-right`: every glyph is at the ref position; the rest is antialiasing. Qt draws the bar's text grey
  and the popups' text subpixel, the port has one global `REACT_SHELL_TEXT_AA` (gray: bars +0.2..0.4, popups -0.1).
- `topbar-left`, `topbar-main`: the same AA, plus the workspace pill digit: the ref draws the active "1" left-anchored
  (x = padding 4) although PillBox.qml centres it for an unnamed slot, and a standalone qml6 run of the same
  PillBox centres it too; not reproduced outside the live ref. The Text.Outline name tag also renders heavier in Qt.

Port changes behind the climb: Text `exactWidth` (Qt's Text implicitWidth: fractional advance + trailing letter
spacing + the last glyph's overhang, RTL drawn past it) used by the bar cells; OpenCode Go cell + popup row; bar
bottom border under the cells; name tag offset; popup slides 4 px short of the right edge (Hyprland xdg_popup);
weather error shows curl's real exit code.
## Limbo lane (`hc/limbo`): scenes below 98 and why
Scores from `HC_LANE=limbo` at the head of `hc/limbo` (baseline → now).
- `limbo-calendar` 40.92 → 92.99: what's left is glyph rendering in the agenda (Qt hinting/weight, and the RTL ellipsis gap Pango leaves after "…").
- `limbo-main` 82.14 → 94.51, `limbo-laptop` 82.73 → 94.61: the HourBars column (see week-pattern) plus text rendering.
- `limbo-habits` 88.75 → 95.20: text rendering only (Qt glyphs are heavier and sit at fractional x); the layout matches row for row.
- `week-pattern` 82.58 → 90.27: rowH is fractional (≈13.92 px). Qt antialiases the rounded segment rects at their fractional y, while Yoga snaps them to whole pixels, so every other row edge differs by one AA pixel. The ♥ schedule chip falls back to a different font (≈3 px wider in Qt).
- `alarm` 95.86 → 96.59, `alarm-list` 91.40, `alarm-ringing` 91.86, `alarm-snoozed` 91.50 (new scenes): the KlaxonHero/deck split comes from estimated text heights (`heroGeometry`), not real layout (the QML uses implicitHeight), so it drifts 1–2 px. The top bar is in the crop (topbar lane). The header shows "DAEMON … LIVE" on the ref but "UNREACHABLE" on the port. That's the sandbox: with no loopback, Qt's request to :8770 seems to stay pending, while Bun's fails at once.
- `settings` 86.12 → 92.62: the SettingsPanel part now matches (≥97 per band). The loss is the InfoBar above it (plates etc.), which `hc/infobar` already fixed.
- `keyboard` (scene fixed: tab 6 = ws 9006, panel crop) 94.07: keys sit at fractional x (slot = 600/15) and glyph weight differs.
- `lock-alarmtab` 97.58 → 97.99: KlaxonHero drift, as for `alarm`.
## Limbo lane round 2 (`hc/limbo2`): before → after, reasons below 98
Lane `limbo2`, cores 4,5. Before = head of `feat/rs-hillclimb` (71042d4) in this lane.
- Core: Yoga runs unrounded; `syncLayoutTree` snaps exactly like Yoga's `roundLayoutResultsToPixelGrid` and keeps the
  exact box (`exactRect`). Views with a radius paint at the exact geometry, antialiased, like Qt's Rectangle
  (`REACT_SHELL_EXACT_ROUNDED=0` disables). `hc all`: no scene down beyond noise; up: week-pattern, timeline-grid,
  infobar-default, toast, limbo-*, infotab-*, task-popover, rec-noman, ws-popover, settings.
- `alarm` 96.90 → 98.65, `alarm-list` 91.67 → 98.05, `alarm-ringing` 92.16 → 98.19, `alarm-snoozed` 91.80 → 98.13:
  hero height from the measured stateword / countdown / fact grid (QML implicitHeight), countdown advancing by Qt's
  0.85 ProportionalHeight line (0.85·h + floor(0.15·h), measured with qml6 for Anton 56..150 px).
- `week-pattern` 90.27 → 92.66: rest is glyphs (Qt draws row text at fractional y) and a .5 tie in day 2 (row 30's
  track top is 452.5; Qt lands on 452, Yoga on 453).
- `limbo-main` 94.51 → 95.01, `limbo-laptop` 94.61 → 95.32, `limbo-habits` 95.20, `limbo-calendar` 92.99: text only
  (glyph weight, Arabic/RTL ellipsis, emoji); boxes and grid line up.
- `settings` 96.93 → 97.16: glyphs in the InfoBar timeline/plates above the panel.
- `keyboard` 94.07: key boxes match; text sits 1 px high.
- Finding for lane X: the native text draw already rounds the baseline to a device pixel (Qt's rule), so passing the
  unsnapped y (`exactRect`) to `drawText` would be Qt-exact once baselines match. Tried: keyboard 94.07 → 96.24,
  week-pattern → 94.61, limbo-main → 95.96, but workspace-times −1.9 and infobar-header −1.0, because the port's
  baseline (Pango ascent) differs from Qt's for those fonts. Rounding text node positions to the nearest pixel in
  layout instead (Yoga floors them) gave keyboard 98.11 but −0.5..−0.9 on infobar-header, topbar-laptop,
  workspace-times. Not committed; revisit after the text lane lands.
## Text lane (`hc/text`)
Lane `text`, cores 2,3. Before = the baseline above, after = `hc.sh all` at the head of `hc/text` (scenes after
`lock` re-shot after restarting the ref, which crashes on that restart). Full table: `docs/hc-scores-text.md`.

Core (all opt-in by env; obsessive-rice sets them in `textdefaults.ts`):
- `REACT_SHELL_TEXT_METRICS=qt`: Qt Text widths (fractional advance, overhang, trailing letter spacing once), no wrap within 1 px,
  unsnapped baseline; Qt's elide (longest start + … that fits, laid out as short text).
- `REACT_SHELL_TEXT_AA=qt`: distance-field edge curve in device space (gray ^0.76, subpixel ^0.85 per channel); a Text is subpixel
  until its glyphs change, then gray (Qt's recycled DF nodes); `fontsChanged()` re-lays out text as Qt does when a FontLoader lands;
  `antialias` Text prop.
- `REACT_SHELL_LAYOUT_CENTER=qt`: a centred child lands at qRound(hcenter(parent) − hcenter(child)) (alignWhenCentered);
  layout also tracks Qt's own position per box (`qtDx/qtDy`), used by the `qtPosition` Text prop (Row/Column positioner children).
- `REACT_SHELL_TEXT_ROUND=xy`: text boxes snap to the nearest pixel (Qt layouts), not down (Yoga).
- Native: markup keeps its line height/letter spacing (Pango's markup used to replace them); a markup Text with a px line height is
  whole lines tall (fractional); `onLayout` reports the exact size; `rs_draw_text_aa`.
- Tried, not kept: Qt position for all text (21-scene A/B: snapped 2049.96, y-only 2044.75, x+y 2047.48: wins header/limbo,
  loses top bar/focus); unrounded native heights (broke toast heights).

| scene | before | after | why not ≥ 98 |
|---|---|---|---|
| `infobar-header` | 92.12 | 99.10 |  |
| `infobar-default` | 94.67 | 97.52 | timeline-grid + plates + workspace-times combined (infotab-2..9 are this same view) |
| `workspace-times` | 88.29 | 98.85 |  |
| `timeline-grid` | 91.57 | 95.92 | segment edges: Qt keeps 22.25 px widths, antialiased; Yoga rounds widths (columns are now at Qt fractional x) |
| `focus-view` | 94.99 | 98.81 |  |
| `focus-run` | 94.84 | 98.73 |  |
| `ws-popover` | 95.44 | 98.14 |  |
| `task-popover` | 94.56 | 95.31 | body lines sit ~0.5 px low: Pango centres the extra line height, Qt puts it after the line (crop is now the popover itself, so the 94.56 baseline was the task column) |
| `plates` | 98.15 | 98.81 |  |
| `plate-typing` | 96.03 | 97.41 | input text/caret rendering |
| `task-run` | 97.37 | 98.55 |  |
| `rec-noman` | 97.32 | 99.49 |  |
| `rec-dictate` | 97.29 | 99.58 |  |
| `toast` | 92.06 | 99.83 |  |
| `topbar-main` | 96.57 | 97.65 | Row-positioned cells: text favours whole-pixel x here, fractional elsewhere (Qt rule not pinned down); glyph weight |
| `topbar-left` | 97.64 | 98.04 |  |
| `topbar-right` | 95.49 | 97.25 | as topbar-main (AiUsage/Resource cells) |
| `topbar-laptop` | 98.92 | 99.15 |  |
| `week-pattern` | 90.27 | 96.70 | rows at fractional y (rowH 13.92) and glyph weight; see limbo2 |
| `limbo-main` | 85.33 | 97.61 | HourBars segment widths + glyphs |
| `limbo-laptop` | 85.03 | 97.45 | HourBars + glyphs, as limbo-main |
| `limbo-habits` | 88.75 | 96.73 | glyph weight (Qt DF vs Cairo) |
| `limbo-calendar` | 40.92 | 95.57 | glyphs (Arabic/RTL ellipsis, emoji) |
| `keyboard` | 97.20 | 98.53 |  |
| `settings` | 92.07 | 98.54 |  |
| `lock` | 99.64 | 99.68 |  |
| `popup-prayer` | 98.59 | 98.74 |  |
| `popup-prayer-da` | 99.13 | 99.11 |  |

Every scene of the run is at or above its baseline except `popup-prayer-da` (99.13 → 99.11, noise).
## Round 3, lane `r2` (`hc/r2`)
Lane `r2`, cores 2,3. Before = `docs/hc-scores-text.md`, after = `hc.sh all` at the head of `hc/r2` (no scene down >0.1;
alarm-list / rec-dictate flake in `all` runs: fixture or flag missing on one side, re-shot 98.98 / 99.49).

| scene | before | after | why not ≥ 98 |
|---|---|---|---|
| `task-popover` | 95.31 | 99.18 | |
| `plate-typing` | 97.41 | 98.35 | |
| `topbar-main` | 97.65 | 98.48 | |
| `topbar-left` | 98.04 | 99.42 | |
| `topbar-right` | 97.25 | 97.54 | clock/date glyphs 0.2-0.3 px apart (cand clock left, date right) + Arabic glyph rasterisation; AI-usage/resource cells AA |
| `plates` | 98.81 | 99.26 | |
| `task-run` | 98.55 | 98.94 | |
| `infobar-default`, `infotab-2..9` | 97.52 | 97.71 | timeline-grid segments (lane R1) |
| `ws-popover` | 98.14 | 98.32 | |

Causes fixed:
- Markdown (and any text with a line height): Pango splits the extra line height above and below, Qt puts it after the line
  (qml6: the first line doesn't move with lineHeight, markdown or plain). Native lifts the text by Pango's half-leading under
  `REACT_SHELL_TEXT_METRICS=qt`, also when negative (line height under the font's).
- Side popovers: the box is the content height truncated (Quickshell's int window height); Yoga rounded it up 1 px.
- Caret: Qt's cursor is 1 px wide and the whole line tall from the line top (was 1.5 px, y+1, h−2).
- ActionCell with a tip: the Tip wrapper was centred in the 1 px taller row (0.5 px → 1); QML Row children sit at y 0.
- Workspace "1" left in the ref: PillBox.qml flips its Row from `anchors.left` to `horizontalCenter` when a slot loses its name;
  Qt binds horizontalCenter while left is still set, refuses the conflict, then drops left, so the digit stays at the padding.
  Slots start on `list[0]` (Dock names slot 1 "notion") until the active workspace is known. The port replays that rule.
- Clock: DigitBox text centred in its 16 px at fractional x, digits/colon/suffix at the Row's Qt position.

Tests: `bun run test:qt` (tear property tests, 100 cases each, pass at 1000): native line-height placement, core caret geometry.

## Round 3 lane R1 (`hc/r1`): HourBars, week pattern, calendar, habits

| scene | before | after | why not ≥ 98 |
|---|---|---|---|
| `timeline-grid` | 95.63 | 98.43 |  |
| `week-pattern` | 96.70 | 98.01 |  |
| `limbo-calendar` | 95.57 | 96.08 | text rendering: Arabic shaping, RTL elide (Qt keeps the space before "…"), Latin glyph weight (core text) |
| `limbo-habits` | 96.73 | 98.05 |  |
| `limbo-laptop` | 97.45 | 98.27 |  |
| `limbo-main` | 97.61 | 98.36 |  |
| `infobar-default`, `infotab-2..9` | 97.52 | 98.76 |  |

What moved them:
- HourBars: Qt's buffer-day gap rules peek in at x = -1 and width - 1; rotated labels are gray (Qt draws
  rotated text gray) and centred on Qt's fractional centre; rows keep Qt's fractional y; tile fills and
  pixel icons (`Image { smooth: false }`) are drawn as the exact pixels Qt shows (`ui/qtimage.ts`:
  covered pixels by centre, nearest texel at each centre).
- Limbo chrome tabs: 28/26 px items with their separator inside (221 px wide).
- Calendar: Grid cells at fractional x with pixel-snapped rects; day numbers and weekday labels fractional.
- Chores pane sits at y + 0.5 in Qt ((h - 1) * 0.5 habits): its texts move, its edges don't; its
  ColorOverlay icons are a bilinear row mix (`TintIcon fy`).
- Pitfall: a slow synchronous step at startup (python image decode) changes which texts Qt-gray-after-change
  marks gray (infobar-header 99.04 → 98.85); decoding is now in process.
- Rules live in `ui/qtgeom.ts` with tear property tests (`qtgeom.test.ts`).
- `hc.sh all` note: a run can lose the ref side (blank limbo/lock/popups) partway; re-shoot after `reset`.
