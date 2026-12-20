const db = require('../config/database');
const { can } = require('../security/accessPolicy');
const { hasAdminAccess } = require('../utils/access');
const { logSystemAudit } = require('../utils/platformOps');
const { createServiceError } = require('./serviceError');

const MATERIAL_TYPES = new Set(['pdf', 'video', 'pptx', 'link', 'docx', 'other']);
const LIMITS = Object.freeze({ topics: 120, materials: 200 });

const text = (value, max, field, { required = false } = {}) => {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw createServiceError(400, `${field} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) throw createServiceError(400, `${field} is required`);
  if (trimmed.length > max) throw createServiceError(400, `${field} is too long (max ${max})`);
  return trimmed;
};

const itemId = (value, field) => {
  const id = text(value, 80, field, { required: true });
  if (!/^[A-Za-z0-9._:-]+$/.test(id)) throw createServiceError(400, `${field} has invalid characters`);
  return id;
};

const httpUrl = (value) => {
  const url = text(value, 2000, 'Material URL');
  if (!url) return '';
  let parsed;
  try { parsed = new URL(url); } catch { throw createServiceError(400, 'Material URL must be a valid http(s) address'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw createServiceError(400, 'Material URL must be a valid http(s) address');
  }
  return url;
};

const uniqueIds = (items, label) => {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) throw createServiceError(400, `Duplicate ${label} id: ${item.id}`);
    seen.add(item.id);
  }
  return items;
};

function normalizeCourseContent(data = {}) {
  const topics = data.topics ?? [];
  const materials = data.materials ?? [];
  if (!Array.isArray(topics) || !Array.isArray(materials)) {
    throw createServiceError(400, 'topics and materials must be arrays');
  }
  if (topics.length > LIMITS.topics || materials.length > LIMITS.materials) {
    throw createServiceError(400, `At most ${LIMITS.topics} topics and ${LIMITS.materials} materials are allowed`);
  }

  return {
    topics: uniqueIds(topics.map((topic) => {
      const week = Number(topic?.week);
      if (!Number.isInteger(week) || week < 1 || week > 30) throw createServiceError(400, 'Topic week must be from 1 to 30');
      return {
        id: itemId(topic.id, 'Topic id'),
        week,
        title: text(topic.title, 200, 'Topic title', { required: true }),
        desc: text(topic.desc, 2000, 'Topic description')
      };
    }), 'topic'),
    materials: uniqueIds(materials.map((material) => {
      const type = MATERIAL_TYPES.has(material?.type) ? material.type : 'other';
      const date = text(material.date, 10, 'Material date');
      return {
        id: itemId(material.id, 'Material id'),
        title: text(material.title, 200, 'Material title', { required: true }),
        type,
        size: text(material.size, 40, 'Material size'),
        url: httpUrl(material.url),
        date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10)
      };
    }), 'material')
  };
}

const parseJsonArray = (value) => {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

async function loadCourse(courseId) {
  const id = Number(courseId);
  if (!Number.isSafeInteger(id) || id <= 0) throw createServiceError(400, 'Valid course ID is required');
  const course = await db.get('SELECT id, code, teacher_id FROM courses WHERE id = ?', [id]);
  if (!course) throw createServiceError(404, 'Course not found');
  return course;
}

async function canReadCourseContent(user, course) {
  if (hasAdminAccess(user) || user.role === 'teacher') return true;
  if (user.role !== 'student') return false;
  return Boolean(await db.get(
    'SELECT id FROM course_enrollments WHERE course_id = ? AND student_id = ?',
    [course.id, user.id]
  ));
}

async function loadDoneTopicIds(studentId, courseId, topics) {
  const existing = new Set(topics.map((topic) => topic.id));
  const rows = await db.all(
    'SELECT topic_id FROM course_topic_progress WHERE student_id = ? AND course_id = ? ORDER BY completed_at',
    [studentId, courseId]
  );
  // Topics the teacher has since removed are ignored rather than counted.
  return rows.map((item) => item.topic_id).filter((id) => existing.has(id));
}

async function getCourseContent({ requester, courseId }) {
  const course = await loadCourse(courseId);
  if (!await canReadCourseContent(requester, course)) {
    throw createServiceError(403, 'Enroll in the course to see its topics and materials');
  }
  const row = await db.get(
    `SELECT cc.topics, cc.materials, cc.updated_at, u.name AS updated_by_name
     FROM course_content cc LEFT JOIN users u ON u.id = cc.updated_by
     WHERE cc.course_id = ?`,
    [course.id]
  );
  const topics = parseJsonArray(row?.topics);
  return {
    courseId: course.id,
    topics,
    progressDone: requester.role === 'student'
      ? await loadDoneTopicIds(requester.id, course.id, topics)
      : [],
    materials: parseJsonArray(row?.materials),
    updatedAt: row?.updated_at || null,
    updatedByName: row?.updated_by_name || null,
    canEdit: can(requester, 'course.manage', { course_id: course.id, teacher_id: course.teacher_id })
  };
}

async function saveCourseContent({ requester, courseId, data, requestId }) {
  const course = await loadCourse(courseId);
  if (!can(requester, 'course.manage', { course_id: course.id, teacher_id: course.teacher_id })) {
    throw createServiceError(403, 'Only the course teacher or an administrator can edit course content');
  }
  const content = normalizeCourseContent(data);

  await db.transaction(async (tx) => {
    const previous = await tx.get('SELECT topics, materials FROM course_content WHERE course_id = ?', [course.id]);
    await tx.run(
      `INSERT INTO course_content (course_id, topics, materials, updated_by, updated_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT (course_id) DO UPDATE SET
         topics = excluded.topics,
         materials = excluded.materials,
         updated_by = excluded.updated_by,
         updated_at = CURRENT_TIMESTAMP`,
      [course.id, JSON.stringify(content.topics), JSON.stringify(content.materials), requester.id]
    );
    await logSystemAudit({
      entityType: 'course-content',
      entityId: course.id,
      action: previous ? 'update' : 'create',
      summary: `${requester.email} updated topics and materials of ${course.code}`,
      details: {
        topics: content.topics.length,
        materials: content.materials.length,
        previousTopics: parseJsonArray(previous?.topics).length,
        previousMaterials: parseJsonArray(previous?.materials).length
      },
      changedBy: requester.id,
      requestId
    }, tx);
  });

  return getCourseContent({ requester, courseId: course.id });
}

// A student marks one topic of an enrolled course as done or not done.
async function setTopicProgress({ requester, courseId, topicId, done }) {
  if (requester.role !== 'student') throw createServiceError(403, 'Only students track topic progress');
  const course = await loadCourse(courseId);
  if (!await canReadCourseContent(requester, course)) {
    throw createServiceError(403, 'Enroll in the course to track its topics');
  }
  const id = itemId(topicId, 'Topic id');
  if (typeof done !== 'boolean') throw createServiceError(400, 'done must be true or false');
  const row = await db.get('SELECT topics FROM course_content WHERE course_id = ?', [course.id]);
  const topics = parseJsonArray(row?.topics);
  if (!topics.some((topic) => topic.id === id)) throw createServiceError(404, 'Topic not found in this course');

  if (done) {
    await db.run(
      `INSERT INTO course_topic_progress (student_id, course_id, topic_id) VALUES (?, ?, ?)
       ON CONFLICT (student_id, course_id, topic_id) DO NOTHING`,
      [requester.id, course.id, id]
    );
  } else {
    await db.run(
      'DELETE FROM course_topic_progress WHERE student_id = ? AND course_id = ? AND topic_id = ?',
      [requester.id, course.id, id]
    );
  }
  const progressDone = await loadDoneTopicIds(requester.id, course.id, topics);
  return { courseId: course.id, progressDone, total: topics.length };
}

// Progress of the signed-in student across enrolled courses: { [courseId]: { done, total } }.
async function getMyCourseProgress({ requester }) {
  if (requester.role !== 'student') return {};
  const rows = await db.all(
    `SELECT e.course_id, cc.topics
     FROM course_enrollments e LEFT JOIN course_content cc ON cc.course_id = e.course_id
     WHERE e.student_id = ?`,
    [requester.id]
  );
  const result = {};
  for (const row of rows) {
    const topics = parseJsonArray(row.topics);
    const done = await loadDoneTopicIds(requester.id, row.course_id, topics);
    result[row.course_id] = { done: done.length, total: topics.length };
  }
  return result;
}

module.exports = { getCourseContent, saveCourseContent, normalizeCourseContent, setTopicProgress, getMyCourseProgress };
