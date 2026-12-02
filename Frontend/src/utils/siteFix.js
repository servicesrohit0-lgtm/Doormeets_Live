/**
 * Where the phone is right now, for the painting site check. Always a fresh reading (a cached one could
 * be from somewhere else). Uses the phone's own GPS; no map service is called.
 */
const browserFix = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) {
    reject(new Error('unsupported'));
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
    reject,
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
  );
});

const getSiteFix = async () => {
  try {
    return await browserFix();
  } catch (error) {
    // inside the phone app the browser reading can be unavailable: ask the app itself
    if (window.flutter_inappwebview?.callHandler) {
      try {
        const r = await window.flutter_inappwebview.callHandler('getLocation');
        if (r?.success) return { lat: r.latitude, lng: r.longitude, accuracy: r.accuracy ?? null };
      } catch { /* fall through to the message below */ }
    }
    throw new Error(error?.code === 1
      ? 'Location permission is off. Allow location for this app and try again.'
      : 'Could not get your location. Switch on GPS and try again.');
  }
};

export default getSiteFix;
