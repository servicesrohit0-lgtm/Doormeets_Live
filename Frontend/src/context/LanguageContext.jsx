import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { userAuthService } from '../services/authService';
import { translatePage, startObserving, stopObserving, resetTranslationState } from '../utils/domTranslator';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English', flag: '🇬🇧', label: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', flag: '🇮🇳', label: 'हिन्दी (Hindi)' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', flag: '🇮🇳', label: 'मराठी (Marathi)' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', flag: '🇮🇳', label: 'ગુજરાતી (Gujarati)' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', flag: '🇮🇳', label: 'বাংলা (Bengali)' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', flag: '🇮🇳', label: 'தமிழ் (Tamil)' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', flag: '🇮🇳', label: 'తెలుగు (Telugu)' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', flag: '🇮🇳', label: 'ਪੰਜਾਬੀ (Punjabi)' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', flag: '🇮🇳', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', flag: '🇮🇳', label: 'اردو (Urdu)' }
];

const RTL_LANGS = new Set(['ur']);

const LanguageContext = createContext();

export const LanguageProvider = ({ children }) => {
  const [currentLanguage, setCurrentLanguage] = useState(() => {
    try {
      const saved = localStorage.getItem('appLanguage');
      if (saved && SUPPORTED_LANGUAGES.some((l) => l.code === saved)) {
        return saved;
      }
      const vendorSettings = JSON.parse(localStorage.getItem('vendorSettings') || '{}');
      if (vendorSettings.language && SUPPORTED_LANGUAGES.some((l) => l.code === vendorSettings.language)) {
        return vendorSettings.language;
      }
    } catch (e) {}
    return 'en';
  });

  const [isTranslating, setIsTranslating] = useState(false);
  const currentLanguageRef = useRef(currentLanguage);
  currentLanguageRef.current = currentLanguage;

  // Track route changes to trigger immediate translation on navigation
  const location = useLocation();

  const applyDocumentDirection = useCallback((langCode) => {
    if (typeof document === 'undefined') return;
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
      document.documentElement.dir = 'ltr';
      document.documentElement.lang = 'en';
      return;
    }
    document.documentElement.dir = RTL_LANGS.has(langCode) ? 'rtl' : 'ltr';
    document.documentElement.lang = langCode;
  }, []);

  // On first mount, translate immediately if the saved language isn't English, then keep
  // re-translating as React renders new content (route changes, async data, modals).
  useEffect(() => {
    applyDocumentDirection(currentLanguage);

    const fetchUserLang = async () => {
      try {
        const path = typeof window !== 'undefined' ? window.location.pathname : '';
        if (path.startsWith('/admin') || path.startsWith('/vendor') || path.startsWith('/worker')) {
          return;
        }
        if (localStorage.getItem('accessToken')) {
          const profile = await userAuthService.getProfile();
          if (profile?.success && profile.user?.settings?.language) {
            const userLang = profile.user.settings.language;
            if (SUPPORTED_LANGUAGES.some((l) => l.code === userLang) && userLang !== currentLanguageRef.current) {
              setCurrentLanguage(userLang);
              localStorage.setItem('appLanguage', userLang);
            }
          }
        }
      } catch (e) {}
    };
    fetchUserLang();

    if (currentLanguage !== 'en') {
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
        return;
      }
      setIsTranslating(true);
      translatePage(currentLanguage).finally(() => setIsTranslating(false));
      startObserving(() => currentLanguageRef.current);
    }

    return () => stopObserving();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Route-change translation trigger ──
  // When the user navigates to a new page, React renders fresh English JSX. The
  // MutationObserver will catch it, but there's still a small debounce gap. This effect
  // fires an IMMEDIATE translation pass right after React commits the new route's DOM,
  // plus a follow-up pass ~200ms later to catch any async-rendered content (data fetches,
  // lazy components, etc.). Cached strings are applied synchronously inside translatePage,
  // so previously-seen text appears in the target language with no visible English flash.
  useEffect(() => {
    const lang = currentLanguageRef.current;
    if (!lang || lang === 'en') return;
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) return;

    // Immediate pass — catches the initial synchronous render of the new page
    translatePage(lang);

    // Follow-up pass — catches content that rendered after async data loads
    const followUp = setTimeout(() => translatePage(lang), 200);
    return () => clearTimeout(followUp);
  }, [location.pathname, location.search]);

  // Language switcher function
  const changeLanguage = useCallback(
    async (langCode) => {
      if (!SUPPORTED_LANGUAGES.some((l) => l.code === langCode)) return;

      localStorage.setItem('appLanguage', langCode);
      try {
        const vs = JSON.parse(localStorage.getItem('vendorSettings') || '{}');
        localStorage.setItem('vendorSettings', JSON.stringify({ ...vs, language: langCode }));
      } catch (e) {}

      const path = typeof window !== 'undefined' ? window.location.pathname : '';
      if (!path.startsWith('/admin') && !path.startsWith('/vendor') && !path.startsWith('/worker') && localStorage.getItem('accessToken')) {
        userAuthService.updateProfile({ settings: { language: langCode } }).catch(() => {});
      }

      if (langCode === 'en') {
        // Every translated node was mutated directly outside of React's own state — the
        // simplest and only fully reliable way back to the original English DOM is a fresh
        // render from scratch, exactly like the previous Google-Translate-based implementation
        // already did for this same case.
        stopObserving();
        window.location.reload();
        return;
      }

      setCurrentLanguage(langCode);
      resetTranslationState();
      applyDocumentDirection(langCode);
      setIsTranslating(true);
      try {
        await translatePage(langCode);
      } finally {
        setIsTranslating(false);
      }
      startObserving(() => currentLanguageRef.current);

      window.dispatchEvent(
        new CustomEvent('appLanguageChanged', { detail: { language: langCode } })
      );
    },
    [applyDocumentDirection]
  );

  return (
    <LanguageContext.Provider
      value={{
        currentLanguage,
        changeLanguage,
        isTranslating,
        supportedLanguages: SUPPORTED_LANGUAGES,
        mapsLanguage: currentLanguage
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

// Global helper for non-react files (like Google Maps geocoder)
export const getAppLanguage = () => {
  try {
    return localStorage.getItem('appLanguage') || 'en';
  } catch (e) {
    return 'en';
  }
};

