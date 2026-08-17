import React, { useState, useCallback, useMemo } from 'react';
import { GoogleMap, useJsApiLoader, Marker } from '@react-google-maps/api';
import { FiMapPin } from 'react-icons/fi';
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../utils/googleMaps';

const MAP_HEIGHT = 220;
const DEFAULT_CENTER = { lat: 22.7196, lng: 75.8577 }; // Indore — same fallback the rest of admin uses

/**
 * Admin-side "set this vendor's home/business pin" — click the map or search an address.
 *
 * This is deliberately just a location marker, not a zone tool. It does not decide which
 * bookings a vendor receives; see vendorMatchService.zoneMatchCondition — eligibility is
 * `zoneIds` membership only, checked separately in this same edit form. This pin only feeds map
 * display, the vendor's own address screen, and the distance shown in a "within X km" push
 * notification / sort order among vendors notified in the same wave.
 *
 * WHY THE WIDTH IS A FIXED CSS EXPRESSION, NOT A PERCENTAGE AND NOT MEASURED VIA JS:
 * Every other admin map lives directly in normal page flow with a wide, unconstrained container.
 * This is the only one built inside a modal, whose content area is a `flex-1 overflow-y-auto`
 * flex item. Confirmed with a live authenticated render (Puppeteer against the real running app,
 * not a guess): with `width: '100%'`, `.gm-style` ended up with ~6KB of DOM — no tile panes were
 * ever built, just the marker sprite. Measuring the real pixel width with a ResizeObserver (or
 * even a one-shot `useLayoutEffect` measurement) and feeding it back into `mapContainerStyle`
 * made it WORSE, not better — the map tolerates ordinary prop updates (center, zoom, markers)
 * fine, but a container SIZE that changes even once after Google has already built panes for an
 * earlier size reliably breaks pane construction. A literal hardcoded pixel width rendered real
 * tiles every time (~49KB of DOM). So the width here is a plain CSS `min()` against the viewport
 * — resolvable in one pass with no dependency on the flex/scroll ancestor chain's own layout, and
 * never recomputed by React after the map mounts.
 */
const MAP_WIDTH_CSS = 'min(560px, calc(100vw - 160px))';

const VendorLocationPicker = ({ value, onChange }) => {
  const { isLoaded, loadError } = useJsApiLoader(GOOGLE_MAPS_LOADER_OPTIONS);
  const [resolving, setResolving] = useState(false);

  const position = useMemo(() => {
    const lat = Number(value?.lat);
    const lng = Number(value?.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }, [value]);

  const mapContainerStyle = useMemo(
    () => ({ width: MAP_WIDTH_CSS, height: `${MAP_HEIGHT}px`, borderRadius: '10px' }),
    []
  );

  const reverseGeocode = useCallback((pos) => {
    if (!window.google?.maps) return;
    setResolving(true);
    new window.google.maps.Geocoder().geocode({ location: pos }, (results, status) => {
      setResolving(false);
      onChange({
        lat: pos.lat,
        lng: pos.lng,
        address: status === 'OK' && results?.[0] ? results[0].formatted_address : value?.address || ''
      });
    });
  }, [onChange, value?.address]);

  const handleClick = useCallback((e) => {
    if (!e?.latLng) return;
    reverseGeocode({ lat: e.latLng.lat(), lng: e.latLng.lng() });
  }, [reverseGeocode]);

  if (loadError) {
    return <div className="p-3 bg-red-50 text-red-600 text-xs rounded-lg">Failed to load Google Maps.</div>;
  }

  return (
    <div className="space-y-2">
      <div className="relative" style={{ height: `${MAP_HEIGHT}px` }}>
        {!isLoaded ? (
          <div style={{ height: `${MAP_HEIGHT}px`, width: MAP_WIDTH_CSS }} className="bg-gray-100 flex items-center justify-center rounded-[10px]">
            <div className="w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <GoogleMap
            mapContainerStyle={mapContainerStyle}
            center={position || DEFAULT_CENTER}
            zoom={position ? 14 : 11}
            onClick={handleClick}
            options={{ streetViewControl: false, mapTypeControl: false, fullscreenControl: false, gestureHandling: 'greedy' }}
          >
            {position && <Marker position={position} />}
          </GoogleMap>
        )}
        <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-black/75 text-white text-[10px] px-2.5 py-1 rounded-md pointer-events-none">
          {resolving ? 'Resolving address…' : 'Click the map to set this vendor’s pin'}
        </div>
      </div>
      {value?.address && (
        <p className="text-[11px] text-gray-500 flex items-start gap-1">
          <FiMapPin className="w-3 h-3 mt-0.5 shrink-0" /> {value.address}
        </p>
      )}
      {position && (
        <p className="text-[10px] text-gray-400">{position.lat.toFixed(5)}, {position.lng.toFixed(5)}</p>
      )}
    </div>
  );
};

export default VendorLocationPicker;
