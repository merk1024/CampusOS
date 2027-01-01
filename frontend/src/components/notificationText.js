import { tr } from '../i18n';
import { formatChangeDate } from './scheduleChangeUtils';

const DAY_KY = {
  Monday: 'Дүйшөмбү', Tuesday: 'Шейшемби', Wednesday: 'Шаршемби',
  Thursday: 'Бейшемби', Friday: 'Жума', Saturday: 'Ишемби', Sunday: 'Жекшемби'
};

const formatDue = (value, language) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language === 'Kyrgyz' ? 'ky-KG' : 'en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  }).format(date);
};

// Timetable and assignment notifications carry structured metadata; render them in the
// reader's language. Anything else keeps the stored title and message.
export function describeNotification(notification, language = 'English') {
  const meta = notification?.metadata || {};
  const course = meta.course || '';
  const reason = meta.reason ? ` — ${meta.reason}` : '';
  const when = meta.date ? `${formatChangeDate(meta.date, language)}, ${meta.timeSlot || ''}`.trim() : '';
  const day = language === 'Kyrgyz' ? (DAY_KY[meta.day] || meta.day) : meta.day;
  const slot = [day && `${day} ${meta.timeSlot || ''}`.trim(), meta.room].filter(Boolean).join(', ');
  const target = [meta.newTimeSlot, meta.newRoom].filter(Boolean).join(', ');

  switch (meta.kind) {
    case 'cancelled':
      return { title: `${tr(language, 'Жокко чыгарылды', 'Cancelled')}: ${course}`, message: `${when}${reason}` };
    case 'moved':
      return { title: `${tr(language, 'Которулду', 'Moved')}: ${course}`, message: `${when} → ${target}${reason}` };
    case 'restored':
      return { title: `${tr(language, 'Сабак болот', 'Back on')}: ${course}`, message: `${when} — ${tr(language, 'жадыбал боюнча', 'as scheduled')}` };
    case 'timetable-created':
      return { title: `${tr(language, 'Жаңы сабак', 'New class')}: ${course}`, message: slot };
    case 'timetable-changed':
      return { title: `${tr(language, 'Жадыбал өзгөрдү', 'Timetable changed')}: ${course}`, message: slot };
    case 'timetable-deleted':
      return { title: `${tr(language, 'Жадыбалдан алынды', 'Removed from timetable')}: ${course}`, message: slot };
    case 'assignment-new':
      return {
        title: `${tr(language, 'Жаңы тапшырма', 'New assignment')}: ${meta.assignment || ''}`,
        message: [course, `${tr(language, 'Мөөнөтү', 'Due')} ${formatDue(meta.dueDate, language)}`].filter(Boolean).join(' · ')
      };
    case 'assignment-due':
      return {
        title: `${tr(language, 'Мөөнөтү жакындады', 'Due soon')}: ${meta.assignment || ''}`,
        message: [course, `${tr(language, 'Мөөнөтү', 'Due')} ${formatDue(meta.dueDate, language)}`].filter(Boolean).join(' · ')
      };
    default:
      return { title: notification?.title || '', message: notification?.message || '' };
  }
}
