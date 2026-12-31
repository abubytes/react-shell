#!/usr/bin/env python3
"""Owns org.freedesktop.Notifications on the session bus and prints each Notify as a JSON line.

The port's notification server: on a private test bus, and in production (not a dry run),
where it replaces the QML shell's NotificationServer. If the name is taken it waits in the
queue and takes over when the owner exits.

stdout, one JSON object per line:
  {"notify": {...all Notify fields, scalar hints, image saved as a PNG file...}}
  {"close": id}                      the sender called CloseNotification
stdin, one command per line:
  close <id> <reason>                1 expired, 2 dismissed, 3 closed
  action <id> <key>                  ActionInvoked (the server closes it after, as Quickshell does)
"""
import json, os, struct, sys, threading, zlib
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
PATH, IFACE = "/org/freedesktop/Notifications", "org.freedesktop.Notifications"
node = Gio.DBusNodeInfo.new_for_xml(XML)
state = {"next": 1, "conn": None, "live": set()}
IMG_DIR = os.path.join(os.environ.get("XDG_RUNTIME_DIR", "/tmp"), "rice-port-notif")


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n"); sys.stdout.flush()


def png(path, w, h, rowstride, alpha, data):
    """image-data hint (iiibiiay) -> a PNG file the shell can load."""
    ch = 4 if alpha else 3
    raw = b"".join(b"\x00" + bytes(data[y * rowstride:y * rowstride + w * ch]) for y in range(h))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6 if alpha else 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 1)) + chunk(b"IEND", b""))


def call(conn, sender, path, iface, method, params, inv):
    if method == "Notify":
        app, rid, icon, summary, body, actions, hints, timeout = params.unpack()
        nid = rid if rid in state["live"] else state["next"]
        if nid == state["next"]: state["next"] += 1
        state["live"].add(nid)
        image = ""
        img = hints.get("image-data") or hints.get("image_data") or hints.get("icon_data")
        if img:
            try:
                os.makedirs(IMG_DIR, exist_ok=True)
                image = os.path.join(IMG_DIR, f"{nid}-{GLib.get_monotonic_time()}.png")
                w, h, rs, alpha, _bits, _chans, data = img
                png(image, w, h, rs, alpha, data)
            except Exception:
                image = ""
        if not image:
            image = hints.get("image-path") or hints.get("image_path") or ""
        scalars = {k: v for k, v in hints.items() if isinstance(v, (str, int, float, bool))}
        urg = hints.get("urgency", 1)
        emit({"notify": {
            "id": nid, "appName": app, "appIcon": icon, "summary": summary, "body": body,
            "actions": [{"identifier": actions[i], "text": actions[i + 1]} for i in range(0, len(actions) - 1, 2)],
            "urgency": urg if urg in (0, 1, 2) else 1, "expireTimeout": timeout, "image": image,
            "desktopEntry": hints.get("desktop-entry", ""), "transient": bool(hints.get("transient", False)),
            "resident": bool(hints.get("resident", False)), "hints": scalars, "replaced": rid in state["live"] and rid == nid,
        }})
        inv.return_value(GLib.Variant("(u)", (nid,)))
    elif method == "CloseNotification":
        nid = params.unpack()[0]
        if nid in state["live"]:
            state["live"].discard(nid); emit({"close": nid})
            conn.emit_signal(None, PATH, IFACE, "NotificationClosed", GLib.Variant("(uu)", (nid, 3)))
        inv.return_value(None)
    elif method == "GetCapabilities":
        inv.return_value(GLib.Variant("(as)", (["actions", "action-icons", "body", "body-hyperlinks", "body-images",
                                                "body-markup", "icon-static", "persistence", "inline-reply"],)))
    elif method == "GetServerInformation":
        inv.return_value(GLib.Variant("(ssss)", ("obsessive-rice-port", "react-shell", "0.1", "1.2")))


def acquired(conn, name):
    state["conn"] = conn
    conn.register_object(PATH, node.interfaces[0], call, None, None)


def lost(conn, name):
    # Queued behind the owner (the QML shell during a switch): GDBus calls `acquired`
    # the moment it lets go, so notifications never land on an activatable fallback.
    emit({"error": "name taken, queued"})


def closed(nid, reason):
    if nid in state["live"]:
        state["live"].discard(nid)
        state["conn"].emit_signal(None, PATH, IFACE, "NotificationClosed", GLib.Variant("(uu)", (nid, reason)))
    return False


def invoked(nid, key):
    if nid in state["live"]:
        state["conn"].emit_signal(None, PATH, IFACE, "ActionInvoked", GLib.Variant("(us)", (nid, key)))
    return False


def stdin_reader():
    for line in sys.stdin:
        parts = line.split(None, 2)
        if len(parts) != 3 or not state["conn"]: continue
        try: nid = int(parts[1])
        except ValueError: continue
        if parts[0] == "close": GLib.idle_add(closed, nid, int(parts[2]) if parts[2].strip().isdigit() else 2)
        elif parts[0] == "action": GLib.idle_add(invoked, nid, parts[2].strip())
    GLib.idle_add(loop.quit)


Gio.bus_own_name(Gio.BusType.SESSION, IFACE, Gio.BusNameOwnerFlags.NONE, None, acquired, lost)
threading.Thread(target=stdin_reader, daemon=True).start()
loop = GLib.MainLoop(); loop.run()
