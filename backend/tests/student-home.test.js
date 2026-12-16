const { test } = require('node:test');
const assert = require('node:assert/strict');

test('student home shows the next teaching day and excludes finished classes', async () => {
  const { nextClasses } = await import('../../frontend/src/components/studentHomeData.js');
  const now = new Date(2026, 9, 26, 12);
  const rows = [
    { id: 1, day: 'Monday', time_slot: '08:00-08:40' },
    { id: 2, day: 'Tuesday', time_slot: '09:30-10:10' },
    { id: 3, day: 'Tuesday', time_slot: '08:00-08:40' }
  ];
  const result = nextClasses(rows, now);
  assert.deepEqual(result.items.map(item => item.id), [3, 2]);
  assert.equal(result.date.getDate(), 27);
  assert.equal(nextClasses([], now).items.length, 0);
});

test('student home keeps ongoing classes and sorts valid future deadlines', async () => {
  const { nextClasses, upcomingDeadlines } = await import('../../frontend/src/components/studentHomeData.js');
  const now = new Date(2026, 9, 26, 9);
  assert.equal(nextClasses([{ day: 'Monday', time_slot: '08:45-09:25' }], now).items.length, 1);
  const items = upcomingDeadlines([
    { id: 1, title: 'Old', due_date: '2026-10-25T08:00:00' },
    { id: 2, title: 'Lab', due_date: '2026-10-27T08:00:00' },
    { id: 3, title: 'Invalid', due_date: 'invalid' }
  ], [{ id: 4, subject: 'Exam', exam_date: '2026-10-26', exam_time: '11:00' }], now);
  assert.deepEqual(items.map(item => item.title), ['Exam', 'Lab']);
  assert.deepEqual(items.map(item => item.page), ['exams', 'assignments']);
});
