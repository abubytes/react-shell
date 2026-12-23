// services/Notifications.qml: the tracked list, its rules, tabs, groups, unread and DND.
// user intent (QML) -> passing things show a card and are gone, people stay in the
// centre; config/notifications.json decides once per arrival (rules.mjs, reused as is);
// state/notifications.json is canonical for `silent` and `lastSeenAt`.
// Strategy here: the notification server is scripts/notifd.py, and only on a private test
// bus (RICE_PORT_NOTIFY_DAEMON=1). On his real session the QML shell owns the name, so the
// port only watches Notify calls passively and its buttons cannot reach the sender.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createIconService, createNotificationService, createStore } from '@react-shell/services';
import { iconsPath, repoPath, shellPath, statePath } from './env.ts';
import { jsonFile, patchJson } from './stores.ts';
import { ipcHandler } from './ipc.ts';

const Rules: any = await import(join(shellPath, 'services/notifications/rules.mjs'));

export interface Notif {
  id: number;
  appName: string;
  appIcon: string;
  desktopEntry: string;
  summary: string;
  body: string;
  urgency: number;
  image: string;
  hints: Record<string, unknown>;
  actions: { identifier: string; text: string }[];
  expireTimeout: number;
  transient: boolean;
  resident: boolean;
}
export interface Policy { mode: string; timeoutMs: number }

interface State {
  list: Notif[];                       // tracked, insert order (oldest first), like the ObjectModel
  arrivalById: Record<number, number>;
  policyById: Record<number, Policy>;
  centreOpen: boolean;
  activeTab: string;
  openGroups: Record<string, boolean>;
}
export const notif = createStore<State>({ list: [], arrivalById: {}, policyById: {}, centreOpen: false, activeTab: 'all', openGroups: {} });
const patch = (p: Partial<State>) => notif.set({ ...notif.get(), ...p });

// -- signals -------------------------------------------------------------------------
type Ev = 'arrived' | 'refreshed' | 'closed' | 'centreOpen';
const listeners = new Map<Ev, Set<(n: any) => void>>();
export function onNotif(ev: Ev, fn: (n: any) => void): () => void {
  let s = listeners.get(ev);
  if (!s) listeners.set(ev, (s = new Set()));
  s.add(fn);
  return () => s!.delete(fn);
}
const fire = (ev: Ev, n: unknown) => { for (const f of listeners.get(ev) ?? []) f(n); };

// -- rules -----------------------------------------------------------------------------
let rules: any[] = [];
let rulesError = '';
const rulesFile = join(repoPath, 'config/notifications.json');
function loadRules() {
  try {
    const p = Rules.parse(readFileSync(rulesFile, 'utf8'));
    rulesError = p.error;
    if (p.rules) rules = p.rules;       // broken JSON keeps the last good rules
  } catch {
    rulesError = 'cannot read ' + rulesFile;
  }
}
loadRules();
jsonFile(rulesFile, {}).subscribe(loadRules);

const decide = (n: Notif): Policy => Rules.policy(rules, {
  appName: n.appName, desktopEntry: n.desktopEntry, summary: n.summary,
  category: n.hints.category, urgency: n.urgency, transient: n.transient, resident: n.resident,
});
export const policyOf = (n: Notif | null | undefined): Policy => (n && notif.get().policyById[n.id]) || { mode: 'persistent', timeoutMs: 0 };

// -- DND / unread --------------------------------------------------------------------
const notifFile = join(statePath, 'notifications.json');
export const notifState = jsonFile(notifFile, { version: 1, silent: false, lastSeenAt: null as string | null });
export const silent = () => !!notifState.get().data.silent;
export const lastSeenMs = () => { const s = notifState.get().data.lastSeenAt; return s ? Date.parse(s) || 0 : 0; };
export const setSilent = (b: boolean) => patchJson(notifFile, { silent: !!b });
export const toggleSilent = () => setSilent(!silent());
export const markSeen = () => patchJson(notifFile, { lastSeenAt: new Date().toISOString() });

export const centreItems = (s = notif.get()) => s.list.filter((n) => (s.policyById[n.id]?.mode ?? 'persistent') !== 'transient');
export function unreadCount(s = notif.get()): number {
  const cutoff = lastSeenMs();
  return centreItems(s).filter((n) => cutoff <= 0 || (s.arrivalById[n.id] || 0) > cutoff).length;
}

// -- tabs ------------------------------------------------------------------------------
export const tabIds = ['all', 'agents', 'chat', 'system'];
const tabByIdent: Record<string, string> = {};
for (const k of ['cursor', 'code', 'code-oss', 'code-insiders', 'codium', 'vscodium', 'vscode', 'visual-studio-code', 'com-visualstudio-code',
  'com-visualstudio-code-oss', 'com-vscodium-codium', 'windsurf', 'zed', 'zed-editor', 'dev-zed-zed', 'claude', 'claude-desktop', 'chatgpt', 'copilot', 'grok'])
  tabByIdent[k] = 'agents';
for (const k of ['telegram', 'telegram-desktop', 'org-telegram-desktop', 'org-telegram-messenger', 'materialgram', 'ayugram', 'signal', 'signal-desktop',
  'org-signal-signal', 'org-whispersystems-signal-desktop', 'discord', 'com-discordapp-discord', 'vesktop', 'webcord', 'slack', 'com-slack-slack', 'element',
  'element-desktop', 'im-riot-riot', 'nheko', 'fractal', 'neochat', 'org-kde-neochat', 'fluffychat', 'whatsapp', 'wa-phoenix', 'zapzap', 'caprine', 'wasistlos',
  'teams', 'teams-for-linux', 'com-microsoft-teams', 'zoom', 'us-zoom-zoom', 'org-zoom-zoom', 'mattermost', 'rocketchat', 'wire-desktop', 'session-desktop'])
  tabByIdent[k] = 'chat';
tabByIdent.dictate = 'system';

export const normalizeIdent = (s: unknown) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
function lookupIdent(s: string): string {
  if (!s) return '';
  if (tabByIdent[s]) return tabByIdent[s]!;
  for (const p of s.split('-')) if (p.length >= 5 && tabByIdent[p]) return tabByIdent[p]!;
  return '';
}
export const tabOf = (n: Notif | null | undefined) =>
  !n ? 'system' : lookupIdent(normalizeIdent(n.desktopEntry)) || lookupIdent(normalizeIdent(n.appName)) || 'system';

export function tabCounts(s = notif.get()) {
  const c: Record<string, number> = { all: 0, agents: 0, chat: 0, system: 0 };
  for (const n of centreItems(s)) { c.all!++; c[tabOf(n)]!++; }
  return c;
}
export function itemsForTab(tab: string, s = notif.get()): Notif[] {
  const out = centreItems(s).filter((n) => !tab || tab === 'all' || tabOf(n) === tab);
  // newest on top: arrival stamp, id as tie-break (a JS sort with a total order: stable either way)
  return out.sort((a, b) => (s.arrivalById[b.id] || 0) - (s.arrivalById[a.id] || 0) || b.id - a.id);
}
export function rowsForTab(tab: string, s = notif.get()) {
  return Rules.rows(itemsForTab(tab, s).map((n) => ({
    id: n.id,
    app: normalizeIdent(n.desktopEntry) || normalizeIdent(n.appName) || 'unknown',
    appName: n.appName || n.desktopEntry || 'unknown',
    sender: Rules.senderOf(n.summary),
    chat: tabOf(n) === 'chat',
    at: s.arrivalById[n.id] || 0,
  })), s.openGroups);
}
export function toggleGroup(row: { key: string; open: boolean }) {
  patch({ openGroups: { ...notif.get().openGroups, [row.key]: !row.open } });
}
export function setTab(id: string) {
  const t = String(id || '').toLowerCase();
  if (tabIds.includes(t)) patch({ activeTab: t });
}

// -- centre ----------------------------------------------------------------------------
let voicemailClose: () => void = () => {};
export const setVoicemailCloser = (f: () => void) => { voicemailClose = f; };
export function openCentre() {
  voicemailClose();
  patch({ activeTab: 'all', centreOpen: true });
  fire('centreOpen', true);
}
export const closeCentre = () => { if (notif.get().centreOpen) { patch({ centreOpen: false }); fire('centreOpen', false); } };
export const toggleCentre = () => (notif.get().centreOpen ? closeCentre() : openCentre());
export const centreShows = (n: Notif) => {
  const s = notif.get();
  return s.centreOpen && policyOf(n).mode !== 'transient' && (s.activeTab === 'all' || s.activeTab === tabOf(n));
};

// -- pictures and icons ----------------------------------------------------------------
const icons = createIconService();
export const iconPath = (name: string): string => {
  if (!name) return '';
  if (name.startsWith('file://')) return name.slice(7);
  if (name.startsWith('/')) return name;
  return icons.lookup(name, 64) ?? '';
};
export function pictureOf(n: Notif | null | undefined): string {
  const i = n?.image || '';
  return i.startsWith('file://') ? i.slice(7) : i.startsWith('/') ? i : '';
}
const bundledIcons: Record<string, string> = { whatsapp: 'whatsapp.png', telegram: 'telegram.png', signal: 'signal.png', discord: 'discord.svg' };
export function iconOf(n: Notif | null | undefined): string {
  if (!n) return '';
  const named = n.image && !n.image.startsWith('/') && !n.image.startsWith('file:') ? n.image : '';
  for (const c of [n.appIcon, named, n.desktopEntry, (n.appName || '').toLowerCase()])
    if (c && (c.startsWith('/') || c.startsWith('file:') || iconPath(c))) return c;
  const ident = normalizeIdent(n.desktopEntry) + '-' + normalizeIdent(n.appName);
  for (const app in bundledIcons) if (ident.includes(app)) return iconsPath + 'workspaces/apps/' + bundledIcons[app];
  return '';
}

// -- actions ---------------------------------------------------------------------------
export const defaultAction = (n: Notif | null | undefined) => (n?.actions ?? []).find((a) => a.identifier === 'default') ?? null;
export const buttonsOf = (n: Notif | null | undefined) =>
  (n?.actions ?? []).filter((a) => a.identifier !== 'default' && a.text).map((a) => ({ id: a.identifier, text: a.text }));

let send: (line: string) => void = () => {};
function untrack(id: number, reason: number) {
  const s = notif.get();
  const n = s.list.find((x) => x.id === id);
  if (!n) return;
  patch({ list: s.list.filter((x) => x.id !== id) });
  send(`close ${id} ${reason}`);
  fire('closed', n);
}
export function invoke(n: Notif | null | undefined, id: string): boolean {
  if (!n || !(n.actions ?? []).some((a) => a.identifier === id)) return false;
  send(`action ${n.id} ${id}`);
  // Quickshell: an action closes a non-resident notification
  if (!n.resident) untrack(n.id, 2);
  return true;
}
export const dismiss = (n: Notif | null | undefined) => { if (n) untrack(n.id, 2); };
export const expire = (n: Notif | null | undefined) => { if (n) untrack(n.id, 1); };
export const dismissIds = (ids: number[]) => { for (const n of centreItems()) if (ids.includes(n.id)) dismiss(n); };
export function dismissTab(tab: string) {
  const v = centreItems();
  for (let i = v.length - 1; i >= 0; --i) if (!tab || tab === 'all' || tabOf(v[i]) === tab) dismiss(v[i]);
}

// -- server ----------------------------------------------------------------------------
function receive(n: Notif) {
  const s = notif.get();
  const old = s.list.find((x) => x.id === n.id);
  const policy = decide(n);
  if (old) {
    // a sender replacing one that is still tracked
    if (policy.mode === 'hidden') { dismiss(old); return; }
    patch({ list: s.list.map((x) => (x.id === n.id ? n : x)), arrivalById: { ...s.arrivalById, [n.id]: Date.now() }, policyById: { ...s.policyById, [n.id]: policy } });
    fire('refreshed', n);
    return;
  }
  if (policy.mode === 'hidden') { send(`close ${n.id} 3`); return; }
  patch({ list: [...s.list, n], arrivalById: { ...s.arrivalById, [n.id]: Date.now() }, policyById: { ...s.policyById, [n.id]: policy } });
  fire('arrived', n);
}
const blank = (p: Partial<Notif>): Notif => ({
  id: 0, appName: '', appIcon: '', desktopEntry: '', summary: '', body: '', urgency: 1, image: '', hints: {}, actions: [],
  expireTimeout: -1, transient: false, resident: false, ...p,
});

if (process.env.RICE_PORT_DEMO_TOASTS === '1') {
  // Fixture text only: nothing here comes from his notifications.
  setTimeout(() => {
    receive(blank({ id: 9001, appName: 'Telegram', desktopEntry: 'org.telegram.desktop', summary: 'Demo sender', body: 'A short demo message body that wraps onto a second line to show the layout.', expireTimeout: 0 }));
    receive(blank({ id: 9002, appName: 'notify-send', summary: 'رسالة تجريبية', body: 'نص عربي للتجربة فقط', urgency: 2 }));
  }, 500);
} else if (process.env.RICE_PORT_NOTIFY_DAEMON === '1') {
  // A private test bus with no daemon: own the name, so a test sender's notifications
  // arrive as they do with the QML daemon. Never used on his real session.
  const proc = Bun.spawn(['python3', join(import.meta.dir, '../../scripts/notifd.py')], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
  send = (line) => { try { proc.stdin.write(line + '\n'); proc.stdin.flush(); } catch {} };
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
          if (m.notify) receive(blank(m.notify));
          else if (m.close) {
            const s = notif.get();
            const n = s.list.find((x) => x.id === m.close);
            if (n) { patch({ list: s.list.filter((x) => x.id !== m.close) }); fire('closed', n); }
          }
        } catch {}
      }
    }
  })().catch(() => {});
  process.on('exit', () => proc.kill());
} else {
  // His real session: the QML daemon owns the name; only watch what is sent.
  const watcher = createNotificationService({ defaultTimeoutMs: 8000 });
  const seen = new Set<number>();
  watcher.subscribe(() => {
    for (const it of watcher.getSnapshot()) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      receive(blank({ id: it.id, appName: it.appName, summary: it.summary, body: it.body, appIcon: it.icon ?? '',
        urgency: it.urgency === 'critical' ? 2 : it.urgency === 'low' ? 0 : 1 }));
    }
  });
  void watcher.startDbusMonitor();
}

ipcHandler('notifications', {
  status: () => {
    const s = notif.get();
    const byApp: Record<string, number> = {};
    for (const n of centreItems(s)) { const k = n.appName || n.desktopEntry || '?'; byApp[k] = (byApp[k] || 0) + 1; }
    return `count=${centreItems(s).length} unread=${unreadCount(s)} silent=${silent()} tab=${s.activeTab} rules=${rules.length}${rulesError ? ` (${rulesError})` : ''}`
      + ` centre=${s.centreOpen ? 'open' : 'closed'} lastSeenAt=${notifState.get().data.lastSeenAt || ''} byTab=${JSON.stringify(tabCounts(s))} byApp=${JSON.stringify(byApp)}`;
  },
  toggle: () => { toggleCentre(); return 'open=' + notif.get().centreOpen; },
  centre: (st: string) => { if (st === 'open') openCentre(); else if (st === 'close') closeCentre(); else if (st === 'toggle') toggleCentre(); return 'open=' + notif.get().centreOpen; },
  explain: (app: string, summary: string, category: string) => JSON.stringify(Rules.policy(rules, { appName: app, summary, category, urgency: 1 })),
  tab: (id: string) => { if (id) setTab(id); return notif.get().activeTab + ' ' + JSON.stringify(tabCounts()); },
});

