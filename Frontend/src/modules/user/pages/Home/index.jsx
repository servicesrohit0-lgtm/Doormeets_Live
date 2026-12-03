import React, { useState, useEffect, useLayoutEffect, useCallback, lazy, Suspense, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import SearchBar from './components/SearchBar';
import ServiceCategories from './components/ServiceCategories';
import { publicCatalogService } from '../../../../services/catalogService';
import { bookingService } from '../../../../services/bookingService';
import { useCart } from '../../../../context/CartContext';
import { useCity } from '../../../../context/CityContext';
import { toast } from 'react-hot-toast';
import { registerFCMToken } from '../../../../services/pushNotificationService';
import { motion } from 'framer-motion';
import { flutterBridge } from '../../../../utils/flutterBridge';
import { userAuthService } from '../../../../services/authService';
import CategoryModal from './components/CategoryModal';
import SearchOverlay from './components/SearchOverlay';
import OfferBannerSlider from './components/OfferBannerSlider';
import GroupCategoryBottomSheet from './components/GroupCategoryBottomSheet';
import ServiceSectionWithRating from './components/ServiceSectionWithRating';
import ScrollArrowButton from '../../components/common/ScrollArrowButton';

// Lazy load heavy components for better initial load performance
import PromoCarousel from './components/PromoCarousel';
// Lazy load OTHER heavy components
const NewAndNoteworthy = lazy(() => import('./components/NewAndNoteworthy'));
const MostBookedServices = lazy(() => import('./components/MostBookedServices'));
const CuratedServices = lazy(() => import('./components/CuratedServices'));
const Banner = lazy(() => import('./components/Banner'));
const ReferEarnSection = lazy(() => import('./components/ReferEarnSection'));
const CTABanner = lazy(() => import('./components/CTABanner'));
const TrustSection = lazy(() => import('./components/TrustSection'));
const HowItWorksSection = lazy(() => import('./components/HowItWorksSection'));
import userBannerService from '../../../../services/userBannerService';
import { userImageBoxService } from '../../../../services/imageBoxService';
import LogoLoader from '../../../../components/common/LogoLoader';
import AddressSelectionModal from '../Checkout/components/AddressSelectionModal';
import ScrapPromotionCard from './components/ScrapPromotionCard';
import FeaturedSection from '../../components/premium/FeaturedSection';
import PromoTicker from './components/PromoTicker';
import promoService from '../../../../services/promoService';
import QuoteApproval from '../PaintingConsultation/QuoteApproval';
import { getMyConsultations, getMyPaintingJobs } from '../../services/paintingConsultationService';
import PaintingJobCard from '../PaintingConsultation/PaintingJobCard';
import { apiCache } from '../../../../utils/apiCache';
import { useSocket } from '../../../../context/SocketContext';
import { userAuthService } from '../../../../services/authService';
import { addressHelper } from '../../../../utils/addressHelper';
import PullToRefresh from '../../components/common/PullToRefresh';




const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = url.replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

const Home = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const socket = useSocket();
  const [address, setAddress] = useState(localStorage.getItem('currentAddress') || 'Select Location');
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [houseNumber, setHouseNumber] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isLocationSupported, setIsLocationSupported] = useState(true);
  const [outsideZone, setOutsideZone] = useState(() => localStorage.getItem('user_zone_coming_soon') === 'true');
  const [isComingSoonMode, setIsComingSoonMode] = useState(() => localStorage.getItem('user_zone_coming_soon') === 'true');
  const [nearestZoneInfo, setNearestZoneInfo] = useState(null);
  const [detectedCityName, setDetectedCityName] = useState(localStorage.getItem('currentCity') || null);


  const { cartCount, addToCart } = useCart();
  const { currentCity, cities, selectCity, loading: cityLoading } = useCity();

  // Clean up legacy storage keys on mount
  useEffect(() => {
    ['userAddress', 'detectedCity', 'user_formatted_address', 'user_city'].forEach(key => localStorage.removeItem(key));
  }, []);

  const [pendingQuotes, setPendingQuotes] = useState([]);
  const [jobsToPay, setJobsToPay] = useState([]); // painting jobs waiting for the advance / balance
  const [fetchingQuotes, setFetchingQuotes] = useState(true);
  const [activeBooking, setActiveBooking] = useState(null);

  const fetchPendingQuotes = async () => {
    try {
      const token = localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken');
      if (!token) {
        setPendingQuotes([]);
        return;
      }
      const response = await getMyConsultations();
      if (response.success && response.data) {
        const quotes = response.data.filter(c => c.status === 'QUOTE_GENERATED');
        setPendingQuotes(quotes);
      }
      const jobRes = await getMyPaintingJobs().catch(() => null);
      setJobsToPay((jobRes?.data || []).filter((j) => (j.advance?.amount > 0 && j.advance?.status !== 'paid' && !['COMPLETED', 'CANCELLED'].includes(j.status)) || j.status === 'COMPLETION_PENDING' || (j.status === 'COMPLETED' && j.balance?.status === 'pending')));
    } catch (err) {
      console.error('Error fetching pending quotes on home:', err);
    } finally {
      setFetchingQuotes(false);
    }
  };

  const fetchActiveBooking = async () => {
    try {
      const token = localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken');
      if (!token) return;

      const res = await bookingService.getUserBookings({ limit: 20 });
      if (res.success && res.data && res.data.length > 0) {
        const ongoing = res.data.find(b => {
          const s = b.status?.toLowerCase();
          // Image-based consultation whose final bill was sent: no longer shown as an active card.
          if (b.consultantRecommendation?.submittedAt) return false;
          return s && s !== 'completed' && s !== 'cancelled' && s !== 'rejected' && s !== 'no_vendors';
        });
        setActiveBooking(ongoing || null);
      } else {
        setActiveBooking(null);
      }
    } catch (err) {
      console.error('Error fetching active booking on home:', err);
      setActiveBooking(null);
    }
  };

  useEffect(() => {
    fetchPendingQuotes();
    fetchActiveBooking();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const handleUpdate = () => {
      fetchPendingQuotes();
      fetchActiveBooking();
    };
    socket.on('booking_updated', handleUpdate);
    socket.on('notification', handleUpdate);
    return () => {
      socket.off('booking_updated', handleUpdate);
      socket.off('notification', handleUpdate);
    };
  }, [socket]);

  // Sync detectedCityName with Address on mount/update if not already set
  useEffect(() => {
    if (address && address !== 'Select Location') {
      const parts = address.split(',').map(p => p.trim());
      const cityCandidate = parts.length > 2 ? parts[parts.length - 3] : (parts.length > 1 ? parts[parts.length - 2] : parts[0]);
      if (detectedCityName !== cityCandidate) {
        setDetectedCityName(cityCandidate);
        localStorage.setItem('currentCity', cityCandidate);
      }
    }
  }, [address, detectedCityName]);

  // Rely on Geofenced Zone matching rather than hardcoded City List
  useEffect(() => {
    setIsLocationSupported(true);
  }, []);


  const handleAddressSave = async (savedHouseNumber, locationObj) => {
    if (locationObj) {
      const newAddress = locationObj.address;
      setAddress(newAddress);
      localStorage.setItem('currentAddress', newAddress);

      if (locationObj.lat && locationObj.lng) {
        localStorage.setItem('user_lat', locationObj.lat);
        localStorage.setItem('user_lng', locationObj.lng);

        // Resolve zone immediately by coordinates
        try {
          const { zoneService, publicCatalogService } = await import('../../../../services/catalogService');
          const zRes = await zoneService.resolveByCoordinates(locationObj.lat, locationObj.lng);
          publicCatalogService.invalidateCache();
          if (zRes.success && zRes.zone && zRes.zone.id) {
            localStorage.setItem('user_zone_id', zRes.zone.id);
            localStorage.setItem('user_zone_name', zRes.zone.name);
            localStorage.removeItem('nearest_zone_info');
            if (zRes.zone.isComingSoon || zRes.isComingSoon) {
              localStorage.setItem('user_zone_coming_soon', 'true');
            } else {
              localStorage.removeItem('user_zone_coming_soon');
            }
          } else {
            localStorage.removeItem('user_zone_id');
            localStorage.removeItem('user_zone_name');
            localStorage.removeItem('user_zone_coming_soon');
            if (zRes.nearestZone) {
              localStorage.setItem('nearest_zone_info', JSON.stringify(zRes.nearestZone));
            }
          }
        } catch (zErr) {
          console.error('Address save zone error:', zErr);
        }
      }

      // Try to parse city from location object (Google Places)
      const components = locationObj.components || locationObj.address_components;
      let city = '';
      if (components) {
        const getComponent = (type) => components.find(c => c.types.includes(type))?.long_name || '';
        city = getComponent('locality') || getComponent('administrative_area_level_2');
      }

      // Fallback city parsing from address string if components failed
      if (!city && newAddress) {
        const parts = newAddress.split(',').map(p => p.trim());
        city = parts.length > 2 ? parts[parts.length - 3] : (parts.length > 1 ? parts[parts.length - 2] : parts[0]);
      }

      if (city) {
        setDetectedCityName(city);
        localStorage.setItem('currentCity', city);

        // Immediate update of selected city if supported
        if (cities && cities.length > 0) {
          const matchedCity = cities.find(c =>
            c.name.toLowerCase() === city.toLowerCase() ||
            c.name.toLowerCase().includes(city.toLowerCase()) ||
            city.toLowerCase().includes(c.name.toLowerCase())
          );
          if (matchedCity) {
            selectCity(matchedCity);
          } else {
            selectCity(null);
          }
        }

        toast.success(`Location set to ${city}`);
      }
    }
    setHouseNumber(savedHouseNumber);
    setIsAddressModalOpen(false);
  };

  // Signed-in users only: send the GPS fix to the backend so it can resolve +
  // save crm.zoneId (used by Admin/IVR to see this user under their zone).
  // Fire-and-forget, never shown to the user.
  const syncZoneFromLocation = useCallback((lat, lng) => {
    const token = sessionStorage.getItem('accessToken') || localStorage.getItem('accessToken');
    if (!token) return;
    userAuthService.updateLocation(lat, lng).catch(() => { });
  }, []);

  // Auto-detect location on mount — only when user has no saved address at all.
  // The GPS callback is async (2–5 s), so we re-check localStorage right before
  // writing to avoid overwriting an address the user (or syncProfileAddress) set
  // in the meantime.
  useEffect(() => {
    const stored = localStorage.getItem('currentAddress');
    if (stored && stored !== 'Select Location') {
      registerFCMToken('user', true).catch(() => { });
      return;
    }

    (async () => {
      let position;
      try {
        const loc = await flutterBridge.getCurrentLocation();
        position = { coords: { latitude: loc.latitude, longitude: loc.longitude } };
      } catch {
        registerFCMToken('user', true).catch(() => { });
        return;
      }

      try {
        // Re-check: user may have picked an address while GPS was resolving
        const current = localStorage.getItem('currentAddress');
        if (current && current !== 'Select Location') return;

        const { latitude, longitude } = position.coords;
        syncZoneFromLocation(latitude, longitude);
        const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
        const lang = localStorage.getItem('appLanguage') || 'en';
        const response = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&key=${apiKey}&language=${lang}`
        );
        const data = await response.json();

        if (data.status !== 'OK' || !data.results.length) return;

        // Final re-check before writing
        const latest = localStorage.getItem('currentAddress');
        if (latest && latest !== 'Select Location') return;

        const result = data.results[0];
        const getComponent = (type) =>
          result.address_components.find(c => c.types.includes(type))?.long_name || '';

        const area = getComponent('sublocality_level_1') || getComponent('neighborhood') || getComponent('locality');
        const city = getComponent('locality') || getComponent('administrative_area_level_2');
        const state = getComponent('administrative_area_level_1');

        const formattedAddress = `${area}, ${city}, ${state}`;
        setAddress(formattedAddress);
        localStorage.setItem('currentAddress', formattedAddress);
        localStorage.setItem('user_lat', latitude);
        localStorage.setItem('user_lng', longitude);

        try {
          const { zoneService } = await import('../../../../services/catalogService');
          const zRes = await zoneService.resolveByCoordinates(latitude, longitude);
          if (zRes.success && zRes.zone && zRes.zone.id) {
            const oldZoneId = localStorage.getItem('user_zone_id');
            localStorage.setItem('user_zone_id', zRes.zone.id);
            localStorage.setItem('user_zone_name', zRes.zone.name);
            localStorage.removeItem('nearest_zone_info');
            if (zRes.zone.isComingSoon || zRes.isComingSoon) {
              localStorage.setItem('user_zone_coming_soon', 'true');
            } else {
              localStorage.removeItem('user_zone_coming_soon');
            }
            if (oldZoneId !== zRes.zone.id) {
              apiCache.invalidatePrefix('public:');
              setCategories([]);
            }
          } else {
            localStorage.removeItem('user_zone_id');
            localStorage.removeItem('user_zone_name');
            localStorage.removeItem('user_zone_coming_soon');
            if (zRes.nearestZone) {
              localStorage.setItem('nearest_zone_info', JSON.stringify(zRes.nearestZone));
            }
          }
        } catch (zErr) {
          console.error('Auto detect zone error:', zErr);
        }
      } catch {
        // Silent fail
      }
    })();

    registerFCMToken('user', true).catch(() => { });
  }, [syncZoneFromLocation]);

  // Sync profile addresses cache once on mount. Runs only once — cities
  // are not a dependency because the profile address should never re-trigger
  // when the city list finishes loading (that was causing the override bug).
  const profileSyncedRef = useRef(false);
  useEffect(() => {
    if (profileSyncedRef.current) return;
    const syncProfileAddress = async () => {
      try {
        const token = localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken');
        if (!token) return;

        profileSyncedRef.current = true;
        const response = await userAuthService.getProfile();
        if (!response.success || !response.user?.addresses?.length) return;

        addressHelper.set(response.user.addresses);

        const existing = localStorage.getItem('currentAddress');
        if (existing && existing !== 'Select Location') {
          setAddress(existing);
          return;
        }

        const defaultAddr = response.user.addresses.find(a => a.isDefault) || response.user.addresses[0];
        const formatted = [defaultAddr.addressLine2, defaultAddr.addressLine1, defaultAddr.city, defaultAddr.state]
          .filter(Boolean).join(', ');

        setAddress(formatted);
        localStorage.setItem('currentAddress', formatted);

        if (defaultAddr.lat && defaultAddr.lng) {
          localStorage.setItem('user_lat', defaultAddr.lat);
          localStorage.setItem('user_lng', defaultAddr.lng);

          try {
            const { zoneService, publicCatalogService: pcs } = await import('../../../../services/catalogService');
            const zRes = await zoneService.resolveByCoordinates(defaultAddr.lat, defaultAddr.lng);
            const oldZoneId = localStorage.getItem('user_zone_id');
            if (zRes.success && zRes.zone && zRes.zone.id) {
              localStorage.setItem('user_zone_id', zRes.zone.id);
              localStorage.setItem('user_zone_name', zRes.zone.name);
              localStorage.removeItem('nearest_zone_info');
              if (zRes.zone.isComingSoon || zRes.isComingSoon) {
                localStorage.setItem('user_zone_coming_soon', 'true');
              } else {
                localStorage.removeItem('user_zone_coming_soon');
              }
            } else {
              localStorage.removeItem('user_zone_id');
              localStorage.removeItem('user_zone_name');
              localStorage.removeItem('user_zone_coming_soon');
              if (zRes.nearestZone) {
                localStorage.setItem('nearest_zone_info', JSON.stringify(zRes.nearestZone));
              }
            }
            const newZoneId = zRes.success && zRes.zone ? zRes.zone.id : null;
            if (oldZoneId !== newZoneId) {
              pcs.invalidateCache();
              setCategories([]);
            }
          } catch (zErr) {
            console.error('Profile address zone resolve error:', zErr);
          }
        }

        if (defaultAddr.city) {
          setDetectedCityName(defaultAddr.city);
          localStorage.setItem('currentCity', defaultAddr.city);
        }
      } catch (err) {
        console.error('Failed to sync profile address on home:', err);
      }
    };

    syncProfileAddress();
  }, []);

  const [categories, setCategories] = useState(() => {
    const cityId = currentCity?._id || currentCity?.id || localStorage.getItem('selectedCityId');
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');
    const cacheKey = `public:homeData:${cityId || 'default'}:${lat || '0'}:${lng || '0'}`;
    const cached = apiCache.get(cacheKey);
    if (cached && cached.categories) {
      return cached.categories.map(cat => ({
        id: cat.id,
        title: cat.title,
        slug: cat.slug,
        icon: toAssetUrl(cat.icon),
        hasSaleBadge: cat.hasSaleBadge,
        badge: cat.badge,
        categoryType: cat.categoryType || 'service',
        status: cat.status || 'active',
        interestedCount: cat.interestedCount || 0,
        isInterested: cat.isInterested || false,
        isGroupCategory: cat.isGroupCategory || false,
        mappedCategories: (cat.mappedCategories || []).map(mc => ({
          id: mc.id,
          title: mc.title,
          slug: mc.slug,
          status: mc.status || 'active',
          icon: toAssetUrl(mc.icon)
        }))
      }));
    }
    return [];
  });
  const [productBrands, setProductBrands] = useState([]); // New state for direct product listing
  const [homeContent, setHomeContent] = useState(() => {
    const cityId = currentCity?._id || currentCity?.id || localStorage.getItem('selectedCityId');
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');
    const cacheKey = `public:homeData:${cityId || 'default'}:${lat || '0'}:${lng || '0'}`;
    const cached = apiCache.get(cacheKey);
    return (cached && cached.homeContent) ? cached.homeContent : null;
  });
  const [offerBanners, setOfferBanners] = useState([]);
  // Admin-managed image boxes (image + assigned category), already filtered to this user's zone.
  const [imageBoxes, setImageBoxes] = useState([]);
  const [activePromos, setActivePromos] = useState([]);
  const [loading, setLoading] = useState(() => {
    const cityId = currentCity?._id || currentCity?.id || localStorage.getItem('selectedCityId');
    const lat = localStorage.getItem('user_lat');
    const lng = localStorage.getItem('user_lng');
    const cacheKey = `public:homeData:${cityId || 'default'}:${lat || '0'}:${lng || '0'}`;
    const cached = apiCache.get(cacheKey);
    return !cached;
  });

  // Handle scroll separately (only when needed)
  useEffect(() => {
    if (location.state?.scrollToTop) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      window.history.replaceState({}, '', location.pathname);
    }
  }, [location.state?.scrollToTop, location.pathname]);

  const [selectedCategory, setSelectedCategory] = useState(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [comingSoonCategory, setComingSoonCategory] = useState(null);

  // Lock background scroll when coming soon modal is open
  useEffect(() => {
    if (comingSoonCategory) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };
  }, [comingSoonCategory]);
  const [groupCategorySheet, setGroupCategorySheet] = useState({ open: false, category: null });
  const [currentStackIndex, setCurrentStackIndex] = useState(0);
  const [pastServices, setPastServices] = useState([]);
  const [pastServicesLoading, setPastServicesLoading] = useState(false);

  const orderAgainRef = useRef(null);
  const [showOrderAgainLeft, setShowOrderAgainLeft] = useState(false);
  const [showOrderAgainRight, setShowOrderAgainRight] = useState(true);

  const handleOrderAgainScroll = () => {
    if (orderAgainRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = orderAgainRef.current;
      setShowOrderAgainLeft(scrollLeft > 10);
      setShowOrderAgainRight(scrollLeft < scrollWidth - clientWidth - 5);
    }
  };

  const scrollOrderAgain = (direction) => {
    if (orderAgainRef.current) {
      const card = orderAgainRef.current.children[0];
      if (card) {
        const cardWidth = card.offsetWidth;
        const gap = 16;
        orderAgainRef.current.scrollBy({ left: direction * (cardWidth + gap), behavior: 'smooth' });
      }
    }
  };

  useEffect(() => {
    handleOrderAgainScroll();
    window.addEventListener('resize', handleOrderAgainScroll);
    return () => window.removeEventListener('resize', handleOrderAgainScroll);
  }, [pastServices]);

  const upcomingCategories = categories.filter(c => c.status === 'coming_soon');

  // Reset currentStackIndex if it goes out of bounds when categories change
  useEffect(() => {
    if (currentStackIndex >= upcomingCategories.length) {
      setCurrentStackIndex(0);
    }
  }, [upcomingCategories.length, currentStackIndex]);

  // Fetch categories and home content on mount (and when city changes). Pulled out of the
  // effect below so the pull-to-refresh handler can call the exact same fetch on demand instead
  // of duplicating this logic — see handleRefresh.
  const fetchData = async () => {
    try {
      const zoneId = localStorage.getItem('user_zone_id');
      const cityId = currentCity?._id || currentCity?.id || localStorage.getItem('selectedCityId');
      const lat = localStorage.getItem('user_lat');
      const lng = localStorage.getItem('user_lng');
      const cacheKey = `public:homeData:${zoneId || 'default'}:${lat || '0'}:${lng || '0'}`;
      const hasCached = apiCache.get(cacheKey);

      if (!hasCached) {
        setLoading(true);
      }

      const [response, homeContentRes] = await Promise.all([
        publicCatalogService.getCategories(zoneId),
        publicCatalogService.getHomeContent(cityId, zoneId).catch(() => ({ success: false }))
      ]);

      if (response.success) {
        // Check if user is outside all zones or in Coming Soon mode
        if (response.outsideZone || response.isComingSoonMode) {
          setOutsideZone(true);
          setIsComingSoonMode(!!response.isComingSoonMode);
          setCategories([]);
          setHomeContent(null);
          setOfferBanners([]);
          if (response.isComingSoonMode) {
            localStorage.setItem('user_zone_coming_soon', 'true');
          } else {
            localStorage.removeItem('user_zone_coming_soon');
          }
          if (response.nearestZone) {
            setNearestZoneInfo(response.nearestZone);
            localStorage.setItem('nearest_zone_info', JSON.stringify(response.nearestZone));
          } else {
            const storedNearest = localStorage.getItem('nearest_zone_info');
            if (storedNearest) {
              try { setNearestZoneInfo(JSON.parse(storedNearest)); } catch (e) { }
            }
          }
          setLoading(false);
          return;
        }

        setOutsideZone(false);
        setIsComingSoonMode(false);
        localStorage.removeItem('user_zone_coming_soon');
        if (response.categories) {
          const mappedCategories = response.categories.map(cat => ({
            id: cat.id,
            title: cat.title,
            slug: cat.slug,
            icon: toAssetUrl(cat.icon),
            hasSaleBadge: cat.hasSaleBadge,
            badge: cat.badge,
            categoryType: cat.categoryType || 'service',
            status: cat.status || 'active',
            interestedCount: cat.interestedCount || 0,
            isInterested: cat.isInterested || false,
            isGroupCategory: cat.isGroupCategory || false,
            mappedCategories: (cat.mappedCategories || []).map(mc => ({
              id: mc.id,
              title: mc.title,
              slug: mc.slug,
              status: mc.status || 'active',
              icon: toAssetUrl(mc.icon)
            }))
          }));
          setCategories(mappedCategories);
        }
      }

      if (homeContentRes && homeContentRes.success && homeContentRes.homeContent) {
        setHomeContent(homeContentRes.homeContent);
      }

      // The page is ready now — product brands load in the background instead of holding the
      // whole home screen (the brands call can be the slowest one).
      setLoading(false);
      publicCatalogService.getBrands({ cityId })
        .then((brandsRes) => {
          if (brandsRes?.success) setProductBrands(brandsRes.brands.filter(b => b.type === 'product'));
        })
        .catch(() => { });
    } catch (error) {
      setLoading(false);
    }
  };

  const fetchBanners = async () => {
    try {
      const response = await userBannerService.getActiveBanners();
      if (response.success) {
        setOfferBanners(response.data);
      }
    } catch (error) {
      console.error('Error fetching banners:', error);
    }
  };

  const fetchImageBoxes = async () => {
    try {
      const response = await userImageBoxService.getActive();
      setImageBoxes(response.success && Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error('Error fetching image boxes:', error);
      setImageBoxes([]);
    }
  };

  const fetchPromos = async () => {
    try {
      const response = await promoService.getActivePromos({
        lat: localStorage.getItem('user_lat'),
        lng: localStorage.getItem('user_lng'),
      });
      if (response.success && Array.isArray(response.data)) {
        setActivePromos(response.data);
      }
    } catch (error) {
      console.error('Error fetching active promos:', error);
    }
  };

  useEffect(() => {
    fetchData();
    fetchBanners();
    fetchImageBoxes();
    fetchPromos();
  }, [currentCity?._id || currentCity?.id]);
  // Fetch user bookings for "Order Again" section (highly optimized). Also pulled out of the
  // effect so handleRefresh can re-run it directly.
  const fetchPastOrders = async () => {
    try {
      const token = localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken');
      if (!token) return;
      setPastServicesLoading(true);
      const res = await bookingService.getPastServices();
      if (res.success && Array.isArray(res.data)) {
        const mapped = res.data.map(item => ({
          ...item,
          image: toAssetUrl(item.image)
        }));
        setPastServices(mapped);
      }
    } catch (err) {
      console.error("Failed to fetch past services for Order Again:", err);
    } finally {
      setPastServicesLoading(false);
    }
  };

  useEffect(() => {
    fetchPastOrders();
  }, []);

  // Pull-to-refresh — re-runs every fetch this screen makes on mount (categories, home content,
  // brands, banners, promos, past orders, pending painting quotes, active booking). apiCache.clear()
  // first so fetchData doesn't just re-serve what's already cached (see the `hasCached` check
  // inside it) — a manual refresh should always hit the network, not silently no-op.
  const handleRefresh = useCallback(async () => {
    apiCache.clear();
    await Promise.all([
      fetchData(),
      fetchBanners(),
      fetchPromos(),
      fetchPastOrders(),
      fetchPendingQuotes(),
      fetchActiveBooking()
    ]);
  }, [currentCity?._id, currentCity?.id]);

  // Open category modal from navigation state (e.g. from Cart 'Add Services')
  useEffect(() => {
    if (!loading && categories.length > 0 && (location.state?.openCategoryId || location.state?.openCategoryName)) {
      const targetId = location.state.openCategoryId;
      const targetName = location.state.openCategoryName;

      const cat = categories.find(c =>
        (targetId && (c.id === targetId || c._id === targetId)) ||
        (targetName && c.title === targetName)
      );

      if (cat) {
        handleCategoryClick(cat);
        // Clear state to prevent reopening on subsequent renders/refreshes
        window.history.replaceState({}, '', location.pathname);
      }
    }
  }, [loading, categories, location.state]);

  const handleSearch = (query) => {
    // Navigate to search results page
  };

  const handleCategoryClick = (category) => {
    if (!category) return;
    if (category.status === 'coming_soon') {
      setComingSoonCategory(category);
      return;
    }

    const isInteriorCategory = (cat) => {
      if (!cat) return false;
      const slug = (cat.slug || '').toLowerCase();
      const title = (cat.title || '').toLowerCase();
      const template = (cat.templateCode || cat.type || '').toUpperCase();
      return (
        slug === 'interior' ||
        slug === 'interior-service' ||
        slug === 'interior-services' ||
        slug.includes('interior') ||
        title.includes('interior') ||
        template === 'IMAGE_CONSULTANT'
      );
    };

    // If this is a group category:
    // If it contains only 1 category, navigate directly without showing any popup modal (not even for a fraction of a second)
    if (category.isGroupCategory) {
      const mapped = Array.isArray(category.mappedCategories) ? category.mappedCategories : [];
      if (mapped.length === 1) {
        const singleCat = mapped[0];
        const matchedCat = categories.find(c =>
          (c.id && singleCat.id && String(c.id) === String(singleCat.id)) ||
          (c._id && singleCat._id && String(c._id) === String(singleCat._id)) ||
          (c.slug && singleCat.slug && c.slug === singleCat.slug)
        );
        const targetCategory = matchedCat || singleCat;
        if (targetCategory.status === 'coming_soon') {
          setComingSoonCategory(targetCategory);
          return;
        }
        if (isInteriorCategory(targetCategory)) {
          navigate('/user/interior');
          return;
        }
        navigate(`/user/category/${targetCategory.slug || targetCategory.id}`, { state: { category: targetCategory } });
        return;
      }
      // If it contains multiple categories (or 0), open the bottom sheet modal
      setGroupCategorySheet({ open: true, category });
      return;
    }

    if (isInteriorCategory(category)) {
      navigate('/user/interior');
      return;
    }

    navigate(`/user/category/${category.slug || category.id}`, { state: { category } });
  };

  const handlePromoClick = (promo) => {
    if (promo.targetCategoryId) {
      const cat = categories.find(c => (c.id === promo.targetCategoryId || c._id === promo.targetCategoryId));
      if (cat) {
        handleCategoryClick(cat);
        return;
      }
    }
    if (promo.route && !promo.slug) {
      if (promo.scrollToSection) {
        navigate(promo.route, {
          state: { scrollToSection: promo.scrollToSection }
        });
      } else {
        navigate(promo.route);
      }
    }
  };

  const handleServiceClick = (service) => {
    if (!service) return;

    // 0. If a specific service is targeted by targetServiceId
    if (service.targetServiceId) {
      navigate(`/user/service/${service.targetServiceId}`);
      return;
    }

    // 1. If a specific service is targeted by slug
    if (service.slug) {
      // Check if this slug actually refers to a category rather than a service
      // (only when targetCategoryId is not specified and slug matches a category)
      const matchedCat = categories.find(c => c.slug === service.slug || String(c.id || c._id) === String(service.slug));
      if (matchedCat && !service.targetCategoryId) {
        handleCategoryClick(matchedCat);
        return;
      }
      navigate(`/user/service/${service.slug}`);
      return;
    }

    // 2. Try resolving by targetCategoryId (when no service slug/ID is selected)
    if (service.targetCategoryId) {
      const targetIdStr = String(service.targetCategoryId);
      const cat = categories.find(c => String(c.id || c._id) === targetIdStr);
      if (cat) {
        handleCategoryClick(cat);
        return;
      } else {
        navigate(`/user/category/${targetIdStr}`);
        return;
      }
    }

    // 3. Fallback to service details page
    if (service.id) {
      navigate(`/user/service/${service.id}`);
    }
  };

  const handleAddClick = async (service) => {
    try {
      if (service.targetCategoryId) {
        const cat = categories.find(c => c.id === service.targetCategoryId);
        if (cat) {
          handleCategoryClick(cat);
          return;
        }
      }

      if (service.serviceId && service.categoryId) {
        const cartItemData = {
          serviceId: service.serviceId,
          categoryId: service.categoryId,
          title: service.title,
          description: service.subtitle || service.description || '',
          icon: service.image || '',
          category: service.category || 'Service',
          price: parseInt(service.price?.toString().replace(/,/g, '') || 0),
          originalPrice: service.originalPrice ? parseInt(service.originalPrice.toString().replace(/,/g, '')) : null,
          unitPrice: parseInt(service.price?.toString().replace(/,/g, '') || 0),
          serviceCount: 1,
          rating: service.rating || null,
          reviews: service.reviews || null,
          vendorId: service.vendorId || null,
          sectionId: service.sectionId || null // VITAL: Added for plan benefits
        };

        const response = await addToCart(cartItemData);
        if (response.success) {
          toast.success(`${service.title} added to cart!`);
          navigate('/user/cart');
        } else {
          toast.error(response.message || 'Failed to add to cart');
        }
      } else {
        const isCat = service.slug ? categories.find(c => c.slug === service.slug || c.id === service.slug) : null;
        if (isCat) {
          handleCategoryClick(isCat);
        } else if (service.targetCategoryId) {
          const cat = categories.find(c => (c.id === service.targetCategoryId || c._id === service.targetCategoryId));
          if (cat) {
            handleCategoryClick(cat);
          } else {
            toast.error('Unable to add this service to cart.');
          }
        } else {
          toast.error('Unable to add this service to cart.');
        }
      }
    } catch (error) {
      toast.error('Failed to add to cart. Please try again.');
    }
  };

  const handleReferClick = () => {
    navigate('/user/rewards');
  };

  const handleLocationClick = () => {
    navigate('/user/select-location');
  };

  const triggerLocalNotification = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration) {
          registration.showNotification("🔔 Test Push Notification", {
            body: "This is a local test notification demonstrating that your browser channel works!",
            icon: "/vite.svg",
            vibrate: [200, 100, 200],
            data: {
              link: '/'
            }
          });
          return;
        }
      }

      new Notification("🔔 Test Push Notification", {
        body: "This is a local test notification demonstrating that your browser channel works!",
        icon: "/vite.svg"
      });
    } catch (err) {
      console.error('Local notification failed:', err);
    }
  };

  const handleTestPushNotification = async () => {
    try {
      toast.loading('Initializing notification service...', { id: 'push-test' });

      const token = await registerFCMToken('user', true);
      if (!token) {
        toast.error('Failed to get notification token. Please allow notifications.', { id: 'push-test' });
        return;
      }

      toast.loading('Sending test push from server...', { id: 'push-test' });

      const authToken = localStorage.getItem('accessToken') || sessionStorage.getItem('accessToken');
      if (!authToken) {
        toast.error('Please login first to test server push notifications. Triggering local fallback...', { id: 'push-test', duration: 4000 });
        triggerLocalNotification();
        return;
      }

      const baseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';
      const response = await fetch(`${baseUrl}/users/fcm-tokens/test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        }
      });

      const result = await response.json();

      if (response.ok && result.success) {
        toast.success('Test push sent! Check your notification tray.', { id: 'push-test' });
      } else {
        console.warn('Backend push notification failed or credentials not configured. Triggering local fallback...', result);
        toast.success('Triggering local fallback push...', { id: 'push-test' });
        triggerLocalNotification();
      }
    } catch (error) {
      console.error('Error testing push notification:', error);
      toast.success('Triggering local fallback push...', { id: 'push-test' });
      triggerLocalNotification();
    }
  };

  // Animation Variants
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
        delayChildren: 0.1
      }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: -20 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        type: "spring",
        stiffness: 100,
        damping: 15
      }
    }
  };

  if (loading) {
    return <LogoLoader />;
  }

  // Full-screen "Not in Zone" UI — handles both Coming Soon poster mode and Original out-of-service UI
  if (outsideZone) {
    if (isComingSoonMode) {
      // Coming Soon Poster View (Set by Admin coming soon toggle)
      return (
        <div className="min-h-screen w-full bg-gradient-to-b from-[#f8fbff] via-[#f3f8fe] to-[#eaf3fd] flex flex-col justify-between relative overflow-x-hidden z-40">
          {/* Top Header */}
          <motion.div
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="sticky top-0 z-50 w-full backdrop-blur-md bg-white/90 border-b border-blue-100/80 shadow-xs"
          >
            <Header
              location={address}
              onLocationClick={handleLocationClick}
              onSearchClick={() => setIsSearchOpen(true)}
              categories={[]}
            />
          </motion.div>

          {/* Desktop View Layout (md:flex) */}
          <div className="hidden md:flex flex-1 items-center justify-center py-12 px-8 max-w-6xl mx-auto w-full gap-12 z-10">
            {/* Left Text & Call-To-Action */}
            <div className="flex-1 space-y-6 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-100/80 border border-blue-200 text-blue-800 text-xs font-bold uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
                Coming Soon
              </div>

              <h1 className="text-4xl lg:text-5xl font-extrabold text-blue-950 tracking-tight leading-tight">
                Coming Soon to Your City
              </h1>

              <p className="text-base text-gray-600 leading-relaxed font-medium">
                We're working hard to bring trusted, professional home services closer to your doorstep. Stay tuned or change location to explore available services.
              </p>

              {nearestZoneInfo && (
                <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-blue-200 shadow-sm text-xs font-semibold text-gray-800">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-ping" />
                  Nearest active zone: <span className="text-blue-600 font-bold">{nearestZoneInfo.name}</span>
                  <span className="text-gray-500 font-normal">({nearestZoneInfo.distanceKm} km away)</span>
                </div>
              )}

              <div className="pt-2">
                <motion.button
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={handleLocationClick}
                  className="px-8 py-4 text-white rounded-2xl font-bold shadow-xl shadow-blue-700/25 transition-all text-base flex items-center justify-center gap-2.5 cursor-pointer bg-gradient-to-r from-blue-700 via-indigo-600 to-purple-600 hover:brightness-110"
                >
                  📍 Change Location
                </motion.button>
              </div>
            </div>

            {/* Right Poster Card */}
            <div className="flex-1 flex justify-center max-w-md">
              <div className="relative w-full rounded-3xl overflow-hidden shadow-2xl border border-blue-100 bg-white p-2">
                <img
                  src="/assets/images/coming-soon-city.png"
                  alt="Coming Soon to Your City - Doormeets"
                  className="w-full h-auto object-contain rounded-2xl"
                />
              </div>
            </div>
          </div>

          {/* Mobile View Layout (md:hidden) */}
          <div className="md:hidden flex-1 relative w-full h-[calc(100dvh-120px)] overflow-hidden">
            <motion.button
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.95 }}
              onClick={handleLocationClick}
              className="absolute top-3 right-3 z-30 px-3.5 py-1.5 bg-gradient-to-r from-blue-700 to-indigo-600 text-white font-bold text-xs rounded-full shadow-lg border border-white/40 flex items-center gap-1.5 cursor-pointer hover:brightness-110"
            >
              📍 Change Location
            </motion.button>

            <img
              src="/assets/images/coming-soon-city.png"
              alt="Coming Soon to Your City - Doormeets"
              className="absolute top-[5px] left-0 right-0 bottom-0 w-full h-[calc(100%-5px)] object-cover object-top z-0"
            />
          </div>

          <BottomNav />
        </div>
      );
    }

    // Original Clean Out-of-Service Page (Deactivated / General Out-of-zone location)
    return (
      <div className="min-h-screen w-full bg-gradient-to-b from-slate-50 via-white to-blue-50/30 flex flex-col justify-between relative overflow-x-hidden z-40">
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="sticky top-0 z-50 w-full backdrop-blur-md bg-white/90 border-b border-slate-100 shadow-xs"
        >
          <Header
            location={address}
            onLocationClick={handleLocationClick}
            onSearchClick={() => setIsSearchOpen(true)}
            categories={[]}
          />
        </motion.div>

        <div className="flex-1 flex flex-col items-center justify-center pt-12 pb-20 px-6 text-center max-w-lg mx-auto w-full">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-24 h-24 bg-red-50 border border-red-100 rounded-3xl flex items-center justify-center mb-6 shadow-sm relative"
          >
            <span className="w-4 h-4 rounded-full bg-red-400/30 animate-ping absolute" />
            <svg className="w-12 h-12 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M3 3l18 18" />
            </svg>
          </motion.div>

          <motion.h2
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="text-2xl md:text-3xl font-extrabold text-slate-900 mb-3 tracking-tight"
          >
            You are not in a service zone
          </motion.h2>

          <motion.p
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.15 }}
            className="text-sm text-slate-500 max-w-sm mx-auto mb-6 leading-relaxed font-medium"
          >
            Our doorstep home services are currently not available at your selected location. Please change your address to explore available services in active zones.
          </motion.p>

          {nearestZoneInfo && (
            <motion.div
              initial={{ y: 10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="mb-8 px-4 py-3 bg-blue-50/80 border border-blue-100 rounded-2xl text-xs font-semibold text-slate-700 flex items-center gap-2"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse" />
              <span>Nearest active zone: <strong className="text-blue-700">{nearestZoneInfo.name}</strong> ({nearestZoneInfo.distanceKm} km away)</span>
            </motion.div>
          )}

          <motion.button
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.25 }}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={handleLocationClick}
            className="px-8 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg shadow-blue-500/25 transition-all text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            📍 Change Location
          </motion.button>
        </div>

        <BottomNav />
      </div>
    );
  }

  return (
    <div className="w-full relative" style={{ backgroundColor: 'var(--background)' }}>
      {/* Group Category Bottom Sheet */}
      <GroupCategoryBottomSheet
        isOpen={groupCategorySheet.open}
        onClose={() => setGroupCategorySheet({ open: false, category: null })}
        category={groupCategorySheet.category}
        onCategoryClick={(childCat) => handleCategoryClick(childCat)}
      />
      {/* Refined Premium Background */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <div className="absolute inset-0"
          style={{
            background: 'var(--background)'
          }}
        />
        {/* Elegant Dot Grid Pattern */}
        <div className="absolute inset-0 opacity-[0.02]"
          style={{
            backgroundImage: `radial-gradient(${themeColors?.brand?.teal || '#B33A35'} 0.8px, transparent 0.8px)`,
            backgroundSize: '32px 32px'
          }}
        />
      </div>

      <motion.div
        className="relative z-10"
        initial="hidden"
        animate="visible"
        variants={containerVariants}
      >
        <motion.div
          variants={itemVariants}
          className="backdrop-blur-xl fixed top-0 left-0 right-0 z-50 border-b shadow-[0_1px_0px_rgba(255,255,255,0.04)] transition-all duration-300 w-full"
          style={{ backgroundColor: 'var(--background)', borderBottomColor: 'var(--border)' }}
        >
          <Header
            location={address}
            onLocationClick={handleLocationClick}
            onSearchClick={() => setIsSearchOpen(true)}
            categories={categories}
          />
        </motion.div>

        <main className="pt-[66px] md:pt-[80px] space-y-4 md:space-y-10 max-w-[1600px] mx-auto w-full px-0 md:px-12">
          <PullToRefresh onRefresh={handleRefresh} disabled={!isLocationSupported}>
            {!isLocationSupported ? (
              <div className="flex flex-col items-center justify-center pt-20 pb-10 px-6 text-center min-h-[60vh]">
                <div className="w-24 h-24 bg-red-50 rounded-full flex items-center justify-center mb-6">
                  <svg className="w-12 h-12 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 3l18 18" />
                  </svg>
                </div>
                <h2 className="text-xl font-bold text-gray-900 mb-2">
                  Not service available in your city
                </h2>
                <p className="text-gray-500 max-w-xs mx-auto mb-8 font-medium">
                  Please fast! We are coming soon.
                </p>
                <button
                  onClick={() => setIsAddressModalOpen(true)}
                  className="px-6 py-3 bg-primary-600 text-white rounded-xl font-semibold shadow-md hover:bg-primary-700 transition-all font-bold"
                  style={{ backgroundColor: '#2874f0' }}
                >
                  Change Location
                </button>
              </div>
            ) : (
              <>
                {/* Active Booking Card */}
                {activeBooking && (
                  <motion.div
                    variants={itemVariants}
                    onClick={() => navigate(`/user/booking/${activeBooking._id || activeBooking.id}`)}
                    className="mx-3 md:mx-5 mb-4 max-w-lg lg:max-w-2xl md:mx-auto bg-white rounded-xl p-4 shadow-2xs border border-gray-200 flex items-center justify-between cursor-pointer hover:border-gray-300 transition-all"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#B33A35]/10 flex items-center justify-center shrink-0">
                        <svg className="w-5 h-5 text-[#B33A35]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                          <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01" />
                        </svg>
                      </div>
                      <div>
                        <p className="text-xs font-bold text-gray-800">
                          {activeBooking.serviceName || 'Active Booking'}
                        </p>
                        <p className="text-[10px] text-gray-500 font-medium mt-0.5 flex items-center gap-1.5">
                          <span>Status:</span>
                          <span className="text-[#B33A35] font-bold capitalize bg-[#B33A35]/5 px-1.5 py-0.2 rounded text-[8px]">
                            {activeBooking.status?.toLowerCase().replace(/_/g, ' ')}
                          </span>
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate('/user/bookings');
                      }}
                      className="text-xs font-bold text-[#B33A35] hover:opacity-80 transition-opacity cursor-pointer shrink-0"
                    >
                      View Bookings
                    </button>
                  </motion.div>
                )}

                {/* Painting work waiting on the customer: pay the advance / give the completion code / pay the balance */}
                {jobsToPay.length > 0 && (
                  <motion.div variants={itemVariants} className="px-3 md:px-5 max-w-lg lg:max-w-2xl mx-auto w-full space-y-3">
                    <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>🎨 Your Painting Work</h3>
                    {jobsToPay.map((job) => <PaintingJobCard key={job._id} job={job} onChanged={fetchPendingQuotes} />)}
                  </motion.div>
                )}

                {/* Painting Quote Approval Section */}
                {pendingQuotes.length > 0 && (
                  <motion.div variants={itemVariants} className="px-3 md:px-5 max-w-lg lg:max-w-2xl mx-auto w-full">
                    <h3 className="text-sm font-bold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                      <span className="w-2.5 h-2.5 bg-orange-500 rounded-full animate-ping" />
                      🎨 Painting Quotes Awaiting Your Approval
                    </h3>
                    {pendingQuotes.map(consultation => (
                      <QuoteApproval
                        key={consultation._id}
                        consultation={consultation}
                        onActionComplete={fetchPendingQuotes}
                      />
                    ))}
                  </motion.div>
                )}

                {(() => {
                  let order = homeContent?.sectionOrder && homeContent.sectionOrder.length > 0 ? [...homeContent.sectionOrder] : [
                    'banners',
                    'promos',
                    'trustItems',
                    'categories',
                    'popularServices',
                    'upcomingCategories',
                    'orderAgain',
                    'featuredSections',
                    'curated',
                    'noteworthy',
                    'booked',
                    'ctaBanner',
                    'categorySections',
                    'bottomSection'
                  ];
                  if (!order.includes('howItWorks')) {
                    const idx = order.indexOf('categorySections');
                    if (idx !== -1) order.splice(idx, 0, 'howItWorks');
                    else order.push('howItWorks');
                  }
                  if (!order.includes('bottomSection')) {
                    order.push('bottomSection');
                  }
                  return order;
                })().map((sectionKey) => {
                  switch (sectionKey) {
                    case 'banners':
                      return (
                        homeContent?.isBannersVisible !== false && (
                          <div key="banners" className="md:hidden">
                            <OfferBannerSlider
                              banners={
                                (offerBanners && offerBanners.length > 0
                                  ? offerBanners
                                  : (homeContent?.banners || [])
                                ).map(b => ({
                                  ...b,
                                  imageUrl: toAssetUrl(b.imageUrl),
                                  link: b.link || '',
                                  targetCategoryId: b.targetCategoryId || b.categoryId,
                                  slug: b.slug,
                                  scrollToSection: b.scrollToSection
                                }))
                              }
                            />
                          </div>
                        )
                      );
                    case 'promos':
                      return null;
                    case 'trustItems':
                      return (
                        homeContent?.trustItems && homeContent.trustItems.length > 0 && (
                          <motion.section key="trustItems" variants={itemVariants}>
                            <Suspense fallback={<div className="h-10 bg-gray-50 animate-pulse rounded-xl mx-4 my-2" />}>
                              <TrustSection items={homeContent.trustItems} title={homeContent?.sectionHeaders?.trustTitle} />
                            </Suspense>
                          </motion.section>
                        )
                      );
                    case 'categories':
                      return (
                        homeContent?.isCategoriesVisible !== false && (
                          <React.Fragment key="categories">
                            {/* Service Categories + Banner side-by-side on desktop/tablet */}
                            <motion.section
                              variants={itemVariants}
                              className="relative overflow-hidden"
                              style={{ backgroundColor: 'var(--background)' }}
                            >
                              {/* Mobile: categories full-width (unchanged) */}
                              <div className="block md:hidden">
                                <ServiceCategories
                                  categories={
                                    categories.some(c => c.categoryType === 'service' && c.isGroupCategory)
                                      ? categories.filter(c => c.categoryType === 'service' && c.isGroupCategory)
                                      : categories.filter(c => c.categoryType === 'service')
                                  }
                                  onCategoryClick={handleCategoryClick}
                                  title={homeContent?.sectionHeaders?.sectionsTitle || "Categories"}
                                  subtitle="Premium Home Services"
                                  showSeeAll={false}
                                  onSeeAllClick={() => navigate('/user/categories')}
                                />
                              </div>

                              {/* Desktop/Tablet: heading above both columns */}
                              <div className="hidden md:flex items-center gap-3 px-5 mb-4 mt-6">
                                <h2
                                  className="text-[22px] font-extrabold tracking-tight leading-[1.2]"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {homeContent?.sectionHeaders?.sectionsTitle || "Categories"}
                                </h2>
                              </div>

                              {/* Desktop/Tablet: 2-column — categories left, banner right */}
                              <div className="hidden md:block px-5 pb-6">
                                <div className="relative">
                                  {/* Left: Categories — determines the section height */}
                                  <div className="w-[480px] lg:w-[520px]">
                                    <div className="grid grid-cols-3 gap-x-4 gap-y-5">
                                      {(
                                        categories.some(c => c.categoryType === 'service' && c.isGroupCategory)
                                          ? categories.filter(c => c.categoryType === 'service' && c.isGroupCategory)
                                          : categories.filter(c => c.categoryType === 'service')
                                      )
                                        .map((category, index) => {
                                          const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
                                          const cardColors = isDark ? [
                                            { bg: 'rgba(253,230,0,0.08)', text: '#FDE68A' },
                                            { bg: 'rgba(168,85,247,0.08)', text: '#C084FC' },
                                            { bg: 'rgba(244,63,94,0.08)', text: '#FDA4AF' },
                                            { bg: 'rgba(239,68,68,0.08)', text: '#FCA5A5' },
                                            { bg: 'rgba(34,197,94,0.08)', text: '#86EFAC' },
                                            { bg: 'rgba(14,165,233,0.08)', text: '#7DD3FC' },
                                            { bg: 'rgba(99,102,241,0.08)', text: '#A5B4FC' },
                                            { bg: 'rgba(245,158,11,0.08)', text: '#FCD34D' },
                                            { bg: 'rgba(59,130,246,0.08)', text: '#93C5FD' },
                                          ] : [
                                            { bg: '#FEFBE8', text: '#854D0E' },
                                            { bg: '#FAE8FF', text: '#86198F' },
                                            { bg: '#FFE4E6', text: '#9F1239' },
                                            { bg: '#FFF1F2', text: '#991B1B' },
                                            { bg: '#F0FDF4', text: '#166534' },
                                            { bg: '#E0F2FE', text: '#075985' },
                                            { bg: '#EEF2FF', text: '#3730A3' },
                                            { bg: '#FEF3C7', text: '#92400E' },
                                            { bg: '#EFF6FF', text: '#1E40AF' },
                                          ];
                                          const colorScheme = cardColors[index % cardColors.length];
                                          return (
                                            <div
                                              key={category.id || index}
                                              onClick={() => handleCategoryClick(category)}
                                              className="flex flex-col items-center gap-2 cursor-pointer active:scale-95 transition-all duration-200 group w-full"
                                            >
                                              <div
                                                className="w-full aspect-square rounded-md overflow-hidden relative shadow-[0_2px_8px_rgba(0,0,0,0.06)] group-hover:scale-[1.02] transition-transform duration-200"
                                                style={{ backgroundColor: colorScheme.bg }}
                                              >
                                                {category.icon || category.image ? (
                                                  <img
                                                    src={toAssetUrl(category.icon || category.image)}
                                                    alt={category.title}
                                                    className="w-full h-full object-cover contrast-[1.02] brightness-[1.01]"
                                                    onError={e => { e.target.style.display = 'none'; }}
                                                  />
                                                ) : (
                                                  <div className="w-full h-full flex items-center justify-center">
                                                    <svg className="w-10 h-10" fill="none" stroke={colorScheme.text} viewBox="0 0 24 24" strokeWidth="2.2">
                                                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                                                    </svg>
                                                  </div>
                                                )}
                                              </div>
                                              <span
                                                className="text-[12px] font-medium text-center leading-snug line-clamp-2 w-full px-1"
                                                style={{ color: 'var(--text-primary)' }}
                                              >
                                                {category.title}
                                              </span>
                                            </div>
                                          );
                                        })
                                      }
                                    </div>
                                  </div>

                                  {/* Right: Banner — absolutely positioned, always matches categories height */}
                                  {((offerBanners && offerBanners.length > 0) || (homeContent?.banners && homeContent.banners.length > 0)) && (
                                    <div className="absolute top-0 bottom-0 right-0 left-[496px] lg:left-[536px] overflow-hidden rounded-md">
                                      <OfferBannerSlider
                                        noPadding
                                        banners={
                                          (offerBanners && offerBanners.length > 0
                                            ? offerBanners
                                            : (homeContent?.banners || [])
                                          ).map(b => ({
                                            ...b,
                                            imageUrl: toAssetUrl(b.imageUrl),
                                            link: b.link || '',
                                            targetCategoryId: b.targetCategoryId || b.categoryId,
                                            slug: b.slug,
                                            scrollToSection: b.scrollToSection
                                          }))
                                        }
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>
                            </motion.section>

                            {/* Image boxes — admin-uploaded image tiles, each opening its assigned
                                category; shown only in the zones the admin switched them on for. */}
                            {!outsideZone && imageBoxes.length > 0 && (
                              <section
                                className="px-4 md:px-5 pb-6"
                                style={{ backgroundColor: 'var(--background)' }}
                              >
                                <div className="grid grid-cols-3 gap-x-4 gap-y-5 md:w-[480px] lg:w-[520px]">
                                  {imageBoxes.map((box) => {
                                    const matched = categories.find(c => String(c.id || c._id) === String(box.category?.id || box.category?._id || box.categoryId));
                                    const target = matched || box.category;

                                    const handleBoxClick = () => {
                                      const boxTitle = (box.title || '').toLowerCase().trim();
                                      const catTitle = (target?.title || '').toLowerCase().trim();
                                      const catSlug = (target?.slug || '').toLowerCase().trim();

                                      if (
                                        boxTitle.includes('interior') ||
                                        catTitle.includes('interior') ||
                                        catSlug.includes('interior') ||
                                        target?.templateCode === 'IMAGE_CONSULTANT' ||
                                        target?.type === 'IMAGE_CONSULTANT'
                                      ) {
                                        navigate('/user/interior');
                                        return;
                                      }

                                      handleCategoryClick(target);
                                    };

                                    return (
                                      <div
                                        key={box.id || box._id}
                                        onClick={handleBoxClick}
                                        className="flex flex-col items-center gap-2 cursor-pointer active:scale-95 transition-all duration-200 group w-full"
                                      >
                                        <div className="w-full aspect-square rounded-md overflow-hidden relative shadow-[0_2px_8px_rgba(0,0,0,0.06)] group-hover:scale-[1.02] transition-transform duration-200 bg-gray-100">
                                          <img
                                            src={toAssetUrl(box.imageUrl)}
                                            alt={box.title || box.category?.title}
                                            className="w-full h-full object-cover"
                                            onError={e => { e.target.style.display = 'none'; }}
                                          />
                                        </div>
                                        {box.title && (
                                          <span
                                            className="text-[12px] font-medium text-center leading-snug line-clamp-2 w-full px-1"
                                            style={{ color: 'var(--text-primary)' }}
                                          >
                                            {box.title}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </section>
                            )}

                            {/* Products & Materials Section */}
                            {categories.some(c => c.categoryType === 'product') && (
                              <motion.section
                                variants={itemVariants}
                                className="relative overflow-hidden"
                                style={{ backgroundColor: 'var(--background)' }}
                              >
                                <ServiceCategories
                                  categories={categories.filter(c => c.categoryType === 'product' && c.status !== 'coming_soon')}
                                  onCategoryClick={handleCategoryClick}
                                  title="Products & Materials"
                                  subtitle="Quality building materials"
                                  onSeeAllClick={() => navigate('/user/categories')}
                                />
                              </motion.section>
                            )}
                          </React.Fragment>
                        )
                      );
                    case 'popularServices':
                      return (
                        homeContent?.isPopularServicesVisible !== false &&
                        Array.isArray(homeContent?.popularServices) &&
                        homeContent.popularServices.length > 0 && (
                          <motion.div key="popularServices" variants={itemVariants}>
                            <ServiceSectionWithRating
                              title="Popular services"
                              subtitle="Most demanded home services"
                              compact={true}
                              services={homeContent.popularServices.map((service, index) => ({
                                id: service.id || service._id || index,
                                serviceId: service.serviceId || service.id || service._id,
                                categoryId: service.categoryId,
                                title: service.title,
                                rating: service.rating || null,
                                reviews: service.reviews || null,
                                price: service.price,
                                originalPrice: service.originalPrice,
                                discount: service.discount,
                                image: toAssetUrl(service.image),
                                slug: service.slug
                              }))}
                              onServiceClick={(service) => {
                                if (service.categoryId) {
                                  const cat = categories.find(c => c.id === service.categoryId);
                                  if (cat) handleCategoryClick(cat);
                                } else {
                                  navigate('/user/categories');
                                }
                              }}
                              onAddClick={handleAddClick}
                            />
                          </motion.div>
                        )
                      );
                    case 'upcomingCategories':
                      return null;
                    case 'orderAgain':
                      return null;
                    case 'featuredSections':
                      return (
                        homeContent?.isFeaturedSectionsVisible !== false &&
                        Array.isArray(homeContent?.featuredSections) &&
                        homeContent.featuredSections.length > 0 &&
                        homeContent.featuredSections
                          .filter(section => Array.isArray(section.items) && section.items.length > 0)
                          .map((section, idx) => (
                            <motion.div key={`featured-${idx}`} variants={itemVariants}>
                              <FeaturedSection section={section} />
                            </motion.div>
                          ))
                      );
                    case 'curated':
                      return (
                        homeContent?.isCuratedVisible !== false && (
                          <motion.div key="curated" variants={itemVariants}>
                            <Suspense fallback={<div className="h-40 bg-gray-50 animate-pulse rounded-xl mx-4" />}>
                              <CuratedServices
                                title={homeContent?.sectionHeaders?.curatedTitle}
                                subtitle={homeContent?.sectionHeaders?.curatedSubtitle}
                                services={(homeContent?.curated || []).sort((a, b) => (a.order || 0) - (b.order || 0)).map(item => ({
                                  id: item.id || item._id,
                                  title: item.title,
                                  gif: toAssetUrl(item.gifUrl),
                                  slug: item.slug,
                                  targetCategoryId: item.targetCategoryId,
                                  targetServiceId: item.targetServiceId
                                }))}
                                onServiceClick={handleServiceClick}
                              />
                            </Suspense>
                          </motion.div>
                        )
                      );
                    case 'noteworthy':
                      return (
                        homeContent?.isNoteworthyVisible !== false && (
                          <motion.div key="noteworthy" variants={itemVariants}>
                            <Suspense fallback={<div className="h-40 bg-gray-50 animate-pulse rounded-xl mx-4" />}>
                              <NewAndNoteworthy
                                title={homeContent?.sectionHeaders?.noteworthyTitle}
                                services={(homeContent?.noteworthy || []).sort((a, b) => (a.order || 0) - (b.order || 0)).map(item => ({
                                  id: item.id || item._id,
                                  title: item.title,
                                  image: toAssetUrl(item.imageUrl),
                                  slug: item.slug,
                                  targetCategoryId: item.targetCategoryId ? (typeof item.targetCategoryId === 'object' ? (item.targetCategoryId.id || item.targetCategoryId._id || String(item.targetCategoryId)) : String(item.targetCategoryId)) : null,
                                  targetServiceId: item.targetServiceId ? (typeof item.targetServiceId === 'object' ? (item.targetServiceId.id || item.targetServiceId._id || String(item.targetServiceId)) : String(item.targetServiceId)) : null
                                }))}
                                onServiceClick={handleServiceClick}
                                onSeeAllClick={() => navigate('/user/categories')}
                              />
                            </Suspense>
                          </motion.div>
                        )
                      );
                    case 'booked':
                      return (
                        homeContent?.isBookedVisible !== false && (
                          <motion.div key="booked" variants={itemVariants}>
                            <Suspense fallback={<div className="h-40 bg-gray-50 animate-pulse rounded-xl mx-4" />}>
                              <MostBookedServices
                                title={homeContent?.sectionHeaders?.bookedTitle}
                                services={(homeContent?.booked || []).sort((a, b) => (a.order || 0) - (b.order || 0)).map(item => ({
                                  id: item.id || item._id,
                                  title: item.title,
                                  rating: item.rating,
                                  reviews: item.reviews,
                                  price: item.price,
                                  originalPrice: item.originalPrice,
                                  discount: item.discount,
                                  image: toAssetUrl(item.imageUrl),
                                  targetCategoryId: item.targetCategoryId,
                                  slug: item.slug,
                                  targetServiceId: item.targetServiceId
                                }))}
                                onServiceClick={handleServiceClick}
                                onAddClick={handleAddClick}
                              />
                            </Suspense>
                          </motion.div>
                        )
                      );
                    case 'ctaBanner':
                      return (
                        homeContent?.ctaBanner && homeContent.ctaBanner.title && (
                          <motion.div key="ctaBanner" variants={itemVariants}>
                            <Suspense fallback={<div className="h-32 bg-gray-50 animate-pulse rounded-xl mx-4 my-2" />}>
                              <CTABanner
                                ctaBanner={{ ...homeContent.ctaBanner, imageUrl: toAssetUrl(homeContent.ctaBanner.imageUrl) }}
                                onNavigate={(nav) => {
                                  if (nav.slug) {
                                    const cat = categories.find(c => c.slug === nav.slug || c.id === nav.slug);
                                    if (cat) {
                                      handleCategoryClick(cat);
                                    } else {
                                      navigate(`/user/service/${nav.slug}`);
                                    }
                                  } else if (nav.targetCategoryId) {
                                    const cat = categories.find(c => c.id === nav.targetCategoryId || c._id === nav.targetCategoryId);
                                    if (cat) handleCategoryClick(cat);
                                  }
                                }}
                              />
                            </Suspense>
                          </motion.div>
                        )
                      );
                    case 'howItWorks':
                      return (
                        homeContent?.isHowItWorksVisible !== false &&
                        homeContent?.howItWorks?.steps?.length > 0 && (
                          <motion.div key="howItWorks" variants={itemVariants}>
                            <Suspense fallback={<div className="h-24 bg-gray-50 animate-pulse rounded-xl mx-4 my-2" />}>
                              <HowItWorksSection
                                title={homeContent.howItWorks.title}
                                steps={homeContent.howItWorks.steps}
                              />
                            </Suspense>
                          </motion.div>
                        )
                      );
                    case 'categorySections':
                      return (
                        homeContent?.isCategorySectionsVisible !== false && (homeContent?.categorySections || []).sort((a, b) => (a.order || 0) - (b.order || 0)).map((section, sIdx) => (
                          <motion.div key={section._id || section.id || `catsec-${sIdx}`} variants={itemVariants}>
                            <Suspense fallback={<div className="h-40 bg-gray-50 animate-pulse rounded-xl mx-4" />}>
                              <ServiceSectionWithRating
                                title={section.title}
                                subtitle={section.subtitle}
                                services={section.cards?.map((card, cIdx) => {
                                  const processedImage = toAssetUrl(card.imageUrl);
                                  return {
                                    id: card._id || card.id || cIdx,
                                    title: card.title,
                                    rating: card.rating || null,
                                    reviews: card.reviews || null,
                                    price: card.price,
                                    originalPrice: card.originalPrice,
                                    discount: card.discount,
                                    image: processedImage,
                                    targetCategoryId: card.targetCategoryId,
                                    slug: card.slug,
                                    targetServiceId: card.targetServiceId
                                  };
                                }) || []}
                                onSeeAllClick={() => {
                                  if (section.seeAllTargetServiceId) {
                                    navigate(`/user/service/${section.seeAllTargetServiceId}`);
                                  } else if (section.seeAllSlug) {
                                    navigate(`/user/service/${section.seeAllSlug}`);
                                  } else if (section.seeAllTargetCategoryId) {
                                    const cat = categories.find(c => String(c.id || c._id) === String(section.seeAllTargetCategoryId));
                                    if (cat) handleCategoryClick(cat);
                                    else navigate(`/user/category/${section.seeAllTargetCategoryId}`);
                                  } else {
                                    navigate('/user/categories');
                                  }
                                }}
                                onServiceClick={(service) => handleServiceClick(service)}
                                onAddClick={handleAddClick}
                              />
                            </Suspense>
                          </motion.div>
                        ))
                      );
                    case 'bottomSection':
                      return (
                        homeContent?.bottomSection && homeContent.bottomSection.isVisible !== false && (homeContent.bottomSection.title || homeContent.bottomSection.subtitle || homeContent.bottomSection.description) && (
                          <motion.section key="bottomSection" variants={itemVariants} className="px-3 md:px-5 w-full pt-2 pb-4 mt-2">
                            <div className="max-w-4xl text-left space-y-1.5">
                              {homeContent.bottomSection.title && (
                                <h2 className="text-[15.5px] md:text-[22px] font-medium md:font-extrabold tracking-tight leading-[1.2]" style={{ color: 'var(--text-primary)' }}>
                                  {homeContent.bottomSection.title}
                                </h2>
                              )}
                              {homeContent.bottomSection.subtitle && (
                                <p className="text-xs md:text-sm font-medium mt-1" style={{ color: 'var(--text-secondary)' }}>
                                  {homeContent.bottomSection.subtitle}
                                </p>
                              )}
                              {homeContent.bottomSection.description && (
                                <p className="text-xs md:text-sm font-normal leading-relaxed whitespace-pre-line mt-1.5" style={{ color: 'var(--text-muted)' }}>
                                  {homeContent.bottomSection.description}
                                </p>
                              )}
                            </div>
                          </motion.section>
                        )
                      );
                    default:
                      return null;
                  }
                })}
              </>
            )}
          </PullToRefresh>
        </main>
      </motion.div>

      {/* Bottom Navigation */}
      {!isAddressModalOpen && !isCategoryModalOpen && !isSearchOpen && !groupCategorySheet.open && <BottomNav />}

      {/* Category Modal */}
      <CategoryModal
        isOpen={isCategoryModalOpen}
        onClose={() => {
          setIsCategoryModalOpen(false);
          setSelectedCategory(null);
        }}
        category={selectedCategory}
        location={address}
        cartCount={cartCount}
        currentCity={currentCity}
      />

      {/* Search Overlay */}
      <SearchOverlay
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        categories={categories}
        onCategoryClick={(cat) => {
          setIsSearchOpen(false);
          handleCategoryClick(cat);
        }}
      />

      {/* Address Selection Modal */}
      <AddressSelectionModal
        isOpen={isAddressModalOpen}
        onClose={() => setIsAddressModalOpen(false)}
        houseNumber={houseNumber}
        onHouseNumberChange={setHouseNumber}
        onSave={handleAddressSave}
      />

      {comingSoonCategory && createPortal(
        <div
          className="fixed inset-0 z-[999999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => setComingSoonCategory(null)}
        >
          <div
            className="bg-white rounded-md p-6 max-w-sm w-full shadow-2xl relative border border-gray-100 flex flex-col items-center text-center my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setComingSoonCategory(null)}
              className="absolute top-4 right-4 p-2 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            <div className="w-16 h-16 bg-amber-50 rounded-full flex items-center justify-center mb-4">
              <svg className="w-8 h-8 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
              </svg>
            </div>

            <h3 className="text-xl font-extrabold text-gray-900 mb-2">
              {comingSoonCategory.title}
            </h3>

            <p className="text-sm text-gray-500 mb-6 font-medium">
              We are launching this category soon in your area. Click below to show your interest, and we'll notify you!
            </p>

            <button
              disabled={comingSoonCategory.isInterested}
              onClick={async () => {
                try {
                  const res = await publicCatalogService.registerInterest(comingSoonCategory.id || comingSoonCategory._id);
                  if (res.success) {
                    toast.success(res.message);
                    setCategories(prev => prev.map(c =>
                      c.id === comingSoonCategory.id
                        ? { ...c, isInterested: true, interestedCount: (c.interestedCount || 0) + 1 }
                        : c
                    ));
                    setComingSoonCategory(prev => ({ ...prev, isInterested: true }));
                  } else {
                    toast.error(res.message || "Failed to register interest");
                  }
                } catch (err) {
                  console.error("Interest registration failed:", err);
                  const msg = err.response?.data?.message || "Authentication required. Please login first.";
                  toast.error(msg);
                }
              }}
              className={`w-full py-3.5 px-6 rounded-md font-bold shadow-md transition-all ${comingSoonCategory.isInterested
                ? 'bg-green-500 text-white cursor-default shadow-none'
                : 'bg-[#B33A35] text-white hover:bg-[#9E2E2A] hover:shadow-lg'
                }`}
              style={{ backgroundColor: comingSoonCategory.isInterested ? '#22c55e' : '#B33A35' }}
            >
              {comingSoonCategory.isInterested ? "✓ Interest Registered" : "I'm Interested!"}
            </button>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
};

export default Home;
