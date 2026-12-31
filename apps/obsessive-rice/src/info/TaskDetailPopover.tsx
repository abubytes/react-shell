// TaskDetailPopover.qml: title, the markdown body (capped at 280px, own scroll),
// a rule, then the labelled field rows that have a value.
import { useState } from 'react';
import { Text, View } from '@react-shell/core';
import { C, F } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { markdownBlock } from '../ui/markdown.ts';

const val = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
// What the QML really shows: task lists come from a JsonAdapter, where
// Array.isArray() is false, so listText/countText give "" and the project, story,
// slug and subtasks rows never appear; and Number(null) is 0, so a task without
// hours still shows "0h". The port shows the same rows.
const list = (_v: unknown) => '';
const hours = (v: unknown) => {
  const h = Number(v);
  return !Number.isFinite(h) ? '' : Math.round(h * 10) / 10 + 'h';
};
const count = (_v: unknown) => '';
const W = 360;
// Qt's Markdown Text with lineHeight 1.2 (ProportionalHeight): each line is 1.2 x the
// font's unrounded height (14.4921875 for 12px Inter), and the block keeps the fraction.
const QT_MD_LINE = 1.2 * 14.4921875;

function Field({ label, value, color = C.text }: { label: string; value: string; color?: string }) {
  if (!value) return null;
  return (
    <View style={{ width: W, flexDirection: 'row', gap: 8 }}>
      <View style={{ width: 76, alignItems: 'flex-end' }}>
        <T color={C.subtext} family={F.mono} size={F.small} qtPos>{label}</T>
      </View>
      <View style={{ width: W - 84 }}>
        <Text numberOfLines={2} qtPosition style={{ color, fontFamily: F.mono, fontSize: F.small }}>{value}</Text>
      </View>
    </View>
  );
}

export function TaskDetailPopover({ task, workstation }: { task: any; workstation: any }) {
  const body = val(task?.body).replace(/\r\n?/g, '\n');
  const blocks = body
    ? body.split(/\n[ \t]*\n+/).map((b) => b.trim()).filter(Boolean)
    : [];
  const [scroll, setScroll] = useState(0);
  const [bodyH, setBodyH] = useState(0);
  const MAX = 280;
  const capped = bodyH > MAX;
  const top = Math.max(0, Math.min(scroll, bodyH - MAX));
  return (
    <View style={{ width: W, gap: 7 }}>
      {/* A QML Column of Rows: every text sits at its fractional position (qtPosition). */}
      <Text numberOfLines={3} qtPosition style={{ color: C.text, fontFamily: F.mono, fontSize: F.large, fontWeight: 'bold' }}>{val(task?.title) || 'untitled task'}</Text>
      {blocks.length ? (
        <View
          style={{ width: W, height: bodyH ? Math.min(bodyH, MAX) : undefined, overflow: 'hidden' }}
          onScroll={(e) => capped && setScroll(Math.max(0, Math.min(bodyH - MAX, top + (Math.abs(e.deltaY) % 15 === 0 ? e.deltaY * 10 : e.deltaY))))}
        >
          <View
            style={{ position: bodyH ? 'absolute' : 'relative', top: -top, left: 0, width: capped ? W - 8 : W, gap: 8 }}
            onLayout={(r) => { const h = r.exactHeight ?? r.height; if (h !== bodyH) setBodyH(h); }}
          >
            {blocks.map((b, i) => (
              <Text key={i} markup qtPosition style={{ color: C.text, fontFamily: F.sans, fontSize: F.base, lineHeight: QT_MD_LINE }}>
                {markdownBlock(b, { linkColor: C.accent, mono: F.mono, size: F.base })}
              </Text>
            ))}
          </View>
          {capped ? <View style={{ position: 'absolute', left: W - 2, top: (top / bodyH) * MAX, width: 2, height: Math.max(18, (MAX / bodyH) * MAX), borderRadius: 1, backgroundColor: C.subtext, opacity: 0.55 }} /> : null}
        </View>
      ) : null}
      <View style={{ width: W, height: 1, backgroundColor: C.overlay }} />
      <Field label="status" value={val(task?.status) || 'no status'} color={C.blue} />
      <Field label="rank" value={val(task?.rank)} color={C.mauve} />
      <Field label="priority" value={val(task?.priority)} color={C.yellow} />
      <Field label="project" value={list(task?.project_names) || list(task?.project_slugs)} />
      <Field label="story" value={list(task?.story_names) || list(task?.story_ids)} color={C.mauve} />
      <Field label="slug" value={list(task?.project_slugs)} color={C.subtext} />
      <Field label="planned" value={val(task?.planned_date)} />
      <Field label="due" value={val(task?.due_date)} color={C.orange} />
      <Field label="estimate" value={hours(task?.estimated_hours)} />
      <Field label="actual" value={hours(task?.actual_hours)} />
      <Field label="subtasks" value={count(task?.sub_item_ids)} />
      <Field label="workspace" value={val(workstation?.label)} color={C.subtext} />
    </View>
  );
}
