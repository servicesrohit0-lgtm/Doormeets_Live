import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  FiArrowLeft, 
  FiSearch, 
  FiHeart, 
  FiUser, 
  FiChevronRight, 
  FiShield, 
  FiTruck, 
  FiTool, 
  FiCalendar,
  FiHome,
  FiImage,
  FiMessageSquare,
  FiCheckCircle,
  FiX,
  FiStar,
  FiPhoneCall
} from 'react-icons/fi';
import BottomNav from '../../components/layout/BottomNav';
import { publicCatalogService } from '../../../../services/catalogService';
import { toast } from 'react-hot-toast';
import LogoLoader from '../../../../components/common/LogoLoader';
import InteriorPageSections from '../../../../components/interior/InteriorPageSections';

const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = String(url).replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

const defaultRoomCategories = [
  { id: 'tv-wall', title: 'TV Wall', slug: 'tv-wall', image: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=600&auto=format&fit=crop&q=80' },
  { id: 'bed-back-wall', title: 'Bed Back Wall', slug: 'bed-back-wall', image: 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?w=600&auto=format&fit=crop&q=80' },
  { id: 'living-room', title: 'Living Room', slug: 'living-room', image: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=600&auto=format&fit=crop&q=80' },
  { id: 'entrance', title: 'Entrance', slug: 'entrance', image: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?w=600&auto=format&fit=crop&q=80' },
  { id: 'study', title: 'Study', slug: 'study', image: 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?w=600&auto=format&fit=crop&q=80' },
  { id: 'mandir', title: 'Mandir', slug: 'mandir', image: 'https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?w=600&auto=format&fit=crop&q=80' }
];

const heroSlides = [
  {
    tag: 'PREMIUM WALL PANELS',
    headline: 'Walls That Define You',
    subheadline: 'Stylish. Durable. Hassle-free.',
    image: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=1200&auto=format&fit=crop&q=80',
    consultationPrice: 49
  },
  {
    tag: 'CUSTOM LUXURY INTERIORS',
    headline: 'Elegance In Every Corner',
    subheadline: 'Personalized 3D designs by certified experts.',
    image: 'https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?w=1200&auto=format&fit=crop&q=80',
    consultationPrice: 49
  },
  {
    tag: 'MODULAR LIVING & SOFAS',
    headline: 'Comfort Meets Aesthetics',
    subheadline: 'Bespoke living setups tailored for modern homes.',
    image: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=1200&auto=format&fit=crop&q=80',
    consultationPrice: 49
  }
];

const fallbackInspirations = [
  {
    id: 'insp-1',
    name: 'Modern Fluted Panel TV Unit with LED Accents',
    categoryTitle: 'TV Wall',
    image: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=800&auto=format&fit=crop&q=80',
    price: 18500
  },
  {
    id: 'insp-2',
    name: 'Ambient Master Bedroom Upholstered Back Wall',
    categoryTitle: 'Bed Back Wall',
    image: 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?w=800&auto=format&fit=crop&q=80',
    price: 24000
  },
  {
    id: 'insp-3',
    name: 'Minimalist Scandinavian Living Room Wall Decor',
    categoryTitle: 'Living Room',
    image: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&auto=format&fit=crop&q=80',
    price: 32000
  },
  {
    id: 'insp-4',
    name: 'Contemporary Grand Foyer & Entrance Paneling',
    categoryTitle: 'Entrance',
    image: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?w=800&auto=format&fit=crop&q=80',
    price: 15000
  }
];

// Highlights strip: icon name (chosen in Admin -> Interior Storefront) -> picture.
const HighlightIcon = ({ name }) => {
  const cls = 'w-5 h-5 sm:w-6 sm:h-6 text-[#0F2444] mb-1.5';
  const svg = (children) => (
    <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
  );
  switch (name) {
    case 'drop': return svg(<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />);
    case 'diamond': return svg(<><path d="M6 3h12l4 6-10 12L2 9z" /><path d="M11 3 L8 9 L12 21 L16 9 L13 3" /><path d="M2 9h20" /></>);
    case 'home': return svg(<><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></>);
    case 'shield': return <FiShield className={cls} />;
    case 'truck': return <FiTruck className={cls} />;
    case 'tool': return <FiTool className={cls} />;
    case 'clock': return <FiCalendar className={cls} />;
    case 'star': return <FiStar className={cls} />;
    case 'leaf':
    default: return svg(<><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" /><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" /></>);
  }
};

// Two-word titles break onto two lines like the hero badges do.
const twoLines = (title = '') => {
  const words = String(title).trim().split(' ');
  return words.length === 2 ? <>{words[0]}<br />{words[1]}</> : title;
};

const InteriorStorefront = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const [isConsultModalOpen, setIsConsultModalOpen] = useState(false);
  const [selectedInspiration, setSelectedInspiration] = useState(null);
  // Master Products (TV Wall, Bed Back Wall, ...) - the room tiles. Falls back to the old
  // image-based categories until the admin has created any.
  const [masterProducts, setMasterProducts] = useState([]);

  // Fetch dynamic storefront data from API
  useEffect(() => {
    const fetchStorefrontData = async () => {
      try {
        setLoading(true);
        const zoneId = localStorage.getItem('user_zone_id');
        const res = await publicCatalogService.getInteriorStorefront(zoneId);
        if (res?.success && res.data) {
          setData(res.data);
        }
      } catch (err) {
        console.error('Error loading interior storefront:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchStorefrontData();

    publicCatalogService.getInteriorMasterProducts()
      .then((res) => { if (res?.success && Array.isArray(res.data)) setMasterProducts(res.data); })
      .catch(() => {});
  }, []);

  const categories = data?.categories || [];
  const rooms = masterProducts.length > 0
    ? masterProducts.map((m) => ({ ...m, isMaster: true }))
    : categories;

  // Texts managed by the admin (Admin -> Interior Storefront). Defaults match the original page.
  const highlights = Array.isArray(data?.highlights) ? data.highlights : [];
  const offer = {
    title: data?.consultationOffer?.title ?? 'Not sure what will look best?',
    subtitle: data?.consultationOffer?.subtitle ?? 'Talk to our design expert for personalised recommendations.',
    ctaText: data?.consultationOffer?.ctaText || 'Book at Home Consultation'
  };

  const inspirations = data?.inspirations || [];

  // Dynamic Hero Slides from Admin / Database
  const heroList = React.useMemo(() => {
    if (data?.heroSlides && data.heroSlides.length > 0) {
      return data.heroSlides.map(s => ({
        ...s,
        image: toAssetUrl(s.image)
      }));
    }
    if (data?.categories && data.categories.length > 0) {
      const withImg = data.categories.filter(c => c.bannerImage || c.image || c.homeIconUrl);
      if (withImg.length > 0) {
        return withImg.map(c => ({
          tag: (c.title || 'PREMIUM INTERIORS').toUpperCase(),
          headline: `Elevate Your ${c.title}`,
          subheadline: c.description || 'Stylish, durable, and crafted for modern living.',
          image: toAssetUrl(c.bannerImage || c.image || c.homeIconUrl),
          categorySlug: c.slug,
          consultationPrice: 49
        }));
      }
    }
    return heroSlides;
  }, [data]);

  // Auto slide timer
  useEffect(() => {
    if (heroList.length <= 1) return;
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % heroList.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [heroList.length]);

  const currentHero = heroList[activeSlide % heroList.length] || heroList[0];

  const handleRoomClick = (category) => {
    if (!category) return;
    if (category.isMaster) {
      navigate(`/user/interior/master/${category.slug}`);
      return;
    }
    navigate(`/user/interior/${category.slug || category.id}`, {
      state: { category, isImageConsultant: true }
    });
  };

  const handleBookConsultation = () => {
    // If there is an active first category, direct to its consultant PDP or open consultation dialog
    if (masterProducts.length > 0) {
      navigate(`/user/interior/master/${masterProducts[0].slug}`);
    } else if (categories.length > 0) {
      const target = categories[0];
      navigate(`/user/category/${target.slug || target.id}`);
    } else {
      navigate('/user/categories');
    }
  };

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-[#FBFBFB] flex items-center justify-center">
        <LogoLoader />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 pb-24 font-sans antialiased select-none">
      
      {/* ── HERO BANNER SLIDER (LUXURY EDITORIAL DESIGN) ────────────────────── */}
      <div className="relative w-full overflow-hidden bg-gray-100 h-[285px] sm:h-[335px] md:h-[380px] border-b border-gray-100">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeSlide}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="absolute inset-0"
          >
            <img 
              src={currentHero.image} 
              alt={currentHero.headline}
              className="w-full h-full object-cover object-center md:object-right"
            />
            {/* Soft Light Left-Only Editorial Gradient Overlay */}
            <div className="absolute inset-0 bg-gradient-to-r from-white/95 via-white/80 via-65% to-transparent w-[60%] sm:w-[50%] md:w-[42%]" />
          </motion.div>
        </AnimatePresence>

        {/* Hero Content Overlay with Embedded Top Header */}
        <div className="absolute inset-0 p-3 sm:p-5 md:p-7 flex flex-col justify-between z-10">
          
          {/* Top Embedded Header with Logo */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 sm:gap-3">
              <button 
                onClick={() => navigate(-1)}
                className="p-1 -ml-1 text-[#0F2444] hover:opacity-80 transition-opacity"
                title="Go Back"
              >
                <FiArrowLeft className="w-5 h-5" />
              </button>

              {/* Brand Logo */}
              <Link to="/user/home" className="flex items-center shrink-0">
                <img 
                  src="/cleaning-expert-logo.png" 
                  alt="Doormeets" 
                  className="w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10 rounded-xl sm:rounded-2xl object-cover shrink-0 shadow-xs active:scale-95 transition-all" 
                />
              </Link>
            </div>

            <div className="flex items-center gap-3 text-[#0F2444]">
              <button 
                onClick={() => navigate('/user/home')} 
                className="hover:opacity-80 transition-opacity"
                title="Search"
              >
                <FiSearch className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
              <button 
                onClick={() => navigate('/user/cart')}
                className="hover:opacity-80 transition-opacity"
                title="Wishlist"
              >
                <FiHeart className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
              <button 
                onClick={() => navigate('/user/account')} 
                className="hover:opacity-80 transition-opacity"
                title="Account"
              >
                <FiUser className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>

          {/* Top Tag & Main Headline Content (Constrained Max-Width) */}
          <div className="w-[60%] sm:w-[50%] md:w-[42%] max-w-[195px] sm:max-w-[245px] md:max-w-[310px] my-auto">
            <span className="inline-block text-[8.5px] sm:text-[10px] font-bold tracking-[0.2em] text-gray-500 uppercase mb-0.5">
              {currentHero.tag || "PREMIUM INTERIORS"}
            </span>

            <h1 className="text-[20px] sm:text-2xl md:text-3xl font-extrabold font-serif tracking-tight leading-[1.08] text-[#0F2444]">
              {currentHero.headline}
            </h1>
            <p className="text-[10.5px] sm:text-xs text-[#0F2444]/85 mt-0.5 font-medium leading-tight">
              {currentHero.subheadline}
            </p>

            {/* CTA Button */}
            <div className="mt-2 sm:mt-3">
              <button
                onClick={handleBookConsultation}
                className="w-fit px-3.5 py-1.5 sm:px-4.5 sm:py-2 rounded-full bg-[#0F2444] hover:bg-[#1a3860] text-white font-bold text-[10.5px] sm:text-xs shadow-md hover:shadow-lg flex items-center gap-1.5 active:scale-95 transition-all duration-200"
              >
                <span>{currentHero.ctaText || "Book a Consultation"}</span>
                <FiChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>

            {/* Trust Badges Directly Below CTA (Dynamic from Admin) */}
            <div className="flex items-start justify-between w-full mt-2.5 sm:mt-3.5 text-[#0F2444]">
              {(currentHero.features && currentHero.features.length > 0 ? currentHero.features : [
                { icon: 'shield', title: '1-Year Warranty' },
                { icon: 'truck', title: '2-Day Delivery' },
                { icon: 'tool', title: 'Professional Installation' }
              ]).map((feat, fIdx) => {
                const words = (feat.title || '').trim().split(' ');
                const formattedTitle = words.length === 2 ? `${words[0]}\n${words[1]}` : feat.title;

                const renderIcon = (f) => {
                  const iconVal = f?.iconUrl || f?.icon || '';
                  if (iconVal.startsWith('http') || iconVal.startsWith('/upload') || iconVal.startsWith('data:')) {
                    return (
                      <img
                        src={toAssetUrl(iconVal)}
                        alt=""
                        className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 object-contain"
                      />
                    );
                  }
                  switch ((iconVal || '').toLowerCase()) {
                    case 'truck':
                    case 'delivery':
                      return <FiTruck className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-[#0F2444]" />;
                    case 'tool':
                    case 'installation':
                    case 'wrench':
                      return <FiTool className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-[#0F2444]" />;
                    case 'star':
                      return <FiStar className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-[#0F2444]" />;
                    case 'check':
                    case 'checkcircle':
                      return <FiCheckCircle className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-[#0F2444]" />;
                    case 'shield':
                    case 'warranty':
                    default:
                      return <FiShield className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-[#0F2444]" />;
                  }
                };

                return (
                  <div key={fIdx} className="flex flex-col items-center text-center">
                    {renderIcon(feat)}
                    <span className="text-[8px] sm:text-[9.5px] font-semibold leading-tight mt-0.5 whitespace-pre-line">
                      {formattedTitle}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Carousel Indicator Dots */}
          <div className="flex items-center gap-1.5 pt-0.5">
            {heroList.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setActiveSlide(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  activeSlide === idx ? 'w-4 bg-[#0F2444]' : 'w-1.5 bg-[#0F2444]/25'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* ── EXPLORE BY ROOM (3 COLUMNS PER ROW - STRICTLY DYNAMIC) ────────── */}
      {rooms.length > 0 && (
        <section className="px-3.5 py-4 sm:px-6 md:px-8 max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base sm:text-xl md:text-2xl font-bold font-serif text-gray-900 tracking-tight">
              {data?.roomsTitle || 'Explore by Room'}
            </h2>
            <button
              onClick={() => navigate('/user/interior-categories')}
              className="text-[11px] sm:text-xs md:text-sm font-bold text-gray-700 hover:text-black flex items-center gap-1 transition-colors"
            >
              <span>See All</span>
              <FiChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 3 Columns Grid — max 6 categories on this page */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3.5 md:gap-4">
            {rooms.slice(0, 6).map((category) => {
              const displayImg = toAssetUrl(category.image || category.homeIconUrl || category.bannerImage);

              return (
                <motion.div
                  key={category.id || category._id}
                  whileHover={{ y: -2, scale: 1.01 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => handleRoomClick(category)}
                  className="group bg-white rounded-xl sm:rounded-2xl overflow-hidden border border-gray-200/80 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer flex flex-col"
                >
                  {/* Image */}
                  <div className="aspect-[16/11] sm:aspect-[4/3] w-full overflow-hidden bg-gray-100 relative">
                    {displayImg ? (
                      <img
                        src={displayImg}
                        alt={category.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gray-200 text-gray-400 text-xs">
                        {category.title}
                      </div>
                    )}
                  </div>

                  {/* Card Bottom: Room Title + Chevron Button */}
                  <div className="p-1.5 sm:p-2.5 flex items-center justify-between gap-1 bg-white">
                    <span className="text-[10px] sm:text-xs md:text-sm font-bold text-gray-900 truncate group-hover:text-black">
                      {category.title}
                    </span>
                    <div className="w-3.5 h-3.5 sm:w-5 sm:h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-400 group-hover:border-black group-hover:text-black shrink-0 transition-colors">
                      <FiChevronRight className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>
      )}

      {/* ── HIGHLIGHTS & QUALITY GRID (LUXURY OUTLINE STYLE) ────────────────── */}
      {highlights.length > 0 && (
      <section className="px-3.5 py-3 sm:px-6 md:px-8 max-w-7xl mx-auto">
        <div style={{ gridTemplateColumns: `repeat(${highlights.length}, minmax(0, 1fr))` }} className="bg-[#F1F4F8] rounded-xl sm:rounded-2xl py-3.5 px-2 sm:py-4.5 sm:px-4 grid divide-x divide-gray-300/70 border border-gray-200/60 shadow-2xs">
          {highlights.map((h, i) => (
            <div key={i} className="flex flex-col items-center text-center px-1">
              <HighlightIcon name={h.icon} />
              <span className="text-[8.5px] sm:text-[11px] md:text-xs font-medium text-[#0F2444] leading-tight text-center">
                {twoLines(h.title)}
              </span>
            </div>
          ))}
        </div>
      </section>
      )}

      {/* ── INSPIRED SPACES (COMPACT STRIP) — only what the admin ticked ────── */}
      {inspirations.length > 0 && (
      <section className="px-4 py-4 md:px-8 max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base sm:text-xl font-bold font-serif text-gray-900 tracking-tight">
            {data?.inspiredTitle || 'Inspired Spaces'}
          </h2>
          <button
            onClick={() => navigate('/user/interior-categories')}
            className="text-[11px] sm:text-xs font-bold text-gray-600 hover:text-black flex items-center gap-1 transition-colors"
          >
            <span>See All</span>
            <FiChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Compact horizontal tile strip */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide snap-x snap-mandatory">
          {inspirations.map((item, idx) => {
            const img = toAssetUrl(item.image || item.images?.[0]) || item.image || fallbackInspirations[idx % fallbackInspirations.length]?.image;
            return (
              <motion.div
                key={item.id || idx}
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  if (item.productId) {
                    navigate(`/user/interior/product/${item.productId}`);
                  } else if (item.categorySlug) {
                    navigate(`/user/category/${item.categorySlug}`);
                  } else {
                    handleBookConsultation();
                  }
                }}
                className="snap-start shrink-0 cursor-pointer group"
                style={{ width: 'calc((100vw - 56px) / 3.2)', maxWidth: '120px' }}
              >
                <div
                  className="w-full overflow-hidden rounded-xl bg-gray-100 relative"
                  style={{ aspectRatio: '1 / 1' }}
                >
                  <img
                    src={img}
                    alt={item.name || item.categoryTitle || 'Inspiration'}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    onError={(e) => {
                      e.target.src = fallbackInspirations[0].image;
                    }}
                  />
                  {/* Subtle dark gradient at bottom for depth */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent rounded-xl" />
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>
      )}

      {/* ── CONSULTATION CALLOUT BANNER ─────────────────────────────────────── */}
      {Array.isArray(data?.pageSections) && data.pageSections.length > 0 && (
        <div className="px-4 py-4 md:px-8 max-w-7xl mx-auto space-y-5">
          <InteriorPageSections
            sections={data.pageSections}
            resolveImage={toAssetUrl}
            onReelClick={(reel) => {
              if (reel.targetType === 'product') navigate(`/user/interior/product/${reel.targetId}`);
              if (reel.targetType === 'element') navigate(`/user/interior/element/${reel.targetId}`);
            }}
          />
        </div>
      )}

      <section className="px-2 pb-5 md:px-8 max-w-7xl mx-auto">
        <div className="bg-[#0F2444] rounded-2xl px-4 py-3.5 text-white flex items-center justify-between gap-3 shadow-lg">
          
          {/* Left: icon + divider + text */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {/* Icon circle */}
            <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center shrink-0 border border-white/15">
              <FiMessageSquare className="w-4 h-4 text-white" />
            </div>

            {/* Vertical divider */}
            <div className="w-px self-stretch bg-white/20 shrink-0" />

            {/* Text */}
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold leading-tight text-white">
                {offer.title}
              </p>
              <p className="text-[9px] text-gray-300 mt-0.5 leading-tight font-normal">
                {offer.subtitle}
              </p>
            </div>
          </div>

          {/* Right: CTA box */}
          <button
            onClick={handleBookConsultation}
            className="shrink-0 flex items-center gap-1 bg-white text-[#0F2444] font-bold text-[9px] px-2.5 py-2 rounded-xl hover:bg-gray-50 active:scale-95 transition-all duration-200 shadow-sm text-center leading-tight max-w-[90px]"
          >
            <span>{offer.ctaText}</span>
            <FiChevronRight className="w-3 h-3 shrink-0" />
          </button>

        </div>
      </section>

      {/* ── BOTTOM NAVIGATION (shared app BottomNav) ──────────────────────── */}
      <BottomNav />

    </div>
  );
};

export default InteriorStorefront;
