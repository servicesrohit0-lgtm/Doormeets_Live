import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EMPTY_ADMIN_BOOKING_DRAFT,
  loadAdminCreateBookingDraft,
  saveAdminCreateBookingDraft,
  clearAdminCreateBookingDraft,
  sanitizeIndianPhone,
  sanitizePincode,
  sanitizeUserName
} from '../utils/adminCreateBookingDraft';

export function useAdminCreateBookingDraft() {
  const [draft, setDraft] = useState(EMPTY_ADMIN_BOOKING_DRAFT);
  const [hydrated, setHydrated] = useState(false);
  const persistEnabledRef = useRef(true);

  useEffect(() => {
    const loaded = loadAdminCreateBookingDraft();
    if (loaded) {
      setDraft({
        ...EMPTY_ADMIN_BOOKING_DRAFT,
        ...loaded,
        userName: sanitizeUserName(loaded.userName),
        userPhone: sanitizeIndianPhone(loaded.userPhone),
        pincode: sanitizePincode(loaded.pincode)
      });
    } else {
      setDraft({ ...EMPTY_ADMIN_BOOKING_DRAFT });
    }
    persistEnabledRef.current = true;
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || !persistEnabledRef.current) return;
    saveAdminCreateBookingDraft(draft);
  }, [draft, hydrated]);

  const patchDraft = useCallback((updates) => {
    persistEnabledRef.current = true;
    setDraft((prev) => ({ ...prev, ...updates }));
  }, []);

  const discardPersistedDraft = useCallback(() => {
    persistEnabledRef.current = false;
    clearAdminCreateBookingDraft();
  }, []);

  const clearDraft = useCallback(() => {
    persistEnabledRef.current = false;
    clearAdminCreateBookingDraft();
    setDraft({ ...EMPTY_ADMIN_BOOKING_DRAFT });
  }, []);

  return { draft, hydrated, patchDraft, setDraft, clearDraft, discardPersistedDraft };
}
