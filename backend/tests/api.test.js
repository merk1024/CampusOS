const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
const test = require('node:test');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'campusos-backend-tests-'));
const sqliteDbPath = path.join(tempDir, 'campusos-test.db');

process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'sqlite';
process.env.SQLITE_DB_PATH = sqliteDbPath;
process.env.JWT_SECRET = 'campusos-test-jwt-secret';
process.env.SUPERADMIN_BOOTSTRAP_PASSWORD = 'SuperAdmin123!';
process.env.SEED_ADMIN_PASSWORD = 'Admin123!';
process.env.SEED_TEACHER_PASSWORD = 'Teacher123!';
process.env.SEED_STUDENT_PASSWORD = 'Student123!';

const seed = require('../seeds/seed');
const { startServer } = require('../server');
const { SUPERADMIN_EMAIL } = require('../utils/access');
const db = require('../config/database');
const { runQueuedJobs } = require('../utils/platformOps');

let server;
let baseUrl;

const jsonHeaders = {
  Accept: 'application/json',
  'Content-Type': 'application/json'
};

const closeServer = (activeServer) => (
  new Promise((resolve, reject) => {
    activeServer.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  })
);

const request = async (route, options = {}) => {
  const response = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: {
      ...jsonHeaders,
      ...(options.headers || {})
    }
  });

  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { message: text };
    }
  }

  return { response, body };
};

const login = async (loginValue, password) => {
  const { response, body } = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      login: loginValue,
      password
    })
  });

  assert.equal(response.status, 200, `Expected login to succeed for ${loginValue}`);
  assert.ok(body.token, `Expected token for ${loginValue}`);
  return body;
};

const authHeaders = (token) => ({
  Authorization: `Bearer ${token}`
});

const ownedCourseForStudent = async (teacherId, studentId = '240141052') => {
  const course = await db.get(`SELECT c.id FROM courses c
    JOIN course_enrollments ce ON ce.course_id = c.id
    JOIN users u ON u.id = ce.student_id
    WHERE c.teacher_id = ? AND u.student_id = ? ORDER BY c.id LIMIT 1`,
  [teacherId, studentId]);
  assert.ok(course, 'Expected an owned course with the student enrolled');
  return course.id;
};

test.before(async () => {
  await seed();
  server = await startServer(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    await closeServer(server);
  }

  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch (error) {
    if (error?.code !== 'EPERM' && error?.code !== 'EBUSY') {
      throw error;
    }
  }
});

test('security audit is admin-only, validates filters and redacts technical details', async () => {
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  for (const account of ['teacher@alatoo.edu.kg', '240141052']) {
    const session = await login(account, account.includes('@') ? process.env.SEED_TEACHER_PASSWORD : process.env.SEED_STUDENT_PASSWORD);
    assert.equal((await request('/api/ops/security-audit', { headers: authHeaders(session.token) })).response.status, 403);
  }
  await db.run('INSERT INTO system_audit_log (entity_type, action, summary, details, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ['security', 'test-filter', 'Security audit fixture', '{"token":"do-not-return"}', admin.user.id, '2026-10-18 12:00:00']);
  const filtered = await request('/api/ops/security-audit?action=test-filter&q=admin%40alatoo.edu.kg&from=2026-10-18&to=2026-10-18', { headers: authHeaders(admin.token) });
  assert.equal(filtered.response.status, 200);
  assert.equal(filtered.body.entries.length, 1);
  assert.equal(filtered.body.entries[0].summary, 'Security audit fixture');
  assert.equal(filtered.body.entries[0].occurredAt, '2026-10-18T12:00:00Z');
  assert.ok(!JSON.stringify(filtered.body).includes('do-not-return'));
  const rejected = await request('/api/auth/login', {
    method: 'POST', body: JSON.stringify({ login: 'admin@alatoo.edu.kg', password: 'NeverLogThisPassword!' })
  });
  assert.equal(rejected.response.status, 401);
  const failures = await request('/api/ops/security-audit?action=login-failed&q=admin%40alatoo.edu.kg', { headers: authHeaders(admin.token) });
  assert.equal(failures.response.status, 200);
  assert.ok(failures.body.entries.length > 0);
  assert.ok(!JSON.stringify(failures.body).includes('NeverLogThisPassword!'));
  const page = await request('/api/ops/security-audit?limit=1', { headers: authHeaders(admin.token) });
  assert.equal(page.body.entries.length, 1);
  assert.equal(page.body.hasMore, true);
  for (const query of ['source=unknown', 'from=2026-02-30', 'offset=-1', 'limit=101']) {
    assert.equal((await request('/api/ops/security-audit?' + query, { headers: authHeaders(admin.token) })).response.status, 400);
  }
  for (const source of ['grades', 'attendance']) {
    const result = await request('/api/ops/security-audit?source=' + source, { headers: authHeaders(admin.token) });
    assert.equal(result.response.status, 200);
    assert.ok(result.body.entries.length > 0);
    assert.ok(Object.hasOwn(result.body.entries[0], 'previousValue'));
  }
});

test('security alerts detect recent bursts without mixing users or exposing secrets', async () => {
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const teacher = await db.get('SELECT id FROM users WHERE email = ?', ['teacher@alatoo.edu.kg']);
  const student = await db.get('SELECT id FROM users WHERE student_id = ?', ['240141052']);
  const recent = new Date(Date.now() - 60000).toISOString().replace('T', ' ').replace('Z', '');
  const old = new Date(Date.now() - 20 * 60000).toISOString().replace('T', ' ').replace('Z', '');
  const future = new Date(Date.now() + 20 * 60000).toISOString().replace('T', ' ').replace('Z', '');
  const insert = async (actor, action, count, time) => {
    for (let i = 0; i < count; i++) await db.run(
      'INSERT INTO system_audit_log (entity_type, action, summary, details, changed_by, created_at, request_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ['security', action, 'Test burst', '{"password":"never-expose"}', actor, time, 'burst-request']);
  };
  await insert(teacher.id, 'login-failed', 5, recent);
  await insert(student.id, 'login-failed', 4, recent);
  await insert(student.id, 'login-failed', 10, old);
  await insert(student.id, 'login-failed', 10, future);
  await insert(teacher.id, 'access-denied', 10, recent);
  await insert(teacher.id, 'mfa-failed', 5, recent);
  await insert(null, 'login-failed', 5, recent);
  const response = await request('/api/ops/security-audit?action=nonexistent', { headers: authHeaders(admin.token) });
  assert.equal(response.response.status, 200);
  assert.equal(response.body.entries.length, 0);
  assert.ok(Array.isArray(response.body.alerts));
  const alerts = response.body.alerts;
  assert.equal(alerts.filter(a => a.actorId === teacher.id).length, 3);
  assert.equal(alerts.find(a => a.actorId === teacher.id && a.rule === 'failed-mfa').count, 5);
  assert.ok(!alerts.some(a => a.actorId === student.id));
  const failed = alerts.find(a => a.actorId === teacher.id && a.rule === 'failed-logins');
  assert.equal(failed.count, 5);
  assert.equal(failed.threshold, 5);
  assert.equal(failed.windowMinutes, 10);
  assert.equal(failed.requestId, 'burst-request');
  assert.ok(alerts.some(a => a.scope === 'anonymous-aggregate' && a.actorId === null));
  assert.ok(!JSON.stringify(alerts).includes('never-expose'));
  assert.equal((await db.get('SELECT is_active FROM users WHERE id = ?', [teacher.id])).is_active, 1);
  await db.run("DELETE FROM system_audit_log WHERE summary = 'Test burst'");
});

test('audit integrity verification is administrator-only and has distinct initialization status', async () => {
  for (const [account, password] of [['admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD], ['teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD], ['240141052', process.env.SEED_STUDENT_PASSWORD]]) {
    const session = await login(account, password);
    const result = await request('/api/ops/audit-integrity/verify', { method: 'POST', headers: authHeaders(session.token), body: '{}' });
    assert.equal(result.response.status, account.startsWith('admin') ? 200 : 403);
    if (result.response.status === 200) {
      assert.equal(result.body.status, 'not-initialized');
      assert.equal(result.body.checkpoint, undefined);
      assert.equal(result.response.headers.get('cache-control'), 'no-store');
    }
  }
});

test('GET / returns CampusOS service metadata', async () => {
  const { response, body } = await request('/');

  assert.equal(response.status, 200);
  assert.equal(body.message, 'CampusOS API');
  assert.equal(body.api, '/api');
  assert.equal(body.health, '/health');
  assert.equal(body.readiness, '/ready');
});

test('GET /api returns CampusOS resource summary', async () => {
  const { response, body } = await request('/api');

  assert.equal(response.status, 200);
  assert.equal(body.name, 'CampusOS API');
  assert.equal(body.status, 'online');
  assert.equal(body.readiness, '/ready');
  assert.ok(Array.isArray(body.resources));
  assert.ok(body.resources.includes('/api/courses'));
});

test('GET /health returns request tracing metadata', async () => {
  const customRequestId = `health-${Date.now()}`;
  const { response, body } = await request('/health', {
    headers: {
      'X-Request-Id': customRequestId
    }
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-request-id'), customRequestId);
  assert.equal(body.requestId, customRequestId);
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'CampusOS API');
  assert.equal(body.database.client, 'sqlite');
  assert.equal(body.database.status, 'configured');
  assert.equal(typeof body.uptimeSeconds, 'number');
});

test('database migrations expose the current schema version and platform tables', async () => {
  assert.ok(db.schemaVersion);

  const migrationRow = await db.get(
    'SELECT version FROM schema_migrations WHERE version = ?',
    [db.schemaVersion]
  );
  assert.ok(migrationRow);
  assert.ok(await db.get('SELECT version FROM schema_migrations WHERE version = ?',
    ['2026-10-16-007-session-version']));
  const columns = await db.all('PRAGMA table_info(users)');
  assert.ok(columns.some(column => column.name === 'session_version'));

  const systemAuditTable = await db.get(
    `SELECT name
     FROM sqlite_master
     WHERE type = 'table' AND name = ?`,
    ['system_audit_log']
  );
  const notificationInboxTable = await db.get(
    `SELECT name
     FROM sqlite_master
     WHERE type = 'table' AND name = ?`,
    ['notification_inbox']
  );
  const jobQueueTable = await db.get(
    `SELECT name
     FROM sqlite_master
     WHERE type = 'table' AND name = ?`,
    ['job_queue']
  );

  assert.ok(systemAuditTable);
  assert.ok(notificationInboxTable);
  assert.ok(jobQueueTable);
});

test('login sets an auth cookie for browser sessions', async () => {
  const { response, body } = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      login: 'admin@alatoo.edu.kg',
      password: process.env.SEED_ADMIN_PASSWORD,
      rememberMe: true
    })
  });

  assert.equal(response.status, 200, JSON.stringify(body));
  const cookieHeader = response.headers.get('set-cookie');
  assert.ok(cookieHeader?.includes('campusos_session='));
  assert.ok(cookieHeader?.toLowerCase().includes('httponly'));
});

test('GET /ready verifies database readiness', async () => {
  const { response, body } = await request('/ready');

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.status, 'ready');
  assert.equal(body.database.client, 'sqlite');
  assert.equal(body.database.status, 'ready');
  assert.ok(body.requestId);
});

test('student cannot access admin-only user directory', async () => {
  const studentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const { response, body } = await request('/api/users', {
    headers: authHeaders(studentSession.token)
  });

  assert.equal(response.status, 403);
  assert.equal(body.error, 'Access denied. Admin only.');
});

test('teacher cannot access admin-only user directory', async () => {
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const { response, body } = await request('/api/users', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(response.status, 403);
  assert.equal(body.error, 'Access denied. Admin only.');
});

test('admin can access user directory', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const { response, body } = await request('/api/users', {
    headers: authHeaders(adminSession.token)
  });

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(body.users));
  assert.ok(body.users.length >= 10);
});

test('superadmin can access admin-only user directory', async () => {
  const superadminSession = await login(SUPERADMIN_EMAIL, process.env.SUPERADMIN_BOOTSTRAP_PASSWORD);
  const { response, body } = await request('/api/users', {
    headers: authHeaders(superadminSession.token)
  });

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(body.users));
  assert.ok(body.users.some((user) => user.email === SUPERADMIN_EMAIL));
});

test('superadmin can create another admin without student-only fields', async () => {
  const adminSession = await login(SUPERADMIN_EMAIL, process.env.SUPERADMIN_BOOTSTRAP_PASSWORD);
  const uniqueEmail = `admin-${Date.now()}@campusos.test`;

  const { response, body } = await request('/api/users', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      name: 'Operations Admin',
      email: uniqueEmail,
      password: 'TempAdmin123!',
      role: 'admin',
      student_id: '',
      group_name: '',
      subgroup_name: '',
      phone: '',
      date_of_birth: '',
      faculty: '',
      major: '',
      year_of_study: '',
      address: '',
      emergency_contact: ''
    })
  });

  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(body.user.email, uniqueEmail);
  assert.equal(body.user.role, 'admin');
  assert.equal(body.user.student_id, null);
});

test('admin can preview bulk user creation with create, skip, and error rows', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const uniqueSuffix = Date.now();
  const csvText = [
    'name,email,role,student_id,group_name',
    `Bulk Student ${uniqueSuffix},bulk-student-${uniqueSuffix}@campusos.test,student,24014${uniqueSuffix},CYB-23`,
    'Existing Teacher,teacher@alatoo.edu.kg,teacher,,',
    `Broken Role ${uniqueSuffix},broken-role-${uniqueSuffix}@campusos.test,manager,,`
  ].join('\n');

  const { response, body } = await request('/api/users/bulk/preview', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({ csvText })
  });

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.summary.total, 3);
  assert.equal(body.summary.create, 1);
  assert.equal(body.summary.skip, 1);
  assert.equal(body.summary.error, 1);
});

test('admin can apply bulk user creation and receive generated passwords', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const uniqueSuffix = Date.now();
  const studentEmail = `bulk-student-${uniqueSuffix}@campusos.test`;
  const teacherEmail = `bulk-teacher-${uniqueSuffix}@campusos.test`;
  const csvText = [
    'name,email,role,student_id,group_name,faculty,major',
    `Bulk Student ${uniqueSuffix},${studentEmail},student,24${uniqueSuffix},CYB-23,School of Engineering,Cybersecurity`,
    `Bulk Teacher ${uniqueSuffix},${teacherEmail},teacher,,,School of Engineering,Cybersecurity`
  ].join('\n');

  const { response, body } = await request('/api/users/bulk/apply', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({ csvText })
  });

  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(body.summary.created, 2);
  assert.equal(body.credentials.length, 2);
  assert.ok(body.credentials.every((credential) => credential.password));

  const directory = await request('/api/users', {
    headers: authHeaders(adminSession.token)
  });

  assert.equal(directory.response.status, 200);
  assert.ok(directory.body.users.some((user) => user.email === studentEmail));
  assert.ok(directory.body.users.some((user) => user.email === teacherEmail));
});

test('admin can disable and restore a user account', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const uniqueEmail = `status-teacher-${Date.now()}@campusos.test`;
  const teacherPassword = 'StatusTeacher123!';

  const createdAccount = await request('/api/users', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      name: 'Status Managed Teacher',
      email: uniqueEmail,
      password: teacherPassword,
      role: 'teacher'
    })
  });

  assert.equal(createdAccount.response.status, 201, JSON.stringify(createdAccount.body));
  const createdUserId = createdAccount.body.user.id;

  const disabledResult = await request(`/api/users/${createdUserId}/status`, {
    method: 'PATCH',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({ is_active: false })
  });

  assert.equal(disabledResult.response.status, 200, JSON.stringify(disabledResult.body));
  assert.equal(disabledResult.body.user.is_active, 0);

  const blockedLogin = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      login: uniqueEmail,
      password: teacherPassword
    })
  });

  assert.equal(blockedLogin.response.status, 403);
  assert.equal(blockedLogin.body.error, 'Account is disabled');

  const restoredResult = await request(`/api/users/${createdUserId}/status`, {
    method: 'PATCH',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({ is_active: true })
  });

  assert.equal(restoredResult.response.status, 200, JSON.stringify(restoredResult.body));

  const restoredLogin = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      login: uniqueEmail,
      password: teacherPassword
    })
  });

  assert.equal(restoredLogin.response.status, 200, JSON.stringify(restoredLogin.body));
});

test('teacher can open attendance management sessions but student cannot', async () => {
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const teacherResult = await request('/api/attendance/management/sessions?date=2026-03-27', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(teacherResult.response.status, 200);
  assert.ok(Array.isArray(teacherResult.body.sessions));
  assert.ok(teacherResult.body.sessions.length >= 1);

  const studentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const studentResult = await request('/api/attendance/management/sessions?date=2026-03-27', {
    headers: authHeaders(studentSession.token)
  });

  assert.equal(studentResult.response.status, 403);
  assert.equal(studentResult.body.error, 'Access denied. Teachers and admins only.');
});

test('admin can create course while student is blocked from the same route', async () => {
  const studentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const studentAttempt = await request('/api/courses', {
    method: 'POST',
    headers: authHeaders(studentSession.token),
    body: JSON.stringify({
      code: 'BLOCKED101',
      name: 'Blocked Student Course',
      description: 'Should not be created',
      credits: 3,
      semester: 'Spring 2026'
    })
  });

  assert.equal(studentAttempt.response.status, 403);

  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const uniqueCode = `QA${Date.now()}`;

  const adminAttempt = await request('/api/courses', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      code: uniqueCode,
      name: 'QA Automation Fundamentals',
      description: 'Smoke-tested course creation route',
      credits: 2,
      semester: 'Spring 2026',
      teacher_id: teacherSession.user.id
    })
  });

  assert.equal(adminAttempt.response.status, 201);
  assert.equal(adminAttempt.body.course.code, uniqueCode);
  assert.equal(adminAttempt.body.course.teacher_id, teacherSession.user.id);
});

test('admin can bulk assign a teacher to multiple courses', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const uniqueSuffix = Date.now();

  const firstCourse = await request('/api/courses', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      code: `BTA${uniqueSuffix}`,
      name: 'Bulk Assignment Foundations',
      description: 'Bulk teacher assignment regression test',
      credits: 3,
      semester: 'Spring 2026'
    })
  });

  const secondCourse = await request('/api/courses', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      code: `BTB${uniqueSuffix}`,
      name: 'Bulk Assignment Lab',
      description: 'Bulk teacher assignment regression test',
      credits: 2,
      semester: 'Spring 2026'
    })
  });

  assert.equal(firstCourse.response.status, 201, JSON.stringify(firstCourse.body));
  assert.equal(secondCourse.response.status, 201, JSON.stringify(secondCourse.body));

  const assignmentResult = await request('/api/courses/bulk/teacher-assignment', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      teacher_id: teacherSession.user.id,
      course_ids: [firstCourse.body.course.id, secondCourse.body.course.id]
    })
  });

  assert.equal(assignmentResult.response.status, 200, JSON.stringify(assignmentResult.body));
  assert.equal(assignmentResult.body.summary.updated_courses, 2);
  assert.ok(assignmentResult.body.courses.every((course) => course.teacher_id === teacherSession.user.id));
});

test('teacher assignment flow requires a managed course and stores course context', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const otherTeacherSession = await login('askar.eskendirov@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const uniqueSuffix = Date.now();

  const ownedCourse = await request('/api/courses', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      code: `ASN${uniqueSuffix}`,
      name: 'Assignment Ownership',
      description: 'Course used for assignment ownership regression coverage',
      credits: 3,
      semester: 'Spring 2026',
      teacher_id: teacherSession.user.id
    })
  });

  const foreignCourse = await request('/api/courses', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      code: `ASX${uniqueSuffix}`,
      name: 'Foreign Assignment Ownership',
      description: 'Course used for forbidden assignment creation coverage',
      credits: 3,
      semester: 'Spring 2026',
      teacher_id: otherTeacherSession.user.id
    })
  });

  assert.equal(ownedCourse.response.status, 201, JSON.stringify(ownedCourse.body));
  assert.equal(foreignCourse.response.status, 201, JSON.stringify(foreignCourse.body));

  const missingCourse = await request('/api/assignments', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      title: 'Course selection required',
      description: 'Teacher should not be able to publish without choosing a course',
      dueDate: '2026-05-20T10:00:00.000Z',
      maxGrade: 100
    })
  });

  assert.equal(missingCourse.response.status, 400, JSON.stringify(missingCourse.body));
  assert.equal(missingCourse.body.error, 'Select a course before publishing an assignment');

  const createdAssignment = await request('/api/assignments', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      courseId: ownedCourse.body.course.id,
      title: 'Threat model draft',
      description: 'Attach this assignment to the teacher-managed course',
      dueDate: '2026-05-21T12:00:00.000Z',
      maxGrade: 95
    })
  });

  assert.equal(createdAssignment.response.status, 201, JSON.stringify(createdAssignment.body));
  assert.equal(createdAssignment.body.assignment.course_id, ownedCourse.body.course.id);
  assert.equal(createdAssignment.body.assignment.created_by, teacherSession.user.id);
  assert.equal(createdAssignment.body.assignment.max_grade, 95);

  const forbiddenAssignment = await request('/api/assignments', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      courseId: foreignCourse.body.course.id,
      title: 'Unauthorized assignment',
      description: 'Teacher should not be able to publish into another teacher course',
      dueDate: '2026-05-22T12:00:00.000Z',
      maxGrade: 100
    })
  });

  assert.equal(forbiddenAssignment.response.status, 403, JSON.stringify(forbiddenAssignment.body));
  assert.equal(forbiddenAssignment.body.error, 'Access denied');
});

test('admin can bulk enroll students and export course operations data', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const uniqueCode = `OPS${Date.now()}`;

  const directory = await request('/api/users', {
    headers: authHeaders(adminSession.token)
  });

  assert.equal(directory.response.status, 200, JSON.stringify(directory.body));
  const students = directory.body.users.filter((user) => user.role === 'student').slice(0, 2);
  assert.equal(students.length, 2, 'Expected at least two seeded students for enrollment regression');

  const createdCourse = await request('/api/courses', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      code: uniqueCode,
      name: 'Operations Reporting',
      description: 'Course used for bulk enrollment and reporting regression tests',
      credits: 3,
      semester: 'Spring 2026',
      teacher_id: teacherSession.user.id
    })
  });

  assert.equal(createdCourse.response.status, 201, JSON.stringify(createdCourse.body));
  const courseId = createdCourse.body.course.id;

  const enrollmentResult = await request('/api/courses/bulk/enrollments', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      course_ids: [courseId],
      student_identifiers: [students[0].student_id, students[1].email]
    })
  });

  assert.equal(enrollmentResult.response.status, 200, JSON.stringify(enrollmentResult.body));
  assert.equal(enrollmentResult.body.summary.created, 2);
  assert.equal(enrollmentResult.body.summary.matched_students, 2);

  const reportResult = await request('/api/courses/reports/overview', {
    headers: authHeaders(adminSession.token)
  });

  assert.equal(reportResult.response.status, 200, JSON.stringify(reportResult.body));
  const reportRow = reportResult.body.rows.find((row) => row.code === uniqueCode);
  assert.ok(reportRow, 'Expected new course to appear in operations overview');
  assert.equal(reportRow.enrollment_count, 2);

  const teacherRoster = await request(`/api/courses/${courseId}/roster`, {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(teacherRoster.response.status, 200, JSON.stringify(teacherRoster.body));
  assert.equal(teacherRoster.body.students.length, 2);
  assert.ok(teacherRoster.body.students.some((student) => student.student_id === students[0].student_id));
  assert.ok(teacherRoster.body.students.some((student) => student.email === students[1].email));
});

test('admin can analyze and apply subject selection integration snapshots', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const uniqueCode = `INT${Date.now()}`;
  const coursesCsvText = [
    'course_code,course_name,semester',
    `${uniqueCode},Integrated Subject Selection,Spring 2026`
  ].join('\n');
  const enrollmentsCsvText = [
    'student_id,course_code,enrolled_at',
    `240141052,${uniqueCode},2026-04-02`
  ].join('\n');

  const analysis = await request('/api/integrations/subject-selection/analyze', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      sourceName: 'My Alatoo Test Export',
      coursesCsvText,
      enrollmentsCsvText
    })
  });

  assert.equal(analysis.response.status, 200, JSON.stringify(analysis.body));
  assert.equal(analysis.body.source.key, 'subject-selection');
  assert.equal(analysis.body.overview.externalCourses, 1);
  assert.equal(analysis.body.overview.externalSelections, 1);
  assert.ok(analysis.body.findings.some((finding) => finding.status === 'only_in_export'));

  const applied = await request('/api/integrations/subject-selection/override', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      sourceName: 'My Alatoo Test Export',
      coursesCsvText,
      enrollmentsCsvText
    })
  });

  assert.equal(applied.response.status, 201, JSON.stringify(applied.body));
  assert.equal(applied.body.summary.courses.create, 1);
  assert.equal(applied.body.summary.enrollments.create, 1);

  const courseOverview = await request('/api/courses/reports/overview', {
    headers: authHeaders(adminSession.token)
  });

  assert.equal(courseOverview.response.status, 200, JSON.stringify(courseOverview.body));
  const integratedCourse = courseOverview.body.rows.find((row) => row.code === uniqueCode);
  assert.ok(integratedCourse);
  assert.equal(integratedCourse.enrollment_count, 1);
});

test('admin can analyze academic record integration snapshots in read-only mode', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const uniqueSubject = `Integration Audit ${Date.now()}`;

  const examResult = await request('/api/exams', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      group_name: 'CYB-23',
      subject: uniqueSubject,
      courseId: await ownedCourseForStudent(teacherSession.user.id),
      exam_date: '2026-04-22',
      exam_time: '11:00',
      room: 'A-301',
      type: 'Midterm',
      semester: 'Spring 2026',
      students: ['240141052']
    })
  });

  assert.equal(examResult.response.status, 201, JSON.stringify(examResult.body));

  const savedGrade = await request('/api/grades', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      examId: examResult.body.exam.id,
      studentId: '240141052',
      grade: 92,
      comments: 'Integration check'
    })
  });

  assert.equal(savedGrade.response.status, 200, JSON.stringify(savedGrade.body));

  const sessionsResult = await request('/api/attendance/management/sessions?date=2026-03-27', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionsResult.response.status, 200, JSON.stringify(sessionsResult.body));
  const targetSession = sessionsResult.body.sessions.find((session) => session.course_code) || sessionsResult.body.sessions[0];
  assert.ok(targetSession, 'Expected seeded attendance session to be available');

  const sessionDetail = await request(`/api/attendance/management/session/${targetSession.id}?date=2026-03-27`, {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionDetail.response.status, 200, JSON.stringify(sessionDetail.body));
  const targetStudent = sessionDetail.body.students[0];
  assert.ok(targetStudent, 'Expected a student in the selected session roster');

  const saveAttendance = await request('/api/attendance/bulk', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      scheduleId: targetSession.id,
      date: '2026-03-27',
      records: [
        {
          studentId: targetStudent.student_id,
          status: 'present'
        }
      ]
    })
  });

  assert.equal(saveAttendance.response.status, 200, JSON.stringify(saveAttendance.body));

  const gradesCsvText = [
    'student_id,subject,assessment_type,grade',
    `240141052,${uniqueSubject},Midterm,95`
  ].join('\n');
  const attendanceCsvText = [
    'student_id,course_code,date,status',
    `${targetStudent.student_id},${targetSession.course_code || targetSession.subject},2026-03-27,absent`
  ].join('\n');

  const analysis = await request('/api/integrations/academic-records/analyze', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      sourceName: 'OCS Test Export',
      gradesCsvText,
      attendanceCsvText
    })
  });

  assert.equal(analysis.response.status, 200, JSON.stringify(analysis.body));
  assert.equal(analysis.body.source.key, 'academic-records');
  assert.equal(analysis.body.overview.externalGrades, 1);
  assert.equal(analysis.body.overview.externalAttendance, 1);
  assert.ok(analysis.body.findings.some((finding) => finding.status === 'mismatch'));
});

test('student can read own attendance history', async () => {
  const studentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const { response, body } = await request('/api/attendance/student/240141052', {
    headers: authHeaders(studentSession.token)
  });

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(body.attendance));
});

test('teacher can read attendance analytics for managed classes', async () => {
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);

  const sessionsResult = await request('/api/attendance/management/sessions?date=2026-03-27', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionsResult.response.status, 200, JSON.stringify(sessionsResult.body));
  const targetSession = sessionsResult.body.sessions.find((session) => session.course_code) || sessionsResult.body.sessions[0];
  assert.ok(targetSession, 'Expected a seeded attendance session for analytics');

  const sessionDetail = await request(`/api/attendance/management/session/${targetSession.id}?date=2026-03-27`, {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionDetail.response.status, 200, JSON.stringify(sessionDetail.body));
  const rosterSlice = sessionDetail.body.students.slice(0, 3);
  assert.ok(rosterSlice.length >= 1, 'Expected at least one student to mark for analytics');

  const statusSequence = ['present', 'late', 'absent'];
  const records = rosterSlice.map((student, index) => ({
    studentId: student.student_id,
    status: statusSequence[index] || 'present'
  }));

  const attendanceSave = await request('/api/attendance/bulk', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      scheduleId: targetSession.id,
      date: '2026-03-27',
      records
    })
  });

  assert.equal(attendanceSave.response.status, 200, JSON.stringify(attendanceSave.body));

  const analytics = await request('/api/attendance/analytics?from=2026-03-01&to=2026-03-31', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(analytics.response.status, 200, JSON.stringify(analytics.body));
  assert.ok(analytics.body.summary.totalRecords >= records.length);
  assert.ok(analytics.body.summary.studentsTracked >= 1);
  assert.ok(Array.isArray(analytics.body.trend));
  assert.ok(analytics.body.trend.some((entry) => entry.date === '2026-03-27'));
  assert.ok(Array.isArray(analytics.body.courseBreakdown));
  assert.ok(analytics.body.courseBreakdown.length >= 1);
  assert.ok(Array.isArray(analytics.body.groupBreakdown));
  assert.ok(Array.isArray(analytics.body.riskStudents));
});

test('teacher and student can read academic risk flags for their scope', async () => {
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const studentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);

  const sessionsResult = await request('/api/attendance/management/sessions?date=2026-03-27', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionsResult.response.status, 200, JSON.stringify(sessionsResult.body));
  const targetSession = sessionsResult.body.sessions.find((session) => session.course_code) || sessionsResult.body.sessions[0];
  assert.ok(targetSession, 'Expected a managed session for the risk flag test');

  const absentDates = ['2026-03-24', '2026-03-26', '2026-03-27'];
  for (const date of absentDates) {
    const markAttendance = await request('/api/attendance', {
      method: 'POST',
      headers: authHeaders(teacherSession.token),
      body: JSON.stringify({
        scheduleId: targetSession.id,
        studentId: '240141052',
        date,
        status: 'absent'
      })
    });

    assert.equal(markAttendance.response.status, 200, JSON.stringify(markAttendance.body));
  }

  const uniqueSubject = `Risk Flags ${Date.now()}`;
  const createExamResult = await request('/api/exams', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      group_name: 'CYB-23',
      subject: uniqueSubject,
      courseId: await ownedCourseForStudent(teacherSession.user.id),
      exam_date: '2026-04-16',
      exam_time: '12:00',
      room: 'A-204',
      type: 'Quiz',
      semester: 'Spring 2026',
      students: ['240141052']
    })
  });

  assert.equal(createExamResult.response.status, 201, JSON.stringify(createExamResult.body));

  const failingGrade = await request('/api/grades', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      examId: createExamResult.body.exam.id,
      studentId: '240141052',
      grade: 48,
      comments: 'Risk flag regression test'
    })
  });

  assert.equal(failingGrade.response.status, 200, JSON.stringify(failingGrade.body));

  const teacherFlags = await request('/api/ops/risk-flags?from=2026-03-01&to=2026-04-30', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(teacherFlags.response.status, 200, JSON.stringify(teacherFlags.body));
  assert.ok(teacherFlags.body.summary.flaggedStudents >= 1);
  assert.ok(teacherFlags.body.flags.some((flag) => flag.studentId === '240141052'));

  const studentFlags = await request('/api/ops/risk-flags?from=2026-03-01&to=2026-04-30', {
    headers: authHeaders(studentSession.token)
  });

  assert.equal(studentFlags.response.status, 200, JSON.stringify(studentFlags.body));
  assert.equal(studentFlags.body.snapshot.studentId, '240141052');
  assert.notEqual(studentFlags.body.snapshot.severity, 'ok');
  assert.ok(studentFlags.body.snapshot.reasons.length >= 1);
});

test('teacher and student can read performance dashboards for their scope', async () => {
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const studentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);

  const sessionsResult = await request('/api/attendance/management/sessions?date=2026-03-28', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionsResult.response.status, 200, JSON.stringify(sessionsResult.body));
  const targetSession = sessionsResult.body.sessions.find((session) => session.course_code) || sessionsResult.body.sessions[0];
  assert.ok(targetSession, 'Expected a session for the performance dashboard test');

  const sessionDetail = await request(`/api/attendance/management/session/${targetSession.id}?date=2026-03-28`, {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionDetail.response.status, 200, JSON.stringify(sessionDetail.body));
  const rosterSlice = sessionDetail.body.students.slice(0, 2);
  assert.ok(rosterSlice.length >= 1, 'Expected roster data for the performance dashboard test');

  const attendanceSave = await request('/api/attendance/bulk', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      scheduleId: targetSession.id,
      date: '2026-03-28',
      records: rosterSlice.map((student, index) => ({
        studentId: student.student_id,
        status: index === 0 ? 'present' : 'late'
      }))
    })
  });

  assert.equal(attendanceSave.response.status, 200, JSON.stringify(attendanceSave.body));

  const uniqueSubject = `Performance Dash ${Date.now()}`;
  const createdExam = await request('/api/exams', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      group_name: 'CYB-23',
      subject: uniqueSubject,
      courseId: targetSession.course_id,
      exam_date: '2026-04-18',
      exam_time: '09:30',
      room: 'B-101',
      type: 'Quiz',
      semester: 'Spring 2026',
      students: rosterSlice.map((student) => student.student_id)
    })
  });

  assert.equal(createdExam.response.status, 201, JSON.stringify(createdExam.body));

  const gradeValues = [96, 78];
  for (const [index, student] of rosterSlice.entries()) {
    const gradeSave = await request('/api/grades', {
      method: 'POST',
      headers: authHeaders(teacherSession.token),
      body: JSON.stringify({
        examId: createdExam.body.exam.id,
        studentId: student.student_id,
        grade: gradeValues[index] || 84,
        comments: 'Performance dashboard regression test'
      })
    });

    assert.equal(gradeSave.response.status, 200, JSON.stringify(gradeSave.body));
  }

  const teacherDashboard = await request('/api/ops/performance-dashboard?from=2026-03-01&to=2026-04-30', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(teacherDashboard.response.status, 200, JSON.stringify(teacherDashboard.body));
  assert.ok(teacherDashboard.body.summary.studentsTracked >= 1);
  assert.ok(Array.isArray(teacherDashboard.body.groupPerformance));
  assert.ok(Array.isArray(teacherDashboard.body.topStudents));
  assert.ok(teacherDashboard.body.groupPerformance.length >= 1);

  const studentDashboard = await request('/api/ops/performance-dashboard?from=2026-03-01&to=2026-04-30', {
    headers: authHeaders(studentSession.token)
  });

  assert.equal(studentDashboard.response.status, 200, JSON.stringify(studentDashboard.body));
  assert.equal(studentDashboard.body.studentSnapshot.studentId, '240141052');
  assert.ok(studentDashboard.body.studentSnapshot.attendanceRate >= 0);
});

test('admin can export faculty overview and dean office intervention reports', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);

  const sessionsResult = await request('/api/attendance/management/sessions?date=2026-03-29', {
    headers: authHeaders(teacherSession.token)
  });

  assert.equal(sessionsResult.response.status, 200, JSON.stringify(sessionsResult.body));
  const targetSession = sessionsResult.body.sessions.find((session) => session.course_code) || sessionsResult.body.sessions[0];
  assert.ok(targetSession, 'Expected a session for report export regression');

  const markAttendance = await request('/api/attendance', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      scheduleId: targetSession.id,
      studentId: '240141052',
      date: '2026-03-29',
      status: 'absent'
    })
  });

  assert.equal(markAttendance.response.status, 200, JSON.stringify(markAttendance.body));

  const reportExam = await request('/api/exams', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      group_name: 'CYB-23',
      subject: `Dean Report ${Date.now()}`,
      courseId: await ownedCourseForStudent(teacherSession.user.id),
      exam_date: '2026-04-19',
      exam_time: '14:00',
      room: 'A-110',
      type: 'Quiz',
      semester: 'Spring 2026',
      students: ['240141052']
    })
  });

  assert.equal(reportExam.response.status, 201, JSON.stringify(reportExam.body));

  const lowGrade = await request('/api/grades', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      examId: reportExam.body.exam.id,
      studentId: '240141052',
      grade: 54,
      comments: 'Report export regression test'
    })
  });

  assert.equal(lowGrade.response.status, 200, JSON.stringify(lowGrade.body));

  const facultyReport = await request('/api/ops/reports/faculty-overview?from=2026-03-01&to=2026-04-30', {
    headers: authHeaders(adminSession.token)
  });

  assert.equal(facultyReport.response.status, 200, JSON.stringify(facultyReport.body));
  assert.ok(Array.isArray(facultyReport.body.rows));
  assert.ok(facultyReport.body.rows.length >= 1);
  assert.ok(facultyReport.body.rows.some((row) => Number(row.flaggedStudents || 0) >= 1));

  const deanOfficeReport = await request('/api/ops/reports/dean-office?from=2026-03-01&to=2026-04-30', {
    headers: authHeaders(adminSession.token)
  });

  assert.equal(deanOfficeReport.response.status, 200, JSON.stringify(deanOfficeReport.body));
  assert.ok(Array.isArray(deanOfficeReport.body.rows));
  assert.ok(deanOfficeReport.body.rows.some((row) => row.studentId === '240141052'));
});

test('teacher can create an exam and publish a grade while student cannot submit grades', async () => {
  const teacherSession = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const studentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const uniqueSubject = `Regression Testing ${Date.now()}`;

  const createExamResult = await request('/api/exams', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      group_name: 'CYB-23',
      subject: uniqueSubject,
      courseId: await ownedCourseForStudent(teacherSession.user.id),
      exam_date: '2026-04-15',
      exam_time: '10:00',
      room: 'A-201',
      type: 'Midterm',
      semester: 'Spring 2026',
      students: ['240141052']
    })
  });

  assert.equal(createExamResult.response.status, 201, JSON.stringify(createExamResult.body));
  const examId = createExamResult.body.exam.id;
  assert.ok(examId);

  const examAudit = await db.get(
    `SELECT *
     FROM system_audit_log
     WHERE entity_type = ?
       AND entity_id = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    ['exam', String(examId)]
  );

  assert.ok(examAudit);
  assert.equal(examAudit.action, 'create');

  const blockedStudentAttempt = await request('/api/grades', {
    method: 'POST',
    headers: authHeaders(studentSession.token),
    body: JSON.stringify({
      examId,
      studentId: '240141052',
      grade: 92,
      comments: 'Blocked student attempt'
    })
  });

  assert.equal(blockedStudentAttempt.response.status, 403);
  assert.equal(blockedStudentAttempt.body.error, 'Access denied. Teachers and admins only.');

  const teacherGradeAttempt = await request('/api/grades', {
    method: 'POST',
    headers: authHeaders(teacherSession.token),
    body: JSON.stringify({
      examId,
      studentId: '240141052',
      grade: 92,
      comments: 'Published by teacher'
    })
  });

  assert.equal(teacherGradeAttempt.response.status, 200, JSON.stringify(teacherGradeAttempt.body));
  assert.equal(teacherGradeAttempt.body.grade.grade, 92);

  const gradeAudit = await db.get(
    `SELECT *
     FROM system_audit_log
     WHERE entity_type = ?
       AND entity_id = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    ['grade', String(teacherGradeAttempt.body.grade.id)]
  );

  assert.ok(gradeAudit);
  assert.equal(gradeAudit.action, 'create');

  const studentGrades = await request('/api/grades/student/240141052', {
    headers: authHeaders(studentSession.token)
  });

  assert.equal(studentGrades.response.status, 200);
  assert.ok(studentGrades.body.grades.some((grade) => grade.exam_id === examId && grade.subject === uniqueSubject));
});

test('announcement creation writes system audit entries and queued notifications', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const uniqueTitle = `CampusOS Notice ${Date.now()}`;

  const createdAnnouncement = await request('/api/announcements', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      title: uniqueTitle,
      content: 'Regression test for background notification delivery.',
      type: 'important',
      isPinned: true
    })
  });

  assert.equal(createdAnnouncement.response.status, 201, JSON.stringify(createdAnnouncement.body));

  const auditEntry = await db.get(
    `SELECT *
     FROM system_audit_log
     WHERE entity_type = ?
       AND entity_id = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    ['announcement', String(createdAnnouncement.body.announcement.id)]
  );

  assert.ok(auditEntry);
  assert.equal(auditEntry.action, 'create');

  const queuedNotification = await db.get(
    `SELECT *
     FROM job_queue
     WHERE job_type = ?
       AND status = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    ['notification.broadcast', 'pending']
  );

  assert.ok(queuedNotification);

  const workerResult = await runQueuedJobs({
    workerName: 'test-worker',
    limit: 10
  });

  assert.ok(workerResult.processedCount >= 1);

  const deliveredNotification = await db.get(
    `SELECT *
     FROM notification_inbox
     WHERE source_type = ?
       AND source_id = ?
     LIMIT 1`,
    ['announcement', String(createdAnnouncement.body.announcement.id)]
  );

  assert.ok(deliveredNotification);
});

test('targeted announcements and inbox read state work for student recipients', async () => {
  const adminSession = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const primaryStudentSession = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const secondaryStudent = await db.get(
    `SELECT id, student_id
     FROM users
     WHERE role = 'student'
       AND student_id <> ?
       AND COALESCE(group_name, '') <> ?
     LIMIT 1`,
    ['240141052', 'CYB-23']
  );
  const uniqueTitle = `Targeted Notice ${Date.now()}`;

  const createdAnnouncement = await request('/api/announcements', {
    method: 'POST',
    headers: authHeaders(adminSession.token),
    body: JSON.stringify({
      title: uniqueTitle,
      content: 'Targeted announcement regression test.',
      type: 'general',
      audienceScope: 'group',
      audienceValue: 'CYB-23'
    })
  });

  assert.equal(createdAnnouncement.response.status, 201, JSON.stringify(createdAnnouncement.body));
  assert.equal(createdAnnouncement.body.announcement.audience_scope, 'group');
  assert.equal(createdAnnouncement.body.announcement.audience_label, 'CYB-23');

  const primaryAnnouncements = await request('/api/announcements', {
    headers: authHeaders(primaryStudentSession.token)
  });

  assert.equal(primaryAnnouncements.response.status, 200, JSON.stringify(primaryAnnouncements.body));
  const visibleAnnouncement = primaryAnnouncements.body.announcements.find((announcement) => announcement.title === uniqueTitle);
  assert.ok(visibleAnnouncement);
  assert.equal(visibleAnnouncement.is_read, false);

  const primaryInbox = await request('/api/ops/notifications/me', {
    headers: authHeaders(primaryStudentSession.token)
  });

  assert.equal(primaryInbox.response.status, 200, JSON.stringify(primaryInbox.body));
  const deliveredInboxItem = primaryInbox.body.notifications.find((notification) => notification.title === `CampusOS: ${uniqueTitle}`);
  assert.ok(deliveredInboxItem);
  assert.ok(primaryInbox.body.summary.unread >= 1);

  if (secondaryStudent?.id) {
    const unrelatedRecipientInbox = await db.get(
      `SELECT id
       FROM notification_inbox
       WHERE user_id = ?
         AND source_type = ?
         AND source_id = ?`,
      [secondaryStudent.id, 'announcement', String(createdAnnouncement.body.announcement.id)]
    );

    assert.equal(unrelatedRecipientInbox, undefined);
  }

  const readAllResult = await request('/api/ops/notifications/me/read-all', {
    method: 'PATCH',
    headers: authHeaders(primaryStudentSession.token)
  });

  assert.equal(readAllResult.response.status, 200, JSON.stringify(readAllResult.body));
  assert.equal(readAllResult.body.summary.unread, 0);

  const inboxAfterRead = await request('/api/ops/notifications/me', {
    headers: authHeaders(primaryStudentSession.token)
  });

  assert.equal(inboxAfterRead.response.status, 200, JSON.stringify(inboxAfterRead.body));
  const readInboxItem = inboxAfterRead.body.notifications.find((notification) => notification.id === deliveredInboxItem.id);
  assert.ok(readInboxItem);
  assert.equal(readInboxItem.is_read, true);
});

test('academic permissions reject unauthorized registration and cross-teacher changes', async () => {
  await require('./helpers/academicAccess')({ request, login, db, authHeaders });
});

test('content permissions restrict teachers to owned courses', async () => {
  await require('./helpers/contentSecurity')({ request, login, db, authHeaders });
});

test('regular admins cannot provision admins individually or through bulk import', async () => {
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const email = `denied-admin-${Date.now()}@campusos.test`;
  const created = await request('/api/users', {
    method: 'POST', headers: authHeaders(admin.token),
    body: JSON.stringify({ name: 'Denied Admin', email, password: 'DeniedAdmin123!', role: 'admin' })
  });
  assert.equal(created.response.status, 403, JSON.stringify(created.body));
  for (const action of ['preview', 'apply']) {
    const result = await request(`/api/users/bulk/${action}`, {
      method: 'POST', headers: authHeaders(admin.token),
      body: JSON.stringify({ csvText: `name,email,role,password\nDenied Admin,${email},admin,DeniedAdmin123!` })
    });
    assert.equal(result.response.status, 403, JSON.stringify(result.body));
  }
  assert.equal(await db.get('SELECT id FROM users WHERE email = ?', [email]), undefined);
});

test('cookie writes require trusted Origin and logout revokes existing sessions', async () => {
  const session = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const cookie = `campusos_session=${session.token}`;
  for (const origin of [undefined, 'https://foreign.example']) {
    const denied = await request('/api/auth/logout', {
      method: 'POST', headers: { Cookie: cookie, ...(origin ? { Origin: origin } : {}) }
    });
    assert.equal(denied.response.status, 403, JSON.stringify(denied.body));
    assert.equal((await request('/api/auth/me', { headers: { Cookie: cookie } })).response.status, 200);
  }
  const second = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  for (const authorization of ['Basic junk', 'Bearer ', 'Bearer invalid']) {
    const denied = await request('/api/auth/logout', {
      method: 'POST', headers: { Cookie: cookie, Authorization: authorization }
    });
    assert.ok([401, 403].includes(denied.response.status), JSON.stringify(denied.body));
    assert.equal((await request('/api/auth/me', { headers: { Cookie: cookie } })).response.status, 200);
  }
  const before = await db.get('SELECT session_version FROM users WHERE id = ?', [session.user.id]);
  const logout = await request('/api/auth/logout', {
    method: 'POST', headers: { Cookie: cookie, Origin: baseUrl }
  });
  assert.equal(logout.response.status, 200, JSON.stringify(logout.body));
  const after = await db.get('SELECT session_version FROM users WHERE id = ?', [session.user.id]);
  assert.equal(Number(after.session_version), Number(before.session_version) + 1);
  for (const headers of [{ Cookie: cookie }, authHeaders(session.token), authHeaders(second.token)]) {
    assert.equal((await request('/api/auth/me', { headers })).response.status, 401);
  }
  const fresh = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  assert.equal((await request('/api/auth/me', { headers: authHeaders(fresh.token) })).response.status, 200);
});

test('password changes revoke bearer and cookie sessions and require a fresh login', async () => {
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const email = `session-teacher-${Date.now()}@campusos.test`;
  const password = 'SessionTeacher123!';
  const created = await request('/api/users', {
    method: 'POST', headers: authHeaders(admin.token),
    body: JSON.stringify({ name: 'Session Teacher', email, password, role: 'teacher' })
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const first = await login(email, password);
  const second = await login(email, password);
  const changed = await request('/api/auth/password', {
    method: 'PUT', headers: authHeaders(first.token),
    body: JSON.stringify({ currentPassword: password, newPassword: 'ChangedTeacher456!' })
  });
  assert.equal(changed.response.status, 200, JSON.stringify(changed.body));
  for (const headers of [authHeaders(first.token), { Cookie: `campusos_session=${second.token}` }]) {
    assert.equal((await request('/api/auth/me', { headers })).response.status, 401);
  }
  const oldLogin = await request('/api/auth/login', {
    method: 'POST', body: JSON.stringify({ login: email, password })
  });
  assert.equal(oldLogin.response.status, 401);
  const fresh = await login(email, 'ChangedTeacher456!');
  assert.equal((await request('/api/auth/me', { headers: authHeaders(fresh.token) })).response.status, 200);
});

test('audit remediation enforces permissions, session revocation and atomic writes', async () => {
  await require('./helpers/auditRemediation')({ request, login, db, authHeaders });
});

test('schedule conflicts compare time ranges, including legacy single-start double lessons', async () => {
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const headers = authHeaders(admin.token);
  const { body: courseBody } = await request('/api/courses', { headers });
  const [legacyCourse, newCourse] = courseBody.courses.filter(course => course.teacher_id
    && Number(course.teacher_id) !== Number(courseBody.courses[0].teacher_id)).concat(courseBody.courses[0]);
  assert.ok(legacyCourse && newCourse && legacyCourse.id !== newCourse.id);
  // An older import stored the double lesson 08:45-10:10 as "09:00".
  await db.run(
    `INSERT INTO schedule (day, time_slot, group_name, audience_type, subject, teacher, room, course_id)
     VALUES ('Sunday', '09:00', 'LEGACY-A', 'group', ?, '', 'R-777', ?)`,
    [legacyCourse.name, legacyCourse.id]
  );
  const post = body => request('/api/schedule', { method: 'POST', headers, body: JSON.stringify({ day: 'Sunday', ...body }) });

  const overlapping = await post({ time_slot: '09:30-10:10', group_name: 'LEGACY-B', course_id: newCourse.id, room: 'R-777' });
  assert.equal(overlapping.response.status, 409);
  assert.equal(overlapping.body.conflict.type, 'room');

  const sameAudience = await post({ time_slot: '08:45 - 09:25', group_name: 'LEGACY-A', course_id: newCourse.id, room: 'R-778' });
  assert.equal(sameAudience.response.status, 409);
  assert.equal(sameAudience.body.conflict.type, 'audience');

  const afterLesson = await post({ time_slot: '10:15-10:55', group_name: 'LEGACY-B', course_id: newCourse.id, room: 'R-777' });
  assert.equal(afterLesson.response.status, 201);
});

test('schedule rejects double-booked audiences, rooms and teachers but allows joint lectures', async () => {
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const headers = authHeaders(admin.token);
  const { body: courseBody } = await request('/api/courses', { headers });
  const courses = courseBody.courses.filter(course => course.teacher_id);
  const first = courses.find(course => courses.some(other => other.id !== course.id
    && Number(other.teacher_id) === Number(course.teacher_id)));
  const otherTeacher = courses.find(course => Number(course.teacher_id) !== Number(first.teacher_id));
  const sameTeacher = courses.find(course => course.id !== first.id && Number(course.teacher_id) === Number(first.teacher_id));
  assert.ok(first && otherTeacher && sameTeacher, 'seed must contain a teacher with two courses and another teacher');
  const slot = { day: 'Saturday', time_slot: '19:00-19:40' };
  const post = body => request('/api/schedule', { method: 'POST', headers, body: JSON.stringify({ ...slot, ...body }) });

  const created = await post({ group_name: 'CONFLICT-A', course_id: first.id, room: 'R-901' });
  assert.equal(created.response.status, 201);

  const sameGroup = await post({ group_name: 'CONFLICT-A', course_id: otherTeacher.id, room: 'R-902' });
  assert.equal(sameGroup.response.status, 409);
  assert.equal(sameGroup.body.conflict.type, 'audience');

  const sameRoom = await post({ group_name: 'CONFLICT-B', course_id: otherTeacher.id, room: 'r-901 ' });
  assert.equal(sameRoom.response.status, 409);
  assert.equal(sameRoom.body.conflict.type, 'room');

  const busyTeacher = await post({ group_name: 'CONFLICT-C', course_id: sameTeacher.id, room: 'R-903' });
  assert.equal(busyTeacher.response.status, 409);
  assert.equal(busyTeacher.body.conflict.type, 'teacher');

  const jointLecture = await post({ group_name: 'CONFLICT-D', course_id: first.id, room: 'R-901' });
  assert.equal(jointLecture.response.status, 201);

  const moveOntoBusyRoom = await post({ group_name: 'CONFLICT-E', course_id: otherTeacher.id, room: 'R-904' });
  assert.equal(moveOntoBusyRoom.response.status, 201);
  const update = await request('/api/schedule/' + moveOntoBusyRoom.body.schedule.id, {
    method: 'PUT', headers,
    body: JSON.stringify({ ...slot, group_name: 'CONFLICT-E', course_id: otherTeacher.id, room: 'R-901' })
  });
  assert.equal(update.response.status, 409);
  const keepOwnSlot = await request('/api/schedule/' + created.body.schedule.id, {
    method: 'PUT', headers,
    body: JSON.stringify({ ...slot, group_name: 'CONFLICT-A', course_id: first.id, room: 'R-901' })
  });
  assert.equal(keepOwnSlot.response.status, 200);

  const missingDay = await request('/api/schedule', {
    method: 'POST', headers, body: JSON.stringify({ time_slot: '19:00-19:40', group_name: 'CONFLICT-F', course_id: first.id })
  });
  assert.equal(missingDay.response.status, 400);

  for (const id of [created.body.schedule.id, jointLecture.body.schedule.id, moveOntoBusyRoom.body.schedule.id]) {
    await request('/api/schedule/' + id, { method: 'DELETE', headers });
  }
});

test('student self-enrollment is audited and cannot erase a course that already has grades', async () => {
  const student = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const headers = authHeaders(student.token);
  const graded = await db.get(
    `SELECT e.course_id FROM grades g JOIN exams e ON e.id = g.exam_id
     WHERE g.student_id = ? AND e.course_id IS NOT NULL LIMIT 1`, ['240141052']
  );
  assert.ok(graded, 'seed must contain a graded course for the demo student');
  const blocked = await request(`/api/courses/${graded.course_id}/enroll`, { method: 'DELETE', headers });
  assert.equal(blocked.response.status, 409);

  const created = await request('/api/courses', {
    method: 'POST', headers: authHeaders(admin.token),
    body: JSON.stringify({ code: 'ENR901', name: 'Enrollment audit test', credits: 3 })
  });
  assert.ok([200, 201].includes(created.response.status), JSON.stringify(created.body));
  const courseId = created.body.course.id;
  assert.equal((await request(`/api/courses/${courseId}/enroll`, { method: 'POST', headers })).response.status, 200);
  assert.equal((await request(`/api/courses/${courseId}/enroll`, { method: 'DELETE', headers })).response.status, 200);
  assert.equal((await request(`/api/courses/${courseId}/enroll`, { method: 'DELETE', headers })).response.status, 404);
  const audit = await db.all(
    "SELECT action FROM system_audit_log WHERE entity_type = 'enrollment' AND entity_id = ? ORDER BY id",
    [`${courseId}:${student.user.id}`]
  );
  assert.deepEqual(audit.map(row => row.action), ['self-enroll', 'self-unenroll']);
});

test('untrusted request ids are replaced before they reach audit logs', async () => {
  const unsafe = await request('/health', { headers: { 'X-Request-Id': 'evil id <script>' } });
  assert.notEqual(unsafe.response.headers.get('x-request-id'), 'evil id <script>');
  assert.match(unsafe.response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  const proxied = await request('/health', { headers: { 'X-Request-Id': 'render-abc.123' } });
  assert.equal(proxied.response.headers.get('x-request-id'), 'render-abc.123');
});

test('course topics and materials are stored on the server with access control', async () => {
  const admin = await login('admin@alatoo.edu.kg', process.env.SEED_ADMIN_PASSWORD);
  const owner = await login('teacher@alatoo.edu.kg', process.env.SEED_TEACHER_PASSWORD);
  const student = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const course = await db.get(
    `SELECT c.id FROM courses c JOIN users u ON u.id = c.teacher_id
     WHERE u.email = 'teacher@alatoo.edu.kg' LIMIT 1`
  );
  const otherCourse = await db.get(
    `SELECT c.id FROM courses c JOIN users u ON u.id = c.teacher_id
     WHERE u.email <> 'teacher@alatoo.edu.kg' LIMIT 1`
  );
  assert.ok(course && otherCourse);
  const route = `/api/courses/${course.id}/content`;
  const content = {
    topics: [{ id: 'T-1', week: 1, title: 'Introduction', desc: 'Course goals' }],
    materials: [{ id: 'M-1', title: 'Syllabus', type: 'link', url: 'https://alatoo.edu.kg/syllabus', size: '', date: '2026-12-16' }]
  };

  const empty = await request(route, { headers: authHeaders(owner.token) });
  assert.equal(empty.response.status, 200);
  assert.equal(empty.body.canEdit, true);

  const saved = await request(route, { method: 'PUT', headers: authHeaders(owner.token), body: JSON.stringify(content) });
  assert.equal(saved.response.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.materials[0].url, 'https://alatoo.edu.kg/syllabus');

  const notOwner = await request(`/api/courses/${otherCourse.id}/content`, {
    method: 'PUT', headers: authHeaders(owner.token), body: JSON.stringify(content)
  });
  assert.equal(notOwner.response.status, 403);
  assert.equal((await request(route, { method: 'PUT', headers: authHeaders(student.token), body: JSON.stringify(content) })).response.status, 403);

  const unsafeUrl = await request(route, {
    method: 'PUT', headers: authHeaders(owner.token),
    body: JSON.stringify({ ...content, materials: [{ ...content.materials[0], url: 'javascript:alert(1)' }] })
  });
  assert.equal(unsafeUrl.response.status, 400);
  const badWeek = await request(route, {
    method: 'PUT', headers: authHeaders(owner.token),
    body: JSON.stringify({ ...content, topics: [{ ...content.topics[0], week: 99 }] })
  });
  assert.equal(badWeek.response.status, 400);

  const studentUser = await db.get("SELECT id FROM users WHERE student_id = '240141052'");
  await db.run('DELETE FROM course_enrollments WHERE course_id = ? AND student_id = ?', [course.id, studentUser.id]);
  assert.equal((await request(route, { headers: authHeaders(student.token) })).response.status, 403);
  await db.run('INSERT INTO course_enrollments (course_id, student_id) VALUES (?, ?)', [course.id, studentUser.id]);
  const visible = await request(route, { headers: authHeaders(student.token) });
  assert.equal(visible.response.status, 200);
  assert.equal(visible.body.canEdit, false);
  assert.deepEqual(visible.body.topics, content.topics);

  // The course list exposes only counts, so catalog cards stay accurate without leaking content.
  const list = await request('/api/courses', { headers: authHeaders(student.token) });
  const listed = (list.body.courses || list.body).find((item) => Number(item.id) === Number(course.id));
  assert.equal(listed.topics_count, 1);
  assert.equal(listed.materials_count, 1);
  assert.equal(listed.topics, undefined);

  const adminView = await request(route, { headers: authHeaders(admin.token) });
  assert.equal(adminView.body.canEdit, true);
  const audit = await db.get(
    "SELECT action FROM system_audit_log WHERE entity_type = 'course-content' AND entity_id = ?", [String(course.id)]
  );
  assert.equal(audit.action, 'create');

  // Topic progress is stored per student on the server, not in the browser.
  const progressRoute = `/api/courses/${course.id}/progress/T-1`;
  const mark = await request(progressRoute, { method: 'PUT', headers: authHeaders(student.token), body: JSON.stringify({ done: true }) });
  assert.equal(mark.response.status, 200);
  assert.deepEqual(mark.body.progressDone, ['T-1']);
  const again = await request(progressRoute, { method: 'PUT', headers: authHeaders(student.token), body: JSON.stringify({ done: true }) });
  assert.deepEqual(again.body.progressDone, ['T-1']);
  assert.deepEqual((await request(route, { headers: authHeaders(student.token) })).body.progressDone, ['T-1']);
  const mine = await request('/api/courses/progress/me', { headers: authHeaders(student.token) });
  assert.deepEqual(mine.body[course.id], { done: 1, total: 1 });
  assert.equal((await request(`/api/courses/${course.id}/progress/NOPE`, {
    method: 'PUT', headers: authHeaders(student.token), body: JSON.stringify({ done: true })
  })).response.status, 404);
  assert.equal((await request(progressRoute, {
    method: 'PUT', headers: authHeaders(owner.token), body: JSON.stringify({ done: true })
  })).response.status, 403);
  assert.equal((await request(progressRoute, {
    method: 'PUT', headers: authHeaders(student.token), body: JSON.stringify({ done: 'yes' })
  })).response.status, 400);
  const unmark = await request(progressRoute, { method: 'PUT', headers: authHeaders(student.token), body: JSON.stringify({ done: false }) });
  assert.deepEqual(unmark.body.progressDone, []);
  await db.run('DELETE FROM course_enrollments WHERE course_id = ? AND student_id = ?', [course.id, studentUser.id]);
  assert.equal((await request(progressRoute, {
    method: 'PUT', headers: authHeaders(student.token), body: JSON.stringify({ done: true })
  })).response.status, 403);
  await db.run('INSERT INTO course_enrollments (course_id, student_id) VALUES (?, ?)', [course.id, studentUser.id]);
});

test('frontend error reports are typed and size-limited before they reach the audit log', async () => {
  const student = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const huge = 'x'.repeat(20000);
  const { response } = await request('/api/monitoring/frontend-error', {
    method: 'POST', headers: authHeaders(student.token),
    body: JSON.stringify({ message: huge, stack: huge, route: { nested: true }, userAgent: huge })
  });
  assert.equal(response.status, 202);
  const row = await db.get(
    "SELECT summary, details FROM system_audit_log WHERE action = 'client-error' ORDER BY id DESC LIMIT 1"
  );
  const details = JSON.parse(row.details);
  assert.ok(row.summary.length <= 501);
  assert.ok(details.stack.length <= 4001);
  assert.ok(details.userAgent.length <= 301);
  assert.equal(details.route, '{"nested":true}');
});

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const nextDateFor = (dayName, offsetWeeks = 0) => {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  const target = WEEKDAYS.indexOf(dayName);
  const delta = (target - date.getUTCDay() + 7) % 7 || 7;
  date.setUTCDate(date.getUTCDate() + delta + offsetWeeks * 7);
  return date.toISOString().slice(0, 10);
};
const shiftDate = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

test('teacher cancels one date and only that class\'s students are notified', async () => {
  const student = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const studentRow = await db.get("SELECT id, group_name FROM users WHERE student_id = '240141052'");
  const outsiderRow = await db.get(
    "SELECT student_id FROM users WHERE role = 'student' AND group_name <> ? AND student_id IS NOT NULL LIMIT 1",
    [studentRow.group_name]
  );
  const outsider = await login(outsiderRow.student_id, process.env.SEED_STUDENT_PASSWORD);

  const own = await request('/api/schedule', { headers: authHeaders(student.token) });
  const entry = own.body.schedule.find((item) => item.course_id && (item.audience_type || 'group') === 'group');
  assert.ok(entry, 'student has a group class');
  const teacherRow = await db.get('SELECT u.email FROM courses c JOIN users u ON u.id = c.teacher_id WHERE c.id = ?', [entry.course_id]);
  const teacher = await login(teacherRow.email, process.env.SEED_TEACHER_PASSWORD);
  const otherTeacherRow = await db.get(
    "SELECT email FROM users WHERE role = 'teacher' AND email <> ? AND id NOT IN (SELECT teacher_id FROM courses WHERE id = ? AND teacher_id IS NOT NULL) LIMIT 1",
    [teacherRow.email, entry.course_id]
  );

  const date = nextDateFor(entry.day);
  const route = `/api/schedule/${entry.id}/exceptions/${date}`;
  const put = (token, body, path = route) => request(path, { method: 'PUT', headers: authHeaders(token), body: JSON.stringify(body) });
  const inbox = async (token) => (await request('/api/ops/notifications/me', { headers: authHeaders(token) })).body.notifications;
  const sourceId = `exception:${entry.id}:${date}`;

  const cancelled = await put(teacher.token, { kind: 'cancelled', reason: 'Teacher is ill' });
  assert.equal(cancelled.response.status, 200, JSON.stringify(cancelled.body));
  let rows = (await inbox(student.token)).filter((row) => row.source_id === sourceId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_type, 'schedule');
  assert.equal(rows[0].metadata.kind, 'cancelled');
  assert.equal(rows[0].metadata.reason, 'Teacher is ill');
  assert.equal(rows[0].metadata.link, 'schedule');

  const moved = await put(teacher.token, { kind: 'moved', newRoom: 'B-204', reason: 'Projector broken' });
  assert.equal(moved.response.status, 200);
  rows = (await inbox(student.token)).filter((row) => row.source_id === sourceId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].metadata.kind, 'moved');
  assert.equal(rows[0].metadata.newRoom, 'B-204');

  const listed = await request('/api/schedule/exceptions', { headers: authHeaders(student.token) });
  assert.equal(listed.response.status, 200);
  assert.ok(listed.body.exceptions.some((item) => Number(item.schedule_id) === Number(entry.id) && item.date === date && item.kind === 'moved'));

  assert.equal((await inbox(outsider.token)).filter((row) => row.source_id === sourceId).length, 0);
  const outsiderList = await request('/api/schedule/exceptions', { headers: authHeaders(outsider.token) });
  assert.ok(!outsiderList.body.exceptions.some((item) => Number(item.schedule_id) === Number(entry.id)));

  assert.equal((await put(teacher.token, { kind: 'cancelled', reason: 'x' }, `/api/schedule/${entry.id}/exceptions/${shiftDate(date, 1)}`)).response.status, 400);
  assert.equal((await put(teacher.token, { kind: 'cancelled', reason: 'x' }, `/api/schedule/${entry.id}/exceptions/${shiftDate(date, -7 * 60)}`)).response.status, 400);
  assert.equal((await put(teacher.token, { kind: 'moved', reason: 'x' })).response.status, 400);
  assert.equal((await put(teacher.token, { kind: 'cancelled', reason: 'x'.repeat(301) })).response.status, 400);
  assert.equal((await put(teacher.token, { kind: 'holiday' })).response.status, 400);

  if (otherTeacherRow) {
    const otherTeacher = await login(otherTeacherRow.email, process.env.SEED_TEACHER_PASSWORD);
    assert.equal((await put(otherTeacher.token, { kind: 'cancelled' })).response.status, 403);
    assert.equal((await request(route, { method: 'DELETE', headers: authHeaders(otherTeacher.token) })).response.status, 403);
  }
  assert.equal((await put(student.token, { kind: 'cancelled' })).response.status, 403);

  const restored = await request(route, { method: 'DELETE', headers: authHeaders(teacher.token) });
  assert.equal(restored.response.status, 200);
  rows = (await inbox(student.token)).filter((row) => row.source_id === sourceId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].metadata.kind, 'restored');
  assert.equal((await request(route, { method: 'DELETE', headers: authHeaders(teacher.token) })).response.status, 404);

  const audit = await db.get("SELECT COUNT(*) AS n FROM system_audit_log WHERE entity_type = 'schedule-exception'");
  assert.ok(Number(audit.n) >= 3);

  // Editing the weekly entry itself tells the same audience.
  const full = (await request('/api/schedule', { headers: authHeaders(teacher.token) })).body.schedule.find((item) => item.id === entry.id);
  const updated = await request(`/api/schedule/${entry.id}`, {
    method: 'PUT',
    headers: authHeaders(teacher.token),
    body: JSON.stringify({ ...full, room: 'Z-999' })
  });
  assert.equal(updated.response.status, 200, JSON.stringify(updated.body));
  const changed = (await inbox(student.token)).find((row) => row.source_id === `entry:${entry.id}`);
  assert.equal(changed?.metadata.kind, 'timetable-changed');
  assert.equal(changed.metadata.room, 'Z-999');
  assert.equal((await inbox(outsider.token)).filter((row) => row.source_id === `entry:${entry.id}`).length, 0);
  await request(`/api/schedule/${entry.id}`, { method: 'PUT', headers: authHeaders(teacher.token), body: JSON.stringify(full) });
});

test('new assignment and 24-hour deadline reach enrolled students once', async () => {
  const student = await login('240141052', process.env.SEED_STUDENT_PASSWORD);
  const studentRow = await db.get("SELECT id FROM users WHERE student_id = '240141052'");
  const course = await db.get(
    `SELECT c.id, u.email FROM courses c JOIN users u ON u.id = c.teacher_id
     JOIN course_enrollments ce ON ce.course_id = c.id AND ce.student_id = ? LIMIT 1`,
    [studentRow.id]
  );
  const outsiderRow = await db.get(
    `SELECT student_id FROM users WHERE role = 'student' AND student_id IS NOT NULL
       AND id NOT IN (SELECT student_id FROM course_enrollments WHERE course_id = ?) LIMIT 1`,
    [course.id]
  );
  const outsider = await login(outsiderRow.student_id, process.env.SEED_STUDENT_PASSWORD);
  const teacher = await login(course.email, process.env.SEED_TEACHER_PASSWORD);
  const inbox = async (token) => (await request('/api/ops/notifications/me', { headers: authHeaders(token) })).body.notifications;
  const create = async (title, hours) => (await request('/api/assignments', {
    method: 'POST',
    headers: authHeaders(teacher.token),
    body: JSON.stringify({ title, courseId: course.id, dueDate: new Date(Date.now() + hours * 3600000).toISOString(), maxGrade: 10 })
  })).body.assignment;

  const soon = await create('Notification lab', 30);
  const later = await create('Later lab', 30);
  let rows = await inbox(student.token);
  const created = rows.filter((row) => row.source_id === `new:${soon.id}`);
  assert.equal(created.length, 1);
  assert.equal(created[0].source_type, 'assignment');
  assert.equal(created[0].metadata.kind, 'assignment-new');
  assert.equal(created[0].metadata.link, 'assignments');
  assert.equal((await inbox(outsider.token)).filter((row) => row.source_id === `new:${soon.id}`).length, 0);
  assert.equal(rows.filter((row) => row.source_id === `due:${soon.id}`).length, 0);

  await db.run('UPDATE assignments SET due_date = ? WHERE id = ?', [new Date(Date.now() + 5 * 3600000).toISOString(), soon.id]);
  rows = await inbox(student.token);
  assert.equal(rows.filter((row) => row.source_id === `due:${soon.id}`).length, 1);
  assert.equal(rows.find((row) => row.source_id === `due:${soon.id}`).metadata.kind, 'assignment-due');
  assert.equal(rows.filter((row) => row.source_id === `due:${later.id}`).length, 0);

  await request('/api/ops/notifications/me/read-all', { method: 'PATCH', headers: authHeaders(student.token) });
  rows = (await inbox(student.token)).filter((row) => row.source_id === `due:${soon.id}`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].is_read, true);
});
