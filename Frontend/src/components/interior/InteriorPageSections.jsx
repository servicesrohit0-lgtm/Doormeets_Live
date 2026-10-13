import React from 'react';
import { FiCheck, FiX, FiInfo, FiShield, FiChevronRight } from 'react-icons/fi';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const youtubeId = (url = '') => {
  const match = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  return match?.[1] || '';
};

const InteriorPageSections = ({ sections = [], recommendedProducts = [], resolveImage = (url) => url, onProductClick = () => {}, onReelClick = () => {} }) => {
  const recommendedById = new Map(recommendedProducts.map((product) => [String(product.id || product._id), product]));

  return sections.map((section, sectionIndex) => {
    const key = section.id || `${section.type}-${sectionIndex}`;

    if (section.type === 'image_gallery' && section.images?.length) {
      return (
        <section key={key} className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#0F2444]">{section.title || 'Image Gallery'}</h2>
          <div className="flex gap-2.5 overflow-x-auto scrollbar-hide snap-x snap-mandatory">
            {section.images.map((image, index) => (
              <img key={`${image}-${index}`} src={resolveImage(image)} alt="" className="w-[78%] shrink-0 snap-start aspect-[4/3] rounded-2xl object-cover bg-gray-100" />
            ))}
          </div>
        </section>
      );
    }

    if (section.type === 'includes_excludes' && (section.included?.length || section.excluded?.length)) {
      return (
        <section key={key} className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#0F2444]">{section.title || "What's included & not included"}</h2>
          <div className="grid grid-cols-1 gap-2">
            {(section.included || []).map((item, index) => <div key={`in-${index}`} className="flex gap-2 text-xs text-gray-700"><FiCheck className="w-4 h-4 text-emerald-600 shrink-0" /><span>{item}</span></div>)}
            {(section.excluded || []).map((item, index) => <div key={`out-${index}`} className="flex gap-2 text-xs text-gray-500"><FiX className="w-4 h-4 text-red-500 shrink-0" /><span>{item}</span></div>)}
          </div>
        </section>
      );
    }

    if (section.type === 'before_after' && (section.beforeImage || section.afterImage)) {
      return (
        <section key={key} className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#0F2444]">{section.title || 'Before & After'}</h2>
          <div className="grid grid-cols-2 gap-2">
            {[['Before', section.beforeImage], ['After', section.afterImage]].map(([label, image]) => image && (
              <div key={label} className="relative overflow-hidden rounded-2xl bg-gray-100 aspect-[4/3]">
                <img src={resolveImage(image)} alt={label} className="w-full h-full object-cover" />
                <span className="absolute bottom-2 left-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-white">{label}</span>
              </div>
            ))}
          </div>
        </section>
      );
    }

    if (section.type === 'note' && section.text) {
      return <section key={key} className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex gap-2.5"><FiInfo className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" /><div><h2 className="text-xs font-bold text-amber-900">{section.title || 'Please Note'}</h2><p className="text-xs text-amber-800 mt-1 whitespace-pre-line">{section.text}</p></div></section>;
    }

    if (section.type === 'warranty' && section.text) {
      return <section key={key} className="rounded-2xl bg-blue-50 border border-blue-200 p-3.5 flex gap-3"><FiShield className="w-5 h-5 text-blue-700 shrink-0" /><div><h2 className="text-sm font-bold text-[#0F2444]">{section.title || 'Warranty'}</h2><p className="text-xs text-gray-600 mt-1 whitespace-pre-line">{section.text}</p></div></section>;
    }

    if (section.type === 'offer_image' && section.image) {
      return <section key={key}>{section.title && <h2 className="text-sm font-bold text-[#0F2444] mb-2.5">{section.title}</h2>}<img src={resolveImage(section.image)} alt={section.title || 'Offer'} className="w-full rounded-2xl object-cover bg-gray-100" /></section>;
    }

    if (section.type === 'reels' && section.reels?.length) {
      return (
        <section key={key} className="space-y-2.5">
          <h2 className="text-base sm:text-xl font-bold font-serif text-gray-900">{section.title || 'Reels'}</h2>
          <div className="flex gap-2.5 overflow-x-auto scrollbar-hide snap-x snap-mandatory pb-1">
            {section.reels.map((reel, index) => {
              const videoId = youtubeId(reel.videoUrl);
              const mediaUrl = resolveImage(reel.videoUrl);
              return (
                <button key={reel.id || index} type="button" onClick={() => reel.targetType && reel.targetId && onReelClick(reel)} className={`relative min-w-[124px] w-[124px] sm:min-w-[155px] sm:w-[155px] h-[175px] sm:h-[220px] shrink-0 snap-start overflow-hidden rounded-md border border-gray-200 bg-gray-100 text-left ${reel.targetType && reel.targetId ? 'cursor-pointer active:scale-[0.98]' : 'cursor-default'}`}>
                  {videoId ? (
                    <iframe title={reel.title || `Reel ${index + 1}`} src={`https://www.youtube.com/embed/${videoId}?autoplay=1&loop=1&playlist=${videoId}&mute=1&controls=0&modestbranding=1&rel=0&playsinline=1`} className="absolute inset-0 w-full h-full pointer-events-none" allow="autoplay; encrypted-media" />
                  ) : /\.(gif|webp)(\?|$)/i.test(mediaUrl) ? (
                    <img src={mediaUrl} alt={reel.title || ''} className="w-full h-full object-cover" />
                  ) : (
                    <video src={mediaUrl} className="w-full h-full object-cover" autoPlay loop muted playsInline />
                  )}
                  {reel.title && <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-2.5 pb-3 pt-10"><p className="text-center text-xs font-bold text-white line-clamp-2">{reel.title}</p></div>}
                </button>
              );
            })}
          </div>
        </section>
      );
    }

    if (section.type === 'recommended_products') {
      const selected = (section.productIds || []).map((id) => recommendedById.get(String(id))).filter(Boolean);
      if (!selected.length) return null;
      return (
        <section key={key} className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#0F2444]">{section.title || 'Recommended Products'}</h2>
          <div className="flex gap-2.5 overflow-x-auto scrollbar-hide snap-x snap-mandatory">
            {selected.map((product) => (
              <button key={product.id || product._id} type="button" onClick={() => onProductClick(product)} className="w-[44%] shrink-0 snap-start text-left rounded-2xl border border-gray-200 overflow-hidden bg-white">
                <img src={resolveImage(product.image)} alt={product.title} className="w-full aspect-[4/3] object-cover bg-gray-100" />
                <div className="p-2">
                  <p className="text-xs font-bold text-[#0F2444] line-clamp-2">{product.title}</p>
                  <div className="flex items-center justify-between mt-1"><span className="text-[10px] text-gray-500">Starts at {inr(product.startsAt)}</span><FiChevronRight className="w-3 h-3" /></div>
                </div>
              </button>
            ))}
          </div>
        </section>
      );
    }

    return null;
  });
};

export default InteriorPageSections;
