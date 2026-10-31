import React from 'react';
import { FiCheck, FiChevronDown, FiChevronRight, FiShield, FiStar, FiX } from 'react-icons/fi';
import { toAssetUrl } from '../premium/cartUtils';

// The blocks admin designs in the Page Builder (banner excluded) — one renderer shared by every
// service page, so any service (Electrician, AC, a Painting property ...) looks the same.
// ctx: { service, expandedFaqIndex, setExpandedFaqIndex, setLightboxImages, setLightboxIndex }
export const renderServiceBlock = (block, ctx = {}, isMobile = false) => {
  const { service, expandedFaqIndex, setExpandedFaqIndex = () => {}, setLightboxImages = () => {}, setLightboxIndex = () => {} } = ctx;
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
