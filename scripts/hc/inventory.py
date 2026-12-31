#!/usr/bin/env python3
"""inventory.py > docs/hc-inventory.md

Every file the live Quickshell config can load (shell.qml, Overlays.qml,
LateLock.qml, modules/*, services/*), with: what it is (its own header comment),
the hc scenes that show it, the port status (docs/obsessive-rice-port.md table,
overridden below where the live tree moved on) and known gaps.
"""
import os
import re
import subprocess
import sys

RICE = os.path.expanduser(os.environ.get("HC_RICE_ROOT", "~/code/obsessive-rice")) + "/quickshell"
TREE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PORTDOC = os.path.join(TREE, "docs/obsessive-rice-port.md")

# path prefix -> scenes (first match wins; most specific first)
SCENES = [
    ("shell.qml", "topbar-laptop, topbar-main, infobar-default, background"),
    ("Overlays.qml", "launcher, clipboard, wslauncher, pie, alarm, toast, volume-osd, snip, fingerbite, noticenter, keyboard, settings, limbo-laptop"),
    ("LateLock.qml", "lock"),
    ("lock-layouts/", "lock"),
    ("modules/lock/", "lock"),
    ("services/SessionLock.qml", "lock"),
    ("services/Alarm.qml", "lock"),
    ("modules/snip/", "snip"), ("services/Snip.qml", "snip"),
    ("modules/background/", "background"),
    ("modules/alarm/AlarmTab", "(limbo tab; no scene yet)"),
    ("modules/alarm/", "alarm"),
    ("services/OAlarm.qml", "alarm"),
    ("services/timeline/core.mjs", "alarm, timeline-grid"),
    ("modules/clipboard/", "clipboard"), ("services/Cliphist.qml", "clipboard"),
    ("modules/fingerBite/", "fingerbite"), ("services/FingerBite.qml", "fingerbite"),
    ("modules/topBar/widgets/FingerBitePopup", "(hover popup; no scene yet)"),
    ("modules/headset/", "settings"), ("services/Headset.qml", "settings"),
    ("modules/infoBar/InfoWorkspaceNav", "infobar-tabs, infotab-2..9"),
    ("modules/infoBar/InfoChatCover", "infotab-2 (cover only when the gap exists)"),
    ("modules/infoBar/WorkstationsStrip", "workspace-times, ws-popover"),
    ("modules/infoBar/WorkstationDetailPopover", "ws-popover"),
    ("modules/infoBar/WorkstationNumpad", "settings"),
    ("modules/infoBar/FocusView", "focus-view"),
    ("modules/infoBar/RunStrips", "focus-view"),
    ("modules/infoBar/TaskDetailPopover", "task-popover"),
    ("modules/infoBar/TaskList", "plates"), ("modules/infoBar/PlateAdd", "plates"),
    ("modules/infoBar/ActionCell", "plates"), ("modules/infoBar/LetterToggle", "plates"),
    ("modules/infoBar/HourBars", "timeline-grid, week-pattern"),
    ("modules/infoBar/DayTimeline", "timeline-grid"),
    ("modules/infoBar/AnkiBlockHover", "(hover on a study block; no scene yet)"),
    ("modules/infoBar/ActiveTimeblock", "infobar-header"),
    ("modules/infoBar/CompactTimeblock", "infobar-header"),
    ("modules/infoBar/RecordingStrip", "infobar-default (duck pill)"),
    ("modules/infoBar/VoiceInbox", "voicemail"),
    ("modules/infoBar/timeline/painter.js", "focus-view"),
    ("modules/infoBar/", "infobar-default"),
    ("modules/keyboard/", "keyboard"), ("services/Keyboard.qml", "keyboard, topbar-right"),
    ("modules/launcher/", "launcher"), ("services/AppList.qml", "launcher"),
    ("modules/limbo/WeekView", "week-pattern"),
    ("modules/limbo/HabitsList", "limbo-habits"), ("modules/limbo/HabitsTab", "limbo-habits"),
    ("modules/limbo/AppointmentsCalendar", "limbo-calendar"),
    ("modules/limbo/", "limbo-laptop, limbo-main"),
    ("modules/notiCenter/ToastCard", "toast"), ("modules/notiCenter/ToastLayer", "toast"),
    ("modules/notiCenter/NotiPanel", "noticenter"),
    ("modules/notiCenter/", "noticenter, toast"),
    ("services/Notifications.qml", "noticenter, toast"), ("services/notifications/", "noticenter, toast"),
    ("services/Toasts.qml", "toast"),
    ("modules/pieMenu/", "pie"),
    ("modules/settings/", "settings"), ("services/Brightness.qml", "settings"),
    ("services/PromptDuck.qml", "settings, infobar-default"),
    ("modules/topBar/widgets/AiUsage", "popup-aiusage, topbar-right"), ("services/AiUsage.qml", "popup-aiusage"),
    ("modules/topBar/widgets/WeQuota", "popup-wequota, topbar-right"), ("services/WeQuota.qml", "popup-wequota"),
    ("modules/topBar/widgets/Resource", "popup-resource, topbar-right"), ("services/ResourceUsage.qml", "popup-resource"),
    ("modules/topBar/widgets/Clock", "popup-clock, topbar-right"),
    ("modules/topBar/widgets/Prayer", "popup-prayer, topbar-laptop"),
    ("modules/topBar/widgets/Weather", "popup-weather, topbar-laptop"), ("services/Weather.qml", "popup-weather"),
    ("modules/topBar/widgets/Battery", "(laptop only, no UPower in sandbox)"), ("services/Battery.qml", "(no UPower in sandbox)"),
    ("modules/topBar/widgets/WorkspaceBoxes", "topbar-left, popup-ws"),
    ("modules/topBar/widgets/WindowList", "topbar-left"),
    ("modules/topBar/", "topbar-laptop, topbar-main, topbar-left, topbar-right"),
    ("modules/volumeOsd/", "volume-osd"), ("services/Volume.qml", "volume-osd"),
    ("modules/workstationLauncher/", "wslauncher"), ("services/Workstations.qml", "wslauncher, workspace-times"),
    ("services/WorkstationActivity.qml", "workspace-times"), ("services/workspaceSlots.js", "topbar-left, wslauncher"),
    ("services/InfoWorkspaces.qml", "infobar-tabs"), ("services/InfoBarLayout.qml", "infobar-default"),
    ("services/Life.qml", "plates"), ("services/FocusSession.qml", "focus-view"), ("services/focusMachine.js", "focus-view"),
    ("services/storyRows.js", "focus-view, infobar-default"), ("services/Timeline.qml", "timeline-grid, infobar-header, limbo-laptop"),
    ("services/TimeDial.qml", "infobar-header"), ("services/WeekActivity.qml", "week-pattern"), ("services/week_icons.py", "week-pattern"),
    ("services/Voicemail.qml", "voicemail"), ("services/Blockers.qml", "voicemail"),
    ("services/Azkar.qml", "limbo-laptop"), ("services/Quran.qml", "limbo-laptop"),
    ("services/Anki.qml", "limbo-main, focus-view"), ("services/BlockPlan.qml", "limbo-main"),
    ("services/Mic.qml", "topbar-right"), ("services/IdleActivity.qml", "topbar-right"),
    ("services/Time.qml", "topbar-right, infobar-header"),
    ("services/Popups.qml", "(stacking of all popups)"), ("services/popups/", "(stacking of all popups)"),
    ("modules/common/", "(shared by all scenes)"),
]

# live files the port table does not know (added after the port) or whose status moved
STATUS_OVERRIDE = {
    "LateLock.qml": ("not possible", "", "lock screen loader; react-shell has no ext-session-lock"),
    "Overlays.qml": ("done", "entry.wayland.tsx", "QML builds overlays late/async; the port mounts all at start"),
    "modules/infoBar/PlateAdd.qml": ("missing", "", "the '+ add tasks (type or paste a list)' field above the plate is absent in the port"),
    "modules/infoBar/RunStrips.qml": ("missing", "", "running tasks as a compact table (2026-12-28); port still shows the older run UI"),
    "modules/infoBar/ActionCell.qml": ("missing", "", "duotone task action icons (play / half / dotted / check); port draws > - ✓ text"),
    "services/week_icons.py": ("missing", "", "icon resolver for WeekActivity; port resolves icons itself"),
}

GAPS = {
    "modules/infoBar/TaskList.qml": "plate order differs; row layout (two-line rows, action column) not 1:1",
    "services/Life.qml": "plate order",
    "modules/infoBar/WorkstationsStrip.qml": "workspace times: '—' for every workstation in both (no ActivityWatch in sandbox); check the port fills them when AW data exists",
    "services/WorkstationActivity.qml": "empty workspace times (AW unreachable headless; fixture needed)",
    "modules/infoBar/HourBars.qml": "no 140 ms day-flip glide; week-pattern (multi-day) icons are drawn unrotated in the port",
    "modules/limbo/WeekView.qml": "week-pattern icons unrotated (QML rotates them 45°/-90°)",
    "modules/lock/Lock.qml": "no lock screen in the port (needs ext-session-lock-v1)",
    "modules/snip/SnipOverlay.qml": "no snip in the port (needs wlr-screencopy)",
    "modules/limbo/LimboDashboard.qml": "port shows an extra 'LAST BLOCK / cards' panel at the top of the right column",
    "modules/volumeOsd/VolumeOsd.qml": "cand has no `volume flash` ipc; scene shows nothing on cand",
    "modules/topBar/widgets/ResourceIndicator.qml": "CPU/MEM frozen by fixture /proc (both sides)",
    "modules/notiCenter/ToastLayer.qml": "ref routes the test toast to the bell counter (workspace column shows a 1), port shows no count",
}


def port_table():
    rows = {}
    for line in open(PORTDOC):
        m = re.match(r"^\| `([^`]+)` \| ([^|]+) \| ([^|]*) \|", line)
        if m:
            rows[m.group(1)] = (m.group(2).strip(), m.group(3).strip())
    return rows


FIXED_DESC = {"shell.qml": "Root: wallpaper + bars first (TopBar per screen, InfoBar on the 1fr screen), then LateLock and Overlays async."}


def desc(path):
    if path in FIXED_DESC:
        return FIXED_DESC[path]
    try:
        for line in open(os.path.join(RICE, path), errors="replace"):
            s = line.strip()
            m = re.match(r"^(//|#)\s?(.*)$", s)
            if not m:
                continue
            t = m.group(2).strip()
            if not t or t.startswith(("@ pragma", "pragma", "!/", "qmllint", "-*-", "^")):
                continue
            return t[:120]
    except OSError:
        pass
    return ""


def scenes_for(path):
    for pre, sc in SCENES:
        if path.startswith(pre):
            return sc
    return "(no visual of its own)"


def main():
    files = subprocess.run(
        ["find", ".", "-type", "f", "(", "-name", "*.qml", "-o", "-name", "*.js", "-o", "-name", "*.mjs", "-o", "-name", "*.py", ")",
         "-not", "-path", "./assets/*", "-not", "-path", "./proto/*"],
        cwd=RICE, capture_output=True, text=True).stdout.split()
    files = sorted(f[2:] for f in files if not f.endswith(".test.mjs") and "sandbox-lock" not in f)
    port = port_table()
    out = sys.stdout
    out.write("# Quickshell module inventory (hill-climb)\n\n"
              "Every file the live config `~/code/obsessive-rice/quickshell` can load: `shell.qml` (wallpaper, bars),\n"
              "`LateLock.qml` (lock), `Overlays.qml` (everything else, built late), `modules/*`, `services/*`.\n"
              "Generated by `scripts/hc/inventory.py` (descriptions are each file's own header comment);\n"
              "status from `docs/obsessive-rice-port.md`, updated where the live tree moved on.\n"
              "Scenes are `scripts/hc/hc.sh <scene>` names; scores in `docs/hc-scores.md`.\n\n")
    counts = {}
    out.write("| file | what it is | scenes | port | port files | known gaps |\n|---|---|---|---|---|---|\n")
    for f in files:
        st, pf = port.get(f, ("?", ""))
        gap = ""
        if f in STATUS_OVERRIDE:
            st, pf, gap = STATUS_OVERRIDE[f]
        elif f not in port:
            st = "missing"
        if f in GAPS:
            gap = (gap + "; " if gap else "") + GAPS[f]
        if st in ("partly", "not possible", "sound") and not gap:
            gap = pf
        counts[st] = counts.get(st, 0) + 1
        d = desc(f).replace("|", "\\|")
        out.write(f"| `{f}` | {d} | {scenes_for(f)} | {st} | {pf.replace('|', '/')} | {gap.replace('|', '/')} |\n")
    out.write("\nTotals: " + ", ".join(f"{v} {k}" for k, v in sorted(counts.items(), key=lambda x: -x[1])) + f" ({len(files)} files).\n")
    out.write("\n## Known gaps to climb first\n"
              "- **Plates**: `PlateAdd.qml` (add field), `RunStrips.qml`, `ActionCell.qml` icons missing; plate order and row layout differ (`plates`).\n"
              "- **Workspace times** (`workspace-times`): '—' everywhere because ActivityWatch is unreachable headless; needs an AW fixture both sides read.\n"
              "- **Week pattern** (`week-pattern`): multi-day rows' icons unrotated in the port.\n"
              "- **Limbo right column** (`limbo-calendar`, `limbo-laptop`): extra 'LAST BLOCK' card in the port pushes the calendar down.\n"
              "- **Lock** (`lock`) and **snip** (`snip`): not in the port (need ext-session-lock-v1 / wlr-screencopy in react-shell).\n"
              "- **Volume OSD** (`volume-osd`): no `volume flash` ipc in the port, so the scene cannot open it on cand.\n")


if __name__ == "__main__":
    main()
