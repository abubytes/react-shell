#!/usr/bin/env python3
"""Owns org.freedesktop.Notifications on the session bus and prints each Notify as a JSON line.

Only for buses where no notification daemon runs (the QML shell is the daemon on the real
session; there the port watches passively instead). Close requests come back on stdin as
"close <id>" lines and are signalled as NotificationClosed.
"""
import json, sys, threading
from gi.repository import Gio, GLib

XML = """<node><interface name="org.freedesktop.Notifications">
<method name="Notify"><arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="s" direction="in"/>
<arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="as" direction="in"/><arg type="a{sv}" direction="in"/>
<arg type="i" direction="in"/><arg type="u" direction="out"/></method>
<method name="CloseNotification"><arg type="u" direction="in"/></method>
<method name="GetCapabilities"><arg type="as" direction="out"/></method>
<method name="GetServerInformation"><arg type="s" direction="out"/><arg type="s" direction="out"/><arg type="s" direction="out"/><arg type="s" direction="out"/></method>
<signal name="NotificationClosed"><arg type="u"/><arg type="u"/></signal>
<signal name="ActionInvoked"><arg type="u"/><arg type="s"/></signal>
</interface></node>"""
node = Gio.DBusNodeInfo.new_for_xml(XML)
state = {"next": 1, "conn": None}

def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n"); sys.stdout.flush()

def call(conn, sender, path, iface, method, params, inv):
    if method == "Notify":
        app, rid, icon, summary, body, actions, hints, timeout = params.unpack()
        nid = rid or state["next"]
        if not rid: state["next"] += 1
        urg = hints.get("urgency", 1)
        emit({"id": nid, "app": app, "icon": icon or hints.get("image-path", ""), "summary": summary, "body": body,
              "actions": [{"key": actions[i], "label": actions[i + 1]} for i in range(0, len(actions) - 1, 2)],
              "urgency": ["low", "normal", "critical"][urg if urg in (0, 1, 2) else 1], "timeout": timeout})
        inv.return_value(GLib.Variant("(u)", (nid,)))
    elif method == "CloseNotification":
        nid = params.unpack()[0]; emit({"close": nid})
        conn.emit_signal(None, path, iface, "NotificationClosed", GLib.Variant("(uu)", (nid, 3)))
        inv.return_value(None)
    elif method == "GetCapabilities":
        inv.return_value(GLib.Variant("(as)", (["body", "actions", "body-markup", "persistence"],)))
    elif method == "GetServerInformation":
        inv.return_value(GLib.Variant("(ssss)", ("obsessive-rice-port", "react-shell", "0.1", "1.2")))

def acquired(conn, name):
    state["conn"] = conn
    conn.register_object("/org/freedesktop/Notifications", node.interfaces[0], call, None, None)

def lost(conn, name):
    emit({"error": "name taken"}); loop.quit()

def stdin_reader():
    for line in sys.stdin:
        parts = line.split()
        if len(parts) == 2 and parts[0] in ("close", "action") and state["conn"]:
            nid = int(parts[1]) if parts[0] == "close" else None
            if nid is not None:
                GLib.idle_add(lambda n=nid: state["conn"].emit_signal(None, "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "NotificationClosed", GLib.Variant("(uu)", (n, 2))) and False)
    GLib.idle_add(loop.quit)

Gio.bus_own_name(Gio.BusType.SESSION, "org.freedesktop.Notifications", Gio.BusNameOwnerFlags.DO_NOT_QUEUE, None, acquired, lost)
threading.Thread(target=stdin_reader, daemon=True).start()
loop = GLib.MainLoop(); loop.run()
