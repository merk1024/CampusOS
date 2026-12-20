// Time slots are stored as text: current rows use "08:45-09:25", older rows use one start time
// such as "09:00" for a double lesson that covers two of today's slots.
// Conflict checks compare the time ranges, not the raw text.

const LEGACY_DOUBLE_LESSONS = Object.freeze({
  '09:00': ['08:45', '10:10'],
  '10:30': ['10:15', '11:40'],
  '12:00': ['11:45', '13:10'],
  '13:30': ['13:10', '14:40'],
  '15:00': ['14:45', '16:10'],
  '16:30': ['16:15', '17:40']
});
const DEFAULT_LESSON_MINUTES = 40;

const toMinutes = (value) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

const pad = (value) => value.replace(/^(\d):/, '0$1:');

// Returns { start, end } in minutes from midnight, or null when the text is not a time.
function parseTimeSlot(timeSlot) {
  const text = String(timeSlot || '').trim().replace(/\s+/g, '').replace(/[–—]/g, '-');
  const range = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/.exec(text);
  if (range) {
    const start = toMinutes(range[1]);
    const end = toMinutes(range[2]);
    return start !== null && end !== null && end > start ? { start, end } : null;
  }
  const legacy = LEGACY_DOUBLE_LESSONS[pad(text)];
  if (legacy) return { start: toMinutes(legacy[0]), end: toMinutes(legacy[1]) };
  const start = toMinutes(text);
  return start === null ? null : { start, end: start + DEFAULT_LESSON_MINUTES };
}

function timeSlotsOverlap(first, second) {
  const a = parseTimeSlot(first);
  const b = parseTimeSlot(second);
  if (!a || !b) {
    const normalize = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, '');
    return normalize(first) === normalize(second);
  }
  return a.start < b.end && b.start < a.end;
}

module.exports = { parseTimeSlot, timeSlotsOverlap };
