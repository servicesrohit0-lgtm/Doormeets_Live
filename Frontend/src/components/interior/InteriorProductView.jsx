import React, { useState } from 'react';
import { PRODUCT_DESIGN_DEFAULTS } from './interiorDesignDefaults';
import { FiArrowLeft, FiShare2, FiHeart, FiChevronRight, FiChevronDown, FiLayers, FiMonitor, FiSun, FiTool, FiStar, FiFileText } from 'react-icons/fi';

// The customer's Product page of the interior catalog (Master Product -> Product -> Element):
// hero images, price details (one row per element line, adding up to the product price) and the
// element grid. Shared by the user page and the admin Page Builder preview so both look the same.

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=1200&auto=format&fit=crop&q=80';
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const LineIcon = ({ icon }) => {
  const cls = 'w-5 h-5 text-gray-700';
  switch ((icon || '').toLowerCase()) {
    case 'tv': return <FiMonitor className={cls} />;
    case 'led': return <FiSun className={cls} />;
    case 'install': return <FiTool className={cls} />;
    case 'custom': return <FiStar className={cls} />;
    default: return <FiLayers className={cls} />;
  }
};

const Faq = ({ items }) => {
  const [open, setOpen] = useState(null);
  return (
    <div className="rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden bg-white">
      {items.map((it, n) => (
        <div key={n}>
          <button type="button" onClick={() => setOpen(open === n ? null : n)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50/80 transition-colors">
            <span className="text-xs font-semibold text-gray-900">{it.q}</span>
            <FiChevronDown className={`w-4 h-4 shrink-0 text-gray-400 transition-transform ${open === n ? 'rotate-180' : ''}`} />
          </button>
          {open === n && <p className="px-4 pb-3 text-xs text-gray-600 whitespace-pre-line leading-relaxed">{it.a}</p>}
        </div>
      ))}
    </div>
  );
};

const InteriorProductView = ({
  product,
  priceDetails = [],
  elements = [],
  consultation = null,
  design: designProp = null,
  resolveImage = (u) => u,
  onBack = () => {},
  onShare = () => {},
  onElementClick = () => {},
  onBook = () => {},
  liked = false,
  onToggleLike = () => {}
}) => {
  const [slide, setSlide] = useState(0);
  const d = { ...PRODUCT_DESIGN_DEFAULTS, ...(designProp || {}) };

  const images = ((product.images || []).length > 0
    ? product.images
    : elements.map((e) => e.images?.[0]?.url).filter(Boolean)
  ).map(resolveImage);
  const slides = images.length > 0 ? images : [FALLBACK_IMAGE];
  const current = Math.min(slide, slides.length - 1);
  const fee = Number(consultation?.fee) || 0;
  const hasAddOns = priceDetails.some((l) => l.isOptional && l.total > 0);
  const lineFor = (id) => priceDetails.find((l) => l.elementId === String(id));
  const faqs = (product.faqs || []).filter((f) => f.q && f.a);

  const fitMode = product?.imageFit || d.imageFit || 'contain';
  const aspect = product?.imageAspectRatio || d.imageAspectRatio || '4/3';
  const aspectClass = (aspect === '1/1' || aspect === 'square')
    ? 'aspect-square'
    : aspect === '16/9'
    ? 'aspect-[16/9]'
    : 'aspect-[4/3]';
  const isContain = fitMode === 'contain';

  return (
    <div className="w-full bg-white min-h-full relative pb-28 select-none" style={{ fontFamily: "'Inter', system-ui, -apple-system, sans-serif" }}>
      {/* HERO */}
      <div className={`relative w-full ${aspectClass} bg-slate-100 overflow-hidden flex items-center justify-center`}>
        {isContain ? (
          <>
            <div
              className="absolute inset-0 bg-cover bg-center blur-2xl opacity-20 scale-110 pointer-events-none"
              style={{ backgroundImage: `url(${slides[current]})` }}
            />
            <img
              src={slides[current]}
              alt={product.title}
              className="relative max-w-full max-h-full object-contain pb-6 pt-2 px-2 transition-all duration-300 z-0 drop-shadow-xs"
            />
          </>
        ) : (
          <img
            src={slides[current]}
            alt={product.title}
            className="w-full h-full object-cover transition-all duration-300"
          />
        )}
        <div className="absolute top-3 inset-x-3 flex items-center justify-between z-10">
          <button type="button" onClick={onBack} title="Back" className="w-8 h-8 rounded-full bg-black/40 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/60 transition-all">
            <FiArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onShare} title="Share" className="w-8 h-8 rounded-full bg-black/40 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/60 transition-all">
              <FiShare2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onToggleLike} title="Favorite" className={`w-8 h-8 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center hover:bg-black/60 transition-all ${liked ? 'text-red-500' : 'text-white'}`}>
              <FiHeart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>
        {slides.length > 1 && (
          <>
            <div className="absolute bottom-7 right-3.5 bg-black/55 text-white px-2.5 py-0.5 rounded-full text-[11px] font-medium tracking-wider z-10">
              {current + 1} / {slides.length}
            </div>
            <div className="absolute bottom-7 left-0 right-0 flex justify-center items-center gap-1.5 z-10">
              {slides.map((_, n) => (
                <button key={n} type="button" aria-label={`Slide ${n + 1}`} onClick={() => setSlide(n)}
                  className={n === current ? 'w-2 h-2 rounded-full bg-white' : 'w-1.5 h-1.5 rounded-full bg-white/40 border border-white/80'} />
              ))}
            </div>
          </>
        )}
      </div>

      <div className="relative -mt-5 z-10 bg-white rounded-t-[28px] px-4 pt-4 pb-6 space-y-4">
        {/* HEADER */}
        <div className="space-y-1">
          {d.showTag && product.conceptBadge && <p className="text-[10px] font-semibold tracking-[0.15em] text-gray-500 uppercase">{product.conceptBadge}</p>}
          <h1 className="text-xl font-bold text-[#0F2444] leading-tight">{product.title || 'Product name'}</h1>
          {(product.startsAt > 0 || (d.showSizeNote && product.dimensionNote)) && (
            <div className="flex items-baseline gap-1.5 flex-wrap pt-0.5">
              {product.startsAt > 0 && <span className="text-base font-bold text-[#0F2444]">Starts at {inr(product.startsAt)}</span>}
              {d.showSizeNote && product.dimensionNote && <span className="text-xs text-gray-500">{product.dimensionNote}</span>}
            </div>
          )}
          {d.showExtraNote && product.extraCostNote && <p className="text-xs text-gray-500 underline underline-offset-2 decoration-gray-300 pt-0.5">{product.extraCostNote}</p>}
          {d.showDescription && product.description && <p className="text-xs text-gray-600 leading-relaxed pt-1">{product.description}</p>}
        </div>

        {/* PRICE DETAILS */}
        {d.showPriceDetails && priceDetails.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-bold text-[#0F2444]">{d.priceDetailsTitle}</h2>
            <div className="rounded-2xl border border-gray-200 divide-y divide-gray-100 bg-white overflow-hidden">
              {priceDetails.map((line) => (
                <button key={line.elementId} type="button" onClick={() => onElementClick(line.elementId)}
                  className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-gray-50/80 transition-colors cursor-pointer">
                  <div className="w-8 h-8 flex items-center justify-center shrink-0"><LineIcon icon={line.icon} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#0F2444] leading-tight">{line.title}</p>
                    {(line.subtitle || line.quantity > 1) && (
                      <p className="text-[11px] text-gray-500 leading-tight mt-0.5">
                        {line.subtitle}{line.subtitle && line.quantity > 1 ? ' · ' : ''}{line.quantity > 1 ? `${line.quantity} ${line.priceUnit} × ${inr(line.unitPrice)}` : ''}
                      </p>
                    )}
                  </div>
                  {line.isIncluded ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">Included</span>
                  ) : (
                    <span className="text-xs font-bold text-[#0F2444] shrink-0">{line.isOptional ? '+ ' : ''}{inr(line.total)}</span>
                  )}
                </button>
              ))}
            </div>
            {d.showEstimatedTotal && (
            <div className="rounded-2xl bg-[#F0F5FA] border border-[#E2ECF6] px-4 py-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#0F2444]">{d.estimatedTotalLabel}</p>
                {product.estimatedTotalNote && <p className="text-[11px] text-gray-500 leading-snug mt-0.5">{product.estimatedTotalNote}</p>}
              </div>
              <p className="text-base font-bold text-[#0F2444] shrink-0">{inr(product.estimatedTotal)}{hasAddOns ? '*' : ''}</p>
            </div>
            )}
          </div>
        )}

        {/* ELEMENTS */}
        {d.showElements && elements.length > 0 && (
          <div className="space-y-2 pt-1">
            <h2 className="text-sm font-bold text-[#0F2444]">{d.elementsTitle}</h2>
            <div className={`grid gap-3 ${d.elementColumns === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {elements.map((el) => {
                const line = lineFor(el._id);
                const img = resolveImage(el.images?.[0]?.url) || slides[0];
                return (
                  <button key={el._id} type="button" onClick={() => onElementClick(String(el._id))}
                    className="text-left rounded-2xl overflow-hidden border border-gray-200 bg-white shadow-2xs hover:shadow-md hover:border-indigo-200 transition-all cursor-pointer flex flex-col group">
                    <div className="aspect-[4/3] bg-gray-100 overflow-hidden">
                      <img src={img} alt={el.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    </div>
                    <div className="p-2.5 space-y-1.5">
                      <p className="text-xs font-bold text-gray-900 truncate leading-tight">{el.name}</p>
                      {line?.isIncluded ? (
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">Included</span>
                      ) : (
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#E8EFF8] text-[#0F2444]">
                          {line?.isOptional ? '+ ' : ''}{inr(line?.total ?? el.price)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {d.showMaterialBanner && product.showMaterialSampleBanner && (
          <div className="rounded-2xl border border-gray-200 bg-white px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <FiFileText className="w-5 h-5 text-gray-700 shrink-0" />
              <p className="text-xs font-semibold text-gray-900 leading-tight truncate">{product.materialSampleText || 'Touch & feel material samples at home'}</p>
            </div>
            <FiChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
          </div>
        )}

        {d.showFaq && faqs.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-bold text-[#0F2444]">{d.faqTitle}</h2>
            <Faq items={faqs} />
          </div>
        )}
      </div>

      {/* STICKY BOOKING BAR */}
      <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-gray-200 px-4 py-2.5 z-30">
        <div className="max-w-md mx-auto flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-center">
            <div className="shrink-0">
              <p className="text-[10px] font-semibold text-gray-500 leading-none">{d.consultationLabel}</p>
              <p className="text-lg font-bold text-[#0F2444] leading-tight mt-0.5">{inr(fee)}</p>
            </div>
            {consultation?.note && (
              <div className="flex min-w-0 items-center pl-2 ml-2 border-l border-gray-200">
                <span className="block min-w-0 truncate text-[10px] text-gray-500 leading-tight">{consultation.note}</span>
              </div>
            )}
          </div>
          <button type="button" onClick={onBook}
            className="min-w-0 max-w-[62%] shrink-0 px-3 py-2.5 bg-[#0F2444] hover:bg-[#0A1A33] active:scale-[0.98] text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-all">
            <span className="truncate">{d.bookButtonLabel}</span>
            <FiChevronRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default InteriorProductView;
