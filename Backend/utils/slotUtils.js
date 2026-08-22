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
const buildBookingSlots = async (date) => {
  const Settings = mongoose.model('Settings');
  const settings = await Settings.findOne({ type: 'global' }).lean();

  const slots = generateSlots(
    settings?.slotsStartTime || '09:00 AM',
    settings?.slotsEndTime || '09:00 PM',
    settings?.slotIntervalGap || 60
  );

  const target = new Date(date);
  const now = new Date();
  const isToday = target.toDateString() === now.toDateString();
  if (!isToday) return slots;

  const bufferHours = settings?.instantBookingWindowHours > 0 ? settings.instantBookingWindowHours : 4;
  const minMinutes = now.getHours() * 60 + now.getMinutes() + bufferHours * 60;

  return slots.filter((slot) => parseTimeStringToMinutes(slot.start) >= minMinutes);
};

module.exports = {
  parseTimeStringToMinutes,
  formatMinutesTo24Hour,
  formatMinutesTo12Hour,
  generateSlots,
  buildBookingSlots
};
