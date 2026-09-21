import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { FiArrowLeft, FiHeart, FiShare2, FiShield, FiStar, FiClock, FiCheckCircle, FiSliders, FiInfo, FiUpload, FiPlus, FiMinus, FiX, FiFolder, FiChevronDown, FiChevronUp, FiChevronLeft, FiChevronRight, FiCheck, FiAward, FiSmile, FiShoppingBag, FiFileText, FiAlertCircle } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import Navbar from '../../components/premium/Navbar';
import BottomCheckoutBar from '../../components/premium/BottomCheckoutBar';
import { buildCartItemData, toAssetUrl } from '../../components/premium/cartUtils';
import ConsultantProductPicker from '../../components/premium/ConsultantProductPicker';
import { useCart } from '../../../../context/CartContext';
import { useCity } from '../../../../context/CityContext';
import { useTheme } from '../../../../context/ThemeContext';
import api from '../../../../services/api';

// Deliberately disabled UI paths. These were previously written as literal `false &&`
// guards, which read as broken conditions; naming them records that the blocks are
// switched off on purpose and marks the single place to flip them back on.
const SHOW_VARIANT_POPUP = false;   // variants are selected inline on the page instead
const SHOW_PACKAGES_SECTION = false; // packages UI is not part of the current release

const getDetailDummyImage = (title) => {
  const t = (title || '').toLowerCase();
  if (t.includes('massage') || t.includes('spa') || t.includes('wellness') || t.includes('therapy')) {
    return 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=800&auto=format&fit=crop&q=80';
  }
  if (t.includes('screen') || t.includes('display') || t.includes('glass')) {
    return 'https://images.unsplash.com/photo-1597740985671-2a8a3b80502e?w=800&auto=format&fit=crop&q=80';
  }
  if (t.includes('motherboard') || t.includes('board') || t.includes('circuit') || t.includes('ic') || t.includes('repair')) {
    return 'https://images.unsplash.com/photo-1517059224940-d4af9eec41b7?w=800&auto=format&fit=crop&q=80';
  }
  if (t.includes('switch') || t.includes('socket') || t.includes('button') || t.includes('plug') || t.includes('board connection')) {
    return 'https://images.unsplash.com/photo-1558244661-d248897f7bc4?w=800&auto=format&fit=crop&q=80';
  }
  if (t.includes('cleaning') || t.includes('wash') || t.includes('service')) {
    return 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=800&auto=format&fit=crop&q=80';
  }
  return 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?w=800&auto=format&fit=crop&q=80';
};

const PremiumServiceDetailPage = () => {
  const { currentCity } = useCity();
  const { isDark } = useTheme();
  const cityId = currentCity?._id || currentCity?.id;
  const { slug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { addToCart, updateItem, removeItem, removeServiceItems, cartCount, cartItems = [], isInitialized: isCartInitialized } = useCart();

  const [service, setService] = useState(location.state?.service || null);
  const brand = location.state?.brand || null;
  const category = location.state?.category || null;

  const [pageBlocks, setPageBlocks] = useState([]);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const [activeItemDescModal, setActiveItemDescModal] = useState(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const videoRef = React.useRef(null);

  const togglePlay = () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
        setIsPlaying(false);
      } else {
        videoRef.current.play();
        setIsPlaying(true);
      }
    }
  };

  useEffect(() => {
    setIsPlaying(true);
  }, [activeImageIndex]);

  const serviceImages = useMemo(() => {
    if (pageBlocks.length > 0) {
      const bannerBlock = pageBlocks.find(b => b.blockType === 'banner_slider' && b.isVisible);
      if (bannerBlock?.data?.banners?.length > 0) {
        return bannerBlock.data.banners.map(item => {
          const itemUrl = typeof item === 'object' ? item.url : item;
          const itemType = typeof item === 'object' ? (item.type || 'image') : 'image';
          const itemTitle = typeof item === 'object' ? item.title : '';
          return { url: toAssetUrl(itemUrl), type: itemType, title: itemTitle };
        });
      }
    }
    let rawImages = [];
    if (Array.isArray(service?.images) && service.images.length > 0) {
      rawImages = service.images;
    } else if (Array.isArray(service?.gallery) && service.gallery.length > 0) {
      rawImages = service.gallery;
    } else if (service?.image) {
      rawImages = [service.image];
    } else if (service?.iconUrl) {
      rawImages = [service.iconUrl];
    } else {
      rawImages = [getDetailDummyImage(service?.title)];
    }
    return rawImages.map(img => ({ url: toAssetUrl(img), type: 'image' }));
  }, [service, pageBlocks]);

  // Auto-scroll images every 3 seconds if not playing a video
  useEffect(() => {
    if (serviceImages.length <= 1) return;
    const isVideo = serviceImages[activeImageIndex]?.type === 'video';
    if (isVideo && isPlaying) return;

    const timer = setInterval(() => {
      setActiveImageIndex((prev) => (prev + 1) % serviceImages.length);
    }, 3000);

    return () => clearInterval(timer);
  }, [serviceImages, activeImageIndex, isPlaying]);

  const onTouchStart = (e) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd || serviceImages.length <= 1) return;
    const distance = touchStart - touchEnd;
    const minSwipeDistance = 50;
    if (distance > minSwipeDistance) {
      setActiveImageIndex((prev) => (prev + 1) % serviceImages.length);
    } else if (distance < -minSwipeDistance) {
      setActiveImageIndex((prev) => (prev - 1 + serviceImages.length) % serviceImages.length);
    }
  };

  const cardColors = [
    { bg: '#FEFBE8', border: '#FEF08A', text: '#854D0E' }, // Yellow/Gold
    { bg: '#FAE8FF', border: '#F5D0FE', text: '#86198F' }, // Purple/Lavender
    { bg: '#FFE4E6', border: '#FECDD3', text: '#9F1239' }, // Rose/Pink
    { bg: '#FFF1F2', border: '#FEE2E2', text: '#991B1B' }, // Soft Red
    { bg: '#F0FDF4', border: '#BBF7D0', text: '#166534' }, // Green
    { bg: '#E0F2FE', border: '#BAE6FD', text: '#075985' }  // Light Blue
  ];

  const features = useMemo(() => {
    if (pageBlocks.length > 0) {
      const whatsIncluded = pageBlocks.find(b => b.blockType === 'whats_included');
      if (whatsIncluded?.data?.items?.length) {
        return whatsIncluded.data.items;
      }
    }
    return service?.features || [];
  }, [service, pageBlocks]);

  const steps = useMemo(() => {
    if (pageBlocks.length > 0) {
      const processBlock = pageBlocks.find(b => b.blockType === 'process');
      if (processBlock?.data?.steps?.length) {
        return processBlock.data.steps.map(s => s?.title || s);
      }
    }
    return service?.steps || [];
  }, [service, pageBlocks]);

  const [fields, setFields] = useState([]);
  const [pricingRules, setPricingRules] = useState([]);
  const [dynamicAnswers, setDynamicAnswers] = useState({});
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [customSelectedItems, setCustomSelectedItems] = useState({});
  const [calculatedPrice, setCalculatedPrice] = useState(0);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [activeCategoryModal, setActiveCategoryModal] = useState(null);
  // IMAGE_CONSULTANT (serviceType 'image_base') staging — see ConsultantProductPicker.jsx.
  // Carried into cartData in handleAdd, then through Checkout to Booking.selectedConsultantProducts
  // / customerUploadedImages.
  const [consultantSelectedProducts, setConsultantSelectedProducts] = useState([]);
  // What booking the consultation costs in the customer's zone (server-resolved; ConsultantProductPicker
  // reports it). The server re-checks the cart price against this at booking time.
  const [consultation, setConsultation] = useState({ available: true, fee: 0 });

  const handleIncreaseSubItem = async (subItem) => {
    // Only add the individual item to cart directly

    // A package already selected FOR THIS SAME SERVICE conflicts with picking loose sub-items
    // of it — you can't book both "the whole package" and "one item out of it" at once — so that
    // gets replaced. Items belonging to any OTHER service must never be touched here: the cart
    // holds one selection per service, not one selection total (see removeCartItemsForService).
    //
    // isGroupSubItem (set below when a sub-item is added, and persisted on the cart line) is the
    // authoritative signal. The title re-match against service.serviceGroups is kept only as a
    // fallback for lines added before this flag existed — relying on it alone was the actual bug:
    // any mismatch between a stored cart item's title and the service's CURRENT serviceGroups
    // data (a renamed item, a still-loading service object, etc.) made an already-added sub-item
    // look like "a whole package" the moment a second sub-item was added, so it got silently
    // wiped by removeCartItemsForService below instead of kept.
    const hasPackageForThisService = cartItems.some(item => {
      const itemServiceId = getCartItemServiceId(item);
      const isSameService = String(itemServiceId) === String(service?._id || service?.id);
      if (!isSameService) return false;

      const isSubItem = item.isGroupSubItem === true || service.serviceGroups?.some(group =>
        group.items?.some(sub => sub.title === item.title)
      );
      return !isSubItem;
    });

    if (hasPackageForThisService) {
      await removeCartItemsForService(service?._id || service?.id);
    }

    const existing = hasPackageForThisService
      ? null
      : cartItems.find(entry => entry.title === subItem.title && String(getCartItemServiceId(entry)) === String(service?._id || service?.id));

    if (existing) {
      await updateItem(existing._id || existing.id, (existing.serviceCount || 1) + 1);
    } else {
      const cartData = buildCartItemData({ service, category, brand });
    // Variant identities + per-variant quantity. dynamicFieldsPayload above carries only the
    // display text; the server needs these to price and pay out each variant from its own
    // Pricing Matrix row.
    cartData.selectedVariants = (selectedVariants || [])
      .filter(v => v._id || v.id)
      .map(v => ({ variantId: v._id || v.id, title: v.title || '', quantity: Number(v.quantity) || 1, iconUrl: toAssetUrl(v.iconUrl || v.icon || '') || null }));
      cartData.title = subItem.title;
      cartData.price = subItem.price;
      cartData.unitPrice = subItem.price;
      cartData.originalPrice = subItem.originalPrice || subItem.price;
      // Authoritative marker read back above — see hasPackageForThisService's comment.
      cartData.isGroupSubItem = true;
      if (cartData.card) {
        cartData.card.title = subItem.title;
        cartData.card.price = subItem.price;
        cartData.card.originalPrice = subItem.originalPrice || subItem.price;
        cartData.card.description = subItem.description || '';
      }
      await addToCart(cartData);
    }
  };

  const handleDecreaseSubItem = async (subItem) => {
    const existing = cartItems.find(entry => entry.title === subItem.title && String(getCartItemServiceId(entry)) === String(service?._id || service?.id));
    if (!existing) return;
    
    const newCount = (existing.serviceCount || 1) - 1;
    if (newCount <= 0) {
      await removeItem(existing._id || existing.id);
    } else {
      await updateItem(existing._id || existing.id, newCount);
    }
  };

  const handleIncreaseQuantity = async (itemId) => {
    const item = cartItems.find((entry) => (entry._id === itemId || entry.id === itemId));
    if (!item) return;
    await updateItem(item._id || item.id, (item.serviceCount || 1) + 1);
  };

  const handleDecreaseQuantity = async (itemId) => {
    const item = cartItems.find((entry) => (entry._id === itemId || entry.id === itemId));
    if (!item) return;
    if ((item.serviceCount || 1) <= 1) {
      await removeItem(item._id || item.id);
    } else {
      await updateItem(item._id || item.id, (item.serviceCount || 1) - 1);
    }
  };

  useEffect(() => {
    setIsCustomizing(false);
    if (!selectedPackage) {
      setCustomSelectedItems({});
    }
  }, [selectedPackage]);

  useEffect(() => {
    if (!isCustomizing && selectedPackage && selectedPackage.includedItems) {
      const initial = {};
      selectedPackage.includedItems.forEach(item => {
        if (item.serviceGroupId) {
          initial[item.serviceGroupId.toString()] = item.selectedItemId ? [item.selectedItemId.toString()] : [];
        }
      });
      setCustomSelectedItems(initial);
    }
  }, [isCustomizing, selectedPackage]);

  // Variants state
  const [variants, setVariants] = useState([]);
  const [selectedVariants, setSelectedVariants] = useState([]);
  const [showVariantPopup, setShowVariantPopup] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState({});

  // Restores the customer's earlier pick when they leave this page and come back (e.g. to look
  // at the cart) — without this, `selectedVariants` always starts empty on mount, so an already
  // "Added" variant card silently reverts to showing its bare "Add" button again, and re-adding
  // never grows the quantity because there was nothing here to grow.
  //
  // CartContext's own cart fetch is async and starts with cartItems = [] — this effect used to
  // run (and permanently latch hydratedFromCartRef) on that very first, still-empty render,
  // finding no match and never trying again even once the real cart data came in a moment later.
  // Gating on isCartInitialized (only flips true after CartContext's fetch actually settles,
  // success or failure) makes sure the one hydration attempt this ref allows happens against
  // real data.
  const hydratedFromCartRef = useRef(false);
  useEffect(() => {
    if (hydratedFromCartRef.current || !isCartInitialized || variants.length === 0 || !service) return;
    const cartLine = cartItems.find(
      (entry) => (entry.title || '') === (service.title || '') &&
        String(getCartItemServiceId(entry)) === String(service._id || service.id)
    );
    if (cartLine && Array.isArray(cartLine.selectedVariants) && cartLine.selectedVariants.length > 0) {
      const restored = cartLine.selectedVariants
        .map((sv) => {
          const match = variants.find((v) => String(v._id || v.id) === String(sv.variantId));
          return match ? { ...match, quantity: sv.quantity || 1 } : null;
        })
        .filter(Boolean);
      if (restored.length > 0) setSelectedVariants(restored);
    }
    hydratedFromCartRef.current = true;
  }, [variants, service, cartItems, isCartInitialized]);

  const toggleVariant = useCallback((variant) => {
    setSelectedVariants(prev => {
      const isSelected = prev.some(v => (v._id || v.title) === (variant._id || variant.title));
      if (isSelected) return prev.filter(v => (v._id || v.title) !== (variant._id || variant.title));
      return [...prev, { ...variant, quantity: 1 }];
    });
  }, []);

  // Each variant tile commits straight to the REAL cart the instant it's tapped — no local
  // staging. Staging-only (the old setSelectedVariants version) was what made this look like a
  // second, competing cart: the bottom bar switched to showing ONLY the staged total, hiding
  // whatever was already in the real cart underneath it, and if you navigated away without
  // separately pressing "Select & Add" the whole selection was silently discarded — indistin-
  // guishable from "my add didn't work" from the outside. Committing immediately means there is
  // only ever the one cart, everywhere, and the bottom bar (which already reads straight off
  // cartItems) reflects every tap the instant it happens.
  const updateVariantQuantity = useCallback(async (variant, change) => {
    if (!service) return;
    const variantCartTitle = `${service.title} - ${variant.title}`;
    const existingCartItem = cartItems.find(item =>
      (item.card?.title || item.title) === variantCartTitle &&
      String(getCartItemServiceId(item)) === String(service?._id || service?.id)
    );

    if (existingCartItem) {
      const newQty = (existingCartItem.serviceCount || 1) + change;
      if (newQty <= 0) {
        await removeItem(existingCartItem._id || existingCartItem.id);
      } else {
        await updateItem(existingCartItem._id || existingCartItem.id, newQty);
      }
      return;
    }

    if (change > 0) {
      const cartData = buildCartItemData({ service, category, brand });
      cartData.title = variantCartTitle;
      cartData.card.title = variantCartTitle;
      cartData.price = variant.extraPrice || 0;
      cartData.unitPrice = variant.extraPrice || 0;
      cartData.originalPrice = variant.extraPrice || 0;
      cartData.card.price = variant.extraPrice || 0;
      cartData.card.originalPrice = variant.extraPrice || 0;
      cartData.selectedVariants = [{ variantId: variant._id || variant.id, title: variant.title || '', quantity: 1, iconUrl: toAssetUrl(variant.iconUrl || variant.icon || '') || null }];
      await addToCart(cartData);
    }
  }, [service, category, brand, cartItems, addToCart, updateItem, removeItem]);

  const groupedVariants = useMemo(() => {
    const groups = {};
    variants.forEach(v => {
      const cat = v.category || 'Other Add-ons';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(v);
    });
    return groups;
  }, [variants]);

  const variantExtraTotal = selectedVariants.reduce((sum, v) => sum + (Number(v.extraPrice) || 0) * (v.quantity || 1), 0);
  const finalPrice = calculatedPrice + variantExtraTotal;

  const [selectedDuration, setSelectedDuration] = useState(30);

  useEffect(() => {
    if ((service?.serviceType === 'package_base' || service?.serviceType === 'subscription_base') && service?.packages?.length > 0) {
      // Intentionally not auto-selecting a package so the user doesn't see a price before they choose
    }
    if (service?.serviceType === 'minute_base') {
      // Come back to the duration that was last picked for this service (kept per service for the
      // session) — resetting to the minimum on every visit threw the customer's choice away.
      let duration = Number(service.minimumMinutes) || 30;
      try {
        const saved = Number(sessionStorage.getItem(`minute_duration_${service._id || service.id}`));
        if (saved > 0) duration = saved;
      } catch { /* storage unavailable — fall back to the minimum */ }
      setSelectedDuration(duration);
    }
  }, [service?._id, service?.id]);

  const durationOptions = useMemo(() => {
    const minMins = Number(service?.minimumMinutes) || 30;
    const step = Number(service?.durationIntervalMinutes) || 0;
    const maxMins = Number(service?.maxDurationMinutes) || 0;
    const options = [minMins];
    if (step > 0) {
      // Admin-set interval (Pricing Matrix → Duration interval / Max duration): minimum, then every
      // `step` minutes after it, up to the max.
      const cap = Math.max(maxMins || 240, minMins);
      for (let m = (Math.floor(minMins / step) + 1) * step; m <= cap && options.length < 60; m += step) {
        options.push(m);
      }
    } else {
      [45, 60, 90, 120, 150, 180, 240].forEach(mins => {
        if (mins > minMins && (!maxMins || mins <= maxMins) && !options.includes(mins)) {
          options.push(mins);
        }
      });
    }
    return options.sort((a, b) => a - b);
  }, [service?._id, service?.id, service?.minimumMinutes, service?.durationIntervalMinutes, service?.maxDurationMinutes]);

  const chooseDuration = (mins) => {
    setSelectedDuration(mins);
    try { sessionStorage.setItem(`minute_duration_${service?._id || service?.id}`, String(mins)); } catch { /* ignore */ }
  };

  // A remembered duration that the admin has since removed from the options falls back to the minimum.
  useEffect(() => {
    if (service?.serviceType === 'minute_base' && durationOptions.length > 0 && !durationOptions.includes(selectedDuration)) {
      setSelectedDuration(durationOptions[0]);
    }
  }, [durationOptions, selectedDuration, service?.serviceType]);

  const formatDurationText = (mins) => {
    if (mins < 60) return `${mins} Mins`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    if (rem === 0) return `${hrs} Hour${hrs > 1 ? 's' : ''}`;
    return `${hrs} Hr ${rem} Min`;
  };

  const renderVariantsList = () => {
    if (variants.length === 0) return null;
    // Lowest price first, so the cheapest variant is always the first card the user sees.
    const sortedVariants = [...variants].sort((a, b) => (Number(a.extraPrice) || 0) - (Number(b.extraPrice) || 0));
    return (
      <div className="w-full px-0 my-3">
        <div className="flex gap-2.5 overflow-x-auto scrollbar-hide scroll-smooth pb-3 pt-1">
          {sortedVariants.map((variant, idx) => {
            // Reads straight off the real cart now that updateVariantQuantity commits
            // immediately — not the old local-only selectedVariants staging.
            const variantCartTitle = `${service?.title || ''} - ${variant.title}`;
            const cartLine = cartItems.find(item =>
              (item.card?.title || item.title) === variantCartTitle &&
              String(getCartItemServiceId(item)) === String(service?._id || service?.id)
            );
            const isSelected = !!cartLine;
            const qty = cartLine?.serviceCount || 0;
            const variantImage = toAssetUrl(variant.iconUrl || variant.image) || toAssetUrl(service?.image || service?.icon || service?.bannerImage) || 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=400';

            return (
              <div
                key={variant._id || idx}
                className="shrink-0 w-[140px] xs:w-[148px] sm:w-[165px] md:w-[195px] lg:w-[220px] rounded-md border p-2.5 md:p-3.5 flex flex-col justify-between transition-all select-none group shadow-[0_4px_20px_rgba(17,24,39,0.02)]"
                style={{
                  backgroundColor: 'var(--card-bg)',
                  borderColor: 'var(--border)'
                }}
              >
                <div>
                  {/* Top Card Image */}
                  <div className="w-full h-[110px] sm:h-[125px] md:h-[145px] lg:h-[160px] rounded-md overflow-hidden relative mb-2.5 border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                    <img
                      src={variantImage}
                      alt={variant.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>

                  {/* Title */}
                  <h4
                    className="font-bold text-[12px] md:text-[13.5px] lg:text-[14.5px] line-clamp-2 leading-[1.3] mb-2 min-h-[32px]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {variant.title}
                  </h4>
                </div>

                {/* Price + Add Action */}
                <div className="flex items-center justify-between pt-2 border-t w-full" style={{ borderColor: 'var(--border)' }}>
                  {/* Always the flat per-unit price — this used to multiply by qty (370 -> 5550 at
                      qty 15), which read as the item's own price ballooning every time the stepper
                      was tapped, and made the tile look inconsistent next to a freshly-selected
                      item still showing its plain unit price. The multiplied subtotal already has
                      its place in the running total below (finalPrice); this tile just names what
                      one unit costs, same as every other item card on this page. */}
                  <div className="font-extrabold text-[13px]" style={{ color: 'var(--text-primary)' }}>
                    ₹{variant.extraPrice || 0}
                  </div>

                  {isSelected ? (
                    <div className="flex items-center gap-0.5 rounded-md border border-[#B33A35] px-1 py-0.5 text-[#B33A35] shadow-xs" style={{ backgroundColor: 'var(--card-bg)' }}>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); updateVariantQuantity(variant, -1); }}
                        className="w-4.5 h-4.5 flex items-center justify-center font-bold text-xs rounded-md cursor-pointer transition-colors"
                        style={{ color: '#B33A35' }}
                      >
                        −
                      </button>
                      <span className="font-bold text-xs min-w-[12px] text-center" style={{ color: 'var(--text-primary)' }}>
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); updateVariantQuantity(variant, 1); }}
                        className="w-4.5 h-4.5 flex items-center justify-center font-bold text-xs rounded-md cursor-pointer transition-colors"
                        style={{ color: '#B33A35' }}
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); updateVariantQuantity(variant, 1); }}
                      className="px-3 py-1 rounded-md border text-[#B33A35] font-bold text-[11px] hover:border-[#B33A35] transition-all cursor-pointer shadow-xs active:scale-95"
                      style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
                    >
                      Add
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const [uploadingFiles, setUploadingFiles] = useState({});
  const [lightboxImages, setLightboxImages] = useState([]);
  const [lightboxIndex, setLightboxIndex] = useState(-1);
  const [includedModalItems, setIncludedModalItems] = useState([]);
  const [includedModalTitle, setIncludedModalTitle] = useState('');
  const [expandedFaqIndex, setExpandedFaqIndex] = useState(null);

  const [loadingDetails, setLoadingDetails] = useState(!location.state?.service);

  useEffect(() => {
    const fetchDynamicDetails = async () => {
      const sId = service?._id || service?.id || slug;
      if (!sId) {
        setLoadingDetails(false);
        return;
      }
      try {
        if (!service) setLoadingDetails(true);
        // Pricing is configured per-zone (Zone Admin pricing matrix), not per-city — the zone must
        // be sent or the backend can't tell which zone's price row to use and falls back to an
        // arbitrary one, causing prices from other zones to leak in.
        const zoneId = localStorage.getItem('user_zone_id');
        const params = new URLSearchParams();
        if (zoneId) params.set('zoneId', zoneId);
        if (cityId) params.set('cityId', cityId);
        const qs = params.toString();
        const res = await api.get(`/public/services/${sId}/dynamic-details${qs ? `?${qs}` : ''}`);
        if (res.data.success) {
          if (res.data.service) {
            setService(prev => ({
              ...res.data.service,
              image: res.data.service.image || prev?.image
            }));
          }
          setFields(res.data.fields || []);
          setPricingRules(res.data.pricingRules || []);
          setPageBlocks(res.data.pageBlocks || []);
          setVariants(res.data.variants || []);

          const initialAnswers = {};
          (res.data.fields || []).forEach(f => {
            initialAnswers[f.name] = f.defaultValue || '';
          });
          setDynamicAnswers(initialAnswers);
        }
      } catch (err) {
        console.error("Error loading dynamic details", err);
      } finally {
        setLoadingDetails(false);
      }
    };
    fetchDynamicDetails();
  }, [slug, cityId]);

  useEffect(() => {
    if (!service) return;

    let basePrice = 0;
    if (service.serviceType === 'package_base') {
      if (selectedPackage && !isCustomizing) {
        // Otherwise, show the discounted combo package price
        basePrice = selectedPackage.price || 0;
      } else {
        // If user is customizing, or no package is selected, price is strictly the sum of selected items!
        let sumPrice = 0;
        Object.keys(customSelectedItems).forEach(groupId => {
          const selectedVal = customSelectedItems[groupId];
          const selectedIds = Array.isArray(selectedVal)
            ? selectedVal
            : (selectedVal ? [selectedVal.toString()] : []);

          selectedIds.forEach(selectedId => {
            if (selectedId && selectedId !== 'skip') {
              const group = service.serviceGroups?.find(g => g._id?.toString() === groupId);
              const selectedItem = group?.items?.find(i => i._id?.toString() === selectedId.toString());
              if (selectedItem) {
                sumPrice += Number(selectedItem.price || 0);
              }
            }
          });
        });
        basePrice = sumPrice;
      }
    } else if (service.serviceType === 'subscription_base' && service.packages && service.packages.length > 0) {
      basePrice = selectedPackage?.price || 0;
    } else if (service.serviceType === 'image_base') {
      basePrice = Number(consultation.fee) || 0;
    } else if (service.serviceType === 'dynamic_base') {
      basePrice = 0;
    } else if (service.serviceType === 'minute_base') {
      const minPrice = Number(service.basePrice || service.price || 0);
      const minMins = Number(service.minimumMinutes || 30);
      const extraRatePer10Mins = Number(service.pricePerMinute || 0);
      if (selectedDuration <= minMins) {
        basePrice = minPrice;
      } else {
        const extraMins = selectedDuration - minMins;
        basePrice = minPrice + (extraRatePer10Mins * (extraMins / 10));
      }
    } else {
      basePrice = Number(service.basePrice || service.price || service.pricePerMinute || 0);
    }

    let price = basePrice;
    if (pricingRules.length === 0) {
      setCalculatedPrice(price);
      return;
    }

    const formulaRule = pricingRules.find(r => r.ruleType === 'formula');
    const conditionalRules = pricingRules.filter(r => r.ruleType === 'conditional');

    if (formulaRule && formulaRule.formulaString) {
      try {
        let formula = formulaRule.formulaString;
        const vars = { basePrice, ...dynamicAnswers };
        Object.keys(vars).forEach(key => {
          const val = parseFloat(vars[key]) || 0;
          const regex = new RegExp(`\\b${key}\\b`, 'g');
          formula = formula.replace(regex, val);
        });
        const safeFormula = formula.replace(/[^0-9\s+\-*/().]/g, '');
        const evaluated = new Function(`return (${safeFormula})`)();
        if (typeof evaluated === 'number' && !isNaN(evaluated)) {
          price = evaluated;
        }
      } catch (e) {
        console.error('Error evaluating formula:', e);
      }
    }

    conditionalRules.forEach(rule => {
      const userVal = dynamicAnswers[rule.fieldName];
      if (userVal === undefined) return;

      let isMatch = false;
      if (rule.operator === 'equals') {
        isMatch = String(userVal).toLowerCase() === String(rule.value).toLowerCase();
      } else if (rule.operator === 'greater_than') {
        isMatch = parseFloat(userVal) > parseFloat(rule.value);
      } else if (rule.operator === 'less_than') {
        isMatch = parseFloat(userVal) < parseFloat(rule.value);
      }

      if (isMatch) {
        if (rule.priceModifierType === 'add') {
          price += rule.modifierValue;
        } else if (rule.priceModifierType === 'multiply') {
          price *= rule.modifierValue;
        } else if (rule.priceModifierType === 'fixed') {
          price = rule.modifierValue;
        }
      }
    });

    setCalculatedPrice(Math.max(0, price));
  }, [dynamicAnswers, pricingRules, service, selectedPackage, customSelectedItems, selectedDuration, isCustomizing, consultation.fee]);

  const handleFileUpload = async (fieldName, file) => {
    try {
      setUploadingFiles(prev => ({ ...prev, [fieldName]: true }));
      const { uploadToCloudinary } = await import('../../../../utils/cloudinaryUpload');
      const url = await uploadToCloudinary(file, 'user_bookings');
      if (url) {
        setDynamicAnswers(prev => ({
          ...prev,
          [fieldName]: url
        }));
        toast.success('File uploaded successfully!');
      } else {
        toast.error('Failed to upload file');
      }
    } catch (e) {
      console.error(e);
      toast.error('Upload failed');
    } finally {
      setUploadingFiles(prev => ({ ...prev, [fieldName]: false }));
    }
  };

  const fetchCurrentLocation = (fieldName) => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const locStr = `${position.coords.latitude}, ${position.coords.longitude}`;
          setDynamicAnswers(prev => ({ ...prev, [fieldName]: locStr }));
          toast.success('Location detected!');
        },
        (error) => {
          toast.error('Failed to get location');
        }
      );
    } else {
      toast.error('Geolocation is not supported by your browser');
    }
  };

  // Scroll lock effect when modal overlays are active
  useEffect(() => {
    if (activeCategoryModal || activeItemDescModal || showVariantPopup) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [activeCategoryModal, activeItemDescModal, showVariantPopup]);

  const getCartItemServiceId = (item) => {
    if (!item) return null;
    if (typeof item.serviceId === 'object' && item.serviceId) {
      return item.serviceId._id || item.serviceId.id;
    }
    return item.serviceId || item.id || item._id;
  };

  /**
   * Removes only this service's own cart items (e.g. swapping a package for individual items,
   * or vice versa) — never anything belonging to another service. The cart is meant to hold one
   * active selection PER SERVICE, not one selection for the whole cart; a blanket `clearCart()`
   * here used to wipe out unrelated services the customer had already added (e.g. adding an
   * Inverter service after an Electrician add-on made the Electrician item vanish).
   *
   * Goes through the one atomic `removeServiceItems` backend call rather than firing multiple
   * `removeItem` calls in parallel — concurrent read-modify-save round trips against the same
   * cart document can race and silently undo each other when there's more than one line to drop.
   */
  const removeCartItemsForService = async (targetServiceId) => {
    await removeServiceItems(targetServiceId);
  };

  const getAddedPackageCount = (pkgTitle) => {
    if (!cartItems) return 0;
    const matchedItem = cartItems.find(item => {
      const sId = getCartItemServiceId(item);
      if (sId !== (service?._id || service?.id)) return false;
      const pkgField = item.dynamicFields?.find(f => f.name === 'Selected Package');
      return pkgField?.value === pkgTitle;
    });
    return matchedItem ? (matchedItem.serviceCount || 1) : 0;
  };

  const handleSelectPackage = async (pkg) => {
    if (!service) return;

    // Check if it is already added - if so, we can just do nothing or toggle select
    const addedCount = getAddedPackageCount(pkg.title);
    if (addedCount > 0) {
      return; // Already added
    }

    const dynamicFieldsPayload = [];
    dynamicFieldsPayload.push({
      name: 'Selected Package',
      label: 'Selected Package',
      value: pkg.title
    });

    // Structured twin of the dynamicFields text below, same reasoning as handleAdd's
    // collectGroupSelections — lets the admin/vendor/user "Booked Items" views that already know
    // how to render selectedVariants show the package's bundled item picks too.
    const groupSelectedVariants = [];
    if (pkg.includedItems && service.serviceGroups) {
      pkg.includedItems.forEach(incItem => {
        const groupId = incItem.serviceGroupId?.toString();
        const group = service.serviceGroups.find(g => g._id?.toString() === groupId);
        if (group) {
          if (incItem.selectedItemId) {
            const selectedItem = group.items?.find(i => i._id?.toString() === incItem.selectedItemId.toString());
            if (selectedItem) {
              dynamicFieldsPayload.push({
                name: `Group: ${group.title}`,
                label: group.title,
                value: `${selectedItem.title} (₹${selectedItem.price})`
              });
              groupSelectedVariants.push({
                variantId: selectedItem._id || incItem.selectedItemId,
                title: selectedItem.title || '',
                quantity: 1
              });
            }
          }
        }
      });
    }

    const cartData = buildCartItemData({ service, category, brand });
    cartData.card.title = `${service.title} - ${pkg.title}`;
    cartData.selectedVariants = groupSelectedVariants;
    if (pkg.duration) cartData.card.duration = pkg.duration;
    
    // Set package price
    cartData.price = pkg.price;
    cartData.unitPrice = pkg.price;
    const baseOriginalPrice = Number(pkg.originalPrice || pkg.price || 0);
    cartData.originalPrice = baseOriginalPrice;
    if (cartData.card) {
      cartData.card.price = pkg.price;
      cartData.card.originalPrice = baseOriginalPrice;
    }
    cartData.dynamicFields = dynamicFieldsPayload;

    // Selecting a package replaces any EARLIER selection for this same service (loose individual
    // items, or a different package) — you can't book two things for one service at once. Items
    // belonging to any other service are never touched (see removeCartItemsForService).
    const hasExistingSelectionForThisService = cartItems.some(item =>
      String(getCartItemServiceId(item)) === String(service?._id || service?.id) &&
      !item.title.includes(pkg.title)
    );
    if (hasExistingSelectionForThisService) {
      await removeCartItemsForService(service?._id || service?.id);
    }

    const response = await addToCart(cartData);
    if (response?.success) {
      toast.success(`${pkg.title} added to cart!`);
    }
  };

  const handleAdd = async () => {
    if (!service) return;
    if (service.notPricedForZone) {
      toast.error("This service isn't priced for your zone yet. Please contact support.");
      return;
    }
    if (service.serviceType === 'image_base' && !consultation.available) {
      toast.error('Consultation booking is not available in your area yet.');
      return;
    }

    // Variant selection happens inline on the page, so the popup is intentionally off.
    // Kept behind an explicit flag rather than a bare `false &&` so it is not mistaken
    // for a broken condition. Flip SHOW_VARIANT_POPUP to restore the popup flow.
    if (SHOW_VARIANT_POPUP && service?.serviceType !== 'image_base' && variants.length > 0 && !showVariantPopup) {
      setShowVariantPopup(true);
      return;
    }

    // Validate required fields
    const missingFields = fields.filter(f => f.showToUser !== false && f.isRequired && !dynamicAnswers[f.name]);
    if (missingFields.length > 0) {
      toast.error(`Please fill out required field: ${missingFields[0].label}`);
      return;
    }

    // Everything from here on used to run with no error handling at all — if addToCart threw
    // (network error, a 400 from the server) or merely came back with success:false without
    // throwing, this function just silently did nothing: no error toast, no success toast, no
    // navigation. The staged selection stayed sitting on the page looking untouched, with zero
    // indication of whether it had actually gone anywhere — indistinguishable from a real bug in
    // the cart sync itself. Wrapping this in try/catch and checking the failure case explicitly
    // makes a real failure visible instead of silently invisible.
    try {
    const dynamicFieldsPayload = Object.keys(dynamicAnswers)
      .filter(key => {
        const field = fields.find(f => f.name === key);
        return field && field.showToUser !== false;
      })
      .map(key => {
        const field = fields.find(f => f.name === key);
        return {
          fieldId: field?._id || field?.id,
          name: key,
          label: field?.label || key,
          value: dynamicAnswers[key]
        };
      });
    // Add selected variants to dynamic fields
    if (selectedVariants.length > 0) {
      dynamicFieldsPayload.push({
        name: 'Selected Variants',
        label: 'Selected Variants',
        value: selectedVariants.map(v => `${v.title} (x${v.quantity || 1})${v.extraPrice > 0 ? ` (+₹${v.extraPrice * (v.quantity || 1)})` : ''}`).join(', ')
      });
    }

    const cartData = buildCartItemData({ service, category, brand });
    // Structured twin of the "Selected Variants" dynamicFields string just above — that string
    // is display-only. The server (and vendor payout, which prices each variant off its own
    // Pricing Matrix row) needs the actual variant ids and per-variant quantity, the same way
    // handleAddSubItem already provides them for the inline add-on flow.
    cartData.selectedVariants = (selectedVariants || [])
      .filter(v => v._id || v.id)
      .map(v => ({ variantId: v._id || v.id, title: v.title || '', quantity: Number(v.quantity) || 1, iconUrl: toAssetUrl(v.iconUrl || v.icon || '') || null }));
    // Group-based item picking (service.serviceGroups / customSelectedItems — "pick one item from
    // this group") is a completely separate selection mechanism from the `variants` cards above,
    // and it only ever wrote its picks into dynamicFieldsPayload as a free-text "Group: X" line.
    // That's what left BUG-024 in place after the variant-card fix: for a service like
    // "Switchboard Repair/Replacement" that uses group selection instead of variant cards,
    // selectedVariants stayed a permanently empty array — the admin/vendor/user "Booked Items"
    // views that read selectedVariants had nothing to show and fell back to the bare "...
    // Customized Items" title. Collecting the same picks into cartData.selectedVariants too (in
    // addition to, not instead of, the existing dynamicFields text) lets every view that already
    // knows how to render selectedVariants pick these up for free.
    const groupSelectedVariants = [];
    const collectGroupSelections = (groups) => {
      if (!groups) return;
      groups.forEach(group => {
        const groupId = group._id?.toString();
        const selectedVal = customSelectedItems[groupId];
        const selectedIds = Array.isArray(selectedVal)
          ? selectedVal
          : (selectedVal ? [selectedVal.toString()] : []);

        if (selectedIds.includes('skip')) {
          dynamicFieldsPayload.push({
            name: `Group: ${group.title}`,
            label: group.title,
            value: 'Skipped ("I don\'t need this")'
          });
        } else if (selectedIds.length > 0) {
          const itemTitles = [];
          selectedIds.forEach(id => {
            const selectedItem = group.items?.find(i => i._id?.toString() === id.toString());
            if (selectedItem) {
              itemTitles.push(`${selectedItem.title} (₹${selectedItem.price})`);
              groupSelectedVariants.push({
                variantId: selectedItem._id || id,
                title: selectedItem.title || '',
                quantity: 1
              });
            }
          });
          if (itemTitles.length > 0) {
            dynamicFieldsPayload.push({
              name: `Group: ${group.title}`,
              label: group.title,
              value: itemTitles.join(', ')
            });
          }
        }
      });
    };
    // subscription_base uses this exact same selectedPackage state/UI (see the plan cards below,
    // ~line 1836) but this stamping block used to only run for package_base — so a subscription
    // booking's cart item never carried which plan was picked (card.title stayed the bare service
    // title). visitLifecycleService.resolveVisitCountFromBooking matches the booked item's title
    // against Service.packages[].title to find the plan's visitsCredits/vendorPayout; with no plan
    // in the title that match always failed, silently defaulting every subscription booking to a
    // single visit regardless of how many visits/credits the customer actually paid for.
    if (service?.serviceType === 'package_base' || service?.serviceType === 'subscription_base') {
      if (selectedPackage && !isCustomizing) {
        cartData.card.title = `${service.title} - ${selectedPackage.title}`;
        // The backend's existingItemIndex match (userCartController.addToCart) compares against
        // this TOP-LEVEL title, not card.title — leaving it at the bare service.title meant every
        // package/customization for the same service looked identical to that match, so picking
        // a different package (or "Customized Items" below) could silently merge quantity/price
        // into whatever was already in the cart under that service instead of adding its own line.
        cartData.title = cartData.card.title;
        if (selectedPackage.duration) cartData.card.duration = selectedPackage.duration;
        dynamicFieldsPayload.push({
          name: 'Selected Package',
          label: 'Selected Package',
          value: selectedPackage.title
        });
        if (selectedPackage.includedItems && service.serviceGroups) {
          const includedGroups = selectedPackage.includedItems
            .map(incItem => service.serviceGroups.find(g => g._id?.toString() === incItem.serviceGroupId?.toString()))
            .filter(Boolean);
          collectGroupSelections(includedGroups);
        }
      } else {
        cartData.card.title = `${service.title} - Customized Items`;
        cartData.title = cartData.card.title;
        dynamicFieldsPayload.push({
          name: 'Selected Package',
          label: 'Selected Package',
          value: 'None (Custom Options Selection)'
        });
        collectGroupSelections(service.serviceGroups);
      }
    }
    cartData.selectedVariants = [...cartData.selectedVariants, ...groupSelectedVariants];
    if (service?.serviceType === 'minute_base') {
      cartData.card.duration = `${selectedDuration} Minutes`;
      dynamicFieldsPayload.push({
        name: 'Duration',
        label: 'Duration',
        value: `${selectedDuration} Minutes`
      });
    }
    cartData.price = finalPrice;
    cartData.unitPrice = finalPrice;
    // MINUTE_BASED: service.basePrice is the price of the MINIMUM duration only — using it as the
    // "original price" made Checkout bill the booking at the minimum (₹100) even for a 45-minute
    // (₹960) selection, since Checkout sends the original price as the booking's basePrice. There is no
    // strike-through MRP for a duration price, so the original is simply the selected duration's price.
    const baseOriginalPrice = service?.serviceType === 'minute_base'
      ? Number(calculatedPrice) || 0
      : Number(service.originalPrice || (calculatedPrice > 0 ? (service.basePrice || service.price || 0) : 0));
    cartData.originalPrice = baseOriginalPrice > 0 ? (baseOriginalPrice + variantExtraTotal) : finalPrice;
    if (cartData.card) {
      cartData.card.price = finalPrice;
      cartData.card.originalPrice = cartData.originalPrice;
    }
    cartData.dynamicFields = dynamicFieldsPayload;

    if (service?.serviceType === 'image_base') {
      cartData.selectedConsultantProducts = consultantSelectedProducts;
      if (consultantSelectedProducts.length > 0) {
        dynamicFieldsPayload.push({
          name: 'Selected Products',
          label: 'Selected Products',
          value: consultantSelectedProducts.map(p => p.name).join(', ')
        });
      }
    }

    // Replace an EARLIER, DIFFERENT selection for this same service (e.g. a package picked
    // earlier, now switching to Customized Items) — never touch items belonging to another
    // service, and never clear a matching selection that the backend's own by-title merge (see
    // cartController.addToCart) is about to update/accumulate anyway. This used to check for ANY
    // other service in the cart and wipe the whole thing, which is what made adding a second,
    // unrelated service (e.g. Inverter after an Electrician add-on) silently delete the first one.
    const conflictingSelectionForThisService = cartItems.some(item =>
      String(getCartItemServiceId(item)) === String(service?._id || service?.id) &&
      (item.card?.title || item.title) !== cartData.card.title
    );
    if (conflictingSelectionForThisService) {
      await removeCartItemsForService(service?._id || service?.id);
    }

    const response = await addToCart(cartData);
    if (response?.success) {
      toast.success('Added to cart');
      setShowVariantPopup(false);
      navigate('/user/cart');
    } else {
      // The request completed but the server said no (validation error, etc.) — surface
      // whatever it said instead of leaving the button looking like it did nothing.
      toast.error(response?.message || 'Could not add to cart. Please try again.');
    }
    } catch (error) {
      console.error('Add to cart error:', error);
      toast.error(error?.response?.data?.message || error?.message || 'Could not add to cart. Please try again.');
    }
  };

  if (loadingDetails && !service) {
    return (
      <div className="min-h-screen p-6" style={{ backgroundColor: 'var(--background)' }}>
        <Navbar locationLabel="Loading Service..." cartCount={cartCount} onSearchClick={() => { }} onLocationClick={() => navigate('/user/home')} />
        <div className="mx-auto max-w-3xl px-4 py-12">
          <div className="animate-pulse space-y-6">
            <div className="h-64 rounded-3xl w-full border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}></div>
            <div className="h-8 rounded-xl w-3/4" style={{ backgroundColor: 'var(--card-bg)' }}></div>
            <div className="h-4 rounded-lg w-1/2" style={{ backgroundColor: 'var(--card-bg)' }}></div>
            <div className="h-32 rounded-2xl w-full border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}></div>
          </div>
        </div>
      </div>
    );
  }

  if (!service) {
    return (
      <div className="min-h-screen p-6" style={{ backgroundColor: 'var(--background)' }}>
        <Navbar locationLabel="Premium service" cartCount={cartCount} onSearchClick={() => { }} onLocationClick={() => navigate('/user/home')} />
        <div className="mx-auto max-w-3xl px-4 py-12 text-center">
          <div className="rounded-[28px] border border-dashed border-border-color bg-card-bg p-10 shadow-sm" style={{ borderColor: 'var(--border)' }}>
            <h1 className="text-2xl font-semibold" style={{ color: 'var(--text-primary)' }}>Service not available</h1>
            <p className="mt-3 text-sm" style={{ color: 'var(--text-secondary)' }}>Open this page from a brand or category service card so we can load the live service data.</p>
          </div>
        </div>
      </div>
    );
  }
  const renderBlockContent = (block, isMobile = false) => {
    if (!block) return null;
    const data = block.data || {};
    switch (block.blockType) {
      case 'whats_included': {
        const itemsList = data.items || [];
        if (itemsList.length === 0) return null;
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3 sm:mb-3.5">
              {data.title || "What's Included"}
            </h4>
            <ul className="space-y-2.5 sm:space-y-3">
              {itemsList.map((item, idx) => (
                <li key={idx} className="flex gap-3 items-center">
                  <div className="w-5 h-5 rounded-full bg-[#10b981] flex items-center justify-center shrink-0 shadow-xs">
                    <FiCheck className="w-3 h-3 text-white stroke-[3]" />
                  </div>
                  <span className="text-xs sm:text-[13.5px] text-slate-700 dark:text-zinc-300 leading-normal font-normal">
                    {item}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      }
      case 'process':
      case 'how_it_works': {
        const stepsList = data.steps || [];
        if (stepsList.length === 0) return null;
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3.5 sm:mb-4">
              {data.title || "Our Process"}
            </h4>
            <div className="flex flex-col">
              {stepsList.map((step, idx) => {
                const title = typeof step === 'object' ? step.title : step;
                const desc = typeof step === 'object' ? step.desc : '';
                const img = typeof step === 'object' ? step.imageUrl : '';
                const isLast = idx === stepsList.length - 1;

                return (
                  <div key={idx} className="flex gap-3.5 items-start">
                    {/* Stepper column (badge + vertical line) */}
                    <div className="flex flex-col items-center shrink-0 self-stretch">
                      <div className="w-7 h-7 rounded-full bg-[#0F2942] dark:bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0 shadow-xs">
                        {idx + 1}
                      </div>
                      {!isLast && (
                        <div className="w-[1.5px] bg-slate-200 dark:bg-zinc-700 flex-1 my-1 min-h-[26px]" />
                      )}
                    </div>
                    {/* Content column */}
                    <div className={`flex-1 min-w-0 ${isLast ? 'pb-0' : 'pb-4'}`}>
                      <h5 className="font-bold text-xs sm:text-[14px] text-[#0F2942] dark:text-zinc-100 leading-snug">
                        {title}
                      </h5>
                      {desc && (
                        <p className="mt-1 text-[11.5px] sm:text-[12.5px] text-slate-600 dark:text-zinc-400 leading-relaxed font-normal">
                          {desc}
                        </p>
                      )}
                      {img && (
                        <div className="mt-2 w-20 h-20 rounded-md overflow-hidden border border-slate-200 dark:border-zinc-700">
                          <img src={toAssetUrl(img)} alt={title} className="w-full h-full object-cover" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }
      case 'warranty': {
        if (!data.description && !data.duration && !data.title) return null;
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <div className="flex items-center gap-2.5 mb-2.5">
              <div className="w-7 h-7 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <FiShield className="w-4 h-4" />
              </div>
              <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight">
                {data.title || `${data.duration || ''} Warranty`}
              </h4>
            </div>
            {data.title && data.duration && (
              <div className="inline-block px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold mb-2">
                {data.duration} Warranty
              </div>
            )}
            {data.description && (
              <p className="text-xs sm:text-[13px] leading-relaxed text-slate-600 dark:text-zinc-400 font-normal">
                {data.description}
              </p>
            )}
          </div>
        );
      }
      case 'please_note': {
        const notesList = data.notes || [];
        if (notesList.length === 0) return null;
        return (
          <div className="p-4 sm:p-5 bg-[#FEF9EE] dark:bg-amber-950/20 border border-[#FDE68A]/60 dark:border-amber-900/30 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-amber-100 tracking-tight mb-3 sm:mb-3.5">
              {data.title || "Before You Book"}
            </h4>
            <ul className="space-y-2.5 sm:space-y-3">
              {notesList.map((note, idx) => (
                <li key={idx} className="flex gap-3 items-center">
                  <div className="w-5 h-5 rounded-full bg-[#E58E26] flex items-center justify-center shrink-0 shadow-xs select-none">
                    <span className="text-white font-serif font-bold text-[12.5px] leading-none -translate-y-[0.5px]">i</span>
                  </div>
                  <span className="text-xs sm:text-[13.5px] text-slate-700 dark:text-amber-100/90 leading-normal font-normal">
                    {note}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      }
      case 'reviews': {
        const showCount = data.showCount || 5;
        const minRating = data.minRating || 1;
        const serviceRating = service?.rating || null;
        const serviceReviewCount = service?.reviewCount || 0;
        const allReviews = service?.reviews || [];
        const filteredReviews = allReviews
          .filter(r => r.rating && r.rating >= minRating)
          .slice(0, showCount);
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3 sm:mb-3.5">
              Customer Reviews
            </h4>
            {serviceRating > 0 && (
              <div className="flex items-center gap-3 p-3 rounded-md border mb-3" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                <div className="text-center">
                  <div className="text-2xl font-black text-amber-500">{serviceRating}</div>
                  <div className="flex gap-0.5 justify-center mt-0.5">
                    {[1,2,3,4,5].map(s => (
                      <FiStar key={s} className={`w-3 h-3 ${s <= Math.round(serviceRating) ? 'fill-amber-400 text-amber-400' : 'text-gray-300 dark:text-zinc-600'}`} />
                    ))}
                  </div>
                  <p className="text-[9px] mt-0.5 font-semibold" style={{ color: 'var(--text-muted)' }}>{serviceReviewCount ? `${serviceReviewCount} reviews` : 'Rating'}</p>
                </div>
                <div className="flex-1 space-y-1">
                  {[5,4,3,2,1].map(star => (
                    <div key={star} className="flex items-center gap-1.5">
                      <span className="text-[9px] w-2" style={{ color: 'var(--text-muted)' }}>{star}</span>
                      <FiStar className="w-2.5 h-2.5 fill-amber-400 text-amber-400 shrink-0" />
                      <div className="flex-1 h-1.5 bg-gray-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-400 rounded-full"
                          style={{ width: star === Math.round(serviceRating) ? '70%' : star < Math.round(serviceRating) ? '40%' : '10%' }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {filteredReviews.length > 0 && (
              <div className="space-y-2.5">
                {filteredReviews.map((rev, idx) => (
                  <div key={idx} className="border-b last:border-0 pb-2 last:pb-0 text-xs" style={{ borderColor: 'var(--border)' }}>
                    <div className="flex justify-between items-center">
                      <span className="font-semibold text-xs sm:text-sm" style={{ color: 'var(--text-primary)' }}>{rev.userName || rev.name || 'Customer'}</span>
                      <span className="text-amber-400 text-xs font-bold">{rev.rating}★</span>
                    </div>
                    {rev.comment && <p className="mt-1 leading-normal text-[11.5px] sm:text-xs" style={{ color: 'var(--text-secondary)' }}>{rev.comment}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }
      case 'before_after': {
        if (!data.beforeImage && !data.afterImage) return null;
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            {data.title && (
              <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3">
                {data.title}
              </h4>
            )}
            <div className="grid grid-cols-2 gap-3.5">
              {data.beforeImage && (
                <div className="relative aspect-square rounded-md overflow-hidden bg-gray-100 border" style={{ borderColor: 'var(--border)' }}>
                  <img src={toAssetUrl(data.beforeImage)} alt="Before" className="w-full h-full object-cover" />
                  <span className="absolute top-2 right-2 bg-black/70 text-white text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-md backdrop-blur-xs">Before</span>
                </div>
              )}
              {data.afterImage && (
                <div className="relative aspect-square rounded-md overflow-hidden bg-gray-100 border" style={{ borderColor: 'var(--border)' }}>
                  <img src={toAssetUrl(data.afterImage)} alt="After" className="w-full h-full object-cover" />
                  <span className="absolute top-2 right-2 bg-green-600/90 text-white text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-md shadow-sm">After</span>
                </div>
              )}
            </div>
          </div>
        );
      }
      case 'heading_text': {
        if (!data.heading && !data.text) return null;
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            {data.heading && (
              <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-2">
                {data.heading}
              </h4>
            )}
            {data.text && (
              <p className="text-xs sm:text-[13px] leading-relaxed text-slate-600 dark:text-zinc-400 font-normal whitespace-pre-line">
                {data.text}
              </p>
            )}
          </div>
        );
      }
      case 'image_gallery': {
        const imagesList = data.images || [];
        if (imagesList.length === 0) return null;
        const total = imagesList.length;
        const visibleImages = imagesList.slice(0, 6);
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3">
              {data.title || "Gallery"}
            </h4>
            <div className="grid grid-cols-3 gap-2.5">
              {visibleImages.map((img, imgIdx) => {
                const isLast = imgIdx === 5 && total > 6;
                return (
                  <div
                    key={imgIdx}
                    onClick={() => {
                      setLightboxImages(imagesList.map(toAssetUrl));
                      setLightboxIndex(imgIdx);
                    }}
                    className="aspect-square rounded-md overflow-hidden bg-gray-100 border cursor-pointer relative group transition-transform hover:scale-[1.02]"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <img src={toAssetUrl(img)} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    {isLast && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white text-base font-black">
                        +{total - 5}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }
      case 'faq': {
        const faqsList = data.faqs || [];
        if (faqsList.length === 0) return null;
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-2.5 sm:mb-3">
              {data.title || "FAQ"}
            </h4>
            <div className="space-y-1.5">
              {faqsList.map((faq, idx) => {
                const isOpen = expandedFaqIndex === idx;
                return (
                  <div
                    key={idx}
                    className="border border-gray-200/90 dark:border-zinc-800 rounded-md bg-white dark:bg-zinc-900/50 overflow-hidden transition-all"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedFaqIndex(isOpen ? null : idx)}
                      className="w-full flex items-center justify-between gap-2.5 text-left py-2 px-3 sm:py-2.5 sm:px-3 focus:outline-none cursor-pointer group"
                    >
                      <span className="text-xs sm:text-[12.5px] font-medium text-[#0F2942] dark:text-zinc-100 group-hover:text-[#B33A35] transition-colors leading-snug">
                        {faq.question}
                      </span>
                      <span className={`p-0.5 rounded shrink-0 text-[#0F2942] dark:text-zinc-300 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}>
                        <FiChevronDown className="w-3.5 h-3.5" />
                      </span>
                    </button>
                    {isOpen && (
                      <div className="px-3 pb-2.5 text-[11px] sm:text-[11.5px] leading-relaxed text-slate-600 dark:text-zinc-400 font-normal border-t border-gray-100 dark:border-zinc-800/80 pt-1.5">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }
      case 'rate_card': {
        const link = data.linkUrl || data.pdfUrl;
        const displayText = data.title || data.linkLabel || 'Learn more about this service';
        if (!link && !displayText) return null;

        const renderIcon = () => {
          if (data.iconUrl) {
            return <img src={toAssetUrl(data.iconUrl)} alt="" className="w-5 h-5 object-contain shrink-0" />;
          }
          if (data.iconType === 'book') {
            return (
              <svg className="w-5 h-5 text-slate-700 dark:text-zinc-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
            );
          }
          if (data.iconType === 'info') {
            return (
              <svg className="w-5 h-5 text-slate-700 dark:text-zinc-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            );
          }
          if (data.iconType === 'tag') {
            return (
              <svg className="w-5 h-5 text-slate-700 dark:text-zinc-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                <line x1="7" y1="7" x2="7.01" y2="7" />
              </svg>
            );
          }
          return (
            <svg className="w-5 h-5 text-slate-700 dark:text-zinc-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="8" y="2" width="13" height="17" rx="2" />
              <path d="M4 6.5v13.5a2 2 0 0 0 2 2h11" />
              <line x1="12" y1="7" x2="16" y2="7" />
              <line x1="12" y1="11" x2="17" y2="11" />
            </svg>
          );
        };

        const cardContent = (
          <div className="p-3.5 sm:p-4 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] flex items-center justify-between gap-3 w-full hover:border-gray-300 dark:hover:border-zinc-700 transition-all cursor-pointer group">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-6 h-6 flex items-center justify-center shrink-0">
                {renderIcon()}
              </div>
              <span className="text-xs sm:text-[13.5px] font-semibold text-[#0F2942] dark:text-zinc-100 leading-snug">
                {displayText}
              </span>
            </div>
            <FiChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-zinc-200 group-hover:translate-x-0.5 transition-all shrink-0" />
          </div>
        );

        return link ? (
          <a href={toAssetUrl(link)} target="_blank" rel="noreferrer" className="block w-full cursor-pointer no-underline">
            {cardContent}
          </a>
        ) : (
          cardContent
        );
      }
      case 'brands': {
        const brandItems = data.items || data.brandTitles || data.brandIds || [];
        const blockTitle = data.title || 'Brands We Service';
        
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3">
              {blockTitle}
            </h4>
            {brandItems.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {brandItems.map((brand, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border"
                    style={{ backgroundColor: 'rgba(139, 92, 246, 0.08)', color: '#7c3aed', borderColor: 'rgba(139, 92, 246, 0.25)' }}
                  >
                    {typeof brand === 'object' ? (brand.title || brand.name || brand._id) : brand}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 font-normal">Add brands in Page Builder to display here.</p>
            )}
          </div>
        );
      }
      case 'comparison': {
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3">
              {data.title || 'Compare Plans'}
            </h4>
            {data.linkUrl ? (
              <a
                href={toAssetUrl(data.linkUrl)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-between w-full p-3 border rounded-md transition-all cursor-pointer group shadow-xs"
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
              >
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">{data.linkLabel || 'View Comparison'}</span>
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 group-hover:translate-x-1 transition-transform">→</span>
              </a>
            ) : (
              <div className="p-3 rounded-md text-xs font-medium border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
                {data.linkLabel || 'Detailed plan comparison available'}
              </div>
            )}
          </div>
        );
      }
      case 'offer_image': {
        if (!data.imageUrl) return null;
        const headingTitle = data.title || data.altText;
        const offerContent = (
          <div className="w-full flex justify-center">
            <div className="w-full max-w-[320px] max-h-[260px] rounded-md overflow-hidden border shadow-sm transition-transform hover:scale-[1.01]" style={{ borderColor: 'var(--border)' }}>
              <img src={toAssetUrl(data.imageUrl)} alt={data.altText || 'Special Offer'} className="w-full h-full object-cover" />
            </div>
          </div>
        );
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full space-y-3">
            {headingTitle && (
              <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight">
                {headingTitle}
              </h4>
            )}
            {data.linkUrl ? (
              <a href={toAssetUrl(data.linkUrl)} target="_blank" rel="noreferrer" className="block w-full cursor-pointer">
                {offerContent}
              </a>
            ) : (
              <div className="w-full">{offerContent}</div>
            )}
          </div>
        );
      }
      case 'whats_not_included': {
        const notIncludedItems = data.items || [];
        if (notIncludedItems.length === 0) return null;
        return (
          <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-gray-200/80 dark:border-zinc-800 rounded-md shadow-[0_4px_20px_rgba(17,24,39,0.02)] w-full">
            <h4 className="text-sm sm:text-base font-bold text-[#0F2942] dark:text-zinc-100 tracking-tight mb-3 sm:mb-3.5">
              {data.title || "Not Included"}
            </h4>
            <ul className="space-y-2.5 sm:space-y-3">
              {notIncludedItems.map((item, idx) => (
                <li key={idx} className="flex gap-3 items-center">
                  <div className="w-5 h-5 rounded-full bg-[#ef4444] flex items-center justify-center shrink-0 shadow-xs">
                    <FiX className="w-3 h-3 text-white stroke-[3]" />
                  </div>
                  <span className="text-xs sm:text-[13.5px] text-slate-700 dark:text-zinc-300 leading-normal font-normal">
                    {item}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="h-auto pb-12 lg:pb-16" style={{ backgroundColor: 'var(--background)' }}>
      {/* 1. MOBILE FLOW */}
      <div className="md:hidden">
        {/* Header Image Section with Full-Bleed style on mobile */}
        <div
          className="relative w-full h-[180px] md:h-[320px] lg:h-[460px] overflow-hidden bg-gray-100 shadow-sm select-none"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        {serviceImages[activeImageIndex]?.type === 'video' ? (
          <video
            ref={videoRef}
            src={serviceImages[activeImageIndex]?.url}
            autoPlay
            muted
            loop
            playsInline
            className="h-full w-full object-cover cursor-pointer"
            onClick={togglePlay}
          />
        ) : (
          <img
            src={serviceImages[activeImageIndex]?.url}
            alt={service.title}
            className="h-full w-full object-cover transition-all duration-300"
            draggable="false"
          />
        )}
        {/* Soft Linear Overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent pointer-events-none" />

        {/* Banner Title Overlay */}
        {serviceImages[activeImageIndex]?.title && (
          <div className="absolute bottom-10 left-5 right-5 z-20 pointer-events-none">
            <span className="inline-block px-3 py-1 bg-black/60 backdrop-blur-md text-white text-xs font-bold rounded-lg border border-white/20 shadow-md">
              {serviceImages[activeImageIndex].title}
            </span>
          </div>
        )}

        {/* Play Button Overlay (only if video is paused/exists) */}
        {serviceImages[activeImageIndex]?.type === 'video' && !isPlaying && (
          <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
            <button
              onClick={togglePlay}
              className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-white/95 shadow-lg text-gray-800 hover:scale-105 active:scale-95 transition-all"
            >
              <svg className="w-6 h-6 fill-current ml-0.5 text-gray-800" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
          </div>
        )}

        {/* Back Button Overlay */}
        <button
          onClick={() => navigate(-1)}
          className="absolute left-4 top-4 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-white/95 dark:bg-zinc-900/90 text-slate-900 dark:text-zinc-100 shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer"
        >
          <FiArrowLeft className="w-3.5 h-3.5" />
        </button>


        {/* Progress Bar / Dots (Dynamic: shows only if more than 1 image) */}
        {serviceImages.length > 1 && (
          <div className="absolute bottom-4 left-5 flex gap-1.5 z-20">
            {serviceImages.map((_, dotIdx) => (
              <button
                key={dotIdx}
                type="button"
                onClick={() => setActiveImageIndex(dotIdx)}
                className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${activeImageIndex === dotIdx ? 'w-8 bg-brand' : 'w-2 bg-white/40 hover:bg-white/60'
                  }`}
                aria-label={`Go to slide ${dotIdx + 1}`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="w-full px-3.5 pt-4 md:pt-6 pb-4">
        {/* Title, Rating, and Description */}
        <div className="space-y-2">
          <h1 className="text-base font-semibold tracking-tight leading-tight" style={{ color: 'var(--text-primary)' }}>
            {service.title ? service.title.charAt(0).toUpperCase() + service.title.slice(1).toLowerCase() : ''}
          </h1>

          {/* Real admin-set rating/review count only — no "4.5 (1.2k reviews)" placeholder */}
          {(service.rating > 0 || service.reviewCount > 0) && (
            <div className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {service.rating > 0 && (
                <>
                  <FiStar className="fill-amber-400 text-amber-400" />
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{service.rating}</span>
                </>
              )}
              {service.reviewCount > 0 && <span>({service.reviewCount} reviews)</span>}
            </div>
          )}

          <p className="text-sm font-normal leading-relaxed pt-1" style={{ color: 'var(--text-secondary)' }}>
            {service.description}
          </p>

          {service.notPricedForZone && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-900/40 px-3.5 py-3">
              <FiAlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                This service isn't priced for your zone yet. Please contact support or check back later.
              </p>
            </div>
          )}
        </div>

        {/* IMAGE_CONSULTANT — set/product picker (mobile) */}
        {service?.serviceType === 'image_base' && (
          <ConsultantProductPicker
            categoryId={category?._id || service?.categoryId}
            selectedProducts={consultantSelectedProducts}
            onChangeSelectedProducts={setConsultantSelectedProducts}
            onConsultation={setConsultation}
          />
        )}

        {/* Service Groups Grid (e.g. Haircut, Massage, Shave etc.) */}
        {service?.serviceType === 'package_base' && service?.serviceGroups?.length > 0 && (
          <div className="mt-5 md:mt-8 space-y-3 md:space-y-4">
            <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Service Categories
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {service.serviceGroups.map((group, idx) => {
                const colors = cardColors[idx % cardColors.length];
                return group.iconUrl ? (
                  <div
                    key={group._id || idx}
                    onClick={() => setActiveCategoryModal(group)}
                    className="relative rounded-md overflow-hidden cursor-pointer select-none transition-all duration-200 hover:scale-[1.04] hover:shadow-md"
                    style={{ minHeight: '76px', borderColor: 'var(--border)', border: '1px solid var(--border)' }}
                  >
                    <img
                      src={toAssetUrl(group.iconUrl)}
                      alt={group.title}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                    <div className="relative z-10 flex flex-col justify-end h-full p-2" style={{ minHeight: '76px' }}>
                      <span className="text-[10px] font-black text-white tracking-tight leading-tight line-clamp-2 drop-shadow">
                        {group.title}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div
                    key={group._id || idx}
                    onClick={() => setActiveCategoryModal(group)}
                    className="flex flex-col items-center justify-center p-2 rounded-md border text-center transition-all duration-200 hover:scale-[1.04] hover:shadow-md cursor-pointer select-none"
                    style={{
                      backgroundColor: colors.bg,
                      borderColor: colors.border,
                      minHeight: '76px'
                    }}
                  >
                    <div className="w-7 h-7 rounded-[4px] bg-white/90 flex items-center justify-center mb-1 shadow-sm shrink-0">
                      <span className="text-xs font-black" style={{ color: colors.text }}>
                        {group.title ? group.title[0].toUpperCase() : 'S'}
                      </span>
                    </div>
                    <span className="text-[10px] font-bold tracking-tight leading-tight line-clamp-2" style={{ color: colors.text }}>
                      {group.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Service Variants styled like the features grid */}
        {renderVariantsList()}
        {/* Pricing / Duration Base */}

        {service?.serviceType === 'minute_base' && (
          <section className="mt-5 md:mt-8 py-4 px-4 rounded-md border shadow-[0_4px_20px_rgba(17,24,39,0.02)]" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <h2 className="text-sm font-semibold mb-2 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <FiClock className="text-brand" /> Select Massage Duration
            </h2>
            <p className="text-xs mb-3 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Standard base charge is <span className="font-semibold text-brand">₹{(service.basePrice || 0)} for {service.minimumMinutes || 30} Mins</span>. Extra duration will be charged at ₹{(service.pricePerMinute || 0)} per 10 Mins.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {durationOptions.map((mins) => {
                const minPrice = Number(service.basePrice || 0);
                const minMins = Number(service.minimumMinutes || 30);
                const extraRatePer10Mins = Number(service.pricePerMinute || 0);
                const currentDurationPrice = mins <= minMins
                  ? minPrice
                  : minPrice + (extraRatePer10Mins * ((mins - minMins) / 10));
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => chooseDuration(mins)}
                    className={`p-3 rounded-md border text-center transition-all flex flex-col items-center justify-center cursor-pointer ${selectedDuration === mins ? 'border-brand font-semibold shadow-xs' : ''
                      }`}
                    style={
                      selectedDuration === mins
                        ? { backgroundColor: 'rgba(255,159,69,0.12)', color: 'var(--primary)', borderColor: 'var(--primary)' }
                        : { backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)', borderColor: 'var(--border)' }
                    }
                  >
                    <span className="text-xs font-semibold">{formatDurationText(mins)}</span>
                    <span className="text-xs mt-1 font-medium" style={{ color: selectedDuration === mins ? 'var(--primary)' : 'var(--text-muted)' }}>₹{currentDurationPrice.toFixed(0)}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Packages Section */}
        {SHOW_PACKAGES_SECTION && service?.serviceType === 'package_base' && service?.packages?.length > 0 && (
          <section className="mt-5 md:mt-8 space-y-3 md:space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>Packages</h2>
            </div>
            <div className="space-y-3">
              {service.packages.filter(p => !p.title?.toLowerCase().includes('combo') && !p.title?.toLowerCase().includes('packege combo') && p.title !== 'Combos Packages').map((pkg, idx) => {
                const addedCount = getAddedPackageCount(pkg.title);
                const isPkgSelected = selectedPackage?.title === pkg.title;
                return (
                  <div
                    key={idx}
                    onClick={() => {
                      if (selectedPackage?.title === pkg.title && !isCustomizing) {
                        setSelectedPackage(null);
                      } else {
                        setSelectedPackage(pkg);
                        setIsCustomizing(false);
                      }
                    }}
                    className={`p-4 rounded-md border cursor-pointer transition-all flex items-center justify-between shadow-[0_4px_20px_rgba(17,24,39,0.02)] ${
                      addedCount > 0
                        ? 'border-emerald-500/30'
                        : isPkgSelected 
                        ? 'border-brand' 
                        : 'border-border-color hover:border-gray-300'
                    }`}
                    style={
                      addedCount > 0
                        ? { backgroundColor: 'rgba(16,185,129,0.04)' }
                        : isPkgSelected
                        ? { backgroundColor: 'rgba(255,159,69,0.1)' }
                        : { backgroundColor: 'var(--card-bg)' }
                    }
                  >
                    <div className="flex-1 min-w-0 pr-3">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <h3 className="font-semibold text-sm leading-tight" style={{ color: 'var(--text-primary)' }}>{pkg.title}</h3>
                        {pkg.isPopular && <span className="text-[9px] font-semibold uppercase bg-brand text-white px-2.5 py-0.5 rounded-full">Popular</span>}
                      </div>
                      {pkg.duration && <div className="text-[11px] font-semibold text-gray-400 mb-1.5 flex items-center gap-1"><FiClock /> {pkg.duration}</div>}
                      {pkg.description && <p className="text-[11px] font-normal leading-relaxed animate-fade-in" style={{ color: 'var(--text-secondary)' }}>{pkg.description}</p>}
                      
                      {pkg.allowUserEdit !== false && pkg.includedItems?.length > 0 && (addedCount > 0 || isPkgSelected) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPackage(pkg);
                            setIsCustomizing(true);
                            const el = document.getElementById('customize-package-section');
                            if (el) {
                              el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }
                          }}
                          className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300 underline mt-2 inline-block cursor-pointer"
                        >
                          edit your packages
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col items-end shrink-0 gap-2">
                      <div className="text-right">
                        <div className="font-semibold text-sm text-brand">₹{pkg.price}</div>
                        {pkg.originalPrice && Number(pkg.originalPrice) > Number(pkg.price) && <div className="text-[11px] text-gray-400 line-through">₹{pkg.originalPrice}</div>}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (addedCount > 0) {
                            toast.success(`${pkg.title} is already in your cart!`);
                          } else {
                            handleSelectPackage(pkg);
                          }
                        }}
                        className={`text-xs font-semibold px-4 py-1.5 rounded-md border transition-all ${
                          addedCount > 0
                            ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                            : isPkgSelected
                            ? 'text-white'
                            : 'hover:bg-brand/5'
                        }`}
                        style={
                          addedCount > 0
                            ? {}
                            : isPkgSelected
                            ? { backgroundColor: 'var(--primary)', borderColor: 'var(--primary)' }
                            : { borderColor: 'var(--primary)', color: 'var(--primary)', backgroundColor: 'transparent' }
                        }
                      >
                        {addedCount > 0 ? 'Added ✓' : 'Select'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Package Included Items List Section */}
        {service?.serviceType === 'package_base' && (
          (selectedPackage && selectedPackage.includedItems && selectedPackage.includedItems.length > 0) ||
          (!selectedPackage && Object.keys(customSelectedItems).some(groupId => {
            const val = customSelectedItems[groupId];
            return val && val.length > 0 && !val.includes('skip');
          }))
        ) && (
          <section id="customize-package-section" className="mt-5 md:mt-8 space-y-4 md:space-y-6 scroll-mt-24">
            <div className="border-b pb-4" style={{ borderColor: 'var(--border)' }}>
              <h2 className="text-[17px] font-bold" style={{ color: 'var(--text-primary)' }}>
                {selectedPackage ? "Package Includes" : "Your Customized Selection"}
              </h2>
            </div>
            
            <div className="py-1 space-y-3">
              <div className="grid grid-cols-1 gap-2">
                {selectedPackage ? (
                  selectedPackage.includedItems.map((incItem, i) => {
                    const groupId = incItem.serviceGroupId?.toString();
                    const selectedVal = customSelectedItems[groupId];
                    const selectedIds = Array.isArray(selectedVal)
                      ? selectedVal
                      : (selectedVal ? [selectedVal.toString()] : []);
                    
                    let displayItemTitle = incItem.selectedItemTitle;
                    if (selectedIds.includes('skip')) {
                      displayItemTitle = 'Skipped ("I don\'t need this")';
                    } else if (selectedIds.length > 0) {
                      const group = service.serviceGroups?.find(g => g._id?.toString() === groupId);
                      const matched = group?.items?.find(item => item._id?.toString() === selectedIds[0]);
                      if (matched) {
                        displayItemTitle = matched.title;
                      }
                    }

                    return (
                      <div key={i} className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        <span className="text-emerald-500 font-bold">✓</span>
                        <span>
                          {incItem.serviceGroupTitle}:{' '}
                          <span className="font-bold" style={{ color: 'var(--text-primary)' }}>{displayItemTitle}</span>
                        </span>
                      </div>
                    );
                  })
                ) : (
                  service.serviceGroups.map((group, i) => {
                    const groupId = group._id?.toString();
                    const selectedVal = customSelectedItems[groupId];
                    const selectedIds = Array.isArray(selectedVal)
                      ? selectedVal
                      : (selectedVal ? [selectedVal.toString()] : []);
                    
                    if (selectedIds.length === 0 || selectedIds.includes('skip')) return null;
                    
                    const matched = group.items?.find(item => item._id?.toString() === selectedIds[0]);
                    if (!matched) return null;

                    return (
                      <div key={i} className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        <span className="text-emerald-500 font-bold">✓</span>
                        <span>
                          {group.title}:{' '}
                          <span className="font-bold" style={{ color: 'var(--text-primary)' }}>{matched.title} (₹{matched.price})</span>
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </section>
        )}

        {/* Subscriptions Section */}
        {service?.serviceType === 'subscription_base' && service?.packages?.length > 0 && (
          <section className="mt-4 md:mt-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>Choose Subscription Plan</h2>
            </div>
            <div className="space-y-3">
              {service.packages.map((pkg, idx) => {
                const addedCount = getAddedPackageCount(pkg.title);
                const isPkgSelected = selectedPackage?.title === pkg.title;
                return (
                <div
                  key={idx}
                  onClick={() => {
                    if (addedCount > 0) {
                      toast.success(`${pkg.title} is already in your cart!`);
                      return;
                    }
                    handleSelectPackage(pkg);
                  }}
                  className={`p-3.5 sm:p-4 rounded-md border cursor-pointer transition-all flex flex-col gap-2.5 shadow-[0_4px_20px_rgba(17,24,39,0.02)] ${addedCount > 0 ? 'border-emerald-500/40' : isPkgSelected ? 'border-[#B33A35]' : 'border-border-color hover:border-[#B33A35]/40'
                    }`}
                  style={
                    addedCount > 0
                      ? { backgroundColor: 'rgba(16,185,129,0.06)' }
                      : isPkgSelected
                      ? { backgroundColor: 'rgba(179, 58, 53, 0.08)' }
                      : { backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }
                  }
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap mb-0.5">
                        <h3 className="font-bold text-sm sm:text-base leading-tight text-[#B33A35]">{pkg.title}</h3>
                        {pkg.isPopular && <span className="text-[9px] font-bold uppercase bg-[#B33A35] text-white px-2 py-0.5 rounded-full">Recommended Plan</span>}
                      </div>
                      <div className="text-[10.5px] font-medium flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}><FiClock className="w-3 h-3" /> Validity: {pkg.duration || '30 Days'}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-extrabold text-base sm:text-lg text-[#B33A35]">₹{pkg.price}</div>
                      {pkg.originalPrice && Number(pkg.originalPrice) > Number(pkg.price) && <div className="text-[10.5px] text-gray-400 line-through">₹{pkg.originalPrice}</div>}
                    </div>
                  </div>
 
                  {/* Predefined benefits displays */}
                  <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 p-2.5 rounded-md border text-[11px] font-medium" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                    <div className="flex items-start gap-1.5 min-w-0">
                      <FiCheckCircle className="text-[#B33A35] shrink-0 w-3 h-3 mt-0.5" />
                      <span className="leading-snug break-words" style={{ color: 'var(--text-primary)' }}>{pkg.visitsCredits || 4} Visits {pkg.visitFrequency ? `(${pkg.visitFrequency})` : 'Included'}</span>
                    </div>
                    {pkg.bookingDiscount > 0 && (
                      <div className="flex items-start gap-1.5 min-w-0">
                        <FiCheckCircle className="text-[#B33A35] shrink-0 w-3 h-3 mt-0.5" />
                        <span className="leading-snug break-words" style={{ color: 'var(--text-primary)' }}>{pkg.bookingDiscount}% Extra Discount</span>
                      </div>
                    )}
                    {pkg.freeInspection && (
                      <div className="flex items-start gap-1.5 min-w-0">
                        <FiCheckCircle className="text-[#B33A35] shrink-0 w-3 h-3 mt-0.5" />
                        <span className="leading-snug break-words" style={{ color: 'var(--text-primary)' }}>Free Inspection/Checkup</span>
                      </div>
                    )}
                    {pkg.prioritySupport && (
                      <div className="flex items-start gap-1.5 min-w-0">
                        <FiCheckCircle className="text-[#B33A35] shrink-0 w-3 h-3 mt-0.5" />
                        <span className="leading-snug break-words" style={{ color: 'var(--text-primary)' }}>Priority Support</span>
                      </div>
                    )}
                    {pkg.memberPricing && (
                      <div className="flex items-start gap-1.5 min-w-0">
                        <FiCheckCircle className="text-[#B33A35] shrink-0 w-3 h-3 mt-0.5" />
                        <span className="leading-snug break-words" style={{ color: 'var(--text-primary)' }}>Special Member Prices</span>
                      </div>
                    )}
                  </div>
 
                  {pkg.description && <p className="text-[10.5px] font-normal leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{pkg.description}</p>}
 
                  <div className="flex justify-end pt-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (addedCount > 0) {
                          toast.success(`${pkg.title} is already in your cart!`);
                        } else {
                          handleSelectPackage(pkg);
                        }
                      }}
                      className={`text-[11px] font-bold px-4 py-1.5 rounded-md border transition-all ${addedCount > 0
                        ? 'text-white bg-emerald-600 border-emerald-600'
                        : isPkgSelected
                        ? 'text-white bg-[#B33A35] border-[#B33A35]'
                        : 'text-[#B33A35] border-[#B33A35] hover:bg-red-50/50'
                        }`}
                    >
                      {addedCount > 0 ? 'Added ✓' : 'Select Plan'}
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          </section>
        )}

        {fields.filter(f => f.showToUser !== false).length > 0 && (
          <section className="mt-3 py-2 px-1">
            <div className="flex items-center gap-2 mb-4">
              <span className="p-1.5 bg-orange-50 text-brand rounded-lg">
                <FiSliders className="w-5 h-5" />
              </span>
              <h2 className="text-xl font-normal" style={{ color: 'var(--text-primary)' }}>Custom Options</h2>
            </div>

            <div className="space-y-4">
              {fields.filter(f => f.showToUser !== false).map((field) => {
                const value = dynamicAnswers[field.name] || '';
                return (
                  <div key={field._id || field.name} className="space-y-1">
                    <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {field.label} {field.isRequired && <span className="text-red-500">*</span>}
                    </label>

                    {/* Render inputs based on type */}
                    {field.fieldType === 'text' && (
                      <input
                        type="text"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-orange-300 outline-none"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'number' && (
                      <input
                        type="number"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-orange-300 outline-none"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'textarea' && (
                      <textarea
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-orange-300 outline-none"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        rows={3}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'dropdown' && (
                      <select
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-orange-300 outline-none"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      >
                        <option value="" style={{ backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)' }}>Select Option</option>
                        {(field.options || []).map(opt => (
                          <option key={opt} value={opt} style={{ backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)' }}>{opt}</option>
                        ))}
                      </select>
                    )}

                    {field.fieldType === 'radio' && (
                      <div className="flex flex-wrap gap-3 pt-1">
                        {(field.options || []).map(opt => (
                          <label key={opt} className="flex items-center gap-1.5 text-sm cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                            <input
                              type="radio"
                              name={field.name}
                              value={opt}
                              checked={value === opt}
                              onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                            />
                            {opt}
                          </label>
                        ))}
                      </div>
                    )}

                    {field.fieldType === 'checkbox' && (
                      <label className="flex items-center gap-2 py-1 text-sm cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                        <input
                          type="checkbox"
                          checked={!!value}
                          onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.checked }))}
                        />
                        Enable this Option
                      </label>
                    )}

                    {field.fieldType === 'date' && (
                      <input
                        type="date"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-orange-300 outline-none"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'time' && (
                      <input
                        type="time"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-orange-300 outline-none"
                        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {/* File / Image Uploader with progress indicator */}
                    {(field.fieldType === 'image' || field.fieldType === 'file') && (
                      <div className="flex flex-col gap-2 pt-1">
                        <input
                          type="file"
                          accept={field.fieldType === 'image' ? 'image/*' : '*'}
                          disabled={uploadingFiles[field.name]}
                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              handleFileUpload(field.name, e.target.files[0]);
                            }
                          }}
                          className="text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-orange-50 file:text-brand hover:file:bg-orange-100/50"
                        />
                        {uploadingFiles[field.name] && <p className="text-[10px] text-brand animate-pulse">Uploading file...</p>}
                        {value && (
                          <div className="flex items-center gap-2 p-1.5 rounded-lg border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                            <span className="text-[10px] text-green-700 font-bold bg-green-50 px-1.5 py-0.5 rounded border border-green-100">UPLOADED</span>
                            <a href={value} target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline truncate flex-1">{value}</a>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Location Picker */}
                    {field.fieldType === 'location' && (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Latitude, Longitude coordinates"
                          className="flex-1 p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-orange-300 outline-none"
                          style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                          value={value}
                          onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                          required={field.isRequired}
                        />
                        <button
                          type="button"
                          onClick={() => fetchCurrentLocation(field.name)}
                          className="px-3 bg-orange-50 hover:bg-orange-100/50 text-brand rounded-xl text-xs font-semibold border border-orange-100"
                        >
                          Locate Me
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

      {/* Variant Selection Popup */}
      <AnimatePresence>
        {showVariantPopup && (
          <>
            {/* Backdrop */}
            <motion.div
              key="variant-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
              onClick={() => setShowVariantPopup(false)}
            />
            {/* Bottom Sheet */}
            <motion.div
              key="variant-sheet"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="fixed inset-x-0 bottom-0 z-50 rounded-t-[28px] shadow-2xl pb-[env(safe-area-inset-bottom)]"
              style={{
                backgroundColor: isDark ? '#0A0911' : '#FFFFFF',
                borderTop: `1px solid ${isDark ? '#232733' : '#slate-100'}`
              }}
            >
              {/* Header */}
              <div
                className="flex items-center justify-between px-5 pt-5 pb-4 border-b"
                style={{ borderColor: isDark ? '#232733' : '#F1F5F9' }}
              >
                <div>
                  <h3 className="text-lg font-semibold" style={{ color: isDark ? '#F8FAFC' : '#1F2937' }}>Select Variants</h3>
                  <p className="text-xs mt-0.5" style={{ color: isDark ? '#94A3B8' : '#6B7280' }}>Optional add-ons for this service</p>
                </div>
                <button
                  onClick={() => setShowVariantPopup(false)}
                  className="w-9 h-9 flex items-center justify-center rounded-full"
                  style={{
                    backgroundColor: isDark ? '#11141B' : '#F8F9FA',
                    color: isDark ? '#CBD5E1' : '#6B7280'
                  }}
                >
                  <FiX className="w-5 h-5" />
                </button>
              </div>

              {/* Variant Grid */}
              <div className="px-5 py-4 max-h-[50vh] overflow-y-auto">
                <div className="grid grid-cols-3 gap-3 items-stretch">
                  {variants.map((variant, idx) => {
                    const isSelected = selectedVariants.some(v => (v._id || v.title) === (variant._id || variant.title));
                    const color = cardColors[idx % cardColors.length];
                    return (
                      <button
                        key={variant._id || idx}
                        type="button"
                        onClick={() => toggleVariant(variant)}
                        className="flex flex-col items-center justify-between p-2 rounded-md border text-center w-full min-h-[96px] shadow-[0_1px_4px_rgba(0,0,0,0.01)] transition-transform duration-200 hover:scale-[1.01] active:scale-95 cursor-pointer relative"
                        style={{
                          backgroundColor: color.bg,
                          borderColor: isSelected ? 'var(--primary)' : color.border,
                          borderWidth: isSelected ? '2px' : '1px'
                        }}
                      >
                        {isSelected && variant.iconUrl && (
                          <span
                            className="absolute -top-1.5 -right-1.5 flex items-center justify-center w-4.5 h-4.5 rounded-full text-[9px] font-bold shadow-md z-10"
                            style={{ backgroundColor: 'var(--primary)', color: '#fff' }}
                          >
                            ✓
                          </span>
                        )}
                        {variant.iconUrl ? (
                          <div className="w-11 h-11 rounded-lg overflow-hidden border border-white/20 mb-1 flex-shrink-0 bg-white shadow-sm">
                            <img src={toAssetUrl(variant.iconUrl)} alt={variant.title} className="w-full h-full object-cover" />
                          </div>
                        ) : (
                          <div className="flex items-center justify-center mb-0.5">
                            <span
                              className="flex items-center justify-center w-5 h-5 rounded-full border-[1.5px] text-[9px] font-bold transition-all"
                              style={isSelected
                                ? { borderColor: 'var(--primary)', backgroundColor: 'var(--primary)', color: '#fff' }
                                : { borderColor: color.text, color: color.text }
                              }
                            >
                              {isSelected ? '✓' : <FiPlus className="w-2.5 h-2.5" />}
                            </span>
                          </div>
                        )}
                        <span
                          className="text-[10px] font-bold tracking-tight leading-tight line-clamp-1 my-0.5 flex-1 flex items-center justify-center"
                          style={{ color: color.text }}
                        >
                          {variant.title}
                        </span>
                        <span
                          className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full transition-all shrink-0"
                          style={isSelected
                            ? { color: '#fff', backgroundColor: 'var(--primary)' }
                            : { color: color.text, backgroundColor: 'rgba(255,255,255,0.6)' }
                          }
                        >
                          {variant.extraPrice > 0 ? `+₹${variant.extraPrice}` : 'Free'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Price Breakdown + Confirm */}
              <div
                className="px-5 pt-3 pb-6 border-t"
                style={{ borderColor: isDark ? '#232733' : '#F1F5F9' }}
              >
                {/* Price Preview */}
                <div
                  className="mb-4 p-3 rounded-2xl text-xs space-y-1"
                  style={{ backgroundColor: isDark ? '#11141B' : '#F8F9FA' }}
                >
                  <div className="flex justify-between" style={{ color: isDark ? '#CBD5E1' : '#6B7280' }}>
                    <span>Base price</span>
                    <span className="font-semibold" style={{ color: isDark ? '#F8FAFC' : '#1F2937' }}>₹{calculatedPrice}</span>
                  </div>
                  {selectedVariants.map((v, i) => (
                    <div key={i} className="flex justify-between" style={{ color: isDark ? '#CBD5E1' : '#6B7280' }}>
                      <span>{v.title}</span>
                      <span className="font-semibold text-brand">+₹{v.extraPrice}</span>
                    </div>
                  ))}
                  <div
                    className="flex justify-between pt-1 border-t"
                    style={{
                      borderColor: isDark ? '#232733' : '#E5E7EB',
                      color: isDark ? '#F8FAFC' : '#1F2937'
                    }}
                  >
                    <span className="font-bold">Total</span>
                    <span className="font-bold text-base text-brand">₹{finalPrice}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAdd}
                  className="w-full py-3.5 rounded-2xl font-semibold text-white text-sm shadow-lg transition-transform hover:scale-[1.01]"
                  style={{ background: 'linear-gradient(to right, var(--primary), var(--primary-dark, #e08a30))' }}
                >
                  Add to Cart — ₹{finalPrice}
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
          {/* Mobile Dynamic Blocks Renderer */}
          <div className="flex flex-col gap-4 w-full mt-6 pb-24">
            {pageBlocks
              .filter(b => b.isVisible && b.blockType !== 'banner_slider')
              .map(block => ({ block, content: renderBlockContent(block, true) }))
              .filter(item => item.content !== null)
              .map(({ block, content }, idx) => (
                <div key={block._id || idx} className="w-full">
                  {content}
                </div>
              ))}
          </div>
      </div>

      {/* Mobile Sticky Bottom Bar — the SAME BottomCheckoutBar the category page uses, so this
          reads as one consistent cart experience instead of two different hand-rolled bars with
          their own fonts/spacing. finalPrice > 0 (an active, not-yet-committed selection made on
          THIS page via the tiles above — see updateVariantQuantity, which only stages locally
          until "Select & Add" is pressed) takes priority over the real cart total: this used to
          check cartItems.length first, so once the real cart already held anything from an
          earlier visit, this bar got stuck on that OLD total/"View Cart" forever and the button
          to actually commit a new selection disappeared entirely. */}
      {/* image_base is intentionally priced at ₹0 (see calculatedPrice above — this is a free
          consultation booking, not a purchase), so it needs its own bar-visibility condition:
          finalPrice > 0 never becomes true for it, and it has no cartItems until this Add button
          is actually pressed once. */}
      {(cartItems.length > 0 || finalPrice > 0 || service?.serviceType === 'image_base') && (
        <div className="lg:hidden">
          {finalPrice > 0 || service?.serviceType === 'image_base' ? (
            <BottomCheckoutBar
              total={finalPrice}
              originalTotal={service.originalPrice}
              buttonText={service.serviceType === 'image_base' ? 'Book Consultation' : (variants.length > 0 ? 'Select & Add' : 'Add to cart')}
              onClick={handleAdd}
              note={
                service.serviceType === 'minute_base'
                  ? `${selectedDuration} Mins`
                  : service.serviceType === 'image_base'
                    ? (!consultation.available ? 'Not available in your area' : consultantSelectedProducts.length > 0 ? `Consultation fee · ${consultantSelectedProducts.length} selected` : (finalPrice > 0 ? 'Consultation fee' : 'Free consultation booking'))
                    : (selectedVariants.length > 0 ? `+ ${selectedVariants.length} add-on${selectedVariants.length > 1 ? 's' : ''}` : 'Inclusive of taxes and charges')
              }
            />
          ) : (
            <BottomCheckoutBar
              total={cartItems.reduce((acc, item) => acc + Number(item.price || 0), 0)}
              buttonText="View Cart"
              onClick={() => navigate('/user/cart')}
              note={`${cartItems.length} item${cartItems.length > 1 ? 's' : ''} in cart`}
            />
          )}
        </div>
      )}
    </div>
      
      <div className="hidden md:block w-full max-w-[1280px] mx-auto px-4 md:px-6 pt-20 md:pt-24 pb-6 font-sans">
        {/* Top Navbar */}
        <div className="mb-6">
          <Navbar 
            locationLabel={currentCity?.name || 'Select location'} 
            cartCount={cartCount} 
            onSearchClick={() => { }} 
            onLocationClick={() => navigate('/user/home')} 
          />
        </div>

        {/* Hero Section Grid */}
        <div className="grid grid-cols-12 gap-6 lg:gap-8 items-start mb-8 mt-4 md:mt-6">
          {/* Left: Main Image/Video & Thumbnails */}
          <div className="col-span-12 md:col-span-7 lg:col-span-8 space-y-4">
            <div className="relative w-full aspect-[1.8/1] rounded-md md:rounded-lg overflow-hidden shadow-sm border" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
              {serviceImages[activeImageIndex]?.type === 'video' ? (
                <video
                  ref={videoRef}
                  src={serviceImages[activeImageIndex]?.url}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : (
                <img
                  src={serviceImages[activeImageIndex]?.url}
                  alt={service.title}
                  className="h-full w-full object-cover transition-all duration-300"
                />
              )}
              {serviceImages[activeImageIndex]?.title && (
                <div className="absolute bottom-4 left-4 right-4 z-20 pointer-events-none">
                  <span className="inline-block px-3.5 py-1.5 bg-black/65 backdrop-blur-md text-white text-xs lg:text-sm font-bold rounded-xl border border-white/20 shadow-lg">
                    {serviceImages[activeImageIndex].title}
                  </span>
                </div>
              )}
            </div>

            {/* Thumbnail Carousel */}
            {serviceImages.length > 1 && (
              <div className="flex items-center gap-3 justify-center">
                <button
                  onClick={() => setActiveImageIndex(prev => (prev - 1 + serviceImages.length) % serviceImages.length)}
                  className="p-1.5 rounded-full border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors"
                >
                  <FiChevronLeft className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-2 overflow-x-auto py-1 scrollbar-none">
                  {serviceImages.map((img, idx) => (
                    <button
                      key={idx}
                      onClick={() => setActiveImageIndex(idx)}
                      className={`w-16 h-12 rounded-xl overflow-hidden border-2 transition-all relative ${
                        activeImageIndex === idx ? 'border-[#B33A35] scale-105' : 'hover:border-gray-300'
                      }`}
                      style={activeImageIndex !== idx ? { borderColor: 'var(--border)' } : {}}
                    >
                      {img.type === 'video' ? (
                        <div className="w-full h-full relative bg-black flex items-center justify-center">
                          <video src={img.url} className="w-full h-full object-cover opacity-60" muted />
                          <span className="absolute inset-0 flex items-center justify-center text-white text-[10px] bg-black/30">
                            ▶
                          </span>
                        </div>
                      ) : (
                        <img src={img.url} alt="" className="w-full h-full object-cover" />
                      )}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setActiveImageIndex(prev => (prev + 1) % serviceImages.length)}
                  className="p-1.5 rounded-full border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors"
                >
                  <FiChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Right: Title, Badge, Star, Description & Features Grid */}
          <div className="col-span-12 md:col-span-5 lg:col-span-4 space-y-5 pt-2">
            <div className="space-y-2">
              <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold" style={{ backgroundColor: 'rgba(179, 58, 53, 0.08)', color: '#B33A35' }}>
                {category?.title || 'Mens and kids salon'}
              </span>
              <h1 className="text-2xl md:text-2xl lg:text-3xl font-black leading-tight" style={{ color: 'var(--text-primary)' }}>
                {service.title ? service.title.charAt(0).toUpperCase() + service.title.slice(1).toLowerCase() : ''}
              </h1>
              {/* Real admin-set rating/review count only — no fabricated placeholder */}
              {(service.rating > 0 || service.reviewCount > 0) && (
                <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {service.rating > 0 && (
                    <>
                      <FiStar className="fill-amber-400 text-amber-400 w-4 h-4" />
                      <span className="font-extrabold" style={{ color: 'var(--text-primary)' }}>{service.rating}</span>
                    </>
                  )}
                  {service.reviewCount > 0 && <span style={{ color: 'var(--text-muted)' }}>({service.reviewCount} reviews)</span>}
                </div>
              )}
              <p className="text-sm leading-relaxed font-normal pt-2" style={{ color: 'var(--text-secondary)' }}>
                {service.description}
              </p>
            </div>




            {/* MINUTE_BASED — Add to cart for the chosen duration (wide screens ≥1024px only; below that the bottom bar is the single Add button) */}
            {service?.serviceType === 'minute_base' && (
              <div className="hidden lg:block border rounded-md p-4 md:p-6 shadow-sm space-y-3 mt-4 bg-white dark:bg-zinc-900" style={{ borderColor: 'var(--border)' }}>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Selected duration</p>
                    <p className="text-base font-black" style={{ color: 'var(--text-primary)' }}>{formatDurationText(selectedDuration)}</p>
                  </div>
                  <p className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>₹{Math.round(finalPrice)}</p>
                </div>
                <button
                  type="button"
                  onClick={handleAdd}
                  className="w-full py-3.5 rounded-2xl font-extrabold text-sm text-white shadow-lg transition-all cursor-pointer active:scale-[0.98]"
                  style={{ background: 'linear-gradient(to right, var(--primary), var(--primary-dark, #e08a30))' }}
                >
                  Add to cart
                </button>
                {(() => {
                  // What this service already has in the cart — shown here so the page has ONE cart
                  // action (the separate Cart box is hidden for minute-based services).
                  const inCart = cartItems.find((i) => String(i.serviceId?._id || i.serviceId) === String(service._id || service.id));
                  if (!inCart) return null;
                  const cartDuration = String(inCart.card?.duration || '').match(/(\d+)/);
                  const cartMins = cartDuration ? Number(cartDuration[1]) : null;
                  return (
                    <div className="rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--card-bg)' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        In your cart: <strong style={{ color: 'var(--text-primary)' }}>{cartMins ? formatDurationText(cartMins) : 'this service'}</strong> · ₹{Number(inCart.price || 0)}
                      </span>
                      <button type="button" onClick={() => navigate('/user/cart')} className="font-bold underline cursor-pointer" style={{ color: 'var(--primary)' }}>View cart</button>
                    </div>
                  );
                })()}
                {(() => {
                  // Already in the cart with a different duration → adding replaces it (see addToCart).
                  const inCart = cartItems.find((i) => String(i.serviceId?._id || i.serviceId) === String(service._id || service.id));
                  const cartDuration = String(inCart?.card?.duration || '').match(/(\d+)/);
                  if (!inCart || !cartDuration || Number(cartDuration[1]) === Number(selectedDuration)) return null;
                  return (
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Adding {formatDurationText(selectedDuration)} replaces the {formatDurationText(Number(cartDuration[1]))} in your cart.
                    </p>
                  );
                })()}
              </div>
            )}

            {/* IMAGE_CONSULTANT — Book Consultation (wide screens ≥1024px only; below that the bottom bar is the single Add button) */}
            {service?.serviceType === 'image_base' && (
              <div className="hidden lg:block border rounded-md p-4 md:p-6 shadow-sm space-y-3 mt-4 bg-white dark:bg-zinc-900" style={{ borderColor: 'var(--border)' }}>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Consultation fee</p>
                    <p className="text-2xl font-black" style={{ color: 'var(--text-primary)' }}>
                      {finalPrice > 0 ? `₹${finalPrice}` : 'Free'}
                    </p>
                  </div>
                  {consultantSelectedProducts.length > 0 && (
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {consultantSelectedProducts.length} selected
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAdd}
                  disabled={!consultation.available}
                  className="w-full py-3.5 rounded-2xl font-extrabold text-sm text-white shadow-lg transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ background: 'linear-gradient(to right, var(--primary), var(--primary-dark, #e08a30))' }}
                >
                  {consultation.available ? 'Book Consultation' : 'Not available in your area'}
                </button>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  An expert visits your home. The items you select are only a reference for the consultation.
                </p>
              </div>
            )}

            {/* CART Sidebar widget */}
            <div className={`border rounded-md p-4 md:p-6 shadow-sm space-y-4 md:space-y-6 mt-4 bg-white dark:bg-zinc-900 ${service?.serviceType === 'minute_base' ? 'hidden' : ''}`} style={{ borderColor: 'var(--border)' }}>
              <h4 className="text-xs font-black uppercase tracking-wider border-b pb-3" style={{ color: 'var(--text-muted)', borderColor: 'var(--border)' }}>Cart</h4>
              
              {cartItems.length > 0 ? (
                <div className="space-y-6">
                  {/* Cart Items List */}
                  <div className="space-y-4 max-h-[300px] overflow-y-auto pr-1">
                    {cartItems.map((item, index) => {
                      const itemPrice = Number(item.price || 0);
                      return (
                        <div key={item._id || index} className="flex justify-between items-center gap-4">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>{item.title}</p>
                          </div>
                          
                          {/* Quantity pill selector */}
                          <div className="flex items-center gap-2 border border-violet-200 dark:border-zinc-700 bg-violet-50/50 dark:bg-zinc-800/40 rounded-lg px-2.5 py-0.5 shrink-0">
                            <button 
                              onClick={() => handleDecreaseQuantity(item._id || item.id)} 
                              className="text-[#B33A35] font-extrabold text-sm hover:scale-110 active:scale-95 cursor-pointer px-1"
                            >
                              -
                            </button>
                            <span className="text-slate-800 dark:text-white font-extrabold text-xs">{item.serviceCount}</span>
                            <button 
                              onClick={() => handleIncreaseQuantity(item._id || item.id)} 
                              className="text-[#B33A35] font-extrabold text-xs hover:scale-110 active:scale-95 cursor-pointer px-1"
                            >
                              +
                            </button>
                          </div>

                          <span className="text-xs font-bold shrink-0 min-w-[50px] text-right" style={{ color: 'var(--text-primary)' }}>
                            ₹{itemPrice}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Red checkout/view cart button */}
                  <button
                    onClick={() => navigate('/user/cart')}
                    className="w-full py-4 bg-[#B33A35] hover:bg-[#9E2E2A] text-white font-extrabold text-xs rounded-2xl shadow-lg shadow-[#B33A35]/15 transition-all flex items-center justify-between px-6 cursor-pointer active:scale-[0.98]"
                  >
                    <span className="text-sm font-black">₹{cartItems.reduce((acc, item) => acc + Number(item.price || 0), 0)}</span>
                    <span className="h-4 w-[1px] bg-white/30 mx-2" />
                    <span className="uppercase tracking-wider flex items-center gap-1.5">View Cart <FiShoppingBag /></span>
                  </button>
                </div>
              ) : (
                <div className="text-center py-8">
                  <FiShoppingBag className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  <p className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>No items in your cart</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* IMAGE_CONSULTANT — set/product picker (desktop) */}
        {service?.serviceType === 'image_base' && (
          <div className="py-6 border-y mb-8" style={{ borderColor: 'var(--border)' }}>
            <ConsultantProductPicker
              categoryId={category?._id || service?.categoryId}
              selectedProducts={consultantSelectedProducts}
              onChangeSelectedProducts={setConsultantSelectedProducts}
              onConsultation={setConsultation}
            />
          </div>
        )}

        {/* Service Categories Section */}
        {service?.serviceType === 'package_base' && service?.serviceGroups?.length > 0 && (
          <div className="py-6 border-y mb-8" style={{ borderColor: 'var(--border)' }}>
            <h2 className="text-base font-extrabold mb-5" style={{ color: 'var(--text-primary)' }}>
              Service Categories
            </h2>
            
            {/* Desktop and Tablet grid view (Image on top, Title + Action at bottom) */}
            <div className="hidden md:grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 py-2">
              {service.serviceGroups.map((group, idx) => {
                const groupImage = toAssetUrl(group.iconUrl || service?.image || service?.icon || service?.bannerImage) || 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=400';
                return (
                  <div
                    key={group._id || idx}
                    onClick={() => setActiveCategoryModal(group)}
                    className="flex flex-col justify-between rounded-md border p-2.5 flex-1 transition-all select-none group shadow-xs bg-white dark:bg-zinc-900 cursor-pointer hover:scale-[1.02]"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div>
                      {/* Top Card Image */}
                      <div className="w-full aspect-[4/3] rounded-md overflow-hidden bg-slate-100 dark:bg-zinc-800 relative mb-2.5">
                        <img
                          src={groupImage}
                          alt={group.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>

                      {/* Title */}
                      <h4
                        className="font-semibold text-[13px] line-clamp-2 leading-[1.3] mb-2 min-h-[34px]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {group.title}
                      </h4>
                    </div>

                    {/* Action button */}
                    <div className="flex items-center justify-between pt-2 border-t w-full" style={{ borderColor: 'var(--border)' }}>
                      <span className="text-[10px] text-gray-400 font-normal">Variants</span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setActiveCategoryModal(group); }}
                        className="px-2.5 py-0.5 rounded-md border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-[#B33A35] font-bold text-[11px] hover:border-[#B33A35] hover:bg-red-50/40 dark:hover:bg-red-950/20 transition-all cursor-pointer shadow-xs active:scale-95"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Mobile original horizontal list view */}
            <div className="md:hidden flex flex-wrap items-center gap-3 py-2">
              {service.serviceGroups.map((group, idx) => {
                return (
                  <div
                    key={group._id || idx}
                    onClick={() => setActiveCategoryModal(group)}
                    className="flex items-center gap-4 rounded-md border transition-all duration-200 hover:scale-[1.02] cursor-pointer select-none overflow-hidden min-w-[220px] bg-white dark:bg-zinc-900"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    {group.iconUrl ? (
                      <div className="w-14 h-14 shrink-0 overflow-hidden">
                        <img src={toAssetUrl(group.iconUrl)} alt={group.title} className="w-full h-full object-cover" />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-md flex items-center justify-center shadow-sm shrink-0 ml-4" style={{ backgroundColor: 'rgba(179, 58, 53, 0.08)' }}>
                        <span className="text-sm font-black" style={{ color: '#B33A35' }}>
                          {group.title ? group.title[0].toUpperCase() : 'S'}
                        </span>
                      </div>
                    )}
                    <div className={group.iconUrl ? 'py-3 pr-4' : 'pr-4'}>
                      <h4 className="text-xs font-black" style={{ color: 'var(--text-primary)' }}>{group.title}</h4>
                      <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Custom selection available</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}



        {/* Two-Column Split Layout or Full Width Grid */}
        {SHOW_PACKAGES_SECTION && service?.serviceType === 'package_base' && service?.packages?.length > 0 ? (
          <div className="grid grid-cols-12 gap-8 items-start mb-12">
            {/* Left Column: Packages and Variants */}
            <div className="col-span-8 space-y-8">
              {/* Packages Section */}
              <div className="space-y-4">
                <h2 className="text-base font-extrabold text-slate-800">Packages</h2>
                <div className="space-y-4">
                  {service.packages.filter(p => !p.title?.toLowerCase().includes('combo') && !p.title?.toLowerCase().includes('packege combo') && p.title !== 'Combos Packages').map((pkg, idx) => {
                    const addedCount = getAddedPackageCount(pkg.title);
                    const isPkgSelected = selectedPackage?.title === pkg.title;
                    return (
                      <div
                        key={idx}
                        className={`p-6 rounded-[28px] border-2 flex items-center justify-between transition-all bg-white ${
                          addedCount > 0
                            ? 'border-emerald-500/30 shadow-[0_4px_20px_rgba(16,185,129,0.02)]'
                            : isPkgSelected
                            ? 'border-[#B33A35] shadow-[0_4px_20px_rgba(179,58,53,0.02)]'
                            : 'border-gray-100'
                        }`}
                      >
                        <div className="flex gap-4 items-start flex-1 pr-4">
                          <div className="w-20 h-20 rounded-2xl overflow-hidden bg-gray-100 shrink-0">
                            <img
                              src={serviceImages[0]?.url || 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=150'}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <h3 className="font-extrabold text-sm text-slate-800">{pkg.title}</h3>
                              {pkg.isPopular && (
                                <span className="text-[9px] font-black uppercase bg-[#B33A35] text-white px-2 py-0.5 rounded-full">
                                  Popular
                                </span>
                              )}
                            </div>
                            {pkg.description && (
                              <p className="text-[11px] text-gray-500 leading-relaxed max-w-xl">
                                {pkg.description}
                              </p>
                            )}
                            {pkg.allowUserEdit !== false && pkg.includedItems?.length > 0 && (addedCount > 0 || isPkgSelected) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedPackage(pkg);
                                  setIsCustomizing(true);
                                }}
                                className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 underline mt-2 block cursor-pointer"
                              >
                                Edit your package
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col items-end shrink-0 gap-3">
                          <div className="text-right">
                            <div className="font-extrabold text-sm text-[#B33A35]">₹{pkg.price}</div>
                            {pkg.originalPrice && Number(pkg.originalPrice) > Number(pkg.price) && <div className="text-xs text-gray-400 line-through">₹{pkg.originalPrice}</div>}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectPackage(pkg)}
                            className={`px-5 py-2 rounded-full border text-xs font-black transition-all ${
                              addedCount > 0
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-[#B33A35] text-[#B33A35] hover:bg-red-50/50'
                            }`}
                          >
                            {addedCount > 0 ? 'Added ✓' : 'Select'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Column: Sidebar Panels */}
            <div className="col-span-4 space-y-4">
              {pageBlocks.filter(b => b.isVisible && b.blockType !== 'banner_slider').map((block, idx) => (
                <div key={idx}>
                  {renderBlockContent(block)}
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Full Width Layout when NO Packages */
          <div className="flex flex-col gap-8 mb-12 w-full">
            {service?.serviceType === 'minute_base' && (
              <section className="py-4 px-4 rounded-md border transition-colors shadow-[0_4px_20px_rgba(17,24,39,0.02)]" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                <h2 className="text-sm font-semibold mb-2 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <FiClock className="text-brand" /> Select Massage Duration
                </h2>
                <p className="text-xs mb-3 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Standard base charge is <span className="font-semibold text-brand">₹{(service.basePrice || 0)} for {service.minimumMinutes || 30} Mins</span>. Extra duration will be charged at ₹{(service.pricePerMinute || 0)} per 10 Mins.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {durationOptions.map((mins) => {
                    const minPrice = Number(service.basePrice || 0);
                    const minMins = Number(service.minimumMinutes || 30);
                    const extraRatePer10Mins = Number(service.pricePerMinute || 0);
                    const currentDurationPrice = mins <= minMins
                      ? minPrice
                      : minPrice + (extraRatePer10Mins * ((mins - minMins) / 10));
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => chooseDuration(mins)}
                        className={`p-3 rounded-md border text-center transition-all flex flex-col items-center justify-center cursor-pointer ${selectedDuration === mins ? 'font-semibold shadow-xs' : ''
                          }`}
                        style={
                          selectedDuration === mins
                            ? { backgroundColor: 'rgba(255,159,69,0.12)', color: 'var(--primary)', borderColor: 'var(--primary)' }
                            : { backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)', borderColor: 'var(--border)' }
                        }
                      >
                        <span className="text-xs font-semibold">{formatDurationText(mins)}</span>
                        <span className="text-xs mt-1 font-medium" style={{ color: selectedDuration === mins ? 'var(--primary)' : 'var(--text-muted)' }}>₹{currentDurationPrice.toFixed(0)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            {renderVariantsList()}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full items-start">
              {/* Left Column */}
              <div className="flex flex-col gap-6">
                {pageBlocks
                  .filter(b => b.isVisible && b.blockType !== 'banner_slider')
                  .filter((_, idx) => idx % 2 === 0)
                  .map((block, idx) => (
                    <div key={idx}>
                      {renderBlockContent(block)}
                    </div>
                  ))}
              </div>
              {/* Right Column */}
              <div className="flex flex-col gap-6">
                {pageBlocks
                  .filter(b => b.isVisible && b.blockType !== 'banner_slider')
                  .filter((_, idx) => idx % 2 !== 0)
                  .map((block, idx) => (
                    <div key={idx}>
                      {renderBlockContent(block)}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}
      </div>

{/* Category Group details modal */}
      {createPortal(
        <AnimatePresence>
          {activeCategoryModal && (
            <div className="fixed inset-0 z-[99999] flex items-end justify-center md:items-center md:p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setActiveCategoryModal(null)}
                className="fixed inset-0 bg-black/60 backdrop-blur-sm cursor-pointer"
              />
              {/* Centered Modal / Sheet */}
              <motion.div
                initial={{ y: '100%', opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: '100%', opacity: 0 }}
                transition={{ type: 'spring', damping: 25, stiffness: 220 }}
                className="relative z-10 w-full max-w-md md:max-w-lg rounded-t-xl md:rounded-xl p-6 shadow-2xl border flex flex-col gap-5 max-h-[85vh] overflow-y-auto pointer-events-auto"
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
              >
                <div className="flex justify-between items-center border-b pb-3" style={{ borderColor: 'var(--border)' }}>
                  <h3 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                    {activeCategoryModal.title} Options & Packages
                  </h3>
                  <button
                    onClick={() => setActiveCategoryModal(null)}
                    className="p-1.5 rounded-full text-gray-500 cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <FiX className="w-5 h-5" />
                  </button>
                </div>

                {/* Items List */}
                <div className="space-y-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Available Options:</h4>
                  <div className="space-y-3 max-h-[305px] md:max-h-[365px] overflow-y-auto pr-1 scrollbar-hide">
                    {[...(activeCategoryModal.items || [])]
                      .sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0))
                      .map((item) => {
                      const cartItem = cartItems.find(entry => entry.title === item.title && String(getCartItemServiceId(entry)) === String(service?._id || service?.id));
                      const qty = cartItem ? (cartItem.serviceCount || 1) : 0;
                      return item.imageUrl ? (
                        /* Image Card Layout */
                        <div
                          key={item._id}
                          className="rounded-md border overflow-hidden flex transition-all select-none h-[90px] md:h-[110px]"
                          style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
                        >
                          {/* Left Image */}
                          <div className="w-24 md:w-28 shrink-0 overflow-hidden h-[90px] md:h-[110px]">
                            <img src={toAssetUrl(item.imageUrl)} alt={item.title} className="w-full h-full object-cover" />
                          </div>
                          {/* Right Details */}
                          <div className="flex-1 p-2 md:p-3 flex flex-col justify-between gap-1 h-[90px] md:h-[110px]">
                            <div>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <div className="font-bold text-xs md:text-sm truncate" style={{ color: 'var(--text-primary)' }}>{item.title}</div>
                                {(item.description || item.duration) && (
                                  <button
                                    onClick={(e) => { e.stopPropagation(); setActiveItemDescModal(item); }}
                                    className="text-gray-400 hover:text-[#B33A35] transition-colors cursor-pointer shrink-0"
                                  >
                                    <FiInfo className="w-3.5 h-3.5 md:w-4 md:h-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center justify-between">
                              {Number(item.price) > 0 ? (
                                <span className="font-bold text-xs md:text-sm" style={{ color: 'var(--primary)' }}>₹{item.price}</span>
                              ) : (
                                <span />
                              )}
                              {qty > 0 ? (
                                <div className="flex items-center gap-1.5 md:gap-2 border border-violet-200 dark:border-zinc-700 bg-violet-50/50 dark:bg-zinc-800/40 rounded-lg px-1.5 md:px-2 py-0.5">
                                  <button onClick={(e) => { e.stopPropagation(); handleDecreaseSubItem(item); }} className="text-[#B33A35] font-extrabold text-xs md:text-sm hover:scale-110 active:scale-95 px-1 cursor-pointer">-</button>
                                  <span className="text-slate-800 dark:text-white font-extrabold text-[10px] md:text-xs">{qty}</span>
                                  <button onClick={(e) => { e.stopPropagation(); handleIncreaseSubItem(item); }} className="text-[#B33A35] font-extrabold text-xs md:text-sm hover:scale-110 active:scale-95 px-1 cursor-pointer">+</button>
                                </div>
                              ) : (
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleIncreaseSubItem(item); }}
                                  className="text-[9px] md:text-[10px] font-bold px-3 md:px-4 py-1 md:py-1.5 rounded-md border transition-all cursor-pointer hover:scale-105 shadow-xs"
                                  style={{ backgroundColor: 'var(--card-bg)', color: '#B33A35', borderColor: 'var(--border)' }}
                                >
                                  Add +
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        /* Default Text Card Layout (no image) */
                        <div
                          key={item._id}
                          className="p-4 rounded-md border flex justify-between items-start gap-4 transition-all select-none bg-white dark:bg-zinc-900"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{item.title}</div>
                              {(item.description || item.duration) && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setActiveItemDescModal(item); }}
                                  className="text-gray-400 hover:text-[#B33A35] transition-colors cursor-pointer shrink-0"
                                >
                                  <FiInfo className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-2 shrink-0">
                            {Number(item.price) > 0 && (
                              <span className="font-bold text-sm" style={{ color: 'var(--primary)' }}>₹{item.price}</span>
                            )}
                            {qty > 0 ? (
                              <div className="flex items-center gap-2 border border-violet-200 dark:border-zinc-700 bg-violet-50/50 dark:bg-zinc-800/40 rounded-lg px-2 py-0.5 shrink-0">
                                <button onClick={(e) => { e.stopPropagation(); handleDecreaseSubItem(item); }} className="text-[#B33A35] font-extrabold text-sm hover:scale-110 active:scale-95 px-1.5 cursor-pointer">-</button>
                                <span className="text-slate-800 dark:text-white font-extrabold text-xs">{qty}</span>
                                <button onClick={(e) => { e.stopPropagation(); handleIncreaseSubItem(item); }} className="text-[#B33A35] font-extrabold text-sm hover:scale-110 active:scale-95 px-1.5 cursor-pointer">+</button>
                              </div>
                            ) : (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleIncreaseSubItem(item); }}
                                className="text-[10px] font-bold px-4 py-1.5 rounded-md border transition-all cursor-pointer hover:scale-105 shadow-xs"
                                style={{ backgroundColor: 'var(--card-bg)', color: '#B33A35', borderColor: 'var(--border)' }}
                              >
                                Add +
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

        {/* Package Customization Modal/Bottom Sheet */}
        <AnimatePresence>
          {isCustomizing && service?.serviceType === 'package_base' && selectedPackage && selectedPackage.allowUserEdit !== false && selectedPackage.includedItems && selectedPackage.includedItems.length > 0 && (
            <>
            {/* Backdrop */}
            <motion.div
              key="customise-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
              onClick={() => setIsCustomizing(false)}
            />
            {/* Bottom Sheet / Centered Card */}
            <motion.div
              key="customise-sheet"
              initial={{ y: '100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className="fixed bottom-0 left-0 right-0 z-50 lg:relative lg:inset-auto lg:z-50 lg:flex lg:items-center lg:justify-center"
              style={{
                position: 'fixed',
                zIndex: 999
              }}
            >
              {/* Desktop wrapper */}
              <div className="lg:fixed lg:inset-0 lg:flex lg:items-center lg:justify-center lg:p-4">
                <div 
                  className="w-full bg-white dark:bg-zinc-900 shadow-2xl p-6 relative overflow-hidden rounded-t-[32px] lg:rounded-[32px] max-h-[90vh] lg:max-h-[85vh] lg:max-w-md flex flex-col"
                  style={{ border: '1px solid var(--border)' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Drag Handle - Mobile Only */}
                  <div className="w-12 h-1.5 bg-gray-200 dark:bg-zinc-700 rounded-full mx-auto mb-4 lg:hidden shrink-0" />

                  {/* Header */}
                  <div className="flex justify-between items-start border-b pb-4 dark:border-zinc-800 shrink-0">
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-white truncate max-w-[280px]">
                        {selectedPackage.title}
                      </h3>
                      <p className="text-[10px] text-gray-500 dark:text-zinc-400 mt-0.5">
                        Customize individual options inside this combo package
                      </p>
                    </div>
                    <button
                      onClick={() => setIsCustomizing(false)}
                      className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors text-gray-400 dark:text-zinc-500 shrink-0"
                    >
                      <FiX className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Scrollable Content */}
                  <div className="overflow-y-auto py-4 space-y-6 flex-1 pr-1">
                    {(() => {
                      const renderedGroupIds = new Set();
                      return selectedPackage.includedItems.map((incItem, incIdx) => {
                        const groupId = incItem.serviceGroupId?.toString();
                        if (!groupId || renderedGroupIds.has(groupId)) return null;
                        renderedGroupIds.add(groupId);

                        const group = service.serviceGroups?.find(g => g._id?.toString() === groupId);
                        if (!group) return null;

                        const selectedList = Array.isArray(customSelectedItems[groupId])
                          ? customSelectedItems[groupId]
                          : (customSelectedItems[groupId] ? [customSelectedItems[groupId].toString()] : []);

                        return (
                          <div key={incIdx} className="space-y-3">
                            <h4 className="text-sm font-black text-slate-900 dark:text-white">
                              {group.title}
                            </h4>

                            <div className="space-y-2.5">
                              {group.items?.map((item) => {
                                const isSelected = selectedList.includes(item._id?.toString());
                                return (
                                  <div
                                    key={item._id}
                                    onClick={() => {
                                      setCustomSelectedItems(prev => ({
                                        ...prev,
                                        [groupId]: [item._id?.toString()]
                                      }));
                                    }}
                                    className="flex items-center justify-between py-2.5 px-3 rounded-xl hover:bg-gray-50 dark:hover:bg-zinc-800/40 cursor-pointer transition-all border border-transparent hover:border-gray-100"
                                  >
                                    <div className="flex items-center gap-3">
                                      {/* Radio Icon */}
                                      <span
                                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all shrink-0 ${
                                          isSelected
                                            ? 'border-violet-600 dark:border-violet-500'
                                            : 'border-gray-300 dark:border-zinc-700'
                                        }`}
                                      >
                                        {isSelected && (
                                          <span className="w-2.5 h-2.5 rounded-full bg-violet-600 dark:bg-violet-500" />
                                        )}
                                      </span>
                                      <span className="text-xs font-semibold text-gray-700 dark:text-zinc-300">
                                        {item.title}
                                      </span>
                                    </div>
                                    <span className="text-xs font-bold text-gray-800 dark:text-zinc-200">
                                      ₹{item.price}
                                    </span>
                                  </div>
                                );
                              })}

                              {group.allowSkip && (
                                <div
                                  onClick={() => {
                                    setCustomSelectedItems(prev => ({
                                      ...prev,
                                      [groupId]: ['skip']
                                    }));
                                  }}
                                  className="flex items-center gap-3 py-2.5 px-3 rounded-xl hover:bg-red-50/20 dark:hover:bg-red-950/10 cursor-pointer transition-all"
                                >
                                  {/* Radio Icon */}
                                  <span
                                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all shrink-0 ${
                                      selectedList.includes('skip')
                                        ? 'border-red-500'
                                        : 'border-gray-300 dark:border-zinc-700'
                                    }`}
                                  >
                                    {selectedList.includes('skip') && (
                                      <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                                    )}
                                  </span>
                                  <span className="text-xs font-bold text-red-500 dark:text-red-400">
                                    I don't need {group.title.toLowerCase()}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>

                  {/* Done Button */}
                  <div className="pt-4 border-t dark:border-zinc-800 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsCustomizing(false)}
                      className="w-full py-3.5 rounded-2xl font-bold text-white text-xs shadow-lg transition-transform hover:scale-[1.01]"
                      style={{ backgroundColor: '#B33A35' }}
                    >
                      Done Customize
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* LIGHTBOX MODAL */}
      {lightboxIndex >= 0 && (
        <div className="fixed inset-0 bg-black/90 z-50 flex flex-col items-center justify-center select-none" onClick={() => setLightboxIndex(-1)}>
          <button
            onClick={() => setLightboxIndex(-1)}
            className="absolute top-6 right-6 text-white text-3xl font-bold bg-white/10 hover:bg-white/20 w-12 h-12 rounded-full flex items-center justify-center transition-colors"
          >
            ×
          </button>
          <div className="relative max-w-4xl max-h-[85vh] px-4 flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            {lightboxIndex > 0 && (
              <button
                onClick={() => setLightboxIndex(prev => prev - 1)}
                className="absolute left-4 z-10 text-white text-3xl font-black bg-black/40 hover:bg-black/60 w-12 h-12 rounded-full flex items-center justify-center transition-colors"
              >
                ‹
              </button>
            )}
            <img src={lightboxImages[lightboxIndex]} alt="" className="max-w-full max-h-[80vh] object-contain rounded-2xl shadow-2xl transition-transform duration-200" />
            {lightboxIndex < lightboxImages.length - 1 && (
              <button
                onClick={() => setLightboxIndex(prev => prev + 1)}
                className="absolute right-4 z-10 text-white text-3xl font-black bg-black/40 hover:bg-black/60 w-12 h-12 rounded-full flex items-center justify-center transition-colors"
              >
                ›
              </button>
            )}
          </div>
          <div className="mt-4 text-white/60 text-xs font-semibold">
            {lightboxIndex + 1} / {lightboxImages.length}
          </div>
        </div>
      )}
      {/* WHAT'S INCLUDED DETAIL MODAL */}
      <AnimatePresence>
        {includedModalItems.length > 0 && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIncludedModalItems([])}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 cursor-pointer"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="fixed inset-0 m-auto w-[90%] max-w-lg h-fit max-h-[80vh] rounded-3xl z-50 shadow-2xl p-6 flex flex-col gap-4 border"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
            >
              <div className="flex justify-between items-center border-b pb-3 shrink-0" style={{ borderColor: 'var(--border)' }}>
                <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                  {includedModalTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setIncludedModalItems([])}
                  className="p-1.5 rounded-full text-gray-500 transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <FiX className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3 overflow-y-auto pr-1 py-1 flex-1">
                {includedModalItems.map((item, idx) => (
                  <div key={idx} className="flex gap-3 items-start p-3.5 rounded-2xl border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                    <FiCheckCircle className="text-emerald-500 w-4 h-4 shrink-0 mt-0.5" />
                    <span className="text-xs font-semibold leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                      {item}
                    </span>
                  </div>
                ))}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ITEM DESCRIPTION DETAIL MODAL */}
      <AnimatePresence>
        {activeItemDescModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveItemDescModal(null)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99999] cursor-pointer"
            />
            <motion.div
              initial={{ y: '100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
              className="fixed bottom-0 inset-x-0 md:inset-0 md:m-auto w-full md:max-w-sm h-fit max-h-[85vh] z-[99999] shadow-2xl p-6 flex flex-col gap-4 border overflow-y-auto pointer-events-auto rounded-t-md md:rounded-md bg-white dark:bg-zinc-900"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex justify-between items-center border-b pb-3 shrink-0" style={{ borderColor: 'var(--border)' }}>
                <h3 className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>
                  {activeItemDescModal.title} Info
                </h3>
                <button
                  onClick={() => setActiveItemDescModal(null)}
                  className="p-1 hover:bg-gray-150 dark:hover:bg-zinc-800 rounded-full text-gray-500 transition-colors cursor-pointer"
                >
                  <FiX className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3 overflow-y-auto pr-1 py-1 flex-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {activeItemDescModal.duration && (
                  <div className="flex items-center gap-1.5 font-bold" style={{ color: 'var(--text-primary)' }}>
                    <FiClock className="text-[#B33A35]" /> {activeItemDescModal.duration}
                  </div>
                )}
                <p className="whitespace-pre-wrap">{activeItemDescModal.description}</p>
                <div className="pt-2 border-t font-black text-sm" style={{ color: '#B33A35', borderColor: 'var(--border)' }}>
                  Price: ₹{activeItemDescModal.price}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};

export default PremiumServiceDetailPage;
