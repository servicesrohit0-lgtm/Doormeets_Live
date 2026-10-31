/**
 * Where an address search should look first.
 *
 * Google ranks address suggestions by what is near the point you hand it. Given nothing, it answers
 * for the whole country: searching "Civil Lines" from Gondia offered Prayagraj, Delhi and Jaipur, and
 * the one actually in Gondia never appeared. Pointing the search at the customer's own area puts the
 * places around them at the top, while still letting them search anywhere else if they want to.
 */

const num = (value) => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
};

/** The last point the customer settled on, saved when they confirmed a location. */
export const savedSearchCenter = () => {
  try {
    const lat = num(localStorage.getItem('user_lat'));
    const lng = num(localStorage.getItem('user_lng'));
    if (lat === null || lng === null) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  } catch {
    return null; // private browsing, blocked storage
  }
};

/** The zone they are in, only for telling them where the suggestions come from. */
export const savedZoneName = () => {
  try {
    return localStorage.getItem('user_zone_name') || '';
  } catch {
    return '';
  }
};

/** A box of roughly `radiusKm` around a point, in the shape Autocomplete wants. */
export const boundsAround = (center, radiusKm = 25) => {
  if (!center || !window.google?.maps?.LatLngBounds) return null;
  const kmPerDegree = 110.6;
  const dLat = radiusKm / kmPerDegree;
  // a degree of longitude shrinks towards the poles; the floor keeps it sane at extreme latitudes
  const dLng = radiusKm / (kmPerDegree * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  const { LatLng, LatLngBounds } = window.google.maps;
  return new LatLngBounds(
    new LatLng(center.lat - dLat, center.lng - dLng),
    new LatLng(center.lat + dLat, center.lng + dLng)
  );
};

/**
 * Point an Autocomplete box at an area. Safe to call again whenever that area moves — when the map
 * pin is dragged, say — and safe to call with nothing, which simply leaves the search as it was.
 */
export const biasAutocomplete = (autocomplete, center, radiusKm = 25) => {
  if (!autocomplete) return false;
  const bounds = boundsAround(center, radiusKm);
  if (!bounds) return false;
  autocomplete.setBounds(bounds);
  return true;
};
