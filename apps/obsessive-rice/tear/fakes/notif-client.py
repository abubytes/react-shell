#!/usr/bin/env python3
"""A notification sender on the trial's private bus. stdin: `notify <tag> <replaces_id> <resident>`
or `close <tag> <id>`. stdout JSON lines: {"tag", "id"} per reply, {"closed": id, "reason"},
{"action": id, "key"} per signal."""
import json, sys, threading
from gi.repository import Gio, GLib
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
def out(o): sys.stdout.write(json.dumps(o) + "\n"); sys.stdout.flush()
def sig(conn, sender, path, iface, name, params):
    if name == "NotificationClosed": i, r = params.unpack(); out({"closed": i, "reason": r})
    elif name == "ActionInvoked": i, k = params.unpack(); out({"action": i, "key": k})
bus.signal_subscribe(None, "org.freedesktop.Notifications", None, "/org/freedesktop/Notifications", None, 0, sig)
def done(src, res, tag):
    try: v = bus.call_finish(res).unpack(); out({"tag": tag, "id": v[0] if v else 0})
    except Exception as e: out({"tag": tag, "error": str(e)})
def handle(line):
    p = line.split()
    if p[0] == "notify":
        hints = {"resident": GLib.Variant("b", p[3] == "1")}
        args = GLib.Variant("(susssasa{sv}i)", ("tear-app", int(p[2]), "", "s" + p[1], "b", ["default", "Open"], hints, 0))
        bus.call("org.freedesktop.Notifications", "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "Notify", args, GLib.VariantType("(u)"), 0, 5000, None, done, p[1])
    elif p[0] == "close":
        bus.call("org.freedesktop.Notifications", "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "CloseNotification", GLib.Variant("(u)", (int(p[2]),)), None, 0, 5000, None, done, p[1])
    return False
def reader():
    for line in sys.stdin:
        if line.strip(): GLib.idle_add(handle, line)
    GLib.idle_add(loop.quit)
threading.Thread(target=reader, daemon=True).start()
out({"ready": True})
loop = GLib.MainLoop(); loop.run()
