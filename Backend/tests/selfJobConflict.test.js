const test = require('node:test');
const assert = require('node:assert/strict');

const { bookingWindowsConflict } = require('../utils/workerMatchHelper');

const job = (date, start, end) => ({
  scheduledDate: new Date(`${date}T00:00:00`),
  scheduledTime: start,
  timeSlot: { start, end }
});

test('self jobs on different dates do not block one another', () => {
  assert.equal(bookingWindowsConflict(
    job('2026-10-25', '13:30', '14:00'),
    job('2026-10-26', '13:00', '13:30'),
    60 * 60 * 1000
  ), false);
});

test('overlapping self jobs are blocked', () => {
  assert.equal(bookingWindowsConflict(
    job('2026-10-26', '13:15', '14:00'),
    job('2026-10-26', '13:00', '13:30')
  ), true);
});

test('admin busy buffer locks the time before a held job', () => {
  assert.equal(bookingWindowsConflict(
    job('2026-10-26', '12:00', '12:30'),
    job('2026-10-26', '13:00', '13:30'),
    60 * 60 * 1000
  ), true);
});

test('a job starting when the held one ends can be self-assigned, even with a buffer', () => {
  assert.equal(bookingWindowsConflict(
    job('2026-10-26', '16:00', '17:00'),
    job('2026-10-26', '15:00', '16:00'),
    60 * 60 * 1000
  ), false);
});
