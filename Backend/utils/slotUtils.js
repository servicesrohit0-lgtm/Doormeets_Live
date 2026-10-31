const mongoose = require('mongoose');

/**
 * Server-side booking-slot generation.
 *
 * Mirrors Frontend/src/utils/timeSlotUtils.js#generateDynamicSlots so the availability the
 * server reports lines up 1:1 with the slots the customer is shown. Both read the same admin
 * settings (slotsStartTime / slotsEndTime / slotIntervalGap).
 */

/** "09:00 AM" | "14:30" -> minutes from midnight */
const parseTimeStringToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return 0;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const modifier = match[3];

  if (modifier) {
    if (modifier.toUpperCase() === 'PM' && hours < 12) hours += 12;
    if (modifier.toUpperCase() === 'AM' && hours === 12) hours = 0;
  }
  return hours * 60 + minutes;
};

const formatMinutesTo24Hour = (total) => {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const formatMinutesTo12Hour = (total) => {
  const h = Math.floor(total / 60);
  const m = total % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const displayHour = h % 12 || 12;
  return `${displayHour}:${String(m).padStart(2, '0')} ${ampm}`;
};

/**
 * @returns {Array<{start,end,display,displayRange}>}
 */
const generateSlots = (startTimeStr = '09:00 AM', endTimeStr = '09:00 PM', intervalMinutes = 60) => {
  const startMinutes = parseTimeStringToMinutes(startTimeStr);
  const endMinutes = parseTimeStringToMinutes(endTimeStr);
  const gap = parseInt(intervalMinutes, 10) || 60;

  const slots = [];
  for (let current = startMinutes; current <= endMinutes; current += gap) {
    const next = current + gap;
    const startFormatted = formatMinutesTo12Hour(current);
    const endFormatted = formatMinutesTo12Hour(next);
    const rangeFormatted = `${startFormatted} - ${endFormatted}`;

    slots.push({
      start: formatMinutesTo24Hour(current),
      end: formatMinutesTo24Hour(next),
      display: rangeFormatted,
      startDisplay: startFormatted,
      endDisplay: endFormatted,
      displayRange: rangeFormatted
    });
  }

  if (slots.length === 0) {
    return [{
      start: '09:00',
      end: '10:00',
      display: '9:00 AM - 10:00 AM',
      startDisplay: '9:00 AM',
      endDisplay: '10:00 AM',
      displayRange: '9:00 AM - 10:00 AM'
    }];
  }
  return slots;
};

/**
 * Slots for a given date, using the admin's configured window, with past slots dropped when
 * the date is today (same buffer rule the checkout applies).
 */
/**
 * The earliest moment a customer may book, when the notice period (`bufferHours`) is counted in OPEN hours
 * only (the hours between the first and the last slot of the day), not in wall-clock time.
 * Example: open 9 AM-5 PM, notice 4 h. At 5 PM (closed) the 4 hours start running when the shop opens, so
 * the earliest slot is tomorrow 1 PM; at 2 PM, 3 open hours are left today and 1 more is taken tomorrow
 * (earliest 10 AM tomorrow). A different opening window (say 10 AM-10 PM) just changes the sums.
 */
const earliestBookableTime = (now, bufferHours, startMin, endMin) => {
  let remaining = Math.round((Number(bufferHours) || 0) * 60);
  const base = new Date(now);
  if (!(endMin > startMin)) return new Date(base.getTime() + remaining * 60000); // no usable window: plain clock hours
  const atMinutes = (day, mins) => { const d = new Date(day); d.setHours(0, 0, 0, 0); d.setMinutes(mins); return d; };
  let t = base;
  for (let i = 0; i < 60; i += 1) {
    const open = atMinutes(t, startMin);
    const close = atMinutes(t, endMin);
    if (t < open) t = new Date(open);
    if (t >= close) {
      const next = new Date(t); next.setDate(next.getDate() + 1);
      t = atMinutes(next, startMin);
      continue;
    }
    const available = (close.getTime() - t.getTime()) / 60000;
    if (remaining <= available) return new Date(t.getTime() + remaining * 60000);
    remaining -= available;
    const next = new Date(t); next.setDate(next.getDate() + 1);
    t = atMinutes(next, startMin);
  }
  return t;
};

const buildBookingSlots = async (date) => {
  const Settings = mongoose.model('Settings');
  const settings = await Settings.findOne({ type: 'global' }).lean();

  const slots = generateSlots(
    settings?.slotsStartTime || '09:00 AM',
    settings?.slotsEndTime || '09:00 PM',
    settings?.slotIntervalGap || 60
  );

  // The notice period counts open hours only (see earliestBookableTime), so it can also push the first
  // bookable slot into tomorrow's morning: every date is checked, not just today.
  const target = new Date(date);
  const bufferHours = settings?.instantBookingWindowHours > 0 ? settings.instantBookingWindowHours : 4;
  const earliest = earliestBookableTime(
    new Date(),
    bufferHours,
    parseTimeStringToMinutes(settings?.slotsStartTime || '09:00 AM'),
    parseTimeStringToMinutes(settings?.slotsEndTime || '09:00 PM')
  );

  return slots.filter((slot) => {
    const at = new Date(target); at.setHours(0, 0, 0, 0); at.setMinutes(parseTimeStringToMinutes(slot.start));
    return at.getTime() >= earliest.getTime();
  });
};

module.exports = {
  parseTimeStringToMinutes,
  formatMinutesTo24Hour,
  formatMinutesTo12Hour,
  generateSlots,
  earliestBookableTime,
  buildBookingSlots
};
