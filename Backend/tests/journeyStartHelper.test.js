const test = require('node:test');
const assert = require('node:assert/strict');

const { getJourneyStartGate, resolveIndiaScheduledStart } = require('../utils/journeyStartHelper');

test('3 PM slot is interpreted as 3 PM India time even when server runs in UTC', () => {
  const start = resolveIndiaScheduledStart(
    new Date('2026-10-26T00:00:00.000Z'),
    { start: '15:00', end: '15:30' },
    '3:00 PM - 3:30 PM'
  );
  assert.equal(start.toISOString(), '2026-10-26T09:30:00.000Z');
});

test('admin reschedule moves Start Journey unlock to one hour before the new slot', () => {
  const booking = {
    bookingType: 'scheduled',
    scheduledDate: new Date('2026-10-26T00:00:00.000Z'),
    scheduledTime: '8:00 PM - 9:00 PM',
    timeSlot: { start: '20:00', end: '21:00' }
  };

  // This is what rescheduleByAdmin persists when admin changes 8 PM to 2 PM.
  booking.scheduledTime = '2:00 PM - 3:00 PM';
  booking.timeSlot = { start: '14:00', end: '15:00' };

  const beforeUnlock = getJourneyStartGate(booking, new Date('2026-10-26T07:29:00.000Z').getTime());
  assert.equal(beforeUnlock.journeyStartAllowed, false);
  assert.equal(beforeUnlock.journeyStartAllowedAt.toISOString(), '2026-10-26T07:30:00.000Z');

  const atUnlock = getJourneyStartGate(booking, new Date('2026-10-26T07:30:00.000Z').getTime());
  assert.equal(atUnlock.journeyStartAllowed, true);
});

test('an instant booking can start immediately', () => {
  const gate = getJourneyStartGate({
    bookingType: 'instant',
    scheduledDate: new Date('2026-10-26T00:00:00.000Z'),
    scheduledTime: 'ASAP',
    timeSlot: { start: 'Now', end: '45 mins' }
  });

  assert.equal(gate.journeyStartAllowed, true);
  assert.equal(gate.journeyStartAllowedAt, null);
});

test('multi-visit booking uses the current visit date with the latest booking time slot', () => {
  const booking = {
    bookingType: 'scheduled',
    scheduledDate: new Date('2026-10-20T00:00:00.000Z'),
    scheduledTime: '2:00 PM - 3:00 PM',
    timeSlot: { start: '14:00', end: '15:00' },
    visitSummary: { isMultiVisit: true, currentVisitNumber: 2 },
    visits: [
      { visitNumber: 1, scheduledDate: new Date('2026-10-20T00:00:00.000Z') },
      { visitNumber: 2, scheduledDate: new Date('2026-10-26T00:00:00.000Z') }
    ]
  };

  const gate = getJourneyStartGate(booking, new Date('2026-10-26T07:30:00.000Z').getTime());
  assert.equal(gate.journeyStartAllowed, true);
  assert.equal(gate.journeyStartAllowedAt.toISOString(), '2026-10-26T07:30:00.000Z');
});
