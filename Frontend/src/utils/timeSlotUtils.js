/**
 * How long a customer can self-cancel a booking with no vendor assigned yet (ms). Shared by
 * every screen that shows a "Cancel" countdown (the initial vendor-search modal AND the booking
 * details page) and matches the backend's own enforcement in userBookingController.js's
 * cancelBooking — kept as one constant so the two can never silently drift apart.
 */
export const CANCEL_WINDOW_MS = 3 * 60 * 1000;

/**
 * Computes remaining cancel-window seconds from a booking's createdAt timestamp. Returns 0 once
 * expired (never negative) — callers should hide the Cancel button when this reaches 0.
 */
export const getCancelCountdownSeconds = (createdAt) => {
  if (!createdAt) return 0;
  const elapsedMs = Date.now() - new Date(createdAt).getTime();
  const remainingMs = CANCEL_WINDOW_MS - elapsedMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
};

/**
 * Parses a time string like "09:00 AM" into minutes from midnight.
 */
export const parseTimeStringToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return 0;

  let [, hours, minutes, modifier] = match;
  hours = parseInt(hours, 10);
  minutes = parseInt(minutes, 10);

  if (modifier) {
    if (modifier.toUpperCase() === 'PM' && hours < 12) {
      hours += 12;
    }
    if (modifier.toUpperCase() === 'AM' && hours === 12) {
      hours = 0;
    }
  }

  return hours * 60 + minutes;
};

/**
 * Formats minutes from midnight into a 24-hour string (HH:MM).
 */
export const formatMinutesTo24Hour = (totalMinutes) => {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
};

/**
 * Formats minutes from midnight into a 12-hour AM/PM string.
 */
export const formatMinutesTo12Hour = (totalMinutes) => {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const displayHour = h % 12 || 12;
  return `${displayHour}:${m.toString().padStart(2, '0')} ${ampm}`;
};

/**
 * Safely converts any time string (e.g. "14:00", "14:00 - 16:00", "09:00 - 10:00") into 12-hour AM/PM format.
 */
export const formatTimeWithAmPm = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return timeStr || 'N/A';
  if (/am|pm/i.test(timeStr)) return timeStr;

  const convert24To12 = (t) => {
    const trimmed = t.trim();
    const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!match) return trimmed;
    let hours = parseInt(match[1], 10);
    const minutes = match[2];
    if (isNaN(hours)) return trimmed;
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    return `${hours}:${minutes} ${ampm}`;
  };

  if (timeStr.includes('-')) {
    const parts = timeStr.split('-');
    if (parts.length === 2 && (parts[0].includes(':') || parts[1].includes(':'))) {
      const start = convert24To12(parts[0]);
      const end = convert24To12(parts[1]);
      return `${start} - ${end}`;
    }
  }

  return convert24To12(timeStr);
};

/**
 * Generates an array of time slots based on start time, end time, and interval.
 * @param {string} startTimeStr - e.g., "09:00 AM"
 * @param {string} endTimeStr - e.g., "09:00 PM"
 * @param {number} intervalMinutes - e.g., 30 or 60
 * @returns {Array} Array of slot objects { value: 'HH:MM', end: 'HH:MM', display: 'H:MM AM' }
 */
export const generateDynamicSlots = (startTimeStr = '09:00 AM', endTimeStr = '09:00 PM', intervalMinutes = 60) => {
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
      value: formatMinutesTo24Hour(current),
      end: formatMinutesTo24Hour(next),
      display: rangeFormatted,
      startDisplay: startFormatted,
      endDisplay: endFormatted,
      displayRange: rangeFormatted
    });
  }

  // Fallback to defaults if something goes wrong
  if (slots.length === 0) {
    return [
      {
        value: '09:00',
        end: '10:00',
        display: '9:00 AM - 10:00 AM',
        startDisplay: '9:00 AM',
        endDisplay: '10:00 AM',
        displayRange: '9:00 AM - 10:00 AM'
      }
    ];
  }

  return slots;
};
