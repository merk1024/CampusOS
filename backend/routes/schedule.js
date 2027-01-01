const express = require('express');

const router = express.Router();
const { auth, isTeacherOrAdmin } = require('../middleware/auth');
const db = require('../config/database');
const { logSystemAudit } = require('../utils/platformOps');
const { hasAdminAccess } = require('../utils/access');

const { timeSlotsOverlap } = require('../utils/timeSlots');
const { notifyScheduleException, notifyTimetableEntry, resolveScheduleAudience } = require('../services/notificationService');

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const todayIso = () => new Date().toISOString().slice(0, 10);
const addDaysIso = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const isRealDate = (value) => ISO_DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const canManageCourse = async (user, courseId) => hasAdminAccess(user) || Boolean(courseId && await db.get(
  'SELECT id FROM courses WHERE id = ? AND teacher_id = ?', [courseId, user.id]
));

const SCHEDULE_SELECT = `
  SELECT
    s.*,
    c.code AS course_code,
    c.name AS course_name,
    c.teacher_id AS course_teacher_id,
    u.name AS course_teacher_name,
    u.email AS course_teacher_email
  FROM schedule s
  LEFT JOIN courses c ON s.course_id = c.id
  LEFT JOIN users u ON c.teacher_id = u.id
`;

const normalizeNumericId = (value) => {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
};

const getAudienceType = (value) => {
  const normalized = String(value || 'group').trim().toLowerCase();
  return ['group', 'subgroup', 'individual'].includes(normalized) ? normalized : 'group';
};

const getScheduleById = async (scheduleId) => (
  db.get(
    `${SCHEDULE_SELECT}
     WHERE s.id = ?`,
    [scheduleId]
  )
);

const resolveCourseContext = async (courseId) => {
  if (!courseId) {
    return null;
  }

  const course = await db.get(
    `SELECT
       c.id,
       c.code,
       c.name,
       c.teacher_id,
       u.name AS teacher_name,
       u.email AS teacher_email
     FROM courses c
     LEFT JOIN users u ON c.teacher_id = u.id
     WHERE c.id = ?`,
    [courseId]
  );

  if (!course) {
    throw new Error('Course not found');
  }

  return course;
};

const resolveStudentContext = async (studentUserId) => {
  if (!studentUserId) {
    return null;
  }

  const student = await db.get(
    `SELECT id, role, name, group_name, subgroup_name
     FROM users
     WHERE id = ?`,
    [studentUserId]
  );

  if (!student || student.role !== 'student') {
    throw new Error('Student not found');
  }

  return student;
};

const normalizeSchedulePayload = async (body) => {
  const courseId = normalizeNumericId(body.course_id || body.courseId);
  const audienceType = getAudienceType(body.audience_type || body.audienceType);
  const studentUserId = normalizeNumericId(body.student_user_id || body.studentUserId);
  const subgroupInput = String(body.subgroup_name || body.subgroupName || '').trim();
  const groupInput = String(body.group_name || body.groupName || '').trim();
  const course = await resolveCourseContext(courseId);
  const student = audienceType === 'individual'
    ? await resolveStudentContext(studentUserId)
    : null;

  if (audienceType === 'individual' && !studentUserId) {
    throw new Error('Student is required for an individual schedule entry');
  }

  if (audienceType === 'subgroup' && !subgroupInput) {
    throw new Error('Subgroup is required for a subgroup schedule entry');
  }

  const groupName = audienceType === 'individual'
    ? (groupInput || student?.group_name || 'INDIVIDUAL')
    : groupInput;

  if (!groupName) {
    throw new Error('Group name is required');
  }

  const subject = String(body.subject || '').trim() || course?.name || '';
  if (!subject) {
    throw new Error('Subject is required');
  }

  const teacher = String(body.teacher || '').trim()
    || course?.teacher_name
    || course?.teacher_email
    || '';

  const day = typeof body.day === 'string' ? body.day.trim() : '';
  const timeSlotInput = body.time_slot || body.timeSlot;
  const timeSlot = typeof timeSlotInput === 'string' ? timeSlotInput.trim() : '';
  if (!day || !timeSlot || day.length > 32 || timeSlot.length > 64) {
    throw new Error('Day and time slot are required');
  }

  return {
    day,
    timeSlot,
    groupName,
    audienceType,
    subgroupName: audienceType === 'subgroup' ? subgroupInput : null,
    studentUserId: audienceType === 'individual' ? studentUserId : null,
    subject,
    teacher,
    room: String(body.room || '').trim(),
    courseId
  };
};

// Conflict check, write and audit record commit together; PostgreSQL writers are serialized
// so two simultaneous requests cannot both pass the conflict check for the same slot.
const inScheduleTransaction = (work) => db.transaction(async (tx) => {
  if (db.client === 'postgres') await tx.query('SELECT pg_advisory_xact_lock(7340021)');
  return work(tx);
});

const findScheduleConflict = async (entry, excludeId = null) => {
  // Same day, then any overlapping time range: old single-start rows ("09:00") clash with
  // the current 40-minute slots they cover.
  const sameDay = await db.all(
    `${SCHEDULE_SELECT}
     WHERE s.day = ?${excludeId ? ' AND s.id <> ?' : ''}`,
    excludeId ? [entry.day, excludeId] : [entry.day]
  );
  const candidates = sameDay.filter((other) => timeSlotsOverlap(other.time_slot, entry.timeSlot));
  if (!candidates.length) return null;

  const sameLesson = (other) => (entry.courseId
    ? Number(other.course_id) === Number(entry.courseId)
    : !other.course_id && String(other.subject || '').trim().toLowerCase() === entry.subject.toLowerCase());
  const room = entry.room.toLowerCase();
  const teacherId = entry.courseId
    ? (await db.get('SELECT teacher_id FROM courses WHERE id = ?', [entry.courseId]))?.teacher_id
    : null;

  for (const other of candidates) {
    const otherAudience = other.audience_type || 'group';
    const sameAudience = otherAudience === entry.audienceType
      && (other.group_name || '') === entry.groupName
      && (entry.audienceType !== 'subgroup' || (other.subgroup_name || '') === (entry.subgroupName || ''))
      && (entry.audienceType !== 'individual' || Number(other.student_user_id) === Number(entry.studentUserId));
    if (sameAudience) {
      return { type: 'audience', message: `This audience already has "${other.subject}" at this time`, conflictWith: other.id };
    }
    // A joint lecture of one course for several groups may share a room and a teacher.
    if (sameLesson(other)) continue;
    if (room && String(other.room || '').trim().toLowerCase() === room) {
      return { type: 'room', message: `Room ${entry.room} is already booked for "${other.subject}" at this time`, conflictWith: other.id };
    }
    if (teacherId && Number(other.course_teacher_id) === Number(teacherId)) {
      return { type: 'teacher', message: `The course teacher already has "${other.subject}" at this time`, conflictWith: other.id };
    }
  }
  return null;
};

const isValidationError = (message) => (
  [
    'Day and time slot are required',
    'Course not found',
    'Student not found',
    'Student is required for an individual schedule entry',
    'Subgroup is required for a subgroup schedule entry',
    'Group name is required',
    'Subject is required'
  ].includes(message)
);

// Which timetable rows a user may see: students their own group/subgroup/individual classes
// (course classes only when enrolled), teachers the classes of their courses, admins all.
const visibleScheduleFilter = (user) => {
  if (user.role === 'student') {
    return {
      join: `LEFT JOIN course_enrollments ce
               ON ce.course_id = s.course_id
              AND ce.student_id = ?`,
      where: `WHERE
          (
            (
              s.group_name = ?
              AND COALESCE(s.audience_type, 'group') = 'group'
            )
            OR (
              s.group_name = ?
              AND COALESCE(s.subgroup_name, '') = COALESCE(?, '')
              AND COALESCE(s.audience_type, 'group') = 'subgroup'
            )
            OR (
              s.student_user_id = ?
              AND COALESCE(s.audience_type, 'group') = 'individual'
            )
          )
          AND (
            s.course_id IS NULL
            OR ce.id IS NOT NULL
            OR (
              COALESCE(s.audience_type, 'group') = 'individual'
              AND s.student_user_id = ?
            )
          )`,
      params: [user.id, user.group_name, user.group_name, user.subgroup_name, user.id, user.id]
    };
  }
  if (user.role === 'teacher' && !hasAdminAccess(user)) {
    return { join: '', where: 'WHERE c.teacher_id = ?', params: [user.id] };
  }
  return { join: '', where: '', params: [] };
};

// Get schedule
router.get('/', auth, async (req, res) => {
  try {
    const filter = visibleScheduleFilter(req.user);
    const order = filter.where
      ? 'ORDER BY s.day, s.time_slot'
      : "ORDER BY COALESCE(s.group_name, ''), COALESCE(s.subgroup_name, ''), s.day, s.time_slot";
    const result = await db.all(`${SCHEDULE_SELECT} ${filter.join} ${filter.where} ${order}`, filter.params);
    res.json({ schedule: result });
  } catch (error) {
    console.error('Get schedule error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// One-date changes (cancellations and moves) the user may see, today + 14 days by default.
router.get('/exceptions', auth, async (req, res) => {
  try {
    const from = isRealDate(String(req.query.from || '')) ? req.query.from : todayIso();
    const to = isRealDate(String(req.query.to || '')) ? req.query.to : addDaysIso(from, 14);
    const filter = visibleScheduleFilter(req.user);
    const rangeClause = `${filter.where ? `${filter.where} AND` : 'WHERE'} se.date >= ? AND se.date <= ?`;
    const exceptions = await db.all(
      `SELECT se.id, se.schedule_id, se.date, se.kind, se.new_time_slot, se.new_room, se.reason,
              s.subject, s.day, s.time_slot, s.room, s.group_name, s.subgroup_name, s.course_id,
              c.name AS course_name, c.code AS course_code
       FROM schedule_exceptions se
       JOIN schedule s ON s.id = se.schedule_id
       LEFT JOIN courses c ON c.id = s.course_id
       ${filter.join}
       ${rangeClause}
       ORDER BY se.date, s.time_slot`,
      [...filter.params, from, to]
    );
    res.json({ from, to, exceptions });
  } catch (error) {
    console.error('Get schedule exceptions error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const loadExceptionContext = async (req, res) => {
  const entry = await getScheduleById(req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'Schedule not found' });
    return null;
  }
  if (!await canManageCourse(req.user, entry.course_id)) {
    res.status(403).json({ error: 'Access denied' });
    return null;
  }
  const { date } = req.params;
  if (!isRealDate(date)) {
    res.status(400).json({ error: 'Date must be YYYY-MM-DD' });
    return null;
  }
  return { entry, date };
};

// Cancel or move one class on one date.
router.put('/:id/exceptions/:date', auth, isTeacherOrAdmin, async (req, res) => {
  try {
    const context = await loadExceptionContext(req, res);
    if (!context) return undefined;
    const { entry, date } = context;

    const kind = String(req.body?.kind || '').trim();
    const reason = String(req.body?.reason || '').trim();
    const newTimeSlot = String(req.body?.newTimeSlot || '').trim() || null;
    const newRoom = String(req.body?.newRoom || '').trim() || null;
    const weekdayIndex = WEEKDAYS.indexOf(entry.day);

    if (!['cancelled', 'moved'].includes(kind)) return res.status(400).json({ error: 'Kind must be cancelled or moved' });
    if (weekdayIndex >= 0 && new Date(`${date}T00:00:00Z`).getUTCDay() !== weekdayIndex) {
      return res.status(400).json({ error: `This class takes place on ${entry.day}` });
    }
    if (date < todayIso()) return res.status(400).json({ error: 'Date is in the past' });
    if (reason.length > 300) return res.status(400).json({ error: 'Reason is too long' });
    if ((newTimeSlot && newTimeSlot.length > 64) || (newRoom && newRoom.length > 64)) {
      return res.status(400).json({ error: 'Time or room is too long' });
    }
    if (kind === 'moved' && !newTimeSlot && !newRoom) {
      return res.status(400).json({ error: 'A move needs a new time or room' });
    }

    const values = kind === 'moved' ? [newTimeSlot, newRoom] : [null, null];
    const exception = await db.transaction(async (tx) => {
      const existing = await tx.get('SELECT id FROM schedule_exceptions WHERE schedule_id = ? AND date = ?', [entry.id, date]);
      if (existing) {
        await tx.run(
          'UPDATE schedule_exceptions SET kind = ?, new_time_slot = ?, new_room = ?, reason = ?, created_by = ? WHERE id = ?',
          [kind, ...values, reason || null, req.user.id, existing.id]
        );
      } else {
        await tx.run(
          'INSERT INTO schedule_exceptions (schedule_id, date, kind, new_time_slot, new_room, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [entry.id, date, kind, ...values, reason || null, req.user.id]
        );
      }
      const saved = await tx.get('SELECT * FROM schedule_exceptions WHERE schedule_id = ? AND date = ?', [entry.id, date]);
      await logSystemAudit({
        entityType: 'schedule-exception',
        entityId: saved.id,
        action: existing ? 'update' : 'create',
        summary: `${req.user.email} ${kind === 'cancelled' ? 'cancelled' : 'moved'} "${entry.subject}" on ${date}`,
        details: { scheduleId: entry.id, date, kind, newTimeSlot: values[0], newRoom: values[1], reason: reason || null },
        changedBy: req.user.id,
        requestId: req.requestId
      });
      return saved;
    });

    await notifyScheduleException(entry, kind, { date, reason, newTimeSlot: values[0], newRoom: values[1] });
    return res.json({ exception });
  } catch (error) {
    console.error('Save schedule exception error:', error);
    return res.status(500).json({ error: 'Server error' });
  }
});

// Undo a one-date change: the class takes place as in the weekly timetable.
router.delete('/:id/exceptions/:date', auth, isTeacherOrAdmin, async (req, res) => {
  try {
    const context = await loadExceptionContext(req, res);
    if (!context) return undefined;
    const { entry, date } = context;

    const existing = await db.get('SELECT * FROM schedule_exceptions WHERE schedule_id = ? AND date = ?', [entry.id, date]);
    if (!existing) return res.status(404).json({ error: 'No change for this date' });

    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM schedule_exceptions WHERE id = ?', [existing.id]);
      await logSystemAudit({
        entityType: 'schedule-exception',
        entityId: existing.id,
        action: 'delete',
        summary: `${req.user.email} restored "${entry.subject}" on ${date}`,
        details: { scheduleId: entry.id, date, previousKind: existing.kind },
        changedBy: req.user.id,
        requestId: req.requestId
      });
    });

    await notifyScheduleException(entry, 'restored', { date });
    return res.json({ message: 'Class restored' });
  } catch (error) {
    console.error('Delete schedule exception error:', error);
    return res.status(500).json({ error: 'Server error' });
  }
});

// Create schedule entry
router.post('/', auth, isTeacherOrAdmin, async (req, res) => {
  try {
    const normalized = await normalizeSchedulePayload(req.body);

    if (!await canManageCourse(req.user, normalized.courseId)) {
      return res.status(403).json({ error: 'Access denied. Select a course assigned to you.' });
    }

    const outcome = await inScheduleTransaction(async () => {
      const conflict = await findScheduleConflict(normalized);
      if (conflict) return { conflict };

      const result = await db.run(
        `INSERT INTO schedule (
          day, time_slot, group_name, audience_type, subgroup_name, student_user_id, subject, teacher, room, course_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          normalized.day,
          normalized.timeSlot,
          normalized.groupName,
          normalized.audienceType,
          normalized.subgroupName,
          normalized.studentUserId,
          normalized.subject,
          normalized.teacher,
          normalized.room,
          normalized.courseId
        ]
      );

      const inserted = await getScheduleById(result.id);

      await logSystemAudit({
        entityType: 'schedule',
        entityId: inserted.id,
        action: 'create',
        summary: `${req.user.email} created schedule entry "${inserted.subject}"`,
        details: {
          day: inserted.day,
          time_slot: inserted.time_slot,
          group_name: inserted.group_name,
          audience_type: inserted.audience_type,
          subgroup_name: inserted.subgroup_name,
          course_id: inserted.course_id
        },
        changedBy: req.user.id,
        requestId: req.requestId
      });
      return { inserted };
    });
    if (outcome.conflict) {
      return res.status(409).json({ error: outcome.conflict.message, conflict: outcome.conflict });
    }
    const { inserted } = outcome;
    await notifyTimetableEntry(inserted, 'timetable-created');

    res.status(201).json({ message: 'Schedule created', schedule: inserted });
  } catch (error) {
    console.error('Create schedule error:', error);
    if (isValidationError(error.message)) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  }
});

// Update schedule entry
router.put('/:id', auth, isTeacherOrAdmin, async (req, res) => {
  try {
    const existingSchedule = await getScheduleById(req.params.id);
    if (!existingSchedule) {
      return res.status(404).json({ error: 'Schedule not found' });
    }

    if (!await canManageCourse(req.user, existingSchedule.course_id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const normalized = await normalizeSchedulePayload(req.body);

    if (!await canManageCourse(req.user, normalized.courseId)) {
      return res.status(403).json({ error: 'Access denied. Select a course assigned to you.' });
    }

    const outcome = await inScheduleTransaction(async () => {
      const conflict = await findScheduleConflict(normalized, existingSchedule.id);
      if (conflict) return { conflict };

      await db.run(
        `UPDATE schedule
         SET day = ?,
             time_slot = ?,
             group_name = ?,
             audience_type = ?,
             subgroup_name = ?,
             student_user_id = ?,
             subject = ?,
             teacher = ?,
             room = ?,
             course_id = ?
         WHERE id = ?`,
        [
          normalized.day,
          normalized.timeSlot,
          normalized.groupName,
          normalized.audienceType,
          normalized.subgroupName,
          normalized.studentUserId,
          normalized.subject,
          normalized.teacher,
          normalized.room,
          normalized.courseId,
          req.params.id
        ]
      );

      const updated = await getScheduleById(req.params.id);

      await logSystemAudit({
        entityType: 'schedule',
        entityId: req.params.id,
        action: 'update',
        summary: `${req.user.email} updated schedule entry "${updated.subject}"`,
        details: {
          previous: {
            day: existingSchedule.day,
            time_slot: existingSchedule.time_slot,
            group_name: existingSchedule.group_name,
            audience_type: existingSchedule.audience_type,
            subgroup_name: existingSchedule.subgroup_name,
            course_id: existingSchedule.course_id
          },
          current: {
            day: updated.day,
            time_slot: updated.time_slot,
            group_name: updated.group_name,
            audience_type: updated.audience_type,
            subgroup_name: updated.subgroup_name,
            course_id: updated.course_id
          }
        },
        changedBy: req.user.id,
        requestId: req.requestId
      });
      return { updated };
    });
    if (outcome.conflict) {
      return res.status(409).json({ error: outcome.conflict.message, conflict: outcome.conflict });
    }
    const { updated } = outcome;
    await notifyTimetableEntry(updated, 'timetable-changed');

    res.json({ message: 'Schedule updated', schedule: updated });
  } catch (error) {
    console.error('Update schedule error:', error);
    if (isValidationError(error.message)) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete schedule entry
router.delete('/:id', auth, isTeacherOrAdmin, async (req, res) => {
  try {
    const existingSchedule = await getScheduleById(req.params.id);
    if (!existingSchedule) {
      return res.status(404).json({ error: 'Schedule not found' });
    }

    if (!await canManageCourse(req.user, existingSchedule.course_id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const audience = await resolveScheduleAudience(existingSchedule);
    await inScheduleTransaction(async () => {
      await db.run('DELETE FROM schedule WHERE id = ?', [req.params.id]);

      await logSystemAudit({
        entityType: 'schedule',
        entityId: req.params.id,
        action: 'delete',
        summary: `${req.user.email} deleted schedule entry "${existingSchedule.subject}"`,
        details: {
          day: existingSchedule.day,
          time_slot: existingSchedule.time_slot,
          group_name: existingSchedule.group_name,
          audience_type: existingSchedule.audience_type,
          subgroup_name: existingSchedule.subgroup_name,
          course_id: existingSchedule.course_id
        },
        changedBy: req.user.id,
        requestId: req.requestId
      });
    });

    await notifyTimetableEntry(existingSchedule, 'timetable-deleted', audience);
    res.json({ message: 'Schedule deleted' });
  } catch (error) {
    console.error('Delete schedule error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
