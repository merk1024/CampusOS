const db = require('../config/database');
const { createNotificationInboxEntry } = require('../utils/platformOps');

const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;

// Same audience rules as the student timetable (GET /api/schedule): group, subgroup or one
// student, and for course classes only students enrolled in that course.
async function resolveScheduleAudience(entry) {
  if (!entry) return [];
  const audience = entry.audience_type || 'group';
  let where;
  let params;
  if (audience === 'individual') {
    where = 'u.id = ?';
    params = [entry.student_user_id];
  } else if (audience === 'subgroup') {
    where = "u.group_name = ? AND COALESCE(u.subgroup_name, '') = COALESCE(?, '')";
    params = [entry.group_name, entry.subgroup_name];
  } else {
    where = 'u.group_name = ?';
    params = [entry.group_name];
  }

  const enrolment = entry.course_id && audience !== 'individual'
    ? ' AND EXISTS (SELECT 1 FROM course_enrollments ce WHERE ce.course_id = ? AND ce.student_id = u.id)'
    : '';
  if (enrolment) params.push(entry.course_id);

  const rows = await db.all(
    `SELECT u.id FROM users u WHERE u.role = 'student' AND ${where}${enrolment}`,
    params
  );
  return rows.map((row) => Number(row.id));
}

async function resolveCourseStudents(courseId) {
  if (!courseId) return [];
  const rows = await db.all(
    `SELECT u.id
     FROM course_enrollments ce
     JOIN users u ON u.id = ce.student_id
     WHERE ce.course_id = ? AND u.role = 'student'`,
    [courseId]
  );
  return rows.map((row) => Number(row.id));
}

async function notifyUsers(userIds, notification, options = {}) {
  const unique = [...new Set((userIds || []).filter(Boolean))];
  for (const userId of unique) {
    await createNotificationInboxEntry({ userId, ...notification }, options);
  }
  return unique.length;
}

// Notifications are a side effect: a delivery problem is logged and never fails the change itself.
async function safely(label, work) {
  try {
    return await work();
  } catch (error) {
    console.error(`Notification error (${label}):`, error);
    return 0;
  }
}

const lessonLabel = (entry) => entry.course_name || entry.subject || 'Class';

function describeException(kind, entry, details = {}) {
  const lesson = lessonLabel(entry);
  const when = `${details.date}, ${entry.time_slot}`;
  if (kind === 'cancelled') {
    return { title: `Cancelled: ${lesson}`, message: `${when}${details.reason ? ` — ${details.reason}` : ''}` };
  }
  if (kind === 'moved') {
    const target = [details.newTimeSlot, details.newRoom].filter(Boolean).join(', ');
    return { title: `Moved: ${lesson}`, message: `${when} → ${target}${details.reason ? ` — ${details.reason}` : ''}` };
  }
  return { title: `Back on: ${lesson}`, message: `${when} takes place as scheduled` };
}

async function notifyScheduleException(entry, kind, details) {
  return safely('schedule exception', async () => {
    const students = await resolveScheduleAudience(entry);
    const text = describeException(kind, entry, details);
    return notifyUsers(students, {
      sourceType: 'schedule',
      sourceId: `exception:${entry.id}:${details.date}`,
      ...text,
      metadata: {
        kind,
        link: 'schedule',
        scheduleId: entry.id,
        courseId: entry.course_id || null,
        course: lessonLabel(entry),
        date: details.date,
        day: entry.day,
        timeSlot: entry.time_slot,
        room: entry.room || null,
        newTimeSlot: details.newTimeSlot || null,
        newRoom: details.newRoom || null,
        reason: details.reason || null
      }
    });
  });
}

async function notifyTimetableEntry(entry, kind, audienceOverride = null) {
  return safely('timetable entry', async () => {
    const students = audienceOverride || await resolveScheduleAudience(entry);
    const lesson = lessonLabel(entry);
    const slot = `${entry.day} ${entry.time_slot}${entry.room ? `, ${entry.room}` : ''}`;
    const titles = {
      'timetable-created': `New class: ${lesson}`,
      'timetable-changed': `Timetable changed: ${lesson}`,
      'timetable-deleted': `Removed from timetable: ${lesson}`
    };
    return notifyUsers(students, {
      sourceType: 'schedule',
      sourceId: `${kind === 'timetable-created' ? 'entry-new' : 'entry'}:${entry.id}`,
      title: titles[kind],
      message: slot,
      metadata: {
        kind,
        link: 'schedule',
        scheduleId: entry.id,
        courseId: entry.course_id || null,
        course: lesson,
        day: entry.day,
        timeSlot: entry.time_slot,
        room: entry.room || null
      }
    });
  });
}

const assignmentMetadata = (assignment, kind) => ({
  kind,
  link: 'assignments',
  assignmentId: assignment.id,
  courseId: assignment.course_id || null,
  course: assignment.course_name || assignment.course_code || null,
  assignment: assignment.title,
  dueDate: assignment.due_date instanceof Date ? assignment.due_date.toISOString() : assignment.due_date
});

async function notifyNewAssignment(assignment) {
  return safely('new assignment', async () => {
    const students = await resolveCourseStudents(assignment.course_id);
    return notifyUsers(students, {
      sourceType: 'assignment',
      sourceId: `new:${assignment.id}`,
      title: `New assignment: ${assignment.title}`,
      message: `Due ${new Date(assignment.due_date).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      metadata: assignmentMetadata(assignment, 'assignment-new')
    });
  });
}

// Called when a student opens notifications: there is no background scheduler on the host,
// so reminders for deadlines within the next 24 hours are created lazily, once per assignment.
async function ensureDeadlineReminders(user, now = Date.now()) {
  if (!user || user.role !== 'student') return 0;
  return safely('deadline reminders', async () => {
    const rows = await db.all(
      `SELECT a.id, a.title, a.due_date, a.course_id, c.name AS course_name, c.code AS course_code
       FROM assignments a
       JOIN course_enrollments ce ON ce.course_id = a.course_id AND ce.student_id = ?
       LEFT JOIN courses c ON c.id = a.course_id`,
      [user.id]
    );
    let created = 0;
    for (const assignment of rows) {
      const due = new Date(assignment.due_date).getTime();
      if (!Number.isFinite(due) || due <= now || due - now > REMINDER_WINDOW_MS) continue;
      await createNotificationInboxEntry({
        userId: user.id,
        sourceType: 'assignment',
        sourceId: `due:${assignment.id}`,
        title: `Due soon: ${assignment.title}`,
        message: `Due ${new Date(due).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
        metadata: assignmentMetadata(assignment, 'assignment-due')
      }, { onlyIfMissing: true });
      created += 1;
    }
    return created;
  });
}

module.exports = {
  ensureDeadlineReminders,
  notifyNewAssignment,
  notifyScheduleException,
  notifyTimetableEntry,
  notifyUsers,
  resolveCourseStudents,
  resolveScheduleAudience
};
