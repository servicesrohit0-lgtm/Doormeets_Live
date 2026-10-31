import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { GoogleMap, useJsApiLoader, Marker, Polygon, Autocomplete } from '@react-google-maps/api';
import { FiMapPin, FiCheckCircle, FiAlertCircle, FiCopy, FiTrash2, FiSearch, FiInfo } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../utils/googleMaps';

const MAP_HEIGHT = 320;
const DEFAULT_CENTER = { lat: 22.7196, lng: 75.8577 }; // Indore fallback

const MAP_OPTIONS = {
  streetViewControl: false,
  mapTypeControl: true,
  fullscreenControl: true,
  zoomControl: true,
  gestureHandling: 'greedy'
};

const isValidCoordinate = (lat, lng) => {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    (Math.abs(nLat) > 0.001 || Math.abs(nLng) > 0.001) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180
  );
};

/**
 * Robust Point in Polygon (Geofence) algorithm.
 * Checks whether a given lat/lng is inside a closed polygon.
 */
const isLocationInsidePolygon = (lat, lng, polygonPath) => {
  if (!polygonPath || polygonPath.length < 3) return true; // If zone has no polygon geometry, allow

  // Google Maps geometry API method if available
  if (window.google?.maps?.geometry?.poly) {
    try {
      const poly = new window.google.maps.Polygon({ paths: polygonPath });
      const pt = new window.google.maps.LatLng(lat, lng);
      return window.google.maps.geometry.poly.containsLocation(pt, poly);
    } catch (e) {
      console.warn('Google geometry check failed, falling back to ray casting:', e);
    }
  }

  // Ray-casting Point in Polygon algorithm
  let inside = false;
  const x = Number(lng);
  const y = Number(lat);
  for (let i = 0, j = polygonPath.length - 1; i < polygonPath.length; j = i++) {
    const xi = polygonPath[i].lng, yi = polygonPath[i].lat;
    const xj = polygonPath[j].lng, yj = polygonPath[j].lat;

    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
};

/**
 * Enhanced Vendor Location Picker supporting Multi-Zone Polygons & Per-Zone Pinning.
 *
 * Visualizes admin-drawn zone polygons on Google Maps, auto-fits the view to the selected zone,
 * and enforces that pins can only be placed strictly within the assigned zone boundary.
 */
const VendorLocationPicker = ({
  zones = [],
  selectedZoneIds = [],
  isAllZones = false,
  zoneLocations = {},
  onZoneLocationChange,
  activeZoneIdProp = null,
  onActiveZoneChange = null,
  value,
  onChange,
  onApplyPinToAllZones
}) => {
  const { isLoaded, loadError } = useJsApiLoader(GOOGLE_MAPS_LOADER_OPTIONS);
  const [resolving, setResolving] = useState(false);
  const [mapInstance, setMapInstance] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const autocompleteRef = useRef(null);

  // Determine applicable zones based on "All Zones" vs selected zone IDs
  const applicableZones = useMemo(() => {
    if (!zones || zones.length === 0) return [];
    if (isAllZones || !selectedZoneIds || selectedZoneIds.length === 0) {
      return zones;
    }
    const idSet = new Set(selectedZoneIds.map(id => String(id?._id || id)));
    return zones.filter(z => idSet.has(String(z._id || z.id)));
  }, [zones, selectedZoneIds, isAllZones]);

  // Internal active zone tab
  const [internalActiveZoneId, setInternalActiveZoneId] = useState(null);
  const activeZoneId = activeZoneIdProp || internalActiveZoneId;

  const setActiveZone = useCallback((newId) => {
    setInternalActiveZoneId(newId);
    setSearchInput('');
    if (onActiveZoneChange) {
      onActiveZoneChange(newId);
    }
  }, [onActiveZoneChange]);

  // Sync activeZoneId when applicable zones list changes
  useEffect(() => {
    if (applicableZones.length > 0) {
      const activeExists = applicableZones.some(z => String(z._id || z.id) === String(activeZoneId));
      if (!activeExists) {
        setActiveZone(String(applicableZones[0]._id || applicableZones[0].id));
      }
    } else {
      setActiveZone(null);
    }
  }, [applicableZones, activeZoneId, setActiveZone]);

  const activeZone = useMemo(() => {
    if (!activeZoneId || applicableZones.length === 0) return applicableZones[0] || null;
    return applicableZones.find(z => String(z._id || z.id) === String(activeZoneId)) || applicableZones[0] || null;
  }, [activeZoneId, applicableZones]);

  // Parse polygon path and centroid for the active zone
  const { activePath, activeCenter, allZonePolygons } = useMemo(() => {
    const parseRing = (zoneObj) => {
      const ring = zoneObj?.coordinates?.coordinates?.[0];
      if (!Array.isArray(ring) || ring.length === 0) return [];
      return ring
        .filter(c => Array.isArray(c) && c.length >= 2 && isValidCoordinate(c[1], c[0]))
        .map(c => ({ lat: Number(c[1]), lng: Number(c[0]) }));
    };

    let center = DEFAULT_CENTER;
    let path = [];
    if (activeZone) {
      path = parseRing(activeZone);
      if (path.length > 0) {
        const sumLat = path.reduce((s, p) => s + p.lat, 0);
        const sumLng = path.reduce((s, p) => s + p.lng, 0);
        center = { lat: sumLat / path.length, lng: sumLng / path.length };
      }
    }

    const allPolys = applicableZones.map(z => ({
      id: String(z._id || z.id),
      name: z.name,
      isActiveZone: String(z._id || z.id) === String(activeZone?._id || activeZone?.id),
      path: parseRing(z)
    }));

    return { activePath: path, activeCenter: center, allZonePolygons: allPolys };
  }, [activeZone, applicableZones]);

  // Get pin for active zone
  const activePin = useMemo(() => {
    if (activeZoneId && zoneLocations && zoneLocations[activeZoneId]) {
      const zLoc = zoneLocations[activeZoneId];
      if (isValidCoordinate(zLoc.lat, zLoc.lng)) {
        return { lat: Number(zLoc.lat), lng: Number(zLoc.lng), address: zLoc.address || '' };
      }
    }
    if (applicableZones.length <= 1 && value && isValidCoordinate(value.lat, value.lng)) {
      return { lat: Number(value.lat), lng: Number(value.lng), address: value.address || '' };
    }
    return null;
  }, [activeZoneId, zoneLocations, applicableZones, value]);

  // Auto-fit map bounds to active zone polygon or active pin
  const fitToActiveZone = useCallback((map) => {
    if (!map || !window.google?.maps) return;

    if (activePath.length > 0) {
      const bounds = new window.google.maps.LatLngBounds();
      activePath.forEach(pt => bounds.extend(new window.google.maps.LatLng(pt.lat, pt.lng)));
      if (activePin && isValidCoordinate(activePin.lat, activePin.lng)) {
        bounds.extend(new window.google.maps.LatLng(activePin.lat, activePin.lng));
      }
      map.fitBounds(bounds, { top: 35, right: 35, bottom: 35, left: 35 });
    } else if (activePin && isValidCoordinate(activePin.lat, activePin.lng)) {
      map.panTo({ lat: activePin.lat, lng: activePin.lng });
      map.setZoom(14);
    } else {
      map.panTo(activeCenter);
      map.setZoom(12);
    }
  }, [activePath, activePin, activeCenter]);

  // When active zone, active path, or map instance changes, adjust viewport
  useEffect(() => {
    if (mapInstance) {
      const timer = setTimeout(() => {
        fitToActiveZone(mapInstance);
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [activeZoneId, activePath, mapInstance, fitToActiveZone]);

  // Restrict autocomplete search bounds to active zone
  useEffect(() => {
    if (autocompleteRef.current && activePath.length > 0 && window.google?.maps?.LatLngBounds) {
      const bounds = new window.google.maps.LatLngBounds();
      activePath.forEach(pt => bounds.extend(new window.google.maps.LatLng(pt.lat, pt.lng)));
      // A zone can be only a few streets wide. Searching that exact box hides the landmarks people
      // actually type, so look a little past the edge; the pick is still checked against the real
      // boundary in onPlaceChanged.
      const ne = bounds.getNorthEast();
      const sw = bounds.getSouthWest();
      const pad = Math.max(0.05, (ne.lat() - sw.lat()) * 0.5);
      bounds.extend(new window.google.maps.LatLng(ne.lat() + pad, ne.lng() + pad));
      bounds.extend(new window.google.maps.LatLng(sw.lat() - pad, sw.lng() - pad));
      autocompleteRef.current.setBounds(bounds);
    }
  }, [activePath]);

  const handleMapLoad = useCallback((map) => {
    setMapInstance(map);
    fitToActiveZone(map);
  }, [fitToActiveZone]);

  // Reverse geocode and dispatch updates (with STRICT zone boundary validation)
  const handleLocationSelected = useCallback((pos, overrideAddress = null) => {
    const lat = pos.lat;
    const lng = pos.lng;

    if (!isValidCoordinate(lat, lng)) return;

    // STRICT GEOFENCE VALIDATION: Location MUST be inside the selected zone's polygon!
    if (activePath.length >= 3) {
      const isInside = isLocationInsidePolygon(lat, lng, activePath);
      if (!isInside) {
        toast.error(
          `Location must be inside "${activeZone?.name || 'the selected zone'}". The chosen point is outside this zone's boundaries.`,
          {
            id: 'zone-boundary-error',
            duration: 5000,
            style: {
              background: '#FEF2F2',
              color: '#991B1B',
              border: '1px solid #F87171'
            },
            icon: '⚠️'
          }
        );
        // Re-focus back to the active zone polygon
        if (mapInstance) {
          fitToActiveZone(mapInstance);
        }
        return;
      }
    }

    const commitLocation = (addr) => {
      const locPayload = { lat, lng, address: addr };

      if (activeZoneId && onZoneLocationChange) {
        onZoneLocationChange(activeZoneId, locPayload);
      }
      if (onChange) {
        onChange(locPayload);
      }
    };

    if (overrideAddress) {
      commitLocation(overrideAddress);
      return;
    }

    if (!window.google?.maps) {
      commitLocation(value?.address || '');
      return;
    }

    setResolving(true);
    new window.google.maps.Geocoder().geocode({ location: { lat, lng } }, (results, status) => {
      setResolving(false);
      const addr = status === 'OK' && results?.[0] ? results[0].formatted_address : (value?.address || '');
      commitLocation(addr);
    });
  }, [activePath, activeZone, activeZoneId, onZoneLocationChange, onChange, value?.address, mapInstance, fitToActiveZone]);

  // Map Click Handler
  const handleMapClick = useCallback((e) => {
    if (!e?.latLng) return;
    handleLocationSelected({ lat: e.latLng.lat(), lng: e.latLng.lng() });
  }, [handleLocationSelected]);

  // Place Autocomplete Selection Handler (with zone boundary check)
  const onPlaceChanged = useCallback(() => {
    if (!autocompleteRef.current) return;
    const place = autocompleteRef.current.getPlace();
    if (place?.geometry?.location) {
      const lat = place.geometry.location.lat();
      const lng = place.geometry.location.lng();
      const formatted = place.formatted_address || place.name || '';

      // Validate that the searched place is inside the active zone!
      if (activePath.length >= 3 && !isLocationInsidePolygon(lat, lng, activePath)) {
        toast.error(
          `"${formatted}" is outside the ${activeZone?.name || 'selected'} zone boundary. Please search an address within ${activeZone?.name || 'this zone'} or switch to that zone's tab first.`,
          {
            id: 'zone-search-out-of-bounds',
            duration: 6000,
            style: {
              background: '#FEF2F2',
              color: '#991B1B',
              border: '1px solid #F87171'
            },
            icon: '🚫'
          }
        );
        setSearchInput('');
        if (mapInstance) {
          fitToActiveZone(mapInstance);
        }
        return;
      }

      setSearchInput(formatted);
      handleLocationSelected({ lat, lng }, formatted);
      if (mapInstance) {
        mapInstance.panTo({ lat, lng });
        mapInstance.setZoom(15);
      }
    }
  }, [activePath, activeZone, handleLocationSelected, mapInstance, fitToActiveZone]);

  // Helper to copy current active pin to all other assigned zones
  const handleCopyCurrentPinToAll = () => {
    if (!activePin || !activeZoneId) return;
    if (onApplyPinToAllZones) {
      onApplyPinToAllZones(activePin);
    } else if (onZoneLocationChange) {
      applicableZones.forEach(z => {
        const zId = String(z._id || z.id);
        onZoneLocationChange(zId, { ...activePin });
      });
    }
  };

  // Helper to clear pin for active zone
  const handleClearActivePin = () => {
    if (activeZoneId && onZoneLocationChange) {
      onZoneLocationChange(activeZoneId, { lat: null, lng: null, address: '' });
    }
    if (onChange && applicableZones.length <= 1) {
      onChange({ lat: null, lng: null, address: '' });
    }
    setSearchInput('');
  };

  // Pinned count summary
  const pinnedCount = useMemo(() => {
    return applicableZones.filter(z => {
      const zId = String(z._id || z.id);
      const zLoc = zoneLocations?.[zId];
      return zLoc && isValidCoordinate(zLoc.lat, zLoc.lng);
    }).length;
  }, [applicableZones, zoneLocations]);

  if (loadError) {
    return (
      <div className="p-3 bg-red-50 text-red-600 text-xs rounded-lg border border-red-200">
        Failed to load Google Maps. Please verify your Google Maps API configuration.
      </div>
    );
  }

  return (
    <div className="space-y-3 bg-slate-50/90 border border-slate-200 rounded-xl p-3.5">
      {/* Dropdown styling fix for Google Places inside modal */}
      <style>{`
        .pac-container {
          z-index: 100000 !important;
          border-radius: 10px;
          box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.25);
          border: 1px solid #cbd5e1;
          font-family: inherit;
          margin-top: 4px;
        }
        .pac-item {
          padding: 8px 12px;
          font-size: 12px;
          cursor: pointer;
          line-height: 1.4;
        }
        .pac-item:hover {
          background-color: #f1f5f9;
        }
      `}</style>

      {/* Zone Selector Tabs (when multiple or all zones) */}
      {applicableZones.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-800">
                {isAllZones ? 'All Platform Zones' : 'Assigned Operating Zones'}
              </span>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                pinnedCount === applicableZones.length
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  : 'bg-amber-100 text-amber-800 border-amber-200'
              }`}>
                {pinnedCount} of {applicableZones.length} Pinned
              </span>
            </div>
            {activePin && applicableZones.length > 1 && (
              <button
                type="button"
                onClick={handleCopyCurrentPinToAll}
                className="text-[11px] font-semibold text-purple-700 hover:text-purple-800 bg-purple-100/80 hover:bg-purple-200/80 border border-purple-300 px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Apply this pin coordinates to all assigned zones"
              >
                <FiCopy className="w-3.5 h-3.5" /> Apply pin to all zones
              </button>
            )}
          </div>

          <div className="flex gap-2 overflow-x-auto pb-2 pt-0.5 scrollbar-thin">
            {applicableZones.map((zone) => {
              const zId = String(zone._id || zone.id);
              const isCurrent = String(activeZone?._id || activeZone?.id) === zId;
              const zLoc = zoneLocations?.[zId];
              const isPinned = zLoc && isValidCoordinate(zLoc.lat, zLoc.lng);

              return (
                <button
                  key={zId}
                  type="button"
                  onClick={() => setActiveZone(zId)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-2 transition-all border cursor-pointer ${
                    isCurrent
                      ? 'bg-purple-700 text-white border-purple-700 shadow-md ring-2 ring-purple-400/30'
                      : isPinned
                      ? 'bg-white text-slate-800 border-emerald-300 hover:border-emerald-500 hover:bg-emerald-50/50'
                      : 'bg-white text-slate-600 border-amber-300 hover:border-purple-400 hover:bg-purple-50/30'
                  }`}
                >
                  {isPinned ? (
                    <FiCheckCircle className={`w-4 h-4 shrink-0 ${isCurrent ? 'text-emerald-300' : 'text-emerald-600'}`} />
                  ) : (
                    <FiAlertCircle className={`w-4 h-4 shrink-0 ${isCurrent ? 'text-amber-300' : 'text-amber-500'}`} />
                  )}
                  <span>{zone.name}</span>
                  {isPinned ? (
                    <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${isCurrent ? 'bg-purple-800 text-purple-100' : 'bg-emerald-50 text-emerald-700'}`}>
                      Set
                    </span>
                  ) : (
                    <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${isCurrent ? 'bg-purple-800 text-amber-200' : 'bg-amber-50 text-amber-700'}`}>
                      Required
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Address Search Bar with Google Autocomplete for currently focused zone */}
      {isLoaded && (
        <div className="space-y-1.5">
          <div className="relative">
            <Autocomplete
              onLoad={(auto) => { autocompleteRef.current = auto; }}
              onPlaceChanged={onPlaceChanged}
              options={{
                componentRestrictions: { country: 'in' },
                fields: ['formatted_address', 'geometry', 'name', 'address_components']
              }}
            >
              <div className="relative flex items-center">
                <FiSearch className="absolute left-3 w-4 h-4 text-purple-500 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={activeZone ? `Search address, colony or landmark in ${activeZone.name}…` : "Search address or landmark…"}
                  className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-600 transition-all font-medium text-slate-800 shadow-sm"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </Autocomplete>
          </div>

          {/* Active Zone Editing Context Info */}
          {activeZone && (
            <div className="flex items-center justify-between px-2.5 py-1.5 bg-purple-50/90 border border-purple-200/80 rounded-lg text-[11px] text-purple-900 shadow-2xs">
              <div className="flex items-center gap-1.5">
                <FiInfo className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                <span>
                  Editing location for: <strong className="font-bold text-purple-950 underline decoration-purple-400">{activeZone.name}</strong>
                  <span className="text-purple-600 ml-1">(Click inside the purple area)</span>
                </span>
              </div>
              <span className="text-[10px] text-purple-700 bg-purple-100/90 border border-purple-200 px-2 py-0.5 rounded-full font-bold shrink-0">
                🔒 Boundary Enforced
              </span>
            </div>
          )}
        </div>
      )}

      {/* Interactive Map Area */}
      <div className="relative rounded-xl overflow-hidden border border-slate-300 shadow-sm" style={{ height: `${MAP_HEIGHT}px` }}>
        {!isLoaded ? (
          <div style={{ height: `${MAP_HEIGHT}px`, width: '100%' }} className="bg-slate-100 flex items-center justify-center">
            <div className="w-7 h-7 border-3 border-purple-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <GoogleMap
            mapContainerStyle={{ width: '100%', height: '100%' }}
            center={activeCenter}
            zoom={13}
            onLoad={handleMapLoad}
            onClick={handleMapClick}
            options={MAP_OPTIONS}
          >
            {/* Draw Other Zones in soft outline */}
            {allZonePolygons
              .filter(poly => !poly.isActiveZone && poly.path.length > 0)
              .map(poly => (
                <Polygon
                  key={poly.id}
                  paths={poly.path}
                  options={{
                    strokeColor: '#94a3b8',
                    strokeOpacity: 0.6,
                    strokeWeight: 2,
                    fillColor: '#cbd5e1',
                    fillOpacity: 0.12,
                    clickable: true
                  }}
                  onClick={handleMapClick}
                />
              ))}

            {/* Draw Active Zone Polygon highlighted with purple border & fill */}
            {activePath.length > 0 && (
              <Polygon
                paths={activePath}
                options={{
                  strokeColor: '#6d28d9', // purple-700
                  strokeOpacity: 1.0,
                  strokeWeight: 3.5,
                  fillColor: '#8b5cf6', // purple-500
                  fillOpacity: 0.28,
                  clickable: true
                }}
                onClick={handleMapClick}
              />
            )}

            {/* Marker for active zone location */}
            {activePin && isValidCoordinate(activePin.lat, activePin.lng) && (
              <Marker
                position={{ lat: activePin.lat, lng: activePin.lng }}
                title={activeZone ? `${activeZone.name}: ${activePin.address || 'Vendor Pin'}` : 'Vendor Pin'}
                animation={window.google?.maps?.Animation?.DROP}
              />
            )}
          </GoogleMap>
        )}

        {/* Top Hint Banner */}
        <div className="absolute top-2.5 left-1/2 -translate-x-1/2 bg-slate-900/90 backdrop-blur-sm text-white text-[11px] font-semibold px-3.5 py-1 rounded-full pointer-events-none shadow-md flex items-center gap-1.5">
          <FiMapPin className="text-purple-400 w-3.5 h-3.5" />
          <span>{resolving ? 'Resolving address…' : activeZone ? `Click inside ${activeZone.name} to place vendor pin` : 'Click map to set vendor pin'}</span>
        </div>
      </div>

      {/* Selected Location Info & Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <FiMapPin className="w-4 h-4 text-purple-600 shrink-0" />
              <span>{activeZone ? activeZone.name : 'Selected Location'}</span>
              {activePin ? (
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                  ✓ Location Pinned
                </span>
              ) : (
                <span className="text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full">
                  ⚠️ Pin Required for this zone
                </span>
              )}
            </div>

            {activePin?.address ? (
              <p className="text-[11px] text-slate-700 font-medium mt-1 pl-6">
                {activePin.address}
              </p>
            ) : activePin ? (
              <p className="text-[11px] text-slate-500 font-mono mt-1 pl-6">
                {activePin.lat.toFixed(5)}, {activePin.lng.toFixed(5)}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500 italic mt-1 pl-6">
                Click on the map inside the highlighted zone or search an address above to set the vendor's location.
              </p>
            )}
          </div>

          {activePin && (
            <button
              type="button"
              onClick={handleClearActivePin}
              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
              title="Clear pin for this zone"
            >
              <FiTrash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default VendorLocationPicker;

