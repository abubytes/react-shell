# shellcheck shell=bash
# Scene catalogue for hc.sh. A scene is `scene_<name>() { ... }` that sets:
#   OUT     monitor to grab: eDP-1 (laptop 1920x1080), HDMI-A-1~1 (main 1920x1440),
#           HDMI-A-1~2 (info 640x1440)
#   CROP    "x,y,w,h" monitor-local, empty = whole monitor
#   SETTLE  seconds between enter and grab (default 1.2)
#   enter() / leave()   put the shell in the state / take it back out
#   RESTART_AFTER=1     restart the shell afterwards (state the scene cannot undo)
# Helpers (same calls on both sides): ipc TARGET FN [ARGS], click MON X Y,
# rclick, hover MON X Y, scroll MON X Y DY, key EVDEV, notify ARGS, ctl ARGS.
# The pointer is parked at the main screen's bottom-right corner before enter.
# Name scenes <module>-<state>; keep crops tight around the module under test.

TB=34                         # top bar height
INFO=HDMI-A-1~2
INFO_CROP="0,0,640,760"       # the InfoBar column (the rest of the 1440 px is wallpaper)
tab() { click "$INFO" $((32 + 64 * ($1 - 1))) 737; } # InfoBar bottom tab 1..10
back_home() { tab 1; }

# ---------------- top bars ----------------
scene_topbar-laptop()  { OUT=eDP-1;      CROP="0,0,1920,$TB"; }
scene_topbar-main()    { OUT=HDMI-A-1~1; CROP="0,0,1920,$TB"; }
scene_topbar-left()    { OUT=HDMI-A-1~1; CROP="0,0,960,$TB"; }
scene_topbar-right()   { OUT=HDMI-A-1~1; CROP="960,0,960,$TB"; }
# hover popups (HoverPopup under the cell); x from the ref main bar
_tb_hover() { OUT=HDMI-A-1~1; CROP="$2,0,$3,560"; SETTLE=1.5; HX=$1
    enter() { hover HDMI-A-1~1 "$HX" 17; }; }
scene_popup-aiusage()  { _tb_hover 1050 760 700; }
# laptop bar (eDP-1) cells, x from the ref: kb 1423-1452, WE quota 1454-1483, weather
# 1485-1541, hijri 1543-1620, finger-bite 1622-1643, prayer 1647-1756, Deir Atiyah 1760-
_lb_hover() { OUT=eDP-1; CROP="$2,0,$3,560"; SETTLE=1.5; HX=$1
    enter() { hover eDP-1 "$HX" 17; }; }
scene_popup-wequota()  { _lb_hover 1468 1100 820; }
scene_popup-fingerbite() { _lb_hover 1632 1150 770; }
scene_popup-prayer-da() { _lb_hover 1840 1220 700; }
scene_popup-resource() { _tb_hover 1365 960 700; }
scene_popup-clock()    { _tb_hover 1595 1120 800; }
scene_popup-prayer()   { _tb_hover 1878 1220 700; }
scene_popup-weather()  { OUT=eDP-1; CROP="1150,0,770,560"; SETTLE=1.5; enter() { hover eDP-1 1505 17; }; }
scene_popup-ws()       { OUT=HDMI-A-1~1; CROP="0,0,700,400"; SETTLE=1.5; enter() { hover HDMI-A-1~1 16 17; }; }

# ---------------- InfoBar ----------------
scene_infobar-default()   { OUT=$INFO; CROP=$INFO_CROP; }
scene_infobar-header()    { OUT=$INFO; CROP="0,0,590,60"; }
scene_timeline-grid()     { OUT=$INFO; CROP="0,60,590,295"; }
scene_plates()            { OUT=$INFO; CROP="0,355,590,340"; }
scene_workspace-times()   { OUT=$INFO; CROP="590,0,50,700"; }
scene_infobar-tabs()      { OUT=$INFO; CROP="0,690,640,70"; }
_tab_scene() { OUT=$INFO; CROP=$INFO_CROP; SETTLE=1.8; TABN=$1
    enter() { tab "$TABN"; }; leave() { back_home; sleep 0.6; }; }
scene_infotab-2()  { _tab_scene 2; }
scene_infotab-3()  { _tab_scene 3; }
scene_infotab-4()  { _tab_scene 4; }
scene_infotab-5()  { _tab_scene 5; }
scene_infotab-6()  { _tab_scene 6; }
scene_infotab-7()  { _tab_scene 7; }
scene_infotab-8()  { _tab_scene 8; }
scene_infotab-9()  { _tab_scene 9; }
scene_settings()   { _tab_scene 10; OUT=$INFO; CROP="0,0,640,1440"; }
scene_focus-view() { OUT=$INFO; CROP=$INFO_CROP; SETTLE=1.8
    enter() { ipc focus on; }; leave() { ipc focus off; sleep 0.5; }; }
scene_task-popover() { OUT=HDMI-A-1~1; CROP="1520,436,400,244"; SETTLE=1.5   # opens on the main screen, left of the InfoBar
    enter() { click "$INFO" 200 434; }; leave() { key 1; click "$INFO" 300 600; }; }
# a running task: RunStrips on top of the plate (frozen wall clock -> 00:00 elapsed)
scene_task-run() { OUT=$INFO; CROP="0,355,590,340"; SETTLE=1.5
    enter() { ipc focus promote "$(plate_task)"; }; leave() { ipc focus stop "$(plate_task)"; sleep 0.5; }; }
scene_focus-run() { OUT=$INFO; CROP=$INFO_CROP; SETTLE=1.8
    enter() { ipc focus promote "$(plate_task)"; ipc focus on; }
    leave() { ipc focus off; ipc focus stop "$(plate_task)"; sleep 0.5; }; }
# PlateAdd open for typing (InfoBar takes the keyboard; Esc gives it back)
scene_plate-typing() { OUT=$INFO; CROP="0,355,590,120"; SETTLE=1.2
    enter() { click "$INFO" 300 408; }; leave() { key 1; sleep 0.3; }; }
# RecordingStrip (above the tabs): a take to Jilad (noman) and a dictation
scene_rec-noman()   { OUT=$INFO; CROP="0,660,640,70"; SETTLE=1.5
    enter() { tmpf noman-recording 1; }; leave() { tmpf noman-recording 0; sleep 0.8; }; }
scene_rec-dictate() { OUT=$INFO; CROP="0,660,640,70"; SETTLE=1.5
    enter() { tmpf dictate-recording 1; }; leave() { tmpf dictate-recording 0; sleep 0.8; }; }
scene_ws-popover() { OUT=$INFO; CROP="0,0,640,760"; SETTLE=1.5
    enter() { hover "$INFO" 615 237; }; }

# ---------------- limbo dashboard ----------------
_limbo() { SETTLE=2.0; enter() { ipc fingerbite dismiss; ipc limbo toggle; }; leave() { ipc limbo toggle; sleep 0.5; }; }
scene_limbo-laptop()       { _limbo; OUT=eDP-1;      CROP="0,$TB,1920,$((1080 - TB))"; }
scene_limbo-main()         { _limbo; OUT=HDMI-A-1~1; CROP="0,$TB,1920,$((1440 - TB))"; }
scene_week-pattern()       { _limbo; OUT=eDP-1;      CROP="0,$TB,580,$((1080 - TB))"; }
scene_limbo-habits()       { _limbo; OUT=eDP-1;      CROP="578,$TB,510,$((1080 - TB))"; }
scene_limbo-calendar()     { _limbo; OUT=eDP-1;      CROP="1622,$TB,298,$((1080 - TB))"; }

# ---------------- overlays ----------------
# the nag's lock countdown is wall-clock based (frozen), so it cannot be dismissed: restart after
scene_fingerbite()  { OUT=eDP-1; CROP="560,300,800,480"; SETTLE=1.5; RESTART_AFTER=1
    enter() { ipc fingerbite check; }; }
# launcher / clipboard / Super+W open on the focused screen = main (pointer parked there)
scene_launcher()    { OUT=HDMI-A-1~1; SETTLE=1.5; enter() { ipc launcher open; }; leave() { ipc launcher close; }; }
scene_clipboard()   { OUT=HDMI-A-1~1; SETTLE=1.5; enter() { ipc clipboard open; }; leave() { ipc clipboard close; }; }
scene_wslauncher()  { OUT=HDMI-A-1~1; SETTLE=1.5; enter() { ipc workstationLauncher open; }; leave() { ipc workstationLauncher close; }; }
scene_pie()         { OUT=eDP-1; CROP="660,0,600,560"; SETTLE=1.2   # openAt takes layout coords: (960,540) = laptop (960,260)
    enter() { ipc pie openAt 960 540; }; leave() { ipc pie close; }; }
scene_alarm()       { OUT=eDP-1; SETTLE=1.5; enter() { ipc oalarm toggle; }; leave() { ipc oalarm toggle; }; }
# KLAXON with daemon state: a synthetic alarms.json (fixtures/alarms/*.json, relative to the
# frozen clock) written into each instance's ~/.local/state/obsessive-alarm; no daemon runs.
_alarm_state() { local f=$HC_DIR/fixtures/alarms/$1.json d; d="$("$HY" "$SIDE" dir)/home/.local/state/obsessive-alarm"
    mkdir -p "$d" && cp "$f" "$d/alarms.json"; }
_alarm_clear() { rm -f "$("$HY" "$SIDE" dir)/home/.local/state/obsessive-alarm/alarms.json"; }
scene_alarm-list()    { OUT=eDP-1; SETTLE=2.0; RESTART_AFTER=1
    enter() { _alarm_state waiting; sleep 1; ipc oalarm toggle; }; leave() { ipc oalarm toggle; _alarm_clear; }; }
scene_alarm-ringing() { OUT=eDP-1; SETTLE=2.5; RESTART_AFTER=1
    enter() { _alarm_state ringing; }; leave() { _alarm_clear; }; }
scene_alarm-snoozed() { OUT=eDP-1; SETTLE=2.0; RESTART_AFTER=1
    enter() { _alarm_state snoozed; sleep 1; ipc oalarm toggle; }; leave() { ipc oalarm toggle; _alarm_clear; }; }
scene_noticenter()  { OUT=$INFO; CROP="0,0,640,1440"; SETTLE=1.5
    enter() { ipc notifications centre open; }; leave() { ipc notifications centre close; }; }
scene_voicemail()   { OUT=$INFO; CROP="0,0,640,1440"; SETTLE=1.5
    enter() { ipc voicemail toggle; }; leave() { ipc voicemail toggle; }; }
# KeyboardPanel lives on info workspace 9006 (tab 6), like settings on 9010
scene_keyboard()    { _tab_scene 6; OUT=$INFO; CROP="0,754,640,290"; }
scene_toast()       { OUT=$INFO; CROP="0,0,590,104"; SETTLE=1.5; RESTART_AFTER=1   # leaves a bell count
    enter() { notify -a slack "Test toast" "Body text for the harness"; }   # quiet default: only chat apps/browsers pop a card
    leave() { ipc toasts clear; }; }
scene_volume-osd()  { OUT=eDP-1; SETTLE=0.8; enter() { ipc volume flash; }; }
scene_lock()        { OUT=eDP-1; SETTLE=2.5; RESTART_AFTER=1
    enter() { ipc lock activate; }; leave() { ipc lock forceDeactivate; }; }
scene_snip()        { OUT=eDP-1; SETTLE=2.0; enter() { ipc snip open; }; leave() { ipc snip close; key 1; }; }
scene_background()  { OUT=HDMI-A-1~1; CROP="0,$((TB + 2)),1920,$((1440 - TB - 2))"; }
