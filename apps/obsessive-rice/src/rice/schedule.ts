// services/ScheduleOverlay.qml: her class timetable (state/schedule-overlay.json), shown
// as thin lanes on the hour bars. `shown` lives in memory, starting at default_on.
import { join } from 'node:path';
import { createStore } from '@react-shell/services';
import { statePath } from './env.ts';
import { jsonFile } from './stores.ts';

export const scheduleFile = jsonFile(join(statePath, 'schedule-overlay.json'), {} as any);
export const scheduleShown = createStore({ shown: null as boolean | null });
export const scheduleData = () => { const s = scheduleFile.get(); return s.ok ? s.data : null; };
export const scheduleAvailable = () => { const d = scheduleData(); return !!(d && d.week); };
export const isShown = () => { const v = scheduleShown.get().shown; return v == null ? !!scheduleData()?.default_on : v; };
export const toggleShown = () => scheduleShown.set({ shown: !isShown() });
export const scheduleChip = () => { const d = scheduleData(); return scheduleAvailable() && d.chip ? String(d.chip) : '♥'; };
const KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hhmm = (s: unknown) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
function dayOf(date: Date) {
  const d = scheduleData();
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const dates = d.dates || {};
  return dates[iso] !== undefined ? dates[iso] : d.week[KEYS[date.getDay()]!];
}
export function classesOn(date: Date): any[] {
  if (!scheduleAvailable()) return [];
  const d = scheduleData();
  const day = dayOf(date);
  if (!Array.isArray(day)) return [];
  const theirOff = d.tz_offset_min;
  const shift = theirOff == null ? 0 : -date.getTimezoneOffset() - Number(theirOff);
  const courses = d.courses || {}, types = d.types || {};
  const out: any[] = [];
  for (const c of day) {
    const f = hhmm(c.from), t = hhmm(c.to);
    if (f == null || t == null || t <= f) continue;
    const course = courses[c.course] || {};
    out.push({ from: Math.max(0, f + shift), to: Math.min(1440, t + shift), herFrom: c.from, herTo: c.to, name: course.name || c.course || '', short: course.short || course.name || c.course || '', colour: c.color || course.color || '#888888', type: c.type ? types[c.type] || c.type : '', section: c.section != null ? String(c.section) : '', room: c.room || '' });
  }
  return out.filter((c) => c.to > c.from);
}
export function offLabel(date: Date) { if (!scheduleAvailable()) return ''; const day = dayOf(date); return typeof day === 'string' ? day : ''; }
