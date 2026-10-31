import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { FiArrowLeft, FiShoppingBag, FiPlus, FiMinus, FiPlay, FiStar, FiX, FiCheckCircle, FiMenu } from 'react-icons/fi';
import Navbar from '../../components/premium/Navbar';
import SearchBar from '../../components/premium/SearchBar';
import SidebarCategory from '../../components/premium/SidebarCategory';
import ServiceCard from '../../components/premium/ServiceCard';
import BottomCheckoutBar from '../../components/premium/BottomCheckoutBar';
import { buildCartItemData, toAssetUrl } from '../../components/premium/cartUtils';
import { useCity } from '../../../../context/CityContext';
import { useCart } from '../../../../context/CartContext';
import { publicCatalogService } from '../../../../services/catalogService';
import { useTheme } from '../../../../context/ThemeContext';
import api from '../../../../services/api';
import { apiCache } from '../../../../utils/apiCache';
import { useSocket } from '../../../../context/SocketContext';
import ConsultantPageRenderer from '../../../../components/consultant/ConsultantPageRenderer';
import LogoLoader from '../../../../components/common/LogoLoader';

const getServiceDummyImage = (title) => {
  const t = (title || '').toLowerCase();
  if (t.includes('massage') || t.includes('spa') || t.includes('wellness') || t.includes('therapy')) {
    return 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=500&auto=format&fit=crop&q=80';
  }
  if (t.includes('screen') || t.includes('display') || t.includes('glass')) {
    return 'https://images.unsplash.com/photo-1597740985671-2a8a3b80502e?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('motherboard') || t.includes('board') || t.includes('circuit') || t.includes('ic') || t.includes('repair')) {
    return 'https://images.unsplash.com/photo-1517059224940-d4af9eec41b7?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('switch') || t.includes('socket') || t.includes('button') || t.includes('plug') || t.includes('board connection')) {
    return 'https://images.unsplash.com/photo-1558244661-d248897f7bc4?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('battery') || t.includes('power') || t.includes('charging')) {
    return 'https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('wire') || t.includes('wiring') || t.includes('cable')) {
    return 'https://images.unsplash.com/photo-1558244661-d248897f7bc4?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('doorbell') || t.includes('bell')) {
    return 'https://images.unsplash.com/photo-1558002038-1055907df827?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('mcb') || t.includes('submeter') || t.includes('fuse') || t.includes('meter')) {
    return 'https://images.unsplash.com/photo-1555664424-778a1e5e1b48?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('inverter') || t.includes('stabilis') || t.includes('stabiliz') || t.includes('ups')) {
    return 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('light') || t.includes('lamp') || t.includes('bulb') || t.includes('ceiling') || t.includes('wall')) {
    return 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('consultation') || t.includes('book') || t.includes('expert') || t.includes('inspect')) {
    return 'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('camera') || t.includes('lens')) {
    return 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('fan') || t.includes('ac') || t.includes('cooler') || t.includes('conditioner')) {
    return 'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=300&auto=format&fit=crop&q=80';
  }
  if (t.includes('cleaning') || t.includes('wash') || t.includes('service')) {
    return 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=300&auto=format&fit=crop&q=80';
  }
  return 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?w=300&auto=format&fit=crop&q=80';
};

// Pastel card backgrounds for subcategories
const pastelPalettes = [
  { bg: '#FEFBE8', border: '#FEF08A', text: '#854D0E', darkBg: '#59522B', darkBorder: '#7A703C', darkText: '#FEF08A' }, // Yellow
  { bg: '#FAE8FF', border: '#F5D0FE', text: '#86198F', darkBg: '#593461', darkBorder: '#794785', darkText: '#F5D0FE' }, // Purple
  { bg: '#FFE4E6', border: '#FECDD3', text: '#9F1239', darkBg: '#693541', darkBorder: '#8E4858', darkText: '#FECDD3' }, // Rose
  { bg: '#F0FDF4', border: '#BBF7D0', text: '#166534', darkBg: '#2A5C3D', darkBorder: '#3D8055', darkText: '#BBF7D0' }, // Green
  { bg: '#E0F2FE', border: '#BAE6FD', text: '#075985', darkBg: '#264E72', darkBorder: '#376F9F', darkText: '#BAE6FD' }, // Blue
  { bg: '#EEF2FF', border: '#C7D2FE', text: '#3730A3', darkBg: '#343A7C', darkBorder: '#4E57B8', darkText: '#C7D2FE' }  // Indigo
];

const PremiumCategoryPage = () => {
  const navigate = useNavigate();
  const { slug } = useParams();
  const location = useLocation();
  const { currentCity } = useCity();
  const { isDark } = useTheme();
  const { cartCount, cartItems, addToCart, updateItem, removeItem } = useCart();
  const socket = useSocket();

  useEffect(() => {
    const s = (slug || '').toLowerCase();
    const stateCat = location?.state?.category;
    if (s === 'interior' || s === 'interior-service' || s === 'interior-services') {
      navigate('/user/interior', { replace: true });
      return;
    }
  }, [slug, navigate]);

  const [search, setSearch] = useState('');
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState(() => {
    const stateCat = location.state?.category;
    if (!stateCat) return null;
    return {
      ...stateCat,
      id: stateCat.id || stateCat._id,
      icon: toAssetUrl(stateCat.icon || stateCat.homeIconUrl),
      bannerImage: toAssetUrl(stateCat.bannerImage) || ''
    };
  });
  const [subCategories, setSubCategories] = useState(() => {
    const activeCategoryId = location.state?.category?.id || location.state?.category?._id;
    if (!activeCategoryId) return [];
    const cacheKey = `public_subcats_categoryId=${activeCategoryId}`;
    const cached = apiCache.get(cacheKey);
    return (cached && cached.success && Array.isArray(cached.subCategories)) ? cached.subCategories : [];
  });
  const [services, setServices] = useState([]);

  // Loading states
  const [loading, setLoading] = useState(() => {
    const activeCategoryId = location.state?.category?.id || location.state?.category?._id;
    const cityId = currentCity?._id || currentCity?.id || localStorage.getItem('selectedCityId');
    if (!activeCategoryId) return true;

    const subKey = `public_subcats_categoryId=${activeCategoryId}`;
    const queryParams = new URLSearchParams();
    queryParams.append('categoryId', activeCategoryId);
    if (cityId) queryParams.append('cityId', cityId);
    const srvKey = `public:services:${queryParams.toString()}`;

    const hasSubCached = apiCache.get(subKey);
    const hasSrvCached = apiCache.get(srvKey);

    return !(hasSubCached && hasSrvCached);
  });

  // Variants popup states
  const [showVariantPopup, setShowVariantPopup] = useState(false);
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [showFloatingMenu, setShowFloatingMenu] = useState(false);
  const subcategoriesGridRef = useRef(null);
  const [editingPackage, setEditingPackage] = useState(null);
  const [customizedOptions, setCustomizedOptions] = useState({}); // groupId -> selectedItemId (or 'skip')
  const [selectedServiceForPopup, setSelectedServiceForPopup] = useState(null);
  const [selectedVariants, setSelectedVariants] = useState([]);
  const [activeSubId, setActiveSubId] = useState(null);
  const [titleHeight, setTitleHeight] = useState(150);
  const [boxHeight, setBoxHeight] = useState(200);

  // Consultant dynamic page states
  const [consultantPageData, setConsultantPageData] = useState(null);
  // True once the consultant-page lookup for the CURRENT category has finished (success or not). Until
  // then we cannot tell a regular category from an image-based one, and rendering the regular layout
  // meanwhile flashed the wrong page for a moment before swapping.
  const [consultantChecked, setConsultantChecked] = useState(false);
  const [consultantProducts, setConsultantProducts] = useState([]);
  const [consultantSelectedProducts, setConsultantSelectedProducts] = useState([]);
  const [consultantConsultation, setConsultantConsultation] = useState(null);

  // Measure title section height dynamically
  const titleRef = useCallback((node) => {
    if (node !== null) {
      const resizeObserver = new ResizeObserver(() => {
        setTitleHeight(node.offsetHeight || node.getBoundingClientRect().height || 150);
      });
      resizeObserver.observe(node);
    }
  }, []);

  // Measure select service box height dynamically
  const boxRef = useCallback((node) => {
    if (node !== null) {
      const resizeObserver = new ResizeObserver(() => {
        setBoxHeight(node.offsetHeight || node.getBoundingClientRect().height || 200);
      });
      resizeObserver.observe(node);
    }
  }, []);

  const isScrollingRef = useRef(false);

  // Set default active subcategory
  useEffect(() => {
    if (subCategories.length > 0 && !activeSubId) {
      setActiveSubId(String(subCategories[0].id || subCategories[0]._id));
    }
  }, [subCategories, activeSubId]);

  // Scroll spy effect
  useEffect(() => {
    const handleScrollSpy = () => {
      if (isScrollingRef.current) return;
      const scrollPosition = window.scrollY + 180; // offset for sticky header/navbar
      const isDesktop = window.innerWidth >= 1024;

      let currentActiveId = activeSubId;
      for (const sub of subCategories) {
        const id = String(sub.id || sub._id);
        const targetId = isDesktop ? `desktop-subcat-sec-${id}` : `subcat-sec-${id}`;
        const el = document.getElementById(targetId) || document.getElementById(`subcat-sec-${id}`);
        if (el) {
          const top = el.getBoundingClientRect().top + window.scrollY;
          const height = el.offsetHeight;
          if (scrollPosition >= top && scrollPosition < top + height) {
            currentActiveId = id;
            break;
          }
        }
      }

      if (currentActiveId && currentActiveId !== activeSubId) {
        setActiveSubId(currentActiveId);
      }
    };

    window.addEventListener('scroll', handleScrollSpy, { passive: true });
    return () => window.removeEventListener('scroll', handleScrollSpy);
  }, [subCategories, activeSubId]);

  // Show floating Menu button only after user scrolls past the top subcategory grid
  useEffect(() => {
    const handleScrollForMenu = () => {
      if (subcategoriesGridRef.current) {
        const rect = subcategoriesGridRef.current.getBoundingClientRect();
        // Show menu button when the bottom of the top subcategory grid is above 120px from top
        if (rect.bottom < 120) {
          setShowFloatingMenu(true);
        } else {
          setShowFloatingMenu(false);
        }
      } else {
        setShowFloatingMenu(window.scrollY > 300);
      }
    };

    window.addEventListener('scroll', handleScrollForMenu, { passive: true });
    handleScrollForMenu();

    return () => {
      window.removeEventListener('scroll', handleScrollForMenu);
    };
  }, [subCategories]);

  const cityId = currentCity?._id || currentCity?.id;
  const activeCategoryId = activeCategory?.id || activeCategory?._id;

  // Arrived from the interior sub-category picker (?sub=<id>): jump to that sub-category's section once it has rendered.
  const wantedSubRef = useRef(null);
  useEffect(() => {
    wantedSubRef.current = new URLSearchParams(location.search).get('sub') || location.state?.subCategoryId || null;
  }, [location.search, location.state]);
  useEffect(() => {
    const wanted = wantedSubRef.current;
    if (!wanted || loading || !subCategories.length) return;
    const t = setTimeout(() => {
      const id = String(wanted);
      const el = document.getElementById(`desktop-subcat-sec-${id}`) || document.getElementById(`subcat-sec-${id}`);
      if (!el) return;
      wantedSubRef.current = null;
      setActiveSubId(id);
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 110, behavior: 'smooth' });
    }, 350);
    return () => clearTimeout(t);
  }, [loading, subCategories, services, location.search]);

  // Load parent categories
  useEffect(() => {
    const loadCategory = async () => {
      try {
        const zoneId = localStorage.getItem('user_zone_id');
        const catRes = await publicCatalogService.getCategories(zoneId || cityId);
        let categoriesList = catRes?.success && Array.isArray(catRes.categories) ? catRes.categories : [];
        
        if (!categoriesList.length) {
          const homeRes = await publicCatalogService.getHomeData(cityId);
          if (homeRes?.success && Array.isArray(homeRes.categories)) {
            categoriesList = homeRes.categories;
          }
        }

        const mapped = categoriesList.map((cat) => ({
          id: cat.id || cat._id,
          title: cat.title,
          slug: cat.slug || cat.title?.toLowerCase().replace(/\s+/g, '-'),
          icon: toAssetUrl(cat.icon || cat.homeIconUrl),
          bannerImage: toAssetUrl(cat.bannerImage) || '',
          description: cat.description || '',
          subtitle: cat.subtitle || 'Premium service',
          status: cat.status || 'active',
          interestedCount: cat.interestedCount || 0,
          isInterested: cat.isInterested || false
        }));

        setCategories(mapped);
        const found = mapped.find((item) => item.slug === slug || item.id === slug || item.title?.toLowerCase() === String(slug).toLowerCase());
        if (found) {
          setActiveCategory(found);
        } else if (mapped.length) {
          setActiveCategory(mapped[0]);
        }
      } catch (error) {
        console.error('Category load error', error);
      }
    };

    loadCategory();
  }, [cityId, slug]);

  // Load Subcategories and Services in Category
  const loadCategoryData = useCallback(async () => {
    if (!activeCategoryId) return;
    try {
      const subKey = `public_subcats_categoryId=${activeCategoryId}`;
      const queryParams = new URLSearchParams();
      queryParams.append('categoryId', activeCategoryId);
      if (cityId) queryParams.append('cityId', cityId);
      const srvKey = `public:services:${queryParams.toString()}`;

      const hasSubCached = apiCache.get(subKey);
      const hasSrvCached = apiCache.get(srvKey);

      if (!(hasSubCached && hasSrvCached)) {
        setLoading(true);
      }
      // Load subcategories
      const subRes = await publicCatalogService.getSubCategories({ categoryId: activeCategoryId });
      const subs = subRes?.success && Array.isArray(subRes.subCategories) ? subRes.subCategories : [];
      setSubCategories(subs);

      // Load all services inside category
      const zoneId = localStorage.getItem('user_zone_id');
      const serviceRes = await publicCatalogService.getServices({
        categoryId: activeCategoryId,
        cityId,
        zoneId
      });

      if (serviceRes?.success && Array.isArray(serviceRes.services)) {
        const mappedServices = serviceRes.services.map((service, index) => ({
          id: service.id || service._id || `service-${index}`,
          title: service.title,
          description: service.description || '',
          image: toAssetUrl(service.icon || service.image) || getServiceDummyImage(service.title),
          // Real admin-set values only — ServiceCard hides the rating/review line entirely
          // when these are absent instead of showing a fabricated "4.8 (120 reviews)".
          rating: service.rating || null,
          reviews: service.reviewCount || null,
          price: service.price ?? service.basePrice ?? service.discountPrice ?? 0,
          originalPrice: service.basePrice || null,
          features: service.features || [],
          brandId: service.brandId,
          subCategoryId: (() => {
            const val = service.subCategoryId || (service.subCategory && (service.subCategory._id || service.subCategory.id));
            if (!val) return 'other';
            if (typeof val === 'object') {
              return String(val._id || val.id || val);
            }
            return String(val);
          })(),
          vendorId: service.vendorId,
          variants: service.variants || [],
          packages: service.packages || [],
          serviceGroups: service.serviceGroups || [],
          serviceType: service.serviceType || 'package_base',
          workflow: service.workflow || null,
          categoryId: service.categoryId || null,
          // painting services (2BHK ...): "Starts at" + hours on the card; opens the estimate page
          isPaintingEstimate: !!service.isPaintingEstimate,
          estimateStartsAt: service.estimateStartsAt || 0,
          estimateHours: service.estimateHours || 0
        }));
        setServices(mappedServices);
      } else {
        setServices([]);
      }
    } catch (err) {
      console.error("Error loading category details:", err);
    } finally {
      setLoading(false);
    }
  }, [activeCategoryId, cityId]);

  useEffect(() => {
    loadCategoryData();
  }, [loadCategoryData]);

  // Real-time socket sync
  useEffect(() => {
    if (!socket) return;
    const handleSocketUpdate = () => {
      // Invalidate category cache keys
      if (activeCategoryId) {
        apiCache.invalidatePrefix(`public_subcats_categoryId=${activeCategoryId}`);
        const queryParams = new URLSearchParams();
        queryParams.append('categoryId', activeCategoryId);
        if (cityId) queryParams.append('cityId', cityId);
        apiCache.invalidate(`public:services:${queryParams.toString()}`);
      }
      loadCategoryData();
    };

    socket.on('booking_updated', handleSocketUpdate);
    socket.on('notification', handleSocketUpdate);

    return () => {
      socket.off('booking_updated', handleSocketUpdate);
      socket.off('notification', handleSocketUpdate);
    };
  }, [socket, activeCategoryId, cityId, loadCategoryData]);

  const isImageConsultant = useMemo(() => {
    if (location.state?.isImageConsultant) return true;
    const tmpl = activeCategory?.templateId?.code || activeCategory?.template || activeCategory?.templateCode || '';
    return tmpl === 'IMAGE_CONSULTANT' || String(tmpl).toLowerCase().includes('consultant');
  }, [location.state, activeCategory]);

  // Fetch dynamic consultant page data for IMAGE_CONSULTANT template categories
  useEffect(() => {
    if (!activeCategoryId) return;
    let isMounted = true;
    setConsultantChecked(false);
    const fetchConsultantData = async () => {
      try {
        const zoneId = localStorage.getItem('user_zone_id');
        const params = { categoryId: activeCategoryId };
        if (zoneId) params.zoneId = zoneId;
        const res = await api.get('/public/consultant-page', { params });
        if (isMounted && res.data?.success && res.data.data) {
          if (res.data.data.page || (res.data.data.products && res.data.data.products.length > 0)) {
            setConsultantPageData(res.data.data.page || null);
            setConsultantProducts(res.data.data.products || []);
            if (res.data.data.consultation) setConsultantConsultation(res.data.data.consultation);
          }
        }
      } catch (err) {
        // Silently continue for standard service categories
      } finally {
        if (isMounted) setConsultantChecked(true);
      }
    };
    fetchConsultantData();
    return () => { isMounted = false; };
  }, [activeCategoryId]);

  // Continuously record scroll position into sessionStorage
  useEffect(() => {
    const onScroll = () => {
      if (window.scrollY > 0 && !isScrollingRef.current) {
        sessionStorage.setItem(`cat_scroll_${slug}`, String(window.scrollY));
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [slug]);

  // Restore scroll position when returning to category page
  useEffect(() => {
    if (!loading && services.length > 0) {
      const searchParams = new URLSearchParams(location.search);
      const targetSubId = searchParams.get('sub');
      if (targetSubId) {
        // Wait slightly for DOM nodes to fully layout
        const timer = setTimeout(() => {
          handleScrollToSub(targetSubId);
        }, 300);
        return () => clearTimeout(timer);
      }

      const savedScroll = sessionStorage.getItem(`cat_scroll_${slug}`);
      if (savedScroll) {
        const y = parseInt(savedScroll, 10);
        if (!isNaN(y) && y > 0) {
          let attempts = 0;
          const interval = setInterval(() => {
            attempts += 1;
            window.scrollTo({ top: y, behavior: 'instant' });
            if (attempts >= 8 || Math.abs(window.scrollY - y) < 20) {
              clearInterval(interval);
            }
          }, 60);
          return () => clearInterval(interval);
        }
      }
    }
  }, [loading, services.length, location.search, slug]);

  const getCartItemServiceId = (item) => {
    if (!item) return null;
    let rawId = null;
    if (typeof item.serviceId === 'object' && item.serviceId) {
      rawId = item.serviceId._id || item.serviceId.id;
    } else if (item.serviceId) {
      rawId = item.serviceId;
    } else if (typeof item.service === 'object' && item.service) {
      rawId = item.service._id || item.service.id;
    } else if (item.service) {
      rawId = item.service;
    } else {
      rawId = item.id || item._id;
    }
    return rawId ? String(rawId) : null;
  };

  // Build quantities map (supports string IDs and sums quantities across variants)
  const quantities = useMemo(() => {
    const map = {};
    cartItems.forEach((item) => {
      const id = getCartItemServiceId(item);
      if (id) {
        const count = Number(item.serviceCount) || 1;
        map[id] = (map[id] || 0) + count;
      }
    });
    return map;
  }, [cartItems]);

  // Group services by Subcategory ID
  const groupedServices = useMemo(() => {
    const groups = {};
    services.forEach((service) => {
      if (search.trim()) {
        const matches = service.title.toLowerCase().includes(search.toLowerCase()) || 
                        service.description.toLowerCase().includes(search.toLowerCase());
        if (!matches) return;
      }

      const subId = service.subCategoryId ? String(service.subCategoryId) : 'other';
      if (!groups[subId]) groups[subId] = [];
      groups[subId].push(service);
    });
    return groups;
  }, [services, search]);

  // Extract actual database packages (combos) from the loaded package-based services
  const generatedPackages = useMemo(() => {
    const list = [];
    services.forEach(service => {
      if (service.serviceType === 'package_base' && Array.isArray(service.packages)) {
        service.packages.forEach(pkg => {
          // Prevent duplicates by checking package _id
          if (!list.some(p => p.id === pkg._id || p.title === pkg.title)) {
            // Map backend package schema to match UI structure
            list.push({
              id: pkg._id || pkg.id,
              title: pkg.title,
              rating: pkg.rating || null,
              reviews: pkg.reviewCount || null,
              price: pkg.price,
              originalPrice: pkg.originalPrice || pkg.price,
              discount: pkg.discountPercentage ? `${pkg.discountPercentage}% off *` : 'Special Combo *',
              description: pkg.description || 'Enjoy a complete customized service combo.',
              services: pkg.includedItems ? pkg.includedItems.map(item => ({
                id: item.selectedItemId,
                title: item.selectedItemTitle,
                description: item.selectedItemDescription,
                price: 0 // handled by parent package price
              })) : [],
              rawPackage: pkg, // keep references for cart actions
              parentService: service
            });
          }
        });
      }
    });
    return list;
  }, [services]);

  const handleOpenEditPackage = (comboItem) => {
    setEditingPackage(comboItem);
    
    // Find if this package is already in the cart
    const matchedCartItem = cartItems.find(item => {
      const sId = getCartItemServiceId(item);
      if (sId !== (comboItem.parentService?.id || comboItem.parentService?._id)) return false;
      const pkgField = item.dynamicFields?.find(f => f.name === 'Selected Package');
      return pkgField?.value === comboItem.title;
    });

    const selections = {};
    if (matchedCartItem) {
      // Load current selections from cart item's dynamicFields
      comboItem.parentService?.serviceGroups?.forEach(group => {
        const groupField = matchedCartItem.dynamicFields?.find(f => f.name === `Group: ${group.title}`);
        if (groupField) {
          const val = groupField.value;
          const matchedItem = group.items?.find(i => val.startsWith(i.title));
          if (matchedItem) {
            selections[group._id || group.id] = matchedItem._id || matchedItem.id;
          } else {
            selections[group._id || group.id] = 'skip';
          }
        } else {
          selections[group._id || group.id] = 'skip';
        }
      });
    } else {
      // Load default selections from package configuration
      comboItem.parentService?.serviceGroups?.forEach(group => {
        const defaultItem = comboItem.rawPackage?.includedItems?.find(inc => inc.serviceGroupId?.toString() === (group._id || group.id)?.toString());
        if (defaultItem?.selectedItemId) {
          selections[group._id || group.id] = defaultItem.selectedItemId;
        } else {
          selections[group._id || group.id] = 'skip';
        }
      });
    }
    setCustomizedOptions(selections);
  };

  const handleSaveCustomizedPackage = async () => {
    if (!editingPackage) return;

    // Build dynamic fields payload
    const dynamicFieldsPayload = [];
    dynamicFieldsPayload.push({
      name: 'Selected Package',
      label: 'Selected Package',
      value: editingPackage.title
    });

    if (editingPackage.parentService?.serviceGroups) {
      editingPackage.parentService.serviceGroups.forEach(group => {
        const selectedId = customizedOptions[group._id || group.id];
        if (selectedId && selectedId !== 'skip') {
          const selectedItem = group.items?.find(i => (i._id || i.id)?.toString() === selectedId.toString());
          if (selectedItem) {
            dynamicFieldsPayload.push({
              name: `Group: ${group.title}`,
              label: group.title,
              value: `${selectedItem.title} (₹${selectedItem.price})`
            });
          }
        }
      });
    }

    const matchedCartItem = cartItems.find(item => {
      const sId = getCartItemServiceId(item);
      if (sId !== (editingPackage.parentService?.id || editingPackage.parentService?._id)) return false;
      const pkgField = item.dynamicFields?.find(f => f.name === 'Selected Package');
      return pkgField?.value === editingPackage.title;
    });

    if (matchedCartItem) {
      // Remove old item
      await removeItem(matchedCartItem._id || matchedCartItem.id);
    }

    // Add new customized item
    const cartData = buildCartItemData({ service: editingPackage.parentService, category: activeCategory });
    cartData.card.title = `${editingPackage.parentService.title} - ${editingPackage.title}`;
    if (editingPackage.rawPackage?.duration) cartData.card.duration = editingPackage.rawPackage.duration;
    
    cartData.price = editingPackage.price;
    cartData.unitPrice = editingPackage.price;
    cartData.originalPrice = editingPackage.originalPrice;
    if (cartData.card) {
      cartData.card.price = editingPackage.price;
      cartData.card.originalPrice = editingPackage.originalPrice;
    }
    cartData.dynamicFields = dynamicFieldsPayload;

    const response = await addToCart(cartData);
    if (response?.success) {
      toast.success(`${editingPackage.title} customization saved!`);
    }

    setEditingPackage(null);
  };

  // Scroll to subcategory helper
  const handleScrollToSub = (subId) => {
    const isDesktop = window.innerWidth >= 1024;
    const targetId = isDesktop ? `desktop-subcat-sec-${subId}` : `subcat-sec-${subId}`;
    const element = document.getElementById(targetId) || document.getElementById(`subcat-sec-${subId}`);
    if (element) {
      isScrollingRef.current = true;
      setActiveSubId(subId); // Ensure active category updates immediately
      
      const yOffset = -110; // offset for the fixed navbar/header
      const y = element.getBoundingClientRect().top + window.scrollY + yOffset;
      
      window.scrollTo({
        top: y,
        behavior: 'smooth'
      });

      // Clear flag after smooth scroll is complete
      setTimeout(() => {
        isScrollingRef.current = false;
      }, 800);
    }
  };

  const handleMenuSubCategoryClick = (sub) => {
    setShowMenuModal(false);
    const subId = String(sub.id || sub._id || '');
    if (subId) {
      setTimeout(() => {
        handleScrollToSub(subId);
      }, 150);
    }
  };

  const toggleVariant = (variant) => {
    setSelectedVariants(prev => {
      const isSelected = prev.some(v => v._id === variant._id || v.title === variant.title);
      if (isSelected) return prev.filter(v => (v._id || v.title) !== (variant._id || variant.title));
      return [...prev, variant];
    });
  };

  const handleConfirmVariants = async () => {
    if (!selectedServiceForPopup) return;

    const dynamicFieldsPayload = [];
    if (selectedVariants.length > 0) {
      dynamicFieldsPayload.push({
        name: 'Selected Variants',
        label: 'Selected Variants',
        value: selectedVariants.map(v => `${v.title}${v.extraPrice > 0 ? ` (+₹${v.extraPrice})` : ''}`).join(', ')
      });
    }

    const cartData = buildCartItemData({ service: selectedServiceForPopup, category: activeCategory });
    const variantExtraTotal = selectedVariants.reduce((sum, v) => sum + (Number(v.extraPrice) || 0), 0);
    const finalPrice = selectedServiceForPopup.price + variantExtraTotal;

    cartData.price = finalPrice;
    cartData.unitPrice = finalPrice;
    const baseOriginalPrice = Number(selectedServiceForPopup.originalPrice || selectedServiceForPopup.price || 0);
    cartData.originalPrice = baseOriginalPrice > 0 ? (baseOriginalPrice + variantExtraTotal) : finalPrice;
    if (cartData.card) {
      cartData.card.price = finalPrice;
      cartData.card.originalPrice = cartData.originalPrice;
    }
    cartData.dynamicFields = dynamicFieldsPayload;

    const response = await addToCart(cartData);
    if (response?.success) {
      toast.success('Added to cart');
      setShowVariantPopup(false);
      setSelectedServiceForPopup(null);
      setSelectedVariants([]);
    }
  };

  const handleAdd = async (service, priceMultiplier = 1) => {
    // a painting service opens its estimate page; it is never added straight to the cart
    if (service.isPaintingEstimate) { handleOpenService(service); return; }
    try {
      const sId = service.id || service._id;
      const res = await api.get(`/public/services/${sId}/dynamic-details${cityId ? `?cityId=${cityId}` : ''}`);
      if (res.data.success && Array.isArray(res.data.variants) && res.data.variants.length > 0) {
        const serviceWithVariants = {
          ...service,
          variants: res.data.variants
        };
        setSelectedServiceForPopup(serviceWithVariants);
        setSelectedVariants([]);
        setShowVariantPopup(true);
        return;
      }
    } catch (err) {
      console.error("Error fetching service variants:", err);
    }

    const cartData = buildCartItemData({ service, category: activeCategory });
    if (priceMultiplier !== 1) {
      cartData.price = Math.round(cartData.price * priceMultiplier);
      cartData.unitPrice = Math.round(cartData.unitPrice * priceMultiplier);
      if (cartData.card) {
        cartData.card.price = cartData.price;
      }
    }

    await addToCart(cartData);
    toast.success(`${service.title} added to cart!`);
  };

  const handleOpenService = (service) => {
    const sId = service.id || service._id;
    if (window.scrollY > 0) {
      sessionStorage.setItem(`cat_scroll_${slug}`, String(window.scrollY));
    }
    navigate(`/user/service/${sId}`, { state: { service, category: activeCategory } });
  };

  const handleIncrease = async (service) => {
    const targetId = String(service.id || service._id || '');
    const matchedItems = cartItems.filter((entry) => String(getCartItemServiceId(entry)) === targetId);
    if (matchedItems.length === 0) return handleAdd(service);
    const lastItem = matchedItems[matchedItems.length - 1];
    await updateItem(lastItem._id || lastItem.id, (lastItem.serviceCount || 1) + 1);
  };

  const handleDecrease = async (service) => {
    const targetId = String(service.id || service._id || '');
    const matchedItems = cartItems.filter((entry) => String(getCartItemServiceId(entry)) === targetId);
    if (matchedItems.length === 0) return;
    const lastItem = matchedItems[matchedItems.length - 1];
    if ((lastItem.serviceCount || 1) <= 1) {
      await removeItem(lastItem._id || lastItem.id);
    } else {
      await updateItem(lastItem._id || lastItem.id, (lastItem.serviceCount || 1) - 1);
    }
  };

  const comboCount = useMemo(() => {
    if (!generatedPackages || generatedPackages.length === 0) return 0;
    const counts = generatedPackages[0].services.map(s => quantities[s.id || s._id] || 0);
    return Math.min(...counts);
  }, [generatedPackages, quantities]);

  const handleIncreaseCombo = async () => {
    if (!generatedPackages || generatedPackages.length === 0) return;
    const totalPrice = generatedPackages[0].originalPrice;
    const bundlePrice = generatedPackages[0].price;
    const multiplier = totalPrice > 0 ? (bundlePrice / totalPrice) : 0.85;
    for (const s of generatedPackages[0].services) {
      const item = cartItems.find((entry) => getCartItemServiceId(entry) === (s.id || s._id));
      if (!item) {
        await handleAdd(s, multiplier);
      } else {
        await updateItem(item._id || item.id, (item.serviceCount || 1) + 1);
      }
    }
  };

  const handleDecreaseCombo = async () => {
    if (!generatedPackages || generatedPackages.length === 0) return;
    for (const s of generatedPackages[0].services) {
      const item = cartItems.find((entry) => getCartItemServiceId(entry) === (s.id || s._id));
      if (!item) continue;
      if ((item.serviceCount || 1) <= 1) {
        await removeItem(item._id || item.id);
      } else {
        await updateItem(item._id || item.id, (item.serviceCount || 1) - 1);
      }
    }
  };

  const cartTotal = useMemo(() => {
    return cartItems.reduce((sum, item) => sum + (item.price || 0), 0);
  }, [cartItems]);

  const cartOriginalTotal = useMemo(() => {
    return cartItems.reduce((sum, item) => {
      if (item.originalPrice) {
        return sum + (item.originalPrice * (item.serviceCount || 1));
      }
      return sum + (item.price || 0);
    }, 0);
  }, [cartItems]);

  // Hold on a plain loader until we know which layout this category uses, so a regular category
  // page never flashes before the image-based one. A category whose template is already known to
  // be a regular one skips the wait entirely.
  const templateLabel = String(activeCategory?.templateId?.code || activeCategory?.template || activeCategory?.templateCode || '');
  const knownRegularCategory = !!templateLabel && !isImageConsultant;
  const waitingForLayout = !knownRegularCategory && (loading || (!!activeCategoryId && !consultantChecked));
  if (waitingForLayout) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
        <LogoLoader />
      </div>
    );
  }

  // ── DYNAMIC IMAGE CONSULTANT CONCEPT PAGE BRANCH ─────────────────────────
  if ((isImageConsultant || consultantPageData) && !loading) {
    const handleToggleConsultantProduct = (product) => {
      if (consultantSelectedProducts.some((p) => String(p.productId) === String(product._id))) {
        setConsultantSelectedProducts(consultantSelectedProducts.filter((p) => String(p.productId) !== String(product._id)));
      } else {
        setConsultantSelectedProducts([
          ...consultantSelectedProducts,
          {
            productId: product._id,
            name: product.name,
            price: product.price || 0,
            image: product.images?.[0]?.url || '',
            quantity: 1
          }
        ]);
      }
    };

    const handleConsultantProductQuantity = (productId, delta) => {
      setConsultantSelectedProducts((current) => current
        .map((p) => String(p.productId) === String(productId)
          ? { ...p, quantity: (p.quantity || 1) + delta }
          : p)
        .filter((p) => p.isSet || (p.quantity || 0) > 0));
    };

    const setSelected = consultantSelectedProducts.some((p) => p.isSet);
    const handleToggleSet = () => {
      if (setSelected) {
        setConsultantSelectedProducts((current) => current.filter((p) => !p.isSet));
      } else {
        setConsultantSelectedProducts((current) => [...current, {
          isSet: true,
          name: consultantPageData?.setTitle || 'Complete set',
          price: Number(consultantPageData?.setPrice) || 0,
          image: consultantPageData?.setImages?.[0] || '',
          quantity: 1
        }]);
      }
    };

    const handleSetQuantity = (delta) => {
      setConsultantSelectedProducts((current) => current
        .map((p) => p.isSet ? { ...p, quantity: (p.quantity || 1) + delta } : p)
        .filter((p) => !p.isSet || (p.quantity || 0) > 0));
    };

    const handleBookConsultation = async () => {
      const catId = activeCategory?.id || activeCategory?._id;
      const pageTitle = consultantPageData?.setTitle || activeCategory?.title || 'Concept';
      const fee = Number(consultantConsultation?.fee || consultantPageData?.consultationFee || 0);

      // The cart/booking need the real consultation Service (image_base) of this category, not the
      // category id. No such service = nothing to book yet.
      const consultationServiceId = consultantConsultation?.serviceId;
      if (!consultationServiceId) {
        toast.error('Consultation booking is not available for this category yet.');
        return;
      }
      if (consultantConsultation && consultantConsultation.available === false) {
        toast.error('Consultation booking is not available in your area yet.');
        return;
      }

      const directItem = {
        serviceId: consultationServiceId,
        categoryId: catId,
        title: `${pageTitle} Consultation`,
        price: fee,
        unitPrice: fee,
        originalPrice: fee,
        image: consultantPageData?.setImages?.[0] || activeCategory?.bannerImage || activeCategory?.icon || '',
        quantity: 1,
        serviceType: 'image_base',
        isConsultation: true,
        selectedConsultantProducts: consultantSelectedProducts,
        card: {
          title: `${pageTitle} Consultation`,
          price: fee,
          originalPrice: fee
        },
        dynamicFields: consultantSelectedProducts.length > 0 ? [
          {
            name: 'Selected Elements',
            label: 'Selected Elements',
            value: consultantSelectedProducts.map(p => p.name).join(', ')
          }
        ] : []
      };

      try {
        await addToCart(directItem);
        navigate('/user/checkout');
      } catch (err) {
        navigate('/user/checkout', { state: { directItem } });
      }
    };

    return (
      <div className="min-h-screen bg-gray-50 flex justify-center">
        <div className="w-full max-w-md bg-white min-h-screen shadow-xl relative">
          <ConsultantPageRenderer
            page={consultantPageData || {
              setTitle: activeCategory?.title,
              setDescription: activeCategory?.description,
              setImages: activeCategory?.bannerImage ? [activeCategory.bannerImage] : []
            }}
            products={consultantProducts}
            interactive={false}
            showHowItWorks
            selectedProducts={consultantSelectedProducts}
            onToggleProduct={handleToggleConsultantProduct}
            onUpdateProductQuantity={handleConsultantProductQuantity}
            setSelected={setSelected}
            onToggleSet={handleToggleSet}
            onUpdateSetQuantity={handleSetQuantity}
            onBookConsultation={handleBookConsultation}
            onBack={() => navigate(-1)}
            onShare={() => {
              if (navigator.share) {
                navigator.share({ title: activeCategory?.title, url: window.location.href });
              } else {
                toast.success('Link copied to clipboard!');
              }
            }}
          />
        </div>
      </div>
    );
  }

  // Coming soon in this customer's zone (the category list the server sends already carries the zone's status)
  if (activeCategory?.status === 'coming_soon') {
    return (
      <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)]">
        <div className="p-4 border-b border-gray-100">
          <button onClick={() => navigate(-1)} className="flex items-center gap-3">
            <FiArrowLeft className="w-5 h-5" />
            <span className="font-bold">Back</span>
          </button>
        </div>
        <div className="flex flex-col items-center justify-center p-6 text-center pt-24 max-w-sm mx-auto">
          <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center mb-6 text-3xl">⏳</div>
          <h1 className="text-xl font-black mb-2">{activeCategory.title} is coming soon</h1>
          <p className="text-sm text-gray-500 mb-6">We are not live for this service in your area yet. Tap below and we will let you know as soon as it launches.</p>
          <button
            type="button"
            onClick={async () => {
              try {
                const r = await publicCatalogService.registerInterest(activeCategory.id);
                toast.success(r?.message || 'We will notify you when it launches!');
                setActiveCategory((c) => ({ ...c, isInterested: true, interestedCount: r?.interestedCount ?? c.interestedCount }));
              } catch (e) {
                toast.error(e?.response?.data?.message || 'Please log in to register your interest.');
              }
            }}
            disabled={activeCategory.isInterested}
            className="px-6 py-3 rounded-xl text-white font-bold text-sm disabled:opacity-60"
            style={{ background: '#B33A35' }}
          >
            {activeCategory.isInterested ? "You're on the list" : "I'm interested"}
          </button>
          {activeCategory.interestedCount > 0 && <p className="text-xs text-gray-400 mt-3">{activeCategory.interestedCount} people in your area are waiting</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-40 w-full bg-[var(--background)] text-[var(--text-primary)] transition-colors duration-300">
      {/* Desktop Top Navbar */}
      <div className="hidden lg:block">
        <Navbar 
          locationLabel={currentCity?.name || 'Select location'} 
          cartCount={cartCount} 
          onSearchClick={() => { }} 
          onLocationClick={() => navigate('/user/account')} 
        />
      </div>

      {/* MOBILE ONLY BANNER COVER & HEADER BLOCK */}
      <div className="lg:hidden">
        {/* Dynamic Header / Cover Banner */}
        <div className="relative w-full h-[180px] md:h-[260px] overflow-hidden">
          {/* Cover Image */}
          <img
            src={activeCategory?.bannerImage || activeCategory?.icon || 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=800&auto=format&fit=crop&q=80'}
            alt={activeCategory?.title}
            className="w-full h-full object-cover filter brightness-[0.85] dark:brightness-75 transition-all duration-300"
          />

          {/* Diagonal Gradient Cover */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

          {/* Float Back Button (Fixed so it stays on scroll) */}
          <button
            onClick={() => navigate(-1)}
            className="fixed top-4 left-4 z-40 w-8 h-8 flex items-center justify-center rounded-full bg-white/95 dark:bg-zinc-900/95 text-slate-900 dark:text-zinc-100 shadow-md backdrop-blur-sm hover:scale-105 active:scale-95 transition-all cursor-pointer border border-black/5 dark:border-white/10"
          >
            <FiArrowLeft className="w-4 h-4" />
          </button>
        </div>

        {/* Mobile Page Header Details */}
        <div className="px-4 mt-6">
          <h1 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            {activeCategory?.title}
          </h1>

          {/* Real admin-set category rating/count only — this used to be hardcoded "4.5" /
              "1.2k reviews" outright, ignoring activeCategory.rating/ratingCount entirely and
              showing the exact same numbers on every category regardless of what was true. */}
          {(activeCategory?.rating > 0 || activeCategory?.ratingCount) && (
            <div className="flex items-center gap-1.5 mt-2 text-xs font-semibold text-amber-500">
              {activeCategory?.rating > 0 && <FiStar className="fill-amber-500 w-4 h-4" />}
              {activeCategory?.rating > 0 && <span>{activeCategory.rating}</span>}
              {activeCategory?.rating > 0 && activeCategory?.ratingCount && <span style={{ color: 'var(--border)' }}>|</span>}
              {activeCategory?.ratingCount && <span style={{ color: 'var(--text-secondary)' }}>{activeCategory.ratingCount}</span>}
            </div>
          )}

          {activeCategory?.description && (
            <p className="mt-3 text-xs md:text-sm leading-relaxed font-normal" style={{ color: 'var(--text-secondary)' }}>{activeCategory.description}</p>
          )}
        </div>
      </div>



      {/* MAIN CONTAINER CONTENT BRANCH */}
      {/* 1. MOBILE FLOW */}
      <main className="lg:hidden max-w-7xl mx-auto px-4 md:px-6 mt-6 relative z-10">
        {/* Mobile Subcategories Grid */}
        {subCategories.length > 0 && (
          <div ref={subcategoriesGridRef} className="mb-8">
            <div className="grid grid-cols-3 gap-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8">
              {subCategories.map((sub, index) => {
                const subImage = toAssetUrl(sub.iconUrl) || 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?w=150&auto=format&fit=crop&q=80';
                return (
                  <div
                    key={sub.id || sub._id}
                    onClick={() => handleScrollToSub(sub.id || sub._id)}
                    className="flex flex-col items-center gap-2 cursor-pointer active:scale-95 transition-all duration-200 group w-full"
                  >
                    {/* Image Card */}
                    <div className="w-full aspect-square rounded-md overflow-hidden relative shadow-sm group-hover:scale-[1.02] transition-transform duration-200">
                      <img src={subImage} alt={sub.title} className="w-full h-full object-cover" />
                    </div>
                    {/* Title Text Below Image */}
                    <span
                      className="text-[11px] font-medium text-center leading-snug line-clamp-2 w-full px-1"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {sub.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}        {/* Mobile Packages Section */}
        {generatedPackages.length > 0 && (
          <div className="mb-8 space-y-4">
            <h2 className="text-[17px] font-bold" style={{ color: 'var(--text-primary)' }}>Packages</h2>
            {generatedPackages.map((comboItem, comboIdx) => {
              // Check if package is already inside cart by matching dynamic field selected package value
              const matchedCartItem = cartItems.find(item => {
                const sId = getCartItemServiceId(item);
                if (sId !== (comboItem.parentService?.id || comboItem.parentService?._id)) return false;
                const pkgField = item.dynamicFields?.find(f => f.name === 'Selected Package');
                return pkgField?.value === comboItem.title;
              });
              const addedCount = matchedCartItem ? (matchedCartItem.serviceCount || 0) : 0;

              const handleAddComboItem = async () => {
                if (addedCount > 0) {
                  toast.success(`${comboItem.title} is already in your cart!`);
                  return;
                }
                
                const dynamicFieldsPayload = [];
                dynamicFieldsPayload.push({
                  name: 'Selected Package',
                  label: 'Selected Package',
                  value: comboItem.title
                });

                if (comboItem.rawPackage?.includedItems && comboItem.parentService?.serviceGroups) {
                  comboItem.rawPackage.includedItems.forEach(incItem => {
                    const groupId = incItem.serviceGroupId?.toString();
                    const group = comboItem.parentService.serviceGroups.find(g => g._id?.toString() === groupId);
                    if (group) {
                      if (incItem.selectedItemId) {
                        const selectedItem = group.items?.find(i => i._id?.toString() === incItem.selectedItemId.toString());
                        if (selectedItem) {
                          dynamicFieldsPayload.push({
                            name: `Group: ${group.title}`,
                            label: group.title,
                            value: `${selectedItem.title} (₹${selectedItem.price})`
                          });
                        }
                      }
                    }
                  });
                }

                const cartData = buildCartItemData({ service: comboItem.parentService, category: activeCategory });
                cartData.card.title = `${comboItem.parentService.title} - ${comboItem.title}`;
                if (comboItem.rawPackage?.duration) cartData.card.duration = comboItem.rawPackage.duration;
                
                cartData.price = comboItem.price;
                cartData.unitPrice = comboItem.price;
                cartData.originalPrice = comboItem.originalPrice;
                if (cartData.card) {
                  cartData.card.price = comboItem.price;
                  cartData.card.originalPrice = comboItem.originalPrice;
                }
                cartData.dynamicFields = dynamicFieldsPayload;

                const response = await addToCart(cartData);
                if (response?.success) {
                  toast.success(`${comboItem.title} added to cart!`);
                }
              };

              const handleIncreaseComboItem = async () => {
                if (matchedCartItem) {
                  await updateItem(matchedCartItem._id || matchedCartItem.id, (matchedCartItem.serviceCount || 1) + 1);
                }
              };

              const handleDecreaseComboItem = async () => {
                if (matchedCartItem) {
                  if ((matchedCartItem.serviceCount || 1) <= 1) {
                    await removeItem(matchedCartItem._id || matchedCartItem.id);
                  } else {
                    await updateItem(matchedCartItem._id || matchedCartItem.id, (matchedCartItem.serviceCount || 1) - 1);
                  }
                }
              };

              return (
                <div key={comboItem.id || comboIdx} className="p-3.5 border rounded-2xl shadow-xs space-y-2.5" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                  {/* Discount tag badge */}
                  <div className="flex items-center gap-1 text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400">
                    <span>🏷️</span>
                    <span>{comboItem.discount || '10% off *'}</span>
                  </div>

                  <div className="flex justify-between items-start">
                    <div className="flex-1 min-w-0 pr-4">
                      <h3 className="text-[14.5px] font-extrabold leading-snug" style={{ color: 'var(--text-primary)' }}>{comboItem.title}</h3>
                      
                      {/* Rating under title — real admin-set value only, never a fabricated placeholder */}
                      {(comboItem.rating || comboItem.reviews) && (
                        <div className="flex items-center gap-1 text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {comboItem.rating && (
                            <>
                              <span className="text-yellow-500">★</span>
                              <span className="font-extrabold" style={{ color: 'var(--text-primary)' }}>{comboItem.rating}</span>
                            </>
                          )}
                          {comboItem.reviews && <span style={{ color: 'var(--text-muted)' }}>({comboItem.reviews} reviews)</span>}
                        </div>
                      )}

                      {/* Pricing */}
                      <div className="mt-1 flex items-center gap-2">
                        <span className="text-[14px] font-extrabold" style={{ color: 'var(--text-primary)' }}>₹{comboItem.price}</span>
                        {comboItem.originalPrice > comboItem.price && (
                          <span className="text-[10.5px] line-through" style={{ color: 'var(--text-muted)' }}>₹{comboItem.originalPrice}</span>
                        )}
                      </div>
                    </div>

                    {/* Add button / Quantity selector */}
                    <div className="shrink-0">
                      {addedCount > 0 ? (
                        <div className="w-[80px] h-[30px] bg-[#B33A35] text-white rounded-lg text-xs shadow-md flex items-center justify-between px-2">
                          <button
                            onClick={handleDecreaseComboItem}
                            className="w-5 h-5 hover:bg-[#992E29] rounded-full flex items-center justify-center text-sm font-bold"
                          >
                            -
                          </button>
                          <span className="font-extrabold">{addedCount}</span>
                          <button
                            onClick={handleIncreaseComboItem}
                            className="w-5 h-5 hover:bg-[#992E29] rounded-full flex items-center justify-center text-sm font-bold"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={handleAddComboItem}
                          className="px-3.5 py-1 rounded-lg border-2 border-[#B33A35] text-[#B33A35] font-extrabold text-[11px] hover:bg-red-50/50 dark:hover:bg-zinc-800 transition-colors"
                        >
                          Add
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Divider line */}
                  <div className="w-full border-t my-1.5" style={{ borderColor: 'var(--border)' }} />

                  {/* List of services */}
                  <div className="space-y-0.5">
                    {comboItem.services.map((s, idx) => (
                      <div key={idx} className="text-[9.5px] leading-snug">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{s.title}: </span>
                        <span style={{ color: 'var(--text-secondary)' }}>{s.description || s.title}</span>
                      </div>
                    ))}
                  </div>

                  {/* Edit action */}
                  <div className="pt-1">
                    <button
                      onClick={() => handleOpenEditPackage(comboItem)}
                      className="text-[#B33A35] dark:text-red-400 font-extrabold text-[11px] hover:underline flex items-center gap-0.5"
                    >
                      Edit your package
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}



        {/* Mobile Grouped Services List */}
        {loading ? (
          <div className="space-y-6">
            {[1, 2].map((i) => (
              <div key={i} className="animate-pulse space-y-4">
                <div className="h-6 w-36 rounded-md" style={{ backgroundColor: 'var(--card-bg)' }} />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[1, 2].map((j) => (
                    <div key={j} className="h-32 rounded-3xl border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-10">
            {subCategories.map((sub) => {
              const subServices = groupedServices[sub.id || sub._id] || [];
              if (subServices.length === 0) return null;
              return (
                <div key={sub.id || sub._id} id={`subcat-sec-${sub.id || sub._id}`} className="space-y-4 scroll-mt-20">
                  <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{sub.title}</h3>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {subServices.map((service) => (
                      <div key={service.id} className="relative group">
                        <ServiceCard
                          service={service}
                          quantity={quantities[String(service.id)] || quantities[String(service._id)] || 0}
                          onAdd={handleAdd}
                          onIncrease={handleIncrease}
                          onDecrease={handleDecrease}
                          onOpen={() => handleOpenService(service)}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            {groupedServices['other'] && groupedServices['other'].length > 0 && (
              <div id="subcat-sec-other" className="space-y-4 scroll-mt-20">
                <h3 className="text-base md:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>General Services</h3>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {groupedServices['other'].map((service) => (
                    <ServiceCard
                      key={service.id}
                      service={service}
                      quantity={quantities[String(service.id)] || quantities[String(service._id)] || 0}
                      onAdd={handleAdd}
                      onIncrease={handleIncrease}
                      onDecrease={handleDecrease}
                      onOpen={() => handleOpenService(service)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* 2. DESKTOP FLOW - Split screen layout */}
      <main className="hidden lg:grid grid-cols-12 gap-8 max-w-[1360px] mx-auto px-12 items-start relative z-10 pt-28">
        
        {/* Left Column (col-span-4) - Stretched to hold sticky child */}
        <aside className="col-span-4 flex flex-col gap-6 self-stretch">
          {/* Static Title & Description Section */}
          <div ref={titleRef}>
            <button
              onClick={() => navigate(-1)}
              className="mb-4 flex items-center gap-2 text-xs font-bold text-gray-500 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              <FiArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <h1 className="text-3xl font-extrabold tracking-tight leading-tight" style={{ color: 'var(--text-primary)' }}>
              {activeCategory?.title}
            </h1>
            {(activeCategory?.rating || activeCategory?.avgRating) > 0 && (
              <div className="flex items-center gap-2 mt-3">
                <span className="w-5 h-5 rounded-full bg-teal-600 flex items-center justify-center">
                  <FiStar className="fill-white text-white w-3 h-3" />
                </span>
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  {Number(activeCategory?.rating || activeCategory?.avgRating).toFixed(2)}
                </span>
                {(activeCategory?.ratingCount || activeCategory?.bookingsCount) && (
                  <span className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
                    ({activeCategory.ratingCount || activeCategory.bookingsCount})
                  </span>
                )}
              </div>
            )}
            {activeCategory?.description && (
              <p className="mt-4 text-[13px] leading-relaxed font-medium" style={{ color: 'var(--text-secondary)' }}>{activeCategory.description}</p>
            )}
          </div>

          {/* Sticky Select a Service Box (Sticks right below fixed navbar) */}
          <div 
            ref={boxRef}
            className="border rounded-md p-6 shadow-[0_4px_20px_rgba(0,0,0,0.02)] bg-white dark:bg-zinc-900"
            style={{ position: 'sticky', top: '88px', zIndex: 20, borderColor: 'var(--border)' }}
          >
            <div className="flex items-center gap-3 mb-6">
              <h3 className="text-sm font-semibold whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>Select a service</h3>
              <div className="h-[1px] flex-1" style={{ backgroundColor: 'var(--border)' }}></div>
            </div>
            
            <div className="grid grid-cols-3 gap-x-3 gap-y-6">
              {subCategories.map((sub) => {
                const subId = String(sub.id || sub._id || '');
                const subImage = toAssetUrl(sub.iconUrl) || 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?w=150&auto=format&fit=crop&q=80';
                const isActive = String(activeSubId) === subId;
                return (
                  <button
                    key={subId}
                    onClick={() => {
                      setActiveSubId(subId);
                      handleScrollToSub(subId);
                    }}
                    className="flex flex-col items-center group cursor-pointer focus:outline-none"
                  >
                    <div 
                      className={`w-[72px] h-[72px] rounded-md overflow-hidden flex items-center justify-center transition-all duration-200 ${
                        isActive 
                          ? 'ring-2 ring-slate-300 dark:ring-zinc-700 scale-105 shadow-md' 
                          : 'group-hover:shadow-sm active:scale-95'
                      }`}
                    >
                      <img src={subImage} alt={sub.title} className="w-full h-full object-cover" />
                    </div>
                    <span 
                      className="text-[11.5px] mt-2.5 text-center leading-tight max-w-[85px] break-words transition-colors"
                      style={{ 
                        color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                        fontWeight: isActive ? '700' : '500'
                      }}
                    >
                      {sub.title}
                    </span>
                    <span className="w-10 h-[2.5px] bg-slate-900 dark:bg-white rounded-full mt-1.5 scale-x-0 group-hover:scale-x-100 transition-transform duration-300 origin-left" />
                  </button>
                );
              })}
              {/* A category with no sub-categories (e.g. an image-consultant category) has nothing to
                  list above — show its services themselves so the box is never empty. */}
              {subCategories.length === 0 && (groupedServices['other'] || []).map((service) => (
                <button
                  key={service.id}
                  onClick={() => handleScrollToSub('other')}
                  className="flex flex-col items-center group cursor-pointer focus:outline-none"
                >
                  <div className="w-[72px] h-[72px] rounded-md overflow-hidden flex items-center justify-center group-hover:shadow-sm active:scale-95 transition-all">
                    <img src={service.image} alt={service.title} className="w-full h-full object-cover" />
                  </div>
                  <span className="text-[11.5px] mt-2.5 text-center leading-tight max-w-[85px] break-words font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {service.title}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Column (col-span-8) - Top Banner and Bottom Split for Services & Cart */}
        <div className="col-span-8 flex flex-col gap-6 self-stretch">
          {/* Banner/Hero Image */}
          <div 
            className="w-full rounded-md overflow-hidden shadow-sm"
            style={{ height: `${titleHeight + boxHeight + 24}px` }}
          >
            <img
              src={activeCategory?.bannerImage || activeCategory?.icon || 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=800&auto=format&fit=crop&q=80'}
              alt={activeCategory?.title}
              className="w-full h-full object-cover"
            />
          </div>

          {/* Under-banner 2-column content */}
          <div className="grid grid-cols-12 gap-6 items-start flex-1">
            
            {/* Services List (col-span-8) */}
            <section className="col-span-8 min-w-0 flex flex-col gap-6">


              {/* Desktop Packages Section */}
              {generatedPackages.length > 0 && (
                <div className="pb-8 border-b border-gray-200 dark:border-zinc-800 space-y-8">
                  <h2 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>Packages</h2>
                  {generatedPackages.map((comboItem, comboIdx) => {
                    // Check if package is already inside cart by matching dynamic field selected package value
                    const matchedCartItem = cartItems.find(item => {
                      const sId = getCartItemServiceId(item);
                      if (sId !== (comboItem.parentService?.id || comboItem.parentService?._id)) return false;
                      const pkgField = item.dynamicFields?.find(f => f.name === 'Selected Package');
                      return pkgField?.value === comboItem.title;
                    });
                    const addedCount = matchedCartItem ? (matchedCartItem.serviceCount || 0) : 0;

                    const handleAddComboItem = async () => {
                      if (addedCount > 0) {
                        toast.success(`${comboItem.title} is already in your cart!`);
                        return;
                      }
                      
                      const dynamicFieldsPayload = [];
                      dynamicFieldsPayload.push({
                        name: 'Selected Package',
                        label: 'Selected Package',
                        value: comboItem.title
                      });

                      if (comboItem.rawPackage?.includedItems && comboItem.parentService?.serviceGroups) {
                        comboItem.rawPackage.includedItems.forEach(incItem => {
                          const groupId = incItem.serviceGroupId?.toString();
                          const group = comboItem.parentService.serviceGroups.find(g => g._id?.toString() === groupId);
                          if (group) {
                            if (incItem.selectedItemId) {
                              const selectedItem = group.items?.find(i => i._id?.toString() === incItem.selectedItemId.toString());
                              if (selectedItem) {
                                dynamicFieldsPayload.push({
                                  name: `Group: ${group.title}`,
                                  label: group.title,
                                  value: `${selectedItem.title} (₹${selectedItem.price})`
                                });
                              }
                            }
                          }
                        });
                      }

                      const cartData = buildCartItemData({ service: comboItem.parentService, category: activeCategory });
                      cartData.card.title = `${comboItem.parentService.title} - ${comboItem.title}`;
                      if (comboItem.rawPackage?.duration) cartData.card.duration = comboItem.rawPackage.duration;
                      
                      cartData.price = comboItem.price;
                      cartData.unitPrice = comboItem.price;
                      cartData.originalPrice = comboItem.originalPrice;
                      if (cartData.card) {
                        cartData.card.price = comboItem.price;
                        cartData.card.originalPrice = comboItem.originalPrice;
                      }
                      cartData.dynamicFields = dynamicFieldsPayload;

                      const response = await addToCart(cartData);
                      if (response?.success) {
                        toast.success(`${comboItem.title} added to cart!`);
                      }
                    };

                    const handleIncreaseComboItem = async () => {
                      if (matchedCartItem) {
                        await updateItem(matchedCartItem._id || matchedCartItem.id, (matchedCartItem.serviceCount || 1) + 1);
                      }
                    };

                    const handleDecreaseComboItem = async () => {
                      if (matchedCartItem) {
                        if ((matchedCartItem.serviceCount || 1) <= 1) {
                          await removeItem(matchedCartItem._id || matchedCartItem.id);
                        } else {
                          await updateItem(matchedCartItem._id || matchedCartItem.id, (matchedCartItem.serviceCount || 1) - 1);
                        }
                      }
                    };

                    return (
                      <div key={comboItem.id || comboIdx} className="flex justify-between items-start py-2 border-b last:border-b-0 pb-6" style={{ borderColor: 'var(--border)' }}>
                        {/* Left Column: Info, Price, Tag, Bullet points */}
                        <div className="flex-1 min-w-0">
                          <h3 className="text-[17px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
                            {comboItem.title}
                          </h3>
                          
                          {/* Rating under title — real admin-set value only */}
                          {(comboItem.rating || comboItem.reviews) && (
                            <div className="flex items-center gap-1.5 text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
                              {comboItem.rating && (
                                <>
                                  <span className="text-yellow-500">★</span>
                                  <span className="font-bold" style={{ color: 'var(--text-primary)' }}>{comboItem.rating}</span>
                                </>
                              )}
                              {comboItem.reviews && <span style={{ color: 'var(--text-muted)' }}>({comboItem.reviews} reviews)</span>}
                            </div>
                          )}

                          {/* Pricing with tag */}
                          <div className="flex items-center gap-2.5 mt-3">
                            <span className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>₹{comboItem.price}</span>
                            {comboItem.originalPrice > comboItem.price && (
                              <span className="text-sm text-slate-450 line-through">₹{comboItem.originalPrice}</span>
                            )}
                            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">• {comboItem.discount || 'Special Combo'}</span>
                          </div>

                          {/* Green Tag Banner */}
                          <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-lg border" style={{ backgroundColor: 'rgba(16, 185, 129, 0.08)', borderColor: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
                            <span>🏷️</span>
                            <span>Special Bundle Deal</span>
                          </div>

                          {/* Dotted Divider line */}
                          <div className="w-full border-t border-dashed my-4" style={{ borderColor: 'var(--border)' }} />

                          {/* Bullet points description */}
                          <ul className="space-y-1.5">
                            {comboItem.services.map((s, idx) => (
                              <li key={idx} className="text-xs flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: 'var(--text-muted)' }}></span>
                                <span>{s.title}</span>
                              </li>
                            ))}
                          </ul>

                          {/* Edit action */}
                          <div className="pt-3">
                            <button
                              onClick={() => handleOpenEditPackage(comboItem)}
                              className="text-[#B33A35] dark:text-red-400 font-extrabold text-xs hover:underline flex items-center gap-0.5"
                            >
                              Edit your package
                            </button>
                          </div>
                        </div>

                        {/* Right Column: Rounded Cover Image with Absolute ADD Button */}
                        <div className="relative w-[120px] h-[120px] ml-6 flex-shrink-0 overflow-visible">
                          <div className="w-full h-full rounded-md overflow-hidden border" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
                            <img 
                              src={comboItem.parentService?.image || activeCategory?.bannerImage || activeCategory?.icon || 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=300'} 
                              alt={comboItem.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          
                          {/* Absolute Add Button centered at the bottom overlap */}
                          <div className="absolute -bottom-3.5 left-1/2 -translate-x-1/2 w-[84px] h-[34px] z-10">
                            {addedCount > 0 ? (
                              <div className="w-full h-full bg-violet-50 dark:bg-zinc-800 border border-violet-200 dark:border-zinc-700 rounded-xl text-[#B33A35] font-bold text-xs shadow-md flex items-center justify-between px-2">
                                <button
                                  onClick={handleDecreaseComboItem}
                                  className="w-6 h-6 hover:bg-violet-100 dark:hover:bg-zinc-700 rounded-full flex items-center justify-center text-base"
                                >
                                  -
                                </button>
                                <span className="text-slate-800 dark:text-white font-extrabold">{addedCount}</span>
                                <button
                                  onClick={handleIncreaseComboItem}
                                  className="w-6 h-6 hover:bg-violet-100 dark:hover:bg-zinc-700 rounded-full flex items-center justify-center text-base"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={handleAddComboItem}
                                className="w-full h-full bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-xl text-slate-800 dark:text-white font-bold text-xs shadow-md hover:shadow-lg hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-1"
                                style={{ color: '#B33A35' }}
                              >
                                <span>Add</span>
                                <span className="text-xs font-semibold">+</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Services Grouped */}
              {loading ? (
                <div className="space-y-6">
                  {[1, 2].map((i) => (
                    <div key={i} className="animate-pulse space-y-4 py-6">
                      <div className="h-6 w-36 rounded-md" style={{ backgroundColor: 'var(--card-bg)' }} />
                      <div className="space-y-4">
                        <div className="h-28 rounded-xl border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }} />
                        <div className="h-28 rounded-xl border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div>
                  {subCategories.map((sub) => {
                    const subId = String(sub.id || sub._id || '');
                    const subServices = groupedServices[subId] || [];
                    if (subServices.length === 0) return null;
                    return (
                      <div key={subId} id={`desktop-subcat-sec-${subId}`} className="scroll-mt-24 pb-2">
                        <h3 className="text-lg font-bold tracking-tight pt-6 pb-4 border-b mb-1" style={{ color: 'var(--text-primary)', borderColor: 'var(--border)' }}>{sub.title}</h3>
                        <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                          {subServices.map((service) => (
                            <div key={service.id} className="py-4">
                              <ServiceCard
                                service={service}
                                quantity={quantities[String(service.id)] || quantities[String(service._id)] || 0}
                                onAdd={handleAdd}
                                onIncrease={handleIncrease}
                                onDecrease={handleDecrease}
                                onOpen={() => handleOpenService(service)}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {groupedServices['other'] && groupedServices['other'].length > 0 && (
                    <div id="desktop-subcat-sec-other" className="scroll-mt-24 pb-2">
                      <h3 className="text-lg font-bold tracking-tight pt-6 pb-4 border-b mb-1" style={{ color: 'var(--text-primary)', borderColor: 'var(--border)' }}>General Services</h3>
                      <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                        {groupedServices['other'].map((service) => (
                          <div key={service.id} className="py-4">
                            <ServiceCard
                              key={service.id}
                              service={service}
                              quantity={quantities[String(service.id)] || quantities[String(service._id)] || 0}
                              onAdd={handleAdd}
                              onIncrease={handleIncrease}
                              onDecrease={handleDecrease}
                              onOpen={() => handleOpenService(service)}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Sticky Cart (col-span-4) */}
            <aside 
              className="col-span-4 space-y-6"
              style={{ position: 'sticky', top: '88px', alignSelf: 'start', height: 'fit-content' }}
            >

              {/* Sticky Cart Summary */}
              <div className="border rounded-md p-5 shadow-sm space-y-4 bg-white dark:bg-zinc-900" style={{ borderColor: 'var(--border)' }}>
                {cartCount > 0 ? (
                  <div className="space-y-4 text-left">
                    <h4 className="text-xs font-bold uppercase tracking-wider border-b pb-2" style={{ color: 'var(--text-muted)', borderColor: 'var(--border)' }}>Cart</h4>
                    
                    {/* Cart Items List */}
                    <div className="space-y-3 max-h-[220px] overflow-y-auto pr-1">
                      {cartItems.map((item, index) => {
                        const sId = getCartItemServiceId(item);
                        return (
                          <div key={item._id || index} className="flex justify-between items-center gap-2 py-1">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>{item.title}</p>
                            </div>
                            
                            {/* Quantity pill selector */}
                            <div className="flex items-center gap-2 border border-violet-200 dark:border-zinc-700 bg-violet-50/50 dark:bg-zinc-800/40 rounded-lg px-2.5 py-0.5 shrink-0">
                              <button 
                                onClick={() => handleDecrease({ id: sId })} 
                                className="text-[#B33A35] font-extrabold text-xs hover:scale-110 active:scale-95"
                              >
                                -
                              </button>
                              <span className="text-slate-800 dark:text-white font-extrabold text-[11px] min-w-[10px] text-center">
                                {item.serviceCount || 1}
                              </span>
                              <button 
                                onClick={() => handleIncrease({ id: sId })} 
                                className="text-[#B33A35] font-extrabold text-xs hover:scale-110 active:scale-95"
                              >
                                +
                              </button>
                            </div>

                            {/* Price */}
                            <div className="text-right shrink-0 min-w-[60px]">
                              <p className="text-xs font-bold text-slate-900 dark:text-white">₹{item.price}</p>
                              {item.originalPrice && (item.originalPrice * (item.serviceCount || 1)) > item.price && (
                                <p className="text-[10px] text-gray-400 line-through">₹{item.originalPrice * (item.serviceCount || 1)}</p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Green Savings Banner */}
                    {cartOriginalTotal > cartTotal && (
                      <div className="bg-[#0f766e] text-white text-[11px] font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 shadow-sm">
                        <span>🏷️</span>
                        <span>Congratulations! ₹{cartOriginalTotal - cartTotal} saved so far!</span>
                      </div>
                    )}

                    {/* Unified checkout button */}
                    <button
                      onClick={() => navigate('/user/cart')}
                      className="w-full py-3 bg-[#B33A35] hover:bg-[#9E2E2A] text-white font-bold rounded-xl transition-all shadow-md active:scale-95 cursor-pointer text-xs flex items-center justify-between px-4"
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-sm font-extrabold">₹{cartTotal}</span>
                        {cartOriginalTotal > cartTotal && (
                          <span className="text-[10px] text-red-200 line-through">₹{cartOriginalTotal}</span>
                        )}
                      </div>
                      <div className="h-3.5 w-px bg-white/20 mx-2" />
                      <span className="font-extrabold uppercase tracking-wider text-[11px]">View Cart</span>
                    </button>

                  </div>
                ) : (
                  <div className="py-6 space-y-3 text-center">
                    <div className="w-12 h-12 rounded-full bg-gray-50 dark:bg-zinc-800 flex items-center justify-center mx-auto text-gray-400">
                      🛒
                    </div>
                    <p className="text-xs text-gray-400 dark:text-zinc-500 font-bold">No items in your cart</p>
                  </div>
                )}
              </div>
            </aside>
            
          </div>
        </div>
      </main>

      {/* Bottom Checkout / Cart Summary Bar - Mobile */}
      {cartCount > 0 && (
        <div className="lg:hidden">
          <BottomCheckoutBar
            total={cartTotal}
            originalTotal={cartOriginalTotal}
            buttonText="View Cart"
            onClick={() => navigate('/user/cart')}
          />
        </div>
      )}



      {/* Variant Selection Popup Bottom Sheet */}
      <AnimatePresence>
        {showVariantPopup && selectedServiceForPopup && (
          <>
            {/* Backdrop */}
            <motion.div
              key="variant-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
              onClick={() => {
                setShowVariantPopup(false);
                setSelectedServiceForPopup(null);
                setSelectedVariants([]);
              }}
            />
            {/* Centered Modal */}
            <motion.div
              key="variant-sheet"
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
              onClick={() => {
                setShowVariantPopup(false);
                setSelectedServiceForPopup(null);
                setSelectedVariants([]);
              }}
            >
              <div
                className="w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden"
                style={{
                  backgroundColor: isDark ? '#0A0911' : '#FFFFFF',
                }}
                onClick={(e) => e.stopPropagation()}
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
                  onClick={() => {
                    setShowVariantPopup(false);
                    setSelectedServiceForPopup(null);
                    setSelectedVariants([]);
                  }}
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
                  {(selectedServiceForPopup.variants || []).filter(v => v.isActive !== false).map((variant, idx) => {
                    const isSelected = selectedVariants.some(v => (v._id || v.title) === (variant._id || variant.title));
                    const color = pastelPalettes[idx % pastelPalettes.length];
                    return (
                      <button
                        key={variant._id || idx}
                        type="button"
                        onClick={() => toggleVariant(variant)}
                        className="flex flex-col items-center justify-between p-2 rounded-xl border text-center w-full min-h-[96px] shadow-[0_1px_4px_rgba(0,0,0,0.01)] transition-transform duration-200 hover:scale-[1.01] active:scale-95 cursor-pointer relative"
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
                    <span className="font-semibold" style={{ color: isDark ? '#F8FAFC' : '#1F2937' }}>₹{selectedServiceForPopup.price}</span>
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
                    <span className="font-bold text-base text-brand">
                      ₹{selectedServiceForPopup.price + selectedVariants.reduce((sum, v) => sum + (Number(v.extraPrice) || 0), 0)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmVariants}
                  className="w-full py-3.5 rounded-2xl font-semibold text-white text-sm shadow-lg transition-transform hover:scale-[1.01]"
                  style={{ background: 'linear-gradient(to right, var(--primary), var(--primary-dark, #e08a30))' }}
                >
                  Add to Cart — ₹{selectedServiceForPopup.price + selectedVariants.reduce((sum, v) => sum + (Number(v.extraPrice) || 0), 0)}
                </button>
              </div>
              </div>
            </motion.div>
          </>
        )}

        {/* Customize Combo Package Modal */}
        {editingPackage && (
          <>
            {/* Backdrop */}
            <motion.div
              key="combo-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
              onClick={() => setEditingPackage(null)}
            />
            {/* Centered Modal / Sheet */}
            <motion.div
              key="combo-sheet"
              initial={{ y: '100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="fixed bottom-0 inset-x-0 z-50 flex items-end justify-center md:items-center md:p-4"
              onClick={() => setEditingPackage(null)}
            >
              <div 
                className="w-full max-w-md rounded-t-md md:rounded-md p-6 shadow-2xl space-y-6 relative overflow-hidden border"
                style={{
                  backgroundColor: 'var(--background)',
                  borderColor: 'var(--border)'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header dragging line */}
                <div className="w-12 h-1 rounded-full mx-auto mb-2 md:hidden" style={{ backgroundColor: 'var(--border)' }} />
                
                {/* Header */}
                <div className="flex justify-between items-start pb-2 border-b" style={{ borderColor: 'var(--border)' }}>
                  <div>
                    <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                      Combos Packages
                    </h3>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      Customize individual options inside this combo package
                    </p>
                  </div>
                  <button
                    onClick={() => setEditingPackage(null)}
                    className="p-1.5 rounded-full hover:bg-red-50/50 dark:hover:bg-zinc-800 transition-colors text-gray-400 dark:text-zinc-500"
                  >
                    <FiX className="w-5 h-5" />
                  </button>
                </div>

                {/* Groups list */}
                <div className="space-y-6 max-h-[50vh] overflow-y-auto pr-1 scrollbar-hide">
                  {editingPackage.parentService?.serviceGroups?.map((group) => {
                    const selectedId = customizedOptions[group._id || group.id];
                    return (
                      <div key={group._id || group.id} className="space-y-3">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                          {group.title}
                        </h4>
                        
                        <div className="space-y-2">
                          {/* Render Group Options */}
                          {group.items?.map((item) => {
                            const isSelected = selectedId?.toString() === (item._id || item.id)?.toString();
                            return (
                              <label
                                key={item._id || item.id}
                                className="flex items-center justify-between p-3.5 rounded-md border transition-all cursor-pointer select-none"
                                style={{
                                  backgroundColor: isSelected ? 'rgba(179, 58, 53, 0.03)' : 'var(--card-bg)',
                                  borderColor: isSelected ? 'var(--primary)' : 'var(--border)',
                                }}
                              >
                                <div className="flex items-center gap-3">
                                  <input
                                    type="radio"
                                    name={`group-${group._id || group.id}`}
                                    checked={isSelected}
                                    onChange={() => {
                                      setCustomizedOptions(prev => ({
                                        ...prev,
                                        [group._id || group.id]: item._id || item.id
                                      }));
                                    }}
                                    className="w-4 h-4 text-violet-650 border-gray-300 focus:ring-violet-500"
                                  />
                                  <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {item.title}
                                  </span>
                                </div>
                                <span className="text-xs font-extrabold" style={{ color: 'var(--text-primary)' }}>
                                  ₹{item.price}
                                </span>
                              </label>
                            );
                          })}

                          {/* Exclude / Skip Option */}
                          <label
                            className="flex items-center gap-3 p-3.5 rounded-md border border-dashed transition-all cursor-pointer select-none"
                            style={{
                              backgroundColor: selectedId === 'skip' ? 'rgba(239, 68, 68, 0.05)' : 'transparent',
                              borderColor: selectedId === 'skip' ? '#ef4444' : 'var(--border)',
                            }}
                          >
                            <input
                              type="radio"
                              name={`group-${group._id || group.id}`}
                              checked={selectedId === 'skip'}
                              onChange={() => {
                                      setCustomizedOptions(prev => ({
                                        ...prev,
                                        [group._id || group.id]: 'skip'
                                      }));
                              }}
                              className="w-4 h-4 text-red-650 border-gray-300 focus:ring-red-500"
                            />
                            <span className="text-xs font-semibold" style={{ color: '#ef4444' }}>
                              I don't need {group.title?.toLowerCase() || 'this service'}
                            </span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Done button */}
                <button
                  type="button"
                  onClick={handleSaveCustomizedPackage}
                  className="w-full py-3.5 rounded-md font-bold text-white text-xs shadow-lg transition-transform hover:scale-[1.01]"
                  style={{ backgroundColor: '#B33A35' }}
                >
                  Done Customize
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Floating Menu Button (Appears only after scrolling past subcategory grid) */}
      <AnimatePresence>
        {showFloatingMenu && subCategories.length > 0 && (
          <motion.div 
            initial={{ opacity: 0, y: 20, scale: 0.85 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.85 }}
            transition={{ duration: 0.2 }}
            className={`fixed left-1/2 -translate-x-1/2 z-40 transition-all duration-300 pointer-events-auto ${
              cartCount > 0 ? 'bottom-24' : 'bottom-6'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowMenuModal(true)}
              className="flex items-center gap-2 px-4.5 py-2.5 rounded-full bg-white hover:bg-gray-100 text-black shadow-[0_8px_25px_rgba(0,0,0,0.15)] border-[1.5px] border-black transition-all duration-200 active:scale-95 cursor-pointer"
            >
              <FiMenu className="w-4 h-4 text-black stroke-[2.5]" />
              <span className="text-xs font-bold text-black tracking-wide">Menu</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subcategory Menu Popup Modal */}
      <AnimatePresence>
        {showMenuModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <motion.div
              key="menu-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
              onClick={() => setShowMenuModal(false)}
            />
            {/* Centered Modal Container */}
            <motion.div
              key="menu-modal"
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 26, stiffness: 320 }}
              className="relative z-10 flex flex-col items-center w-full max-w-[340px] pointer-events-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Main Card */}
              <div className="w-full rounded-[28px] p-5 shadow-2xl overflow-hidden border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                <div className="max-h-[65vh] overflow-y-auto pr-0.5 scrollbar-none">
                  <div className="grid grid-cols-3 gap-x-3 gap-y-5">
                    {subCategories.map((sub) => {
                      const subId = String(sub.id || sub._id || '');
                      const subImage = toAssetUrl(sub.iconUrl || sub.icon || sub.image) || getServiceDummyImage(sub.title);
                      return (
                        <button
                          key={subId}
                          type="button"
                          onClick={() => handleMenuSubCategoryClick(sub)}
                          className="flex flex-col items-center group cursor-pointer active:scale-95 transition-transform text-center w-full focus:outline-none"
                        >
                          <div className="w-full aspect-square rounded-2xl overflow-hidden mb-1.5 border group-hover:scale-105 transition-transform relative flex items-center justify-center bg-white dark:bg-zinc-900" style={{ borderColor: 'var(--border)' }}>
                            <img
                              src={subImage}
                              alt={sub.title}
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                          </div>
                          <span className="text-[11px] font-medium text-center leading-tight line-clamp-2" style={{ color: 'var(--text-primary)' }}>
                            {sub.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Round Close Button Below Modal */}
              <button
                type="button"
                onClick={() => setShowMenuModal(false)}
                className="mt-4 w-11 h-11 rounded-full flex items-center justify-center shadow-2xl hover:scale-105 active:scale-90 transition-all border cursor-pointer"
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              >
                <FiX className="w-5 h-5 stroke-[2.5]" />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default PremiumCategoryPage;
