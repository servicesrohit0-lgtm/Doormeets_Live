import React, { useState } from 'react';
import { FiCheck, FiImage, FiChevronDown } from 'react-icons/fi';
import { defaultBlocks } from './consultantBlocks';

// Renders an IMAGE_CONSULTANT category page (Backend/models/ConsultantPage.js) — used by the
// customer app (interactive: pick the complete set / individual products) and by the admin Page
// Builder's live preview (read-only), so what the admin sees is exactly what customers get.
//
// Colours come from the app's CSS variables (--text-primary, --border, --primary ...). The admin
// panel doesn't define them, so `standalone` supplies neutral fallbacks there.

const STANDALONE_VARS = {
  '--text-primary': '#111827',
  '--text-secondary': '#4b5563',
  '--text-muted': '#6b7280',
  '--border': '#e5e7eb',
  '--primary': '#4f46e5',
  '--card-bg': '#ffffff'
};

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// youtube.com/watch?v=, youtu.be/, /embed/ → embeddable URL; anything else is treated as a file.
const toEmbed = (url) => {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
};

const Img = ({ src, alt = '', className = '' }) =>
  src ? <img src={src} alt={alt} loading="lazy" className={className} /> : (
    <div className={`flex items-center justify-center bg-gray-50 ${className}`}>
      <FiImage className="w-6 h-6 text-gray-300" />
    </div>
  );

const Slides = ({ images, className = 'aspect-[16/9]' }) => {
  const [i, setI] = useState(0);
  if (!images?.length) return null;
  const idx = Math.min(i, images.length - 1);
  return (
    <div className={`relative w-full overflow-hidden ${className}`}>
      <Img src={images[idx]} className="w-full h-full object-cover" />
      {images.length > 1 && (
        <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5">
          {images.map((_, n) => (
            <button
              key={n}
              type="button"
              aria-label={`Image ${n + 1}`}
              onClick={() => setI(n)}
              className={`h-1.5 rounded-full transition-all ${n === idx ? 'w-4 bg-white' : 'w-1.5 bg-white/60'}`}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const Card = ({ children, className = '' }) => (
  <div className={`rounded-2xl border ${className}`} style={{ borderColor: 'var(--border)', background: 'var(--card-bg, #fff)' }}>
    {children}
  </div>
);

// Large main image with a thumbnail strip underneath (Amazon-style). `active` is lifted to the page
// so tapping a product tile below also brings that product's picture up here.
const Gallery = ({ images, active, onActive }) => {
  if (!images?.length) return null;
  const current = images.includes(active) ? active : images[0];
  return (
    <div>
      <div className="w-full aspect-[4/3] bg-gray-50 overflow-hidden rounded-t-2xl">
        <Img src={current} className="w-full h-full object-contain" />
      </div>
      {images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto px-3 pt-3 pb-1">
          {images.map((u, n) => (
            <button
              key={u + n}
              type="button"
              onClick={() => onActive(u)}
              className="shrink-0 w-14 h-14 rounded-lg overflow-hidden border-2 bg-gray-50"
              style={{ borderColor: u === current ? 'var(--primary)' : 'var(--border)' }}
              aria-label={`Image ${n + 1}`}
            >
              <img src={u} alt="" loading="lazy" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const SetPriceBlock = ({ block, page, interactive, setSelected, onToggleSet, gallery, activeImage, onActiveImage }) => {
  const hasPrice = page?.setPrice > 0;
  if (!hasPrice && !gallery.length) {
    return interactive ? null : (
      <Card className="p-4 text-xs text-center">
        <span style={{ color: 'var(--text-muted)' }}>Set a "Complete set price" in the Pricing tab to show this offer.</span>
      </Card>
    );
  }
  const off = page.setMrp > page.setPrice ? Math.round(((page.setMrp - page.setPrice) / page.setMrp) * 100) : 0;
  return (
    <Card className="overflow-hidden">
      <Gallery images={gallery} active={activeImage} onActive={onActiveImage} />
      <div className="p-4 space-y-2.5">
        {page?.setTitle && <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{page.setTitle}</h3>}
        {hasPrice && (
          <div className="flex items-baseline gap-2 flex-wrap">
            {off > 0 && <span className="text-sm font-semibold text-red-600">-{off}%</span>}
            <span className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>{inr(page.setPrice)}</span>
            {off > 0 && <span className="text-xs line-through" style={{ color: 'var(--text-muted)' }}>M.R.P. {inr(page.setMrp)}</span>}
          </div>
        )}
        {page?.setDescription && (
          <p className="text-xs whitespace-pre-line leading-relaxed" style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
            {page.setDescription}
          </p>
        )}
        {page?.setIncludes?.length > 0 && (
          <ul className="space-y-1">
            {page.setIncludes.map((it, n) => (
              <li key={n} className="flex items-start gap-2 text-xs" style={{ color: 'var(--text-primary)' }}>
                <FiCheck className="w-3.5 h-3.5 mt-0.5 shrink-0 text-green-600" />
                <span style={{ overflowWrap: 'anywhere' }}>{it}</span>
              </li>
            ))}
          </ul>
        )}
        {interactive && hasPrice && (
          <button
            type="button"
            onClick={onToggleSet}
            className="w-full mt-1 py-2.5 rounded-xl text-sm font-semibold transition-all border"
            style={setSelected
              ? { background: 'transparent', color: 'var(--primary)', borderColor: 'var(--primary)' }
              : { background: 'var(--primary)', color: '#fff', borderColor: 'var(--primary)' }}
          >
            {setSelected ? '✓ Complete set selected' : (block.data.ctaLabel || 'Select complete set')}
          </button>
        )}
        {hasPrice && (
          <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Indicative price for reference. You only pay the consultation booking now.
          </p>
        )}
      </div>
    </Card>
  );
};

// Products as option tiles under the main image: picture, name, price (+ M.R.P./% off). Tapping a
// tile selects it and shows its picture in the gallery above.
const ProductsBlock = ({ block, products, interactive, selectedProducts, onToggleProduct, onActiveImage }) => {
  const { title, subtitle } = block.data;
  const isSelected = (p) => selectedProducts.some((s) => String(s.productId) === String(p._id));
  return (
    <div className="space-y-3">
      {title && <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>{title}</h2>}
      {subtitle && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
      {products.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No products added for this category yet.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {products.map((p) => {
            const selected = isSelected(p);
            const img = p.images?.[0]?.url;
            const off = p.mrp > p.price && p.price > 0 ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0;
            const Tag = interactive ? 'button' : 'div';
            return (
              <Tag
                key={p._id}
                {...(interactive ? { type: 'button', onClick: () => { onToggleProduct(p); if (img) onActiveImage(img); } } : {})}
                className="relative text-left rounded-lg overflow-hidden border-2 transition-all min-w-0 flex flex-col"
                style={{
                  borderColor: selected ? 'var(--primary)' : 'var(--border)',
                  background: selected ? 'rgba(79,70,229,0.06)' : 'var(--card-bg, #fff)'
                }}
              >
                <div className="px-2.5 pt-2 pb-1.5 border-b" style={{ borderColor: 'var(--border)' }}>
                  <p className="text-xs font-bold line-clamp-2" style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{p.name}</p>
                </div>
                {img && (
                  <div className="aspect-[4/3] bg-gray-50 overflow-hidden">
                    <img src={img} alt={p.name} loading="lazy" className="w-full h-full object-cover" />
                  </div>
                )}
                <div className="px-2.5 py-2 space-y-0.5">
                  {p.price > 0 ? (
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{inr(p.price)}</p>
                      {off > 0 && (
                        <>
                          <span className="text-[10px] line-through" style={{ color: 'var(--text-muted)' }}>{inr(p.mrp)}</span>
                          <span className="text-[10px] font-semibold text-red-600">-{off}%</span>
                        </>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>—</p>
                  )}
                </div>
                {selected && (
                  <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-white" style={{ background: 'var(--primary)' }}>
                    <FiCheck className="w-3 h-3" />
                  </div>
                )}
              </Tag>
            );
          })}
        </div>
      )}
    </div>
  );
};

const Faq = ({ items }) => {
  const [open, setOpen] = useState(null);
  return (
    <Card className="divide-y" >
      {items.map((it, n) => (
        <div key={n} style={{ borderColor: 'var(--border)' }}>
          <button type="button" onClick={() => setOpen(open === n ? null : n)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{it.q}</span>
            <FiChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open === n ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} />
          </button>
          {open === n && (
            <p className="px-4 pb-3 text-xs whitespace-pre-line leading-relaxed" style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{it.a}</p>
          )}
        </div>
      ))}
    </Card>
  );
};

const renderBlock = (block, ctx) => {
  const d = block.data || {};
  switch (block.type) {
    case 'banner':
      if (!d.images?.length) return null;
      return (
        <div className="relative rounded-2xl overflow-hidden">
          <Slides images={d.images} className="aspect-[16/9]" />
          {(d.title || d.subtitle) && (
            <div className="absolute inset-x-0 bottom-0 p-4 pb-6 bg-gradient-to-t from-black/70 to-transparent text-white">
              {d.title && <p className="text-lg font-bold leading-tight" style={{ overflowWrap: 'anywhere' }}>{d.title}</p>}
              {d.subtitle && <p className="text-xs opacity-90 mt-0.5" style={{ overflowWrap: 'anywhere' }}>{d.subtitle}</p>}
            </div>
          )}
        </div>
      );
    case 'heading':
      return d.text ? (
        <h2 className={`text-lg font-bold tracking-tight ${d.align === 'center' ? 'text-center' : ''}`} style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{d.text}</h2>
      ) : null;
    case 'text':
      return d.text ? (
        <p className="text-sm whitespace-pre-line leading-relaxed" style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{d.text}</p>
      ) : null;
    case 'image':
      return d.url ? (
        <figure className="space-y-1.5">
          <Img src={d.url} alt={d.caption} className="w-full rounded-2xl object-cover" />
          {d.caption && <figcaption className="text-[11px] text-center" style={{ color: 'var(--text-muted)' }}>{d.caption}</figcaption>}
        </figure>
      ) : null;
    case 'gallery':
      return d.images?.length ? (
        <div className="space-y-2">
          {d.title && <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{d.title}</h2>}
          <div className="grid grid-cols-3 gap-2">
            {d.images.map((u, n) => <Img key={n} src={u} className="w-full aspect-square object-cover rounded-xl" />)}
          </div>
        </div>
      ) : null;
    case 'video': {
      if (!d.url) return null;
      const embed = toEmbed(d.url);
      return (
        <div className="space-y-2">
          {d.title && <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{d.title}</h2>}
          <div className="aspect-video rounded-2xl overflow-hidden bg-black">
            {embed ? (
              <iframe src={embed} title={d.title || 'Video'} className="w-full h-full" allowFullScreen loading="lazy" />
            ) : (
              <video src={d.url} controls preload="metadata" className="w-full h-full" />
            )}
          </div>
        </div>
      );
    }
    case 'set_price':
      return <SetPriceBlock block={block} {...ctx} />;
    case 'products':
      return <ProductsBlock block={block} {...ctx} />;
    case 'features':
      return d.items?.length ? (
        <div className="space-y-2">
          {d.title && <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{d.title}</h2>}
          <ul className="space-y-1.5">
            {d.items.map((it, n) => (
              <li key={n} className="flex items-start gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
                <FiCheck className="w-4 h-4 mt-0.5 shrink-0 text-green-600" />
                <span style={{ overflowWrap: 'anywhere' }}>{it}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null;
    case 'faq':
      return d.items?.length ? (
        <div className="space-y-2">
          {d.title && <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{d.title}</h2>}
          <Faq items={d.items} />
        </div>
      ) : null;
    case 'spacer':
      return <div style={{ height: d.height || 16 }} />;
    default:
      return null;
  }
};

const ConsultantPageRenderer = ({
  page,
  products = [],
  interactive = false,
  standalone = false,
  selectedProducts = [],
  onToggleProduct = () => {},
  setSelected = false,
  onToggleSet = () => {}
}) => {
  const [activeImage, setActiveImage] = useState(null);
  const blocks = (page?.blocks?.length ? page.blocks : defaultBlocks(page)).filter((b) => b.enabled !== false);
  // Main-image gallery: the set's pictures first, then each product's cover picture.
  const gallery = Array.from(new Set([
    ...(page?.setImages || []),
    ...products.map((p) => p.images?.[0]?.url).filter(Boolean)
  ]));
  const ctx = { page, products, interactive, selectedProducts, onToggleProduct, setSelected, onToggleSet, gallery, activeImage, onActiveImage: setActiveImage };
  return (
    <div className="space-y-4 min-w-0" style={standalone ? STANDALONE_VARS : undefined}>
      {blocks.map((b) => {
        const el = renderBlock(b, ctx);
        return el ? <div key={b.id} className="min-w-0">{el}</div> : null;
      })}
    </div>
  );
};

export default ConsultantPageRenderer;
