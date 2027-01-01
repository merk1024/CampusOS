# Notifications about changes: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a teacher cancel or move one class on one date, and notify the affected students of that change, of changes to the weekly timetable, of new assignments and of deadlines within 24 hours.

**Architecture:**
- A new `schedule_exceptions` table, with routes in `routes/schedule.js`.
- `services/notificationService.js` resolves audiences and writes rows to the existing `notification_inbox`.
- Deadline reminders are inserted lazily inside `GET /api/ops/notifications/me`.
- The frontend reads `metadata.kind` to render English or Kyrgyz text and links.

**Tech Stack:** Express, SQLite/PostgreSQL via `config/database.js`, `node:test`, React 19, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-02-notifications-design.md`

## Global Constraints

- Migration version `2027-01-02-012-schedule-exceptions`.
- `kind` is `cancelled` or `moved`.
- Dates are `YYYY-MM-DD`. Reasons are at most 300 characters.
- The default range for `GET /api/schedule/exceptions` is today to today + 14 days.
- Notification `source_id` keys:
  - `exception:<scheduleId>:<date>`
  - `entry:<scheduleId>`
  - `entry-new:<scheduleId>`
  - `new:<assignmentId>`
  - `due:<assignmentId>`
- Reminder window: the due date is later than now and no more than 24 hours away.
- A failure to send notifications never fails the teacher's request: wrap it in try/catch and log it.
- UI languages are English and Kyrgyz only (`tr(language, kyrgyz, english)`).
- Commits are authored as `merk1024 <erbolabdusaito@gmail.com>` with no co-author trailer.

## Review Focus

1. A student from another group must not receive the notification, and must not see the exception in `GET /exceptions`.
2. After a student reads a deadline reminder, opening notifications again must not turn it back to unread.
3. Saving the same exception twice updates the one inbox row instead of adding a second.
4. A date that does not fall on the class's weekday, or a date in the past, is rejected with 400.
5. A teacher who does not teach the course gets 403 on both `PUT` and `DELETE`.

---

### Task 1: Exceptions API and schedule notifications (backend)

**Files:**
- Modify: `backend/config/database.js` (migration)
- Create: `backend/services/notificationService.js`
- Modify: `backend/utils/platformOps.js`: add `{ onlyIfMissing }` to `createNotificationInboxEntry`
- Modify: `backend/routes/schedule.js`
- Test: `backend/tests/api.test.js`

**Interfaces:**

- Produces in `notificationService`:
  - `resolveScheduleAudience(scheduleRow) -> Promise<number[]>`
  - `resolveCourseStudents(courseId) -> Promise<number[]>`
  - `notifyUsers(userIds, {sourceType, sourceId, title, message, metadata}, {onlyIfMissing}) -> Promise<void>`
  - `ensureDeadlineReminders(user) -> Promise<void>`
- Routes:
  - `GET /api/schedule/exceptions?from&to` returns `{exceptions:[{id, schedule_id, date, kind, new_time_slot, new_room, reason, subject, course_name, day, time_slot, room, group_name}]}`.
  - `PUT /api/schedule/:id/exceptions/:date` returns `{exception}`.
  - `DELETE /api/schedule/:id/exceptions/:date` returns `{message}`.

- [ ] **Step 1:** Write the test `teacher cancels one date and only that class's students are notified`:
  - the student picks a class from their own `GET /api/schedule`;
  - the course teacher sends `PUT` with the next matching date, `kind: cancelled`, reason `Teacher is ill`, and gets 200;
  - the student's `GET /api/ops/notifications/me` has exactly one row with `source_id exception:<id>:<date>` and `metadata.kind === 'cancelled'`;
  - a second `PUT` with `kind: moved, newRoom: 'B-204'` leaves exactly one row, with `metadata.kind === 'moved'`;
  - the student's `GET /exceptions` returns it;
  - a student of a different group gets neither the row nor the exception;
  - a wrong weekday returns 400, yesterday returns 400, a move with no new room or time returns 400;
  - another teacher gets 403;
  - `DELETE` returns 200 and the notification becomes `metadata.kind === 'restored'`;
  - the audit log has `entity_type 'schedule-exception'`;
  - `PUT /api/schedule/:id` on the same class (change the room) gives the student a row `entry:<id>` with `kind 'timetable-changed'`.
- [ ] **Step 2:** Run `cd backend && node --test tests/api.test.js`. Expected: the new test fails.
- [ ] **Step 3:** Implement the migration, the service, the `onlyIfMissing` option (`INSERT OR IGNORE` / `ON CONFLICT DO NOTHING`), and the routes. Register `/exceptions` before `/:id`.
  - Weekday check: `new Date(date + 'T00:00:00Z').getUTCDay()` mapped to the English day names used in `schedule.day`.
  - Also notify on weekly create, update and delete. On delete, resolve the audience before deleting the row.
- [ ] **Step 4:** Run `node --test tests/*.test.js`. Expected: all pass, and the PostgreSQL suite is skipped.
- [ ] **Step 5:** Commit.

### Task 2: Assignment notifications and deadline reminders (backend)

**Files:**
- Modify: `backend/routes/assignments.js`
- Modify: `backend/routes/ops.js` (`GET /notifications/me` calls `ensureDeadlineReminders` for students)
- Test: `backend/tests/api.test.js`

- [ ] **Step 1:** Write the test `new assignment and 24-hour deadline reach enrolled students once`:
  - the teacher creates an assignment due in 30 hours; an enrolled student gets `new:<id>` with kind `assignment-new`, and a non-enrolled student does not;
  - the due date is set to now + 5 hours directly in the database; the student's `GET /notifications/me` returns one `due:<id>`;
  - the student marks all read and reads again: `due:<id>` is still read and still appears once;
  - an assignment due in 30 hours does not produce `due:`.
- [ ] **Step 2:** Run it. Expected: it fails.
- [ ] **Step 3:** Implement. The due comparison is done in JavaScript on the parsed `due_date`, so it is portable between SQLite and PostgreSQL.
- [ ] **Step 4:** Run the full backend suite. Expected: it passes.
- [ ] **Step 5:** Commit.

### Task 3: Teacher "Change one date" and the student's "Changes" list (frontend)

**Files:**
- Modify: `frontend/src/api.js`: `getScheduleExceptions(params)`, `saveScheduleException(id, date, body)`, `deleteScheduleException(id, date)`
- Modify: `frontend/src/components/Schedule.jsx` and `frontend/src/styles/app-academics.css`

- [ ] **Step 1:** Write the e2e test in `e2e/academic-records.spec.mjs`, `teacher cancels one date and the student sees it`:
  - the teacher opens a class and, under "Change one date", picks Cancel with reason `Teacher is ill`, then saves;
  - the student's timetable shows `Cancelled` with the reason;
  - the student's bell has a badge.
- [ ] **Step 2:** Build, then run `npx playwright test -c pw-local.tmp.mjs e2e/academic-records.spec.mjs`. Expected: it fails.
- [ ] **Step 3:** Implement:
  - **Edit window:** the section appears only when `formData.id` is set. It has a date input, which defaults to the next date on the class's weekday; Cancel / Move; time and room fields for a move; a reason; a Save button. Below them, existing changes for this class appear with Restore.
  - **Student:** a `.schedule-changes` list sits above the overview strip. Items of the current week are marked in the overview.
- [ ] **Step 4:** Run the e2e test plus lint. Expected: both pass.
- [ ] **Step 5:** Commit.

### Task 4: Inbox rendering, links and reminder mode (frontend)

**Files:**
- Modify: `frontend/src/components/Messages.jsx`
- Modify: `frontend/src/appPreferences.js`
- Modify: the Messages page hook in `App.jsx`, to pass `onNavigate`

- [ ] **Step 1:** Extend the e2e test from Task 3: the student opens the bell, sees the card `Cancelled: <course>`, clicks it, lands on `/schedule`, and the badge disappears.
- [ ] **Step 2:** Run it. Expected: it fails.
- [ ] **Step 3:** Implement:
  - `describeNotification(notification, language) -> {title, message}` renders each `metadata.kind`, in English or Kyrgyz;
  - add the sources `schedule` and `assignment` to `normalizeNotificationSource` and to `inboxMeta`;
  - clicking a card marks it read and navigates to `metadata.link`;
  - "Only important" also counts `source_type === 'schedule'`.
- [ ] **Step 4:** Run the full e2e suite (only the MFA failure, a known environment issue, is allowed), the deploy e2e twice, lint and the build. Expected: green.
- [ ] **Step 5:** Commit. Append row 33 to `docs/CODE_REVIEW_2026-12-16.md`. Push both branches and check CI.
