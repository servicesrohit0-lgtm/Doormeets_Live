// MINUTE_BASED bookings: the duration the customer booked, from the booked line ("45 Minutes" → 45).
// Returns { minutes, label } — label like "45 min", "1 hr", "1 hr 30 min" — or null.
export const getBookedDuration = (booking) => {
  for (const item of booking?.bookedItems || booking?.items || []) {
    const m = String(item?.card?.duration ?? '').match(/(\d+)/);
    if (m && Number(m[1]) > 0) {
      const minutes = Number(m[1]);
      const h = Math.floor(minutes / 60);
      const r = minutes % 60;
      const label = h === 0 ? `${minutes} min` : (r === 0 ? `${h} hr` : `${h} hr ${r} min`);
      return { minutes, label };
    }
  }
  return null;
};
