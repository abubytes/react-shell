// ToastLayer.qml + ToastCard.qml + NotifTile.qml (arrival toasts on the info screen).
// user intent (ToastLayer) -> one toast at a time over the InfoBar's left column,
// "+N waiting" / "hide all" under it, a 5px tone stripe and a draining bar.
// Strategy here: the QML shell owns org.freedesktop.Notifications, so the port
// only *watches* Notify calls (react-shell's passive dbus-monitor reader) and never
// claims the bus name; clicks dismiss locally. Voice-mail and blocker toasts need
// the Toasts.qml policy engine and are not ported.
import { useEffect, useState } from 'react';
import { Image, Pressable, Surface, View } from '@react-shell/core';
import { createNotificationService, useIcon, type NotificationItem } from '@react-shell/services';
import { useSyncExternalStore } from 'react';
import { C, F, S } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { shellPath } from '../rice/env.ts';
import { join } from 'node:path';
import { loadQmlJs } from '../rice/qmljs.ts';

const NotifText = loadQmlJs<any>(`${shellPath}/modules/notiCenter/notifText.js`);
export const notifications = createNotificationService({ defaultTimeoutMs: 8000 });
if (process.env.RICE_PORT_DEMO_TOASTS === '1') {
  // Fixture text only: nothing here comes from his notifications.
  notifications.push({ appName: 'Telegram', summary: 'Demo sender', body: 'A short demo message body that wraps onto a second line to show the layout.', urgency: 'normal', timeoutMs: 600_000 });
  notifications.push({ appName: 'notify-send', summary: 'رسالة تجريبية', body: 'نص عربي للتجربة فقط', urgency: 'critical', timeoutMs: 600_000 });
} else if (process.env.RICE_PORT_NOTIFY_DAEMON === '1') {
  // A private/test session bus with no daemon: own the name (scripts/notifd.py) so a test
  // sender's notifications arrive as they do with the QML daemon. Never used on his real
  // session, where the QML shell is the daemon.
  const proc = Bun.spawn(['python3', join(import.meta.dir, '../../scripts/notifd.py')], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
  const ids = new Map<number, number>();
  (async () => {
    let buf = '';
    for await (const chunk of proc.stdout as any) {
      buf += new TextDecoder().decode(chunk);
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const m = JSON.parse(line);
          if (m.close) { const local = ids.get(m.close); if (local) notifications.dismiss(local); continue; }
          if (!m.id) continue;
          const ms = m.timeout > 0 ? Math.max(2500, m.timeout) : m.urgency === 'low' ? 5000 : 8000; // Toasts.qml policy
          const item = notifications.push({ appName: m.app || 'unknown', summary: m.summary, body: m.body, icon: m.icon || undefined, urgency: m.urgency, timeoutMs: ms, actions: m.actions, replacesId: ids.get(m.id) });
          ids.set(m.id, item.id);
        } catch {}
      }
    }
  })().catch(() => {});
  process.on('exit', () => proc.kill());
} else {
  void notifications.startDbusMonitor();
}

const toneOf = (n: NotificationItem) => (n.urgency === 'critical' ? C.red : n.urgency === 'low' ? C.muted : C.accent);
const fam = (s: string) => (NotifText.hasArabic(s) ? F.arabic : F.mono);
const plain = (s: string) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/\n{2,}/g, '\n').trim();

function Tile({ n, tone, size }: { n: NotificationItem; tone: string; size: number }) {
  const icon = useIcon(n.icon && !n.icon.startsWith('/') && !n.icon.startsWith('file:') ? n.icon : undefined);
  const file = n.icon?.startsWith('file://') ? n.icon.slice(7) : n.icon?.startsWith('/') ? n.icon : null;
  const src = file ?? icon ?? null;
  return (
    <View style={{ width: size, height: size, backgroundColor: src ? 'transparent' : C.overlay, alignItems: 'center', justifyContent: 'center' }}>
      {src ? <Image src={src} width={size - 6} height={size - 6} fit="contain" /> : (
        <T color={C.text} family={F.mono} size={Math.round(size * 0.46)} weight="bold">{(n.appName.trim().charAt(0) || '?').toUpperCase()}</T>
      )}
      {void tone}
    </View>
  );
}

function ToastCard({ n, width }: { n: NotificationItem; width: number }) {
  const tone = toneOf(n);
  const critical = n.urgency === 'critical';
  const pad = 12;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id); }, []);
  const left = Math.max(0, n.timestamp + n.timeoutMs - now) / Math.max(1, n.timeoutMs);
  const body = plain(n.body);
  return (
    <View style={{ width, backgroundColor: C.surface, borderWidth: critical ? 2 : 1, borderColor: tone, flexDirection: 'row' }}>
      <View style={{ width: 5, alignSelf: 'stretch', backgroundColor: tone }} />
      <Pressable onPress={() => notifications.dismiss(n.id)} style={{ flex: 1, flexDirection: 'row', padding: pad, gap: pad }}>
        <Tile n={n} tone={tone} size={52} />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ height: 16, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <T color={critical ? tone : C.subtext} family={fam(n.appName)} size={F.base} weight="bold" lines={1}>{(critical ? 'CRITICAL · ' : '') + n.appName}</T>
            </View>
            <View style={{ marginRight: 30 }}>
              <T color={C.muted} family={F.mono} size={F.base}>{NotifText.clock(n.timestamp)}</T>
            </View>
          </View>
          {n.summary ? <T color={C.text} family={fam(n.summary)} size={18} weight="bold" lines={2} style={{ textAlign: NotifText.isRtl(n.summary) ? 'right' : 'left' }}>{n.summary}</T> : null}
          {body ? <T color={C.subtext} family={fam(body)} size={14} lines={4} style={{ textAlign: NotifText.isRtl(body) ? 'right' : 'left' }}>{body}</T> : null}
        </View>
      </Pressable>
      <Pressable onPress={() => notifications.dismiss(n.id)} style={{ position: 'absolute', top: 1, right: 1, width: 36, height: 34, alignItems: 'center', justifyContent: 'center' }} className="hover:bg-[#313244]">
        <T color={C.subtext} family={F.mono} size={F.large}>{'\uf00d'}</T>
      </Pressable>
      <View style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: Math.round(width * left), backgroundColor: tone }} />
    </View>
  );
}

function FootButton({ label, tone, onPress }: { label: string; tone: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ height: 26, paddingHorizontal: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.base, justifyContent: 'center' }} className="hover:bg-[#313244]">
      <T color={tone} family={F.mono} size={F.base}>{label}</T>
    </Pressable>
  );
}

export function ToastLayer({ output, screenWidth }: { output: string; screenWidth: number }) {
  const items = useSyncExternalStore(notifications.subscribe, notifications.getSnapshot);
  if (items.length === 0) return null;
  const shown = items[items.length - 1]!;
  const hidden = items.length - 1;
  const width = screenWidth - S.infoBarStripWidth - 1;
  const gap = 6;
  return (
    <Surface namespace="quickshell:notificationPopup" output={output} layer="overlay" anchor={['top', 'left']} width={width} exclusiveZone={-1}>
      <View style={{ width, backgroundColor: C.base }}>
        <View style={{ padding: gap }}>
          <ToastCard n={shown} width={width - gap * 2} />
        </View>
        {hidden > 0 ? (
          <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: gap }}>
            <FootButton label={`+${hidden} waiting`} tone={C.accent} onPress={() => {}} />
            <FootButton label="hide all" tone={C.subtext} onPress={() => notifications.dismissAll()} />
          </View>
        ) : null}
      </View>
    </Surface>
  );
}
