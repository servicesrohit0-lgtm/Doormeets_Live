const test = require('node:test');
const assert = require('node:assert');

const {
  parseSlotTime,
  parseDurationMinutes,
  resolveWindow
} = require('../services/slotAvailabilityService');

/**
 * THE BUG
 *
 * An instant booking is stored as timeSlot { start: "Now", end: "45 mins" } with
 * scheduledTime "ASAP". Four copies of the same parser coerced ANY string into a clock time:
 *
 *   "Now"     -> parseInt("NOW")    = NaN -> 0  -> midnight
 *   "45 mins" -> parseInt("45 MINS") = 45       -> setHours(45) -> 9 PM the NEXT day
 *
 * So every instant job occupied a ~45-hour window. A vendor who took one instant job looked
 * busy for two days in every conflict check, and no further booking would reach them — which
 * is exactly the "vendor is online but the booking never came" symptom.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

test('THE BUG: an instant booking no longer occupies a 45-hour window', () => {
  const createdAt = new Date('2026-08-14T14:30:00');
  const { start, end } = resolveWindow(createdAt, { start: 'Now', end: '45 mins' }, 'ASAP');

  const spanHours = (end - start) / HOUR;
  assert.ok(spanHours < 2, `instant job spans ${spanHours}h, expected under 2h`);

  // The window is anchored to when the booking was actually created, not to midnight.
  assert.strictEqual(start.getTime(), createdAt.getTime());
  assert.strictEqual(end.getTime(), createdAt.getTime() + 45 * MINUTE);
});

test('REGRESSION: reproduce what the old parser produced', () => {
  const oldParse = (scheduledDate, timeStr) => {
    const date = new Date(scheduledDate);
    const clean = String(timeStr).trim().toUpperCase();
    const isPM = clean.includes('PM');
    const isAM = clean.includes('AM');
    const parts = clean.replace(/[AP]M/, '').trim().split(':');
    let hours = parseInt(parts[0], 10) || 0;
    const minutes = parts.length >= 2 ? parseInt(parts[1], 10) || 0 : 0;
    if (isPM && hours < 12) hours += 12;
    else if (isAM && hours === 12) hours = 0;
    date.setHours(hours, minutes, 0, 0);
    return date;
  };

  const day = new Date('2026-08-14T14:30:00');
  const oldSpan = (oldParse(day, '45 mins') - oldParse(day, 'Now')) / HOUR;
  assert.strictEqual(oldSpan, 45, 'old parser really did produce a 45-hour block');
});

test('a non-clock string refuses to parse rather than fabricating a time', () => {
  const day = new Date('2026-08-14T00:00:00');
  for (const junk of ['Now', '45 mins', 'ASAP', 'anytime', '', 'tomorrow', null, undefined, 42]) {
    assert.strictEqual(parseSlotTime(day, junk), null, `${junk} should not parse`);
  }
  assert.strictEqual(parseSlotTime(day, '25:00'), null, 'out-of-range hour');
  assert.strictEqual(parseSlotTime(day, '11:75'), null, 'out-of-range minute');
});

test('real clock times still parse, in every shape the app stores', () => {
  const day = new Date('2026-08-14T00:00:00');
  assert.strictEqual(parseSlotTime(day, '11:00 AM').getHours(), 11);
  assert.strictEqual(parseSlotTime(day, '11:00 PM').getHours(), 23);
  assert.strictEqual(parseSlotTime(day, '12:00 AM').getHours(), 0);
  assert.strictEqual(parseSlotTime(day, '12:30 PM').getHours(), 12);
  assert.strictEqual(parseSlotTime(day, '14:00').getHours(), 14);
  assert.strictEqual(parseSlotTime(day, '9 AM').getHours(), 9);
  assert.strictEqual(parseSlotTime(day, '11:30 AM').getMinutes(), 30);
});

test('durations are read as durations', () => {
  assert.strictEqual(parseDurationMinutes('45 mins'), 45);
  assert.strictEqual(parseDurationMinutes('2 hrs'), 120);
  assert.strictEqual(parseDurationMinutes('1 hr 30 min'), 90);
  assert.strictEqual(parseDurationMinutes('3 hrs 45 mins'), 225);
  assert.strictEqual(parseDurationMinutes('11:00 AM'), null);
  assert.strictEqual(parseDurationMinutes('Now'), null);
  assert.strictEqual(parseDurationMinutes(null), null);
});

test('a normal scheduled slot resolves to exactly its own window', () => {
  const day = new Date('2026-08-14T00:00:00');
  const { start, end } = resolveWindow(day, { start: '11:00 AM', end: '1:00 PM' }, '11:00 AM');
  assert.strictEqual(start.getHours(), 11);
  assert.strictEqual(end.getHours(), 13);
});

test('an unusable end becomes a one-hour job, not a day-long block', () => {
  const day = new Date('2026-08-14T00:00:00');
  const { start, end } = resolveWindow(day, { start: '11:00 AM', end: 'whenever' }, null);
  assert.strictEqual(end - start, HOUR);
});

test('an end that lands before the start is not trusted', () => {
  const day = new Date('2026-08-14T00:00:00');
  // Slot crossing midnight is not something the app stores; treat it as a bad end.
  const { start, end } = resolveWindow(day, { start: '11:00 PM', end: '1:00 AM' }, null);
  assert.ok(end > start);
  assert.strictEqual(end - start, HOUR);
});

test('scheduledTime is used when timeSlot has no usable start', () => {
  const day = new Date('2026-08-14T00:00:00');
  assert.strictEqual(resolveWindow(day, { start: 'Now' }, '3:00 PM').start.getHours(), 15);
  assert.strictEqual(resolveWindow(day, null, '3:00 PM').start.getHours(), 15);
});

test('a missing or invalid date falls back to now instead of Invalid Date', () => {
  for (const bad of [null, undefined, 'not a date']) {
    const { start, end } = resolveWindow(bad, { start: 'Now', end: '45 mins' }, 'ASAP');
    assert.ok(!Number.isNaN(start.getTime()), 'start is a real date');
    assert.ok(!Number.isNaN(end.getTime()), 'end is a real date');
    assert.strictEqual(end - start, 45 * MINUTE);
  }
});
