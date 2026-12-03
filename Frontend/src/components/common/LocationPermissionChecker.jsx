// Location Permission Checker Component for Doormeets
import React, { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import flutterBridge from '../../utils/flutterBridge';
import { userAuthService } from '../../services/authService';

// Re-resolve and store the serviceable zone for a fresh GPS fix. Previously this component only
// ever updated user_lat/user_lng — user_zone_id was left untouched, so once a device/session had
// resolved a zone (e.g. while testing near "Dewas"), every later app open kept showing that
// zone's categories/services even after GPS moved somewhere else (e.g. "Indore"), because every
// other screen trusts localStorage's user_zone_id directly rather than re-deriving it from the
// coordinates this component silently refreshes on every mount.
// Signed-in users only: send the GPS fix to the backend so it can resolve + save crm.zoneId
// (used by Admin/IVR to see this user under their zone, and to pick the right IVR number to call
// them from). Fire-and-forget, never shown to the user, and never overwrites a zone an admin
// picked by hand (the backend checks crm.zoneSource === 'manual' before touching it).
const syncZoneToBackend = (lat, lng) => {
  const token = sessionStorage.getItem('accessToken') || localStorage.getItem('accessToken');
  if (!token) return;
  userAuthService.updateLocation(lat, lng).catch(() => {});
};

const syncZoneForLocation = async (lat, lng) => {
    try {
        const { zoneService, publicCatalogService } = await import('../../services/catalogService');
        const zRes = await zoneService.resolveByCoordinates(lat, lng);
        const oldZoneId = localStorage.getItem('user_zone_id');
        if (zRes.success && zRes.zone && zRes.zone.id) {
            localStorage.setItem('user_zone_id', zRes.zone.id);
            localStorage.setItem('user_zone_name', zRes.zone.name);
            localStorage.removeItem('nearest_zone_info');
        } else {
            localStorage.removeItem('user_zone_id');
            localStorage.removeItem('user_zone_name');
            if (zRes.nearestZone) {
                localStorage.setItem('nearest_zone_info', JSON.stringify(zRes.nearestZone));
            }
        }
        const newZoneId = zRes.success && zRes.zone ? zRes.zone.id : null;
        if (oldZoneId !== newZoneId) {
            publicCatalogService.invalidateCache();
        }
    } catch (zErr) {
        console.error('[LocationPermissionChecker] Zone resolve error:', zErr);
    }
};

export const LocationPermissionChecker = () => {
    useEffect(() => {
        // Do not trigger location checks or toasts on admin routes
        if (window.location.pathname.startsWith('/admin')) {
            return;
        }

        const checkPermission = async (isManualTrigger = false) => {
            const hasGrantedPreviously = localStorage.getItem('location_granted') === 'true';

            // If manual trigger (user clicked something), we try to get location
            if (isManualTrigger) {
                try {
                    const existingAddr = localStorage.getItem('currentAddress');
                    const hasAddr = existingAddr && existingAddr !== 'Select Location';

                    const location = await flutterBridge.getCurrentLocation();
                    if (location && location.latitude) {
                        localStorage.setItem('location_granted', 'true');
                        syncZoneToBackend(location.latitude, location.longitude);

                        if (!hasAddr) {
                            localStorage.setItem('user_lat', location.latitude.toString());
                            localStorage.setItem('user_lng', location.longitude.toString());
                            await syncZoneForLocation(location.latitude, location.longitude);
                        }
                        window.dispatchEvent(new CustomEvent('locationUpdate', { detail: location }));
                    }
                } catch (err) {
                    toast.error("Please enable your location to use this feature.");
                }
                return;
            }

            // 1. Silent check via Unified Bridge — only update if user has no address set
            try {
                const existingAddress = localStorage.getItem('currentAddress');
                const hasUserAddress = existingAddress && existingAddress !== 'Select Location';

                const location = await flutterBridge.getCurrentLocation();
                if (location && location.latitude) {
                    localStorage.setItem('location_granted', 'true');
                    syncZoneToBackend(location.latitude, location.longitude);

                    if (!hasUserAddress) {
                        localStorage.setItem('user_lat', location.latitude.toString());
                        localStorage.setItem('user_lng', location.longitude.toString());
                        await syncZoneForLocation(location.latitude, location.longitude);
                    }
                    window.dispatchEvent(new CustomEvent('locationUpdate', { detail: location }));
                }
            } catch (err) {
                if (!hasGrantedPreviously || err.code === 1 || err.code === 2) {
                    // Just show a toast once on mount if we can't get location
                    toast("Please turn on your location for accurate services.", { icon: '📍' });
                }
            }
        };

        // Delay execution to ensure Flutter WebView is fully ready
        const timer = setTimeout(() => {
            checkPermission(false);
        }, 1500);

        // Global listener for manual triggers
        const handleManualTrigger = () => {
            console.log('Manual location trigger received');
            checkPermission(true);
        };
        window.addEventListener('requestLocationPrompt', handleManualTrigger);

        return () => {
            clearTimeout(timer);
            window.removeEventListener('requestLocationPrompt', handleManualTrigger);
        };
    }, []);

    return null;
};
