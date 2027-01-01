import { tr } from '../i18n';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const toIso = (date) => date.toISOString().slice(0, 10);
export const todayIso = () => {
  const now = new Date();
  return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
};

// Next date (today included) that falls on the given English weekday.
export const nextDateForDay = (day, fromIso = todayIso()) => {
  const start = new Date(`${fromIso}T00:00:00Z`);
  const target = WEEKDAYS.indexOf(day);
  if (target < 0) return fromIso;
  start.setUTCDate(start.getUTCDate() + ((target - start.getUTCDay() + 7) % 7));
  return toIso(start);
};

export const formatChangeDate = (iso, language) => new Intl.DateTimeFormat(
  language === 'Kyrgyz' ? 'ky-KG' : 'en-GB',
  { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }
).format(new Date(`${iso}T00:00:00Z`));

export const slotStart = (slot) => String(slot || '').split('-')[0].trim();
const toMinutes = (time) => {
  const [hours, minutes] = String(time || '').split(':').map(Number);
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : null;
};
const slotRange = (slot) => {
  const [start, end] = String(slot || '').split('-').map((part) => toMinutes(part.trim()));
  return { start, end: end ?? start };
};

const sameClass = (left, right) => (
  left.day === right.day
  && String(left.course_id || '') === String(right.course_id || '')
  && (left.course_id || String(left.subject || '') === String(right.subject || ''))
  && (left.audience_type || 'group') === (right.audience_type || 'group')
  && (left.group_name || '') === (right.group_name || '')
  && (left.subgroup_name || '') === (right.subgroup_name || '')
  && String(left.student_user_id || '') === String(right.student_user_id || '')
);

// A lesson usually spans several back-to-back 40-minute slots; a one-date change applies to all of them.
export const findClassBlock = (entries, entry) => {
  const byId = new Map();
  entries.filter((item) => sameClass(item, entry)).forEach((item) => {
    if (!byId.has(item.id)) byId.set(item.id, { ...item, range: slotRange(item.original_time_slot || item.time_slot) });
  });
  const sorted = [...byId.values()].sort((left, right) => (left.range.start ?? 0) - (right.range.start ?? 0));
  const index = sorted.findIndex((item) => item.id === entry.id);
  if (index < 0) return [entry];
  let first = index;
  let last = index;
  const close = (earlier, later) => earlier.range.end !== null && later.range.start !== null
    && later.range.start - earlier.range.end <= 10;
  while (first > 0 && close(sorted[first - 1], sorted[first])) first -= 1;
  while (last < sorted.length - 1 && close(sorted[last], sorted[last + 1])) last += 1;
  return sorted.slice(first, last + 1);
};

export const kindLabel = (kind, language) => (kind === 'cancelled'
  ? tr(language, 'Жокко чыгарылды', 'Cancelled')
  : tr(language, 'Которулду', 'Moved'));

export const movedTarget = (change) => [change.new_time_slot, change.new_room].filter(Boolean).join(', ');

// The change (if any) that applies to this entry in the coming seven days.
export const changeThisWeek = (exceptions, entry) => {
  const date = nextDateForDay(entry.day);
  return exceptions.find((item) => Number(item.schedule_id) === Number(entry.id) && item.date === date) || null;
};
