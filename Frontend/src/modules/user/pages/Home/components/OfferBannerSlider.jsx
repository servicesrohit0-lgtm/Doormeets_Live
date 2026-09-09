import React, { useState, useEffect } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Autoplay, Pagination } from 'swiper/modules';
import { useNavigate } from 'react-router-dom';
import 'swiper/css';
import 'swiper/css/pagination';

const OfferBannerSlider = ({ banners, noPadding = false }) => {
  const navigate = useNavigate();

  if (!banners || banners.length === 0) return null;

  const handleBannerClick = (banner) => {
    const link = banner.link || banner.targetLink;
    if (link) {
      const cleanLink = link.trim();
      if (cleanLink.startsWith('http')) {
        window.open(cleanLink, '_blank');
      } else if (cleanLink.startsWith('/')) {
        navigate(cleanLink);
      } else if (cleanLink.startsWith('user/')) {
        navigate('/' + cleanLink);
      } else if (cleanLink.includes('/')) {
        navigate('/' + cleanLink);
      } else {
        if (cleanLink === 'painting' || cleanLink.toLowerCase() === 'painting') {
          navigate('/user/painting');
        } else {
          navigate(`/user/category/${cleanLink}`);
        }
      }
    } else if (banner.slug) {
      navigate(`/user/service/${banner.slug}`);
    } else if (banner.targetCategoryId || banner.categoryId) {
      const catId = banner.targetCategoryId || banner.categoryId;
      navigate(`/user/category/${catId}`);
    } else if (banner.scrollToSection) {
      const el = document.getElementById(banner.scrollToSection);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className={noPadding ? 'w-full h-full flex flex-col overflow-hidden' : 'px-3 md:px-5 mt-0.5 mb-3 md:mt-2 md:mb-6 w-full'}>
      <Swiper
        modules={[Autoplay, Pagination]}
        spaceBetween={12}
        slidesPerView={1}
        autoplay={{
          delay: 3000,
          disableOnInteraction: false,
        }}
        pagination={{
          clickable: true,
          dynamicBullets: true,
        }}
        breakpoints={{
          768: { slidesPerView: 1, spaceBetween: 0 },
          1024: { slidesPerView: 1, spaceBetween: 0 }
        }}
        className={`rounded-md overflow-hidden shadow-sm w-full offer-banner-swiper${noPadding ? ' offer-banner-sidebar' : ''}`}
        style={noPadding ? { height: '100%' } : undefined}
      >
        {banners.map((banner, index) => (
          <SwiperSlide
            key={banner._id || banner.id || index}
            className={`relative cursor-pointer active:scale-[0.98] transition-transform duration-200 overflow-hidden${noPadding ? ' !h-full' : ' h-full'}`}
          >
            <div 
              className="w-full h-full cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                handleBannerClick(banner);
              }}
            >
            {banner.mediaType === 'video' ? (
              <>
                <video
                  src={banner.imageUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="hidden md:block w-full h-full object-cover"
                />
                <video
                  src={banner.mobileImageUrl || banner.imageUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="block md:hidden w-full h-full object-cover"
                />
              </>
            ) : (
              <>
                <img
                  src={banner.imageUrl}
                  alt={banner.title}
                  className="hidden md:block w-full h-full object-cover contrast-[1.02] brightness-[1.01]"
                  style={{ imageRendering: '-webkit-optimize-contrast' }}
                  loading="lazy"
                />
                <img
                  src={banner.mobileImageUrl || banner.imageUrl}
                  alt={banner.title}
                  className="block md:hidden w-full h-full object-cover contrast-[1.02] brightness-[1.01]"
                  style={{ imageRendering: '-webkit-optimize-contrast' }}
                  loading="lazy"
                />
              </>
            )}
            {(() => {
              const badgeText = (banner.text || banner.title || banner.subtitle || '').trim();
              if (!badgeText || badgeText.toLowerCase() === 'offer banner') return null;
              return (
                <div className="absolute bottom-3 left-3 right-3 z-10 pointer-events-none">
                  <span className="inline-block px-3 py-1.5 bg-black/60 backdrop-blur-md text-white text-xs md:text-sm font-bold rounded-lg border border-white/20 shadow-md">
                    {badgeText}
                  </span>
                </div>
              );
            })()}
            </div>
          </SwiperSlide>
        ))}
      </Swiper>

      <style>{`
        .offer-banner-swiper {
          aspect-ratio: 2.5 / 1;
        }
        @media (min-width: 768px) {
          .offer-banner-swiper {
            aspect-ratio: 3.5 / 1;
          }
          .offer-banner-sidebar {
            aspect-ratio: unset !important;
            height: 100% !important;
          }
        }
        @media (min-width: 1024px) {
          .offer-banner-swiper {
            aspect-ratio: 4.2 / 1;
          }
          .offer-banner-sidebar {
            aspect-ratio: unset !important;
            height: 100% !important;
          }
        }
        .offer-banner-swiper .swiper-pagination-bullet-active {
          background: #2874f0 !important;
        }
        .offer-banner-swiper .swiper-pagination {
          bottom: 10px !important;
        }
      `}</style>
    </div>
  );
};

export default OfferBannerSlider;
