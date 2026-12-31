#!/usr/bin/env python3
"""Fixture ActivityWatch server for the hc sandboxes (loopback of the private net
namespace). Serves the buckets list, the workstations_mapped / input-activity events
the InfoBar's WorkstationsStrip sums for "today", and a fresh aw-watcher-window event
so the watcher looks alive. Everything is relative to HC_EPOCH (the frozen clock).
Anything else (e.g. /query/) is a 404, as before (no server)."""
import json, os, sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

EPOCH = int(os.environ.get('HC_EPOCH', '0'))
H = 'hc-host'
# workstation label -> minutes of activity today (before the frozen clock)
MINUTES = [('Dock', 47), ('Studying', 132), ('StudBud', 18), ('YouTube', 9), ('Noman', 64),
           ('Berlin', 23), ('Experiments', 5), ('Work', 81), ('Configuring', 36), ('Remote', 2)]

def iso(t): return datetime.fromtimestamp(t, timezone.utc).isoformat()

def events_mapped():
    out, t = [], EPOCH - 60
    for label, mins in MINUTES:
        d = mins * 60
        t -= d
        out.append({'id': len(out) + 1, 'timestamp': iso(t), 'duration': d, 'data': {'workstation': label}})
    return out

def events_activity():
    total = sum(m for _, m in MINUTES) * 60 + 120
    return [{'id': 1, 'timestamp': iso(EPOCH - total), 'duration': total, 'data': {'status': 'active'}}]

BUCKETS = {f'workstations_mapped_{H}': events_mapped, f'input-activity_{H}': events_activity,
           f'aw-watcher-window_{H}': lambda: [{'id': 1, 'timestamp': iso(EPOCH - 20), 'duration': 10, 'data': {'app': 'kitty', 'title': 'hc'}}]}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        path = self.path.split('?')[0].rstrip('/')
        if path == '/api/0/buckets':
            return self.send(200, {k: {'id': k, 'hostname': H, 'type': 'x', 'client': 'hc'} for k in BUCKETS})
        parts = path.split('/')
        if len(parts) == 6 and parts[3] == 'buckets' and parts[5] == 'events' and parts[4] in BUCKETS:
            ev = BUCKETS[parts[4]]()
            if 'limit=1' in self.path: ev = sorted(ev, key=lambda e: e['timestamp'])[-1:]
            return self.send(200, ev)
        self.send(404, {'message': 'not in the hc fixture'})

ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 5699), Handler).serve_forever()
