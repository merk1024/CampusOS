# Notifications about changes: design

Date: 2 January 2027. Status: approved by the author ("да делайте").

## Why

In the November survey 7 of 11 students said they miss announcements and 7 of 11 had trouble keeping track of the timetable. Changes currently travel through Telegram chats. CampusOS should tell the affected students itself, in the bell they already have.

## Goals

- The teacher of a course (or an admin) can cancel one class on one date, or move it on that date to another room or time, with a reason. They can also undo that change.
- Students of that class's audience get an inbox notification when:
  - a one-date cancellation or move is made or undone;
  - the weekly timetable entry is created, changed or deleted;
  - a new assignment appears in an enrolled course;
  - an assignment is due within the next 24 hours.
- The student's timetable shows the upcoming one-date changes.
- A notification opens the page it is about.
- Notifications work in English and Kyrgyz, and every change is recorded in the audit trail.

## Non-goals

- Telegram, e-mail or push delivery.
- Moving a class to another date. A move stays on the same date; cancel the class and tell students the new date in the reason instead.
- Recurring exceptions such as a holiday week.

## Anti-goals

- No duplicates: a repeated change updates its notification instead of adding another.
- A notification the student has read never becomes unread again by itself.
- No student learns about a class or course that is not theirs.

## Constraints

- There is no background scheduler on Render. Deadline reminders are therefore created when the student's notifications are read, so the app needs no worker.
- There is no submission flow, so the reminder goes to every enrolled student. It cannot yet skip students who have already handed the work in.
- The existing `notification_inbox`, bell counter, inbox on the Messages page and reminder-mode setting are reused.

## Approaches

1. **Chosen: write inbox rows at the moment of change, and create deadline reminders on read.** The rows live in the existing table, so every existing screen shows them. Reminders need no scheduler. The cost is that the audience is computed at write time, so a student who joins the group later does not see old notifications.
2. **Compute notifications on the fly from the timetable, exceptions and assignments on every read.** This needs no stored rows, but read state has to be kept elsewhere and the audit link is lost. Rejected.
3. **Queue jobs (`job_queue`) and deliver them with the worker.** This is the right shape for Telegram later, but nothing runs the worker on Render today, so notifications would silently never arrive. Rejected for now.

## Design

### Data

A new migration `2027-01-02-012-schedule-exceptions` creates the table `schedule_exceptions`:

| Column | Meaning |
| --- | --- |
| `id` | Primary key |
| `schedule_id` | References `schedule`; rows are deleted with the class (cascade) |
| `date` | `YYYY-MM-DD` |
| `kind` | `cancelled` or `moved` |
| `new_time_slot` | New time, for a move; may be null |
| `new_room` | New room, for a move; may be null |
| `reason` | Reason shown to students |
| `created_by` | Who made the change |
| `created_at` | When the change was made |

`UNIQUE(schedule_id, date)`: at most one change per class per date.

### API

| Request | Who | Behaviour |
| --- | --- | --- |
| `GET /api/schedule/exceptions?from=&to=` | Anyone signed in | Returns changes in the range (default today + 14 days), scoped exactly like `GET /api/schedule`: students see their own classes, teachers their courses, admins everything. |
| `PUT /api/schedule/:id/exceptions/:date` with body `{kind, newTimeSlot, newRoom, reason}` | Course teacher or admin | Creates or updates the change. |
| `DELETE /api/schedule/:id/exceptions/:date` | Course teacher or admin | Restores the class. |

Validation for `PUT`:

- the date's weekday must match the class's `day`;
- the date must not be in the past;
- a move must change the time or the room;
- the reason is at most 300 characters.

Every write goes into the audit trail.

### Notifications

A new `services/notificationService.js` holds:

- `resolveScheduleAudience(scheduleRow)`: applies the same group, subgroup, individual and enrolment rules as the student timetable.
- `resolveCourseStudents(courseId)`.
- `notifyUsers(userIds, {sourceType, sourceId, title, message, metadata})`: upserts through `createNotificationInboxEntry`, so a repeated change reuses its row and becomes unread again.
- `ensureDeadlineReminders(student)`: inserts only if missing, using `INSERT OR IGNORE` on SQLite and `ON CONFLICT DO NOTHING` on PostgreSQL. This keeps a read reminder read.

Notification keys:

| `source_type` | `source_id` | When |
| --- | --- | --- |
| `schedule` | `exception:<scheduleId>:<date>` | One-date cancellation or move |
| `schedule` | `entry:<scheduleId>` | Weekly entry changed or deleted |
| `schedule` | `entry-new:<scheduleId>` | Weekly entry created |
| `assignment` | `new:<id>` | New assignment |
| `assignment` | `due:<id>` | Deadline within 24 hours |

`metadata` holds:

- `kind`: `cancelled`, `moved`, `restored`, `timetable-created`, `timetable-changed`, `timetable-deleted`, `assignment-new` or `assignment-due`;
- `link`: `schedule` or `assignments`;
- the facts needed to render the text: course, date, time, room, reason, due date.

`title` and `message` are stored in English as a fallback. The frontend renders Kyrgyz from `metadata`.

Notification failures are logged and never fail the teacher's request.

### Screens

- **Teacher or admin, timetable:** the edit window of an existing class gets a section "Change one date". It has a date, Cancel / Move, new time and room for a move, a reason and Save. Changes already made for this class appear as lines with a Restore button.
- **Student, timetable:** above the week, a short "Changes" list shows, for example, "Cancelled · Cybersecurity Fundamentals · Mon 5 Jan, 08:00 · reason". On the matching day the class is marked as cancelled or moved, for the current week only.
- **Messages inbox:** new sources "Timetable" and "Assignments" with localized text. Clicking a card marks it read and opens its page.
- **Reminder setting:** "Only important" counts timetable changes as important.

## Left to the builder

- Exact copy wording.
- Where the exception list sits inside the modal.
- Test layout: backend tests per endpoint and notification, plus one e2e test that follows the teacher's cancellation until it appears in the student's bell.
