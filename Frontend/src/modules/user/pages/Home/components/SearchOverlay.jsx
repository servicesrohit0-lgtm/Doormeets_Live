import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { FiSearch, FiArrowLeft, FiClock, FiTrendingUp, FiX, FiLayers, FiChevronRight } from 'react-icons/fi';
import { publicCatalogService } from '../../../../../services/catalogService';
import { themeColors } from '../../../../../theme';

const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = url.replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

const SearchOverlay = ({ isOpen, onClose, categories = [], onCategoryClick }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [recentSearches, setRecentSearches] = useState([]);
  const [trendingServices, setTrendingServices] = useState([]);
  const [localCategories, setLocalCategories] = useState([]);
  const inputRef = useRef(null);

  // Sync prop categories to local categories
  useEffect(() => {
    if (categories && categories.length > 0) {
      setLocalCategories(categories);
    }
  }, [categories]);

  // Load recent searches and trending services on mount
  useEffect(() => {
    const saved = localStorage.getItem('recent_searches');
    if (saved) {
      setRecentSearches(JSON.parse(saved).slice(0, 5));
    }

    // Fetch categories if not passed
    const loadCategories = async () => {
      if (categories && categories.length > 0) {
        setLocalCategories(categories);
        return;
      }
      try {
        const zoneId = localStorage.getItem('user_zone_id');
        const res = await publicCatalogService.getCategories(zoneId);
        if (res.success && Array.isArray(res.categories)) {
          setLocalCategories(res.categories);
        }
      } catch (err) {
        console.error("Failed to fetch categories in search overlay", err);
      }
    };
    loadCategories();

    // Fetch trending services (Most Booked)
    const fetchTrending = async () => {
      try {
        const res = await publicCatalogService.getHomeContent();
        if (res.success && res.homeContent?.booked && res.homeContent.booked.length > 0) {
          const filtered = res.homeContent.booked.filter(s =>
            !s.title.toLowerCase().includes('fan install') &&
            !s.title.toLowerCase().includes('fan repair') &&
            !s.title.toLowerCase().includes('top load') &&
            !s.title.toLowerCase().includes('automatic')
          );
          setTrendingServices(filtered.slice(0, 5));
        } else {
          setTrendingServices([
            { id: 'trend-1', title: 'AC Repair & Service', category: 'AC & Appliance', imageUrl: '/assets/icons/services/ac.png' },
            { id: 'trend-2', title: 'Washing Machine Repair', category: 'AC & Appliance', imageUrl: '/assets/icons/services/washing-machine.png' },
            { id: 'trend-3', title: 'Microwave Repair', category: 'AC & Appliance', imageUrl: '/assets/icons/services/microwave.png' },
            { id: 'trend-4', title: 'Refrigerator Repair', category: 'AC & Appliance', imageUrl: '/assets/icons/services/refrigerator.png' },
            { id: 'trend-5', title: 'RO Water Purifier Service', category: 'AC & Appliance', imageUrl: '/assets/icons/services/ro.png' }
          ]);
        }
      } catch (error) {
        console.error("Failed to load trending services", error);
        setTrendingServices([
          { id: 'trend-1', title: 'AC Repair & Service', category: 'AC & Appliance' },
          { id: 'trend-2', title: 'Washing Machine Repair', category: 'AC & Appliance' },
          { id: 'trend-3', title: 'Microwave Repair', category: 'AC & Appliance' },
          { id: 'trend-4', title: 'Refrigerator Repair', category: 'AC & Appliance' },
          { id: 'trend-5', title: 'RO Water Purifier Service', category: 'AC & Appliance' }
        ]);
      }
    };
    fetchTrending();
  }, []);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    } else {
      setQuery('');
      setResults([]);
    }
  }, [isOpen]);

  const categoriesRef = useRef(localCategories);
  categoriesRef.current = localCategories;
  const activeSearchQueryRef = useRef('');

  // Relevance ranking algorithm: Exact match (0) > Starts with (1) > Word starts with (2) > Contains (3)
  const getSearchScore = (title = '', q = '') => {
    const t = (title || '').toLowerCase().trim();
    const queryStr = (q || '').toLowerCase().trim();
    if (!t || !queryStr) return 999;

    // Exact match
    if (t === queryStr) return 0;

    // Starts with search query (e.g. "Fan Repair" for "fan")
    if (t.startsWith(queryStr)) return 1;

    // Word within title starts with search query (e.g. "Ceiling Fan" for "fan")
    const words = t.split(/[\s\-&/,]+/);
    if (words.some(w => w.startsWith(queryStr))) return 2;

    // Substring match
    if (t.includes(queryStr)) return 3;

    return 4;
  };

  // Debounced search
  useEffect(() => {
    const cleanQuery = query.trim();
    activeSearchQueryRef.current = cleanQuery;

    if (!cleanQuery) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    const timer = setTimeout(async () => {
      // Guard against stale asynchronous searches
      if (activeSearchQueryRef.current !== cleanQuery) return;

      try {
        const lowerQ = cleanQuery.toLowerCase();
        const currentCats = categoriesRef.current || [];

        // 1. Search Categories (Local)
        const categoryMatches = currentCats
          .filter(c => c.title?.toLowerCase().includes(lowerQ))
          .map(c => ({
            ...c,
            id: c.id || c._id,
            isCategory: true,
            typeLabel: 'Category',
            subtext: 'Browse category'
          }));

        // 2. Search Services & inner items (API)
        const zoneId = localStorage.getItem('user_zone_id');
        const cityId = localStorage.getItem('selectedCityId');
        const response = await publicCatalogService.getServices({ search: cleanQuery, zoneId, cityId });

        if (activeSearchQueryRef.current !== cleanQuery) return;

        let serviceItems = [];
        if (response?.success && Array.isArray(response.services)) {
          response.services.forEach(svc => {
            const svcId = svc.id || svc._id;
            const svcTitle = svc.title || '';
            const svcImage = svc.icon || svc.imageUrl || svc.image;

            // Check if any packages match
            const matchedPackages = (svc.packages || []).filter(pkg =>
              pkg.title?.toLowerCase().includes(lowerQ) ||
              pkg.description?.toLowerCase().includes(lowerQ) ||
              (pkg.includedItems || []).some(inc => inc.selectedItemTitle?.toLowerCase().includes(lowerQ))
            );

            // Check if any variants match
            const matchedVariants = (svc.variants || []).filter(v =>
              v.title?.toLowerCase().includes(lowerQ) ||
              v.category?.toLowerCase().includes(lowerQ)
            );

            // Check if any service groups / options match
            const matchedGroupItems = [];
            (svc.serviceGroups || []).forEach(grp => {
              (grp.items || []).forEach(gi => {
                if (gi.title?.toLowerCase().includes(lowerQ)) {
                  matchedGroupItems.push({ ...gi, groupTitle: grp.title });
                }
              });
            });

            // Add base service match
            serviceItems.push({
              ...svc,
              id: svcId,
              _id: svcId,
              resultKey: `${svcId}-base`,
              targetServiceId: svcId,
              title: svcTitle,
              imageUrl: svcImage,
              isService: true,
              typeLabel: 'Service',
              subtext: svc.category || svc.subCategoryTitle || 'Service'
            });

            // Also add matched packages as distinct clickable sub-items
            matchedPackages.forEach((pkg, pIdx) => {
              if (pkg.title?.toLowerCase() !== svcTitle.toLowerCase()) {
                serviceItems.push({
                  ...svc,
                  id: svcId,
                  _id: svcId,
                  resultKey: `${svcId}-pkg-${pkg._id || pIdx}`,
                  targetServiceId: svcId,
                  title: pkg.title,
                  imageUrl: pkg.imageUrl || svcImage,
                  isPackage: true,
                  typeLabel: 'Package',
                  subtext: `Package in ${svcTitle}`,
                  price: pkg.price || svc.price
                });
              }
            });

            // Also add matched variants
            matchedVariants.forEach((v, vIdx) => {
              if (v.title?.toLowerCase() !== svcTitle.toLowerCase()) {
                serviceItems.push({
                  ...svc,
                  id: svcId,
                  _id: svcId,
                  resultKey: `${svcId}-var-${v._id || vIdx}`,
                  targetServiceId: svcId,
                  title: v.title,
                  imageUrl: v.iconUrl || svcImage,
                  isVariant: true,
                  typeLabel: 'Option',
                  subtext: `Option in ${svcTitle}`
                });
              }
            });

            // Also add matched group items
            matchedGroupItems.forEach((gi, gIdx) => {
              if (gi.title?.toLowerCase() !== svcTitle.toLowerCase()) {
                serviceItems.push({
                  ...svc,
                  id: svcId,
                  _id: svcId,
                  resultKey: `${svcId}-gi-${gi._id || gIdx}`,
                  targetServiceId: svcId,
                  title: gi.title,
                  imageUrl: gi.imageUrl || svcImage,
                  isOption: true,
                  typeLabel: 'Option',
                  subtext: `${gi.groupTitle || 'Option'} in ${svcTitle}`
                });
              }
            });
          });
        }

        // Deduplicate by unique title + typeLabel to avoid clutter
        const seen = new Set();
        const uniqueResults = [];
        [...categoryMatches, ...serviceItems].forEach(item => {
          const key = `${item.title?.toLowerCase()}_${item.typeLabel}`;
          if (!seen.has(key)) {
            seen.add(key);
            uniqueResults.push(item);
          }
        });

        // Sort by relevance score: Starts with > Word starts with > Contains
        uniqueResults.sort((a, b) => {
          const scoreA = getSearchScore(a.title, cleanQuery);
          const scoreB = getSearchScore(b.title, cleanQuery);
          if (scoreA !== scoreB) {
            return scoreA - scoreB;
          }
          return (a.title?.length || 0) - (b.title?.length || 0);
        });

        setResults(uniqueResults);

      } catch (error) {
        console.error("Search failed", error);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  const handleResultClick = (item) => {
    const newRecent = [item.title, ...recentSearches.filter(s => s !== item.title)].slice(0, 5);
    setRecentSearches(newRecent);
    localStorage.setItem('recent_searches', JSON.stringify(newRecent));

    onClose();

    // 1. If item is a Category, navigate to Category page or trigger Category click
    if (item.isCategory) {
      if (typeof onCategoryClick === 'function') {
        onCategoryClick(item);
      } else {
        const isPainting = item.slug === 'painting' || (item.title && item.title.toLowerCase() === 'painting');
        if (isPainting) {
          navigate('/user/painting');
        } else {
          navigate(`/user/category/${item.slug || item._id || item.id}`, { state: { category: item } });
        }
      }
      return;
    }

    // 2. If item is a Service / Package / Option, navigate directly to Service Detail Page
    const targetServiceId = item.targetServiceId || item.slug || item.id || item._id;
    if (targetServiceId) {
      navigate(`/user/service/${targetServiceId}`, { state: { service: item } });
      return;
    }

    // 3. Fallback: try resolving by category
    let catId = item.categoryId || item.targetCategoryId;
    let category = null;
    const catsToSearch = (categories && categories.length > 0) ? categories : localCategories;

    if (catId) {
      category = catsToSearch.find(c => (c.id === catId || c._id === catId));
    }

    if (!category && item.category) {
      category = catsToSearch.find(c => c.title === item.category);
    }

    if (category) {
      if (typeof onCategoryClick === 'function') {
        onCategoryClick(category);
      } else {
        const isPainting = category.slug === 'painting' || (category.title && category.title.toLowerCase() === 'painting');
        if (isPainting) {
          navigate('/user/painting');
        } else {
          navigate(`/user/category/${category.slug || category._id || category.id}`, { state: { category } });
        }
      }
    }
  };

  const handleTermClick = (term) => {
    setQuery(term);
  };

  const clearRecent = () => {
    setRecentSearches([]);
    localStorage.removeItem('recent_searches');
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[9999] flex flex-col"
          style={{ backgroundColor: 'var(--background)' }}
        >
          <div className="w-full max-w-[1360px] mx-auto flex flex-col h-full px-4 md:px-8 lg:px-12">
            {/* Header */}
            <div
              className="flex items-center gap-3 py-4 border-b"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-xl flex items-center justify-center shadow-xs border cursor-pointer transition-all active:scale-95 shrink-0"
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              >
                <FiArrowLeft className="w-5 h-5" />
              </button>
              <div className="flex-1 relative">
                <FiSearch
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    const val = e.target.value;
                    // Prevent leading space
                    if (val.startsWith(' ')) return;
                    // Prevent multiple consecutive spaces
                    if (val.includes('  ')) return;
                    setQuery(val);
                  }}
                  placeholder="Search for services, packages, repairs..."
                  className="w-full pl-10 pr-10 py-3 rounded-xl focus:ring-2 transition-all border outline-none text-base font-medium"
                  style={{
                    backgroundColor: 'var(--card-bg)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                    '--tw-ring-color': `${themeColors.primary}33`
                  }}
                />
                {query && (
                  <button
                    onClick={() => setQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full"
                    style={{ backgroundColor: 'var(--border)' }}
                  >
                    <FiX className="w-3 h-3" style={{ color: 'var(--text-secondary)' }} />
                  </button>
                )}
              </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-y-auto" style={{ backgroundColor: 'var(--background)' }}>
              {query.trim().length >= 1 ? (
                // Search Results
                <div className="py-4 space-y-3">
                  {loading ? (
                    <div className="flex flex-col items-center justify-center py-10 opacity-60">
                      <div
                        className="w-8 h-8 border-2 rounded-full animate-spin mb-2"
                        style={{ borderColor: 'var(--border)', borderTopColor: themeColors.primary }}
                      />
                      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Searching...</p>
                    </div>
                  ) : results.length > 0 ? (
                    <>
                      <div className="flex items-center justify-between mb-4 mt-2">
                        <p
                          className="text-xs font-bold uppercase tracking-widest"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Search Results
                        </p>
                        <span
                          className="text-[10px] font-medium px-2 py-0.5 rounded-full"
                          style={{ backgroundColor: 'var(--divider)', color: 'var(--text-muted)' }}
                        >
                          {results.length} found
                        </span>
                      </div>
                      {results.map((item) => (
                        <div
                          key={item.resultKey || item.id}
                          onClick={() => handleResultClick(item)}
                          className="flex items-center gap-4 p-4 rounded-2xl active:scale-[0.98] transition-all cursor-pointer border group"
                          style={{
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          <div
                            className="w-14 h-14 rounded-xl flex items-center justify-center overflow-hidden shrink-0 border transition-colors"
                            style={{ backgroundColor: 'var(--divider)', borderColor: 'var(--border)' }}
                          >
                            {(item.icon || item.imageUrl || item.brandIcon) ? (
                              <img
                                src={toAssetUrl(item.icon || item.brandIcon || item.imageUrl)}
                                alt=""
                                className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                              />
                            ) : (
                              <FiLayers className="w-7 h-7" style={{ color: 'var(--text-muted)' }} />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <h4
                              className="font-semibold text-[15px] truncate transition-colors"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {item.title}
                            </h4>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {item.isCategory ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400">
                                  Category
                                </span>
                              ) : item.isPackage ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider bg-purple-50 text-purple-600 dark:bg-purple-950/30 dark:text-purple-400">
                                  Package
                                </span>
                              ) : item.isVariant || item.isOption ? (
                                <span className="text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400">
                                  Option
                                </span>
                              ) : (
                                <span className="text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400">
                                  Service
                                </span>
                              )}
                              <span className="text-[11px] font-medium truncate" style={{ color: 'var(--text-muted)' }}>
                                {item.subtext || (item.category ? `in ${item.category}` : 'Catalog')}
                              </span>
                            </div>
                          </div>
                          {item.price > 0 && (
                            <span className="text-xs font-bold text-gray-900 dark:text-white shrink-0">
                              ₹{item.price}
                            </span>
                          )}
                          <FiChevronRight className="w-5 h-5 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0" style={{ color: 'var(--text-primary)' }} />
                        </div>
                      ))}
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-16 opacity-60 text-center">
                      <p className="text-3xl mb-2">🔍</p>
                      <h4 className="font-bold text-gray-800 dark:text-gray-200">No results found</h4>
                      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                        We couldn't find anything matching "{query}"
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                // Initial State: Recent and Trending
                <div className="py-4 space-y-8">
                  {/* Recent Searches */}
                  {recentSearches.length > 0 && (
                    <section>
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-xs font-black uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
                          Recent Searches
                        </h4>
                        <button
                          onClick={clearRecent}
                          className="text-xs font-bold transition-colors cursor-pointer"
                          style={{ color: themeColors.primary }}
                        >
                          Clear
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {recentSearches.map((term, index) => (
                          <button
                            key={index}
                            onClick={() => handleTermClick(term)}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-normal hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                            style={{
                              backgroundColor: 'var(--surface)',
                              border: '1px solid var(--border)',
                              color: 'var(--text-secondary)'
                            }}
                          >
                            <FiClock className="opacity-60" />
                            <span>{term}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}


                  {/* Browse Categories */}
                  {localCategories.length > 0 && (
                    <section>
                      <h4 className="text-xs font-black uppercase tracking-widest mb-3" style={{ color: 'var(--text-muted)' }}>
                        Browse Categories
                      </h4>
                      <div className="max-w-4xl grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
                        {localCategories
                          .filter(c => c.categoryType === 'service' && c.isGroupCategory)
                          .slice(0, 6)
                          .map((cat, index) => {
                            const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
                          const cardColors = isDark ? [
                            { bg: 'rgba(253,230,0,0.08)', text: '#FDE68A' },
                            { bg: 'rgba(168,85,247,0.08)', text: '#C084FC' },
                            { bg: 'rgba(244,63,94,0.08)', text: '#FDA4AF' },
                            { bg: 'rgba(239,68,68,0.08)', text: '#FCA5A5' },
                            { bg: 'rgba(34,197,94,0.08)', text: '#86EFAC' },
                            { bg: 'rgba(14,165,233,0.08)', text: '#7DD3FC' },
                          ] : [
                            { bg: '#FEFBE8', text: '#854D0E' },
                            { bg: '#FAE8FF', text: '#86198F' },
                            { bg: '#FFE4E6', text: '#9F1239' },
                            { bg: '#FFF1F2', text: '#991B1B' },
                            { bg: '#F0FDF4', text: '#166534' },
                            { bg: '#E0F2FE', text: '#075985' },
                          ];
                          const colorScheme = cardColors[index % cardColors.length];
                          return (
                            <div
                              key={cat.id || index}
                              onClick={() => onCategoryClick(cat)}
                              className="flex flex-col items-center gap-2 p-3 rounded-2xl active:scale-[0.98] transition-all cursor-pointer border hover:border-gray-300 dark:hover:border-gray-700 text-center w-full"
                              style={{
                                backgroundColor: 'var(--surface)',
                                borderColor: 'var(--border)',
                              }}
                            >
                              <div
                                className="w-full aspect-square rounded-xl overflow-hidden relative shadow-[0_2px_8px_rgba(0,0,0,0.04)]"
                                style={{ backgroundColor: colorScheme.bg }}
                              >
                                {cat.icon || cat.image ? (
                                  <img
                                    src={toAssetUrl(cat.icon || cat.image)}
                                    alt={cat.title}
                                    className="w-full h-full object-cover contrast-[1.02] brightness-[1.01]"
                                    onError={e => { e.target.style.display = 'none'; }}
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <svg className="w-8 h-8" fill="none" stroke={colorScheme.text} viewBox="0 0 24 24" strokeWidth="2.2">
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                                    </svg>
                                  </div>
                                )}
                              </div>
                              <span
                                className="text-[11px] font-semibold text-center leading-snug line-clamp-1 w-full px-1"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {cat.title}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export default SearchOverlay;
