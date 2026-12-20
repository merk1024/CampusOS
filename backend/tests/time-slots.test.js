const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTimeSlot, timeSlotsOverlap } = require('../utils/timeSlots');

test('time slots parse current ranges, legacy double lessons and loose spellings', () => {
  assert.deepEqual(parseTimeSlot('08:45-09:25'), { start: 525, end: 565 });
  assert.deepEqual(parseTimeSlot('08:45 – 09:25'), { start: 525, end: 565 });
  assert.deepEqual(parseTimeSlot('09:00'), { start: 525, end: 610 });
  assert.deepEqual(parseTimeSlot('9:00'), { start: 525, end: 610 });
  assert.deepEqual(parseTimeSlot('19:00'), { start: 1140, end: 1180 });
  assert.equal(parseTimeSlot('25:00'), null);
  assert.equal(parseTimeSlot('10:00-09:00'), null);
  assert.equal(parseTimeSlot('Lunch'), null);
});

test('time slots overlap only when the ranges intersect', () => {
  assert.equal(timeSlotsOverlap('09:00', '08:45-09:25'), true);
  assert.equal(timeSlotsOverlap('09:00', '09:30-10:10'), true);
  assert.equal(timeSlotsOverlap('09:00', '10:15-10:55'), false);
  assert.equal(timeSlotsOverlap('12:30-13:10', '13:10-13:55'), false);
  assert.equal(timeSlotsOverlap('08:00-08:40', '08:00 - 08:40'), true);
  assert.equal(timeSlotsOverlap('Lunch', ' lunch'), true);
  assert.equal(timeSlotsOverlap('Lunch', '08:00-08:40'), false);
});
