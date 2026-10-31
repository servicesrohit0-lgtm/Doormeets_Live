import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { FiCheck } from 'react-icons/fi';
import api from '../../../../services/api';
import { cartService } from '../../../../services/cartService';
import { toAssetUrl } from '../premium/cartUtils';

// Painting service page, Urban-Company style: the customer picks options (paint type, damage ...), sees an
// approximate "Your estimate is ₹X" (just the sum of the prices admin set for their zone), and books the
// consultation. The real price is the vendor's quotation after the survey.

const RED = '#B33A35';
export const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;

const initialSelection = (groups) => {
  const sel = {};
  (groups || []).forEach((g) => {
    const defaults = g.options.filter((o) => o.isDefault).map((o) => String(o._id));
    if (g.multiple) sel[g._id] = defaults;
    else if (defaults.length) sel[g._id] = [defaults[0]];
    else sel[g._id] = g.required && g.options[0] ? [String(g.options[0]._id)] : [];
  });
  return sel;
};

// state + actions for the estimate and the "Book Consultation" button
export const usePaintingEstimate = (service) => {
  const navigate = useNavigate();
  const estimate = service?.isPaintingEstimate ? service.estimate : null;
  const groups = useMemo(() => estimate?.groups || [], [estimate]);
  const enabled = !!estimate && groups.length > 0;
  const serviceId = String(service?.id || service?._id || '');
  const categoryId = service?.categoryId ? String(service.categoryId) : '';

  const [selection, setSelection] = useState({});
  const [target, setTarget] = useState(null); // survey service + fee for the customer's zone
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setSelection(initialSelection(groups)); }, [groups]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const zoneId = localStorage.getItem('user_zone_id') || undefined;
    api.get('/public/painting/survey-target', { params: { zoneId, categoryId: categoryId || undefined } })
      .then((r) => {
        if (cancelled) return;
        const d = r.data?.data;
        setTarget(d || null);
        setError(d && d.available === false ? (d.comingSoon ? 'Painting is coming soon in your area.' : 'Painting survey is not available in your area yet.') : '');
      })
      .catch((e) => { if (!cancelled) setError(e?.response?.data?.message || 'Painting survey is not available right now.'); });
    return () => { cancelled = true; };
  }, [enabled, categoryId]);

  const toggle = useCallback((group, option) => {
    setSelection((prev) => {
      const cur = prev[group._id] || [];
      const id = String(option._id);
      if (group.multiple) return { ...prev, [group._id]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
      if (cur.includes(id)) return group.required ? prev : { ...prev, [group._id]: [] };
      return { ...prev, [group._id]: [id] };
    });
  }, []);

  const picked = useMemo(() => groups.map((g) => ({
    group: g.title,
    options: g.options.filter((o) => (selection[g._id] || []).includes(String(o._id)))
  })).filter((x) => x.options.length), [groups, selection]);

  const total = useMemo(() => picked.reduce((s, x) => s + x.options.reduce((a, o) => a + (Number(o.price) || 0), 0), 0), [picked]);
  const fee = Number(target?.consultationFee) || 0;
  const available = !error && (target ? target.available !== false : true);

  const book = useCallback(async () => {
    if (!target?.serviceId) { toast.error(error || 'Painting survey is not available right now.'); return; }
    setBusy(true);
    try {
      const title = `Painting Site Survey - ${service.title}`;
      const snapshot = { serviceTitle: service.title, areaSqft: estimate.areaSqft, total, picked: picked.map((x) => ({ group: x.group, options: x.options.map((o) => ({ id: o._id, title: o.title, price: o.price, brandId: o.brandId, tierId: o.tierId })) })) };
      const first = picked.flatMap((x) => x.options).find((o) => o.brandId);
      await cartService.clearCart();
      await cartService.addToCart({
        serviceId: target.serviceId,
        categoryId: target.categoryId,
        title,
        description: fee > 0 ? 'On-site painting inspection and laser measurement survey.' : 'Free on-site painting inspection and laser measurement survey.',
        icon: service.iconUrl || service.icon || service.image || '',
        category: 'Painting',
        categoryTitle: 'Painting',
        price: fee,
        originalPrice: fee,
        unitPrice: fee,
        serviceCount: 1,
        rating: '4.9',
        reviews: '120 reviews',
        isPriceDisclosed: true,
        isConsultation: true,
        serviceType: 'package_base',
        card: {
          title,
          subtitle: `Estimate ${inr(total)} · final price after the survey`,
          price: fee,
          originalPrice: fee,
          duration: '45-60 Mins',
          description: 'On-site painting inspection and laser measurement survey.',
          imageUrl: service.iconUrl || service.icon || service.image || '',
          features: ['Laser Area Measurement', 'Moisture Test', 'Detailed Quote']
        },
        dynamicFields: [
          { name: 'propertyType', label: 'Property Type', value: service.title },
          { name: 'projectType', label: 'Project Type', value: 'INTERIOR' },
          { name: 'scope', label: 'Scope', value: picked.map((x) => `${x.group}: ${x.options.map((o) => o.title).join(', ')}`).join(' | ') || 'Painting' },
          { name: 'estimateServiceId', label: 'Painting Service', value: serviceId },
          { name: 'estimateSnapshot', label: 'Estimate shown', value: JSON.stringify(snapshot) },
          ...(first ? [{ name: 'preferredBrandId', label: 'Preferred brand', value: String(first.brandId) }] : [])
        ]
      });
      toast.success(`${service.title} consultation added to checkout!`);
      navigate('/user/cart');
    } catch (e) {
      toast.error(e?.response?.data?.message || e?.message || 'Failed to prepare checkout');
    } finally {
      setBusy(false);
    }
  }, [target, error, service, estimate, picked, total, fee, serviceId, navigate]);

  return { enabled, groups, selection, toggle, total, fee, available, error, busy, book, estimate };
};

// the option cards
export const PaintingEstimatePanel = ({ painting }) => {
  const { groups, selection, toggle, total, estimate } = painting;
  if (!painting.enabled) {
    // A painting service with no price for the customer's area: say so instead of showing an empty page.
    return painting.estimate ? (
      <section className="rounded-2xl border bg-white dark:bg-zinc-900 p-4 sm:p-5 text-sm font-semibold text-gray-500" style={{ borderColor: 'var(--border)' }}>
        Painting is not available in your area yet. Pick your location on the Home page and try again.
      </section>
    ) : null;
  }
  return (
    <section className="rounded-2xl border bg-white dark:bg-zinc-900 p-4 sm:p-5" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-end justify-between gap-3 mb-1">
        <h2 className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>Get an estimate</h2>
        <span className="text-xs font-bold text-gray-500">Starts at {inr(estimate.startsAt)}{estimate.durationHours ? ` · ${estimate.durationHours} hrs` : ''}</span>
      </div>
      {estimate.areaSqft > 0 && <p className="text-[11px] text-gray-400 mb-3">Approx. for a typical home of about {estimate.areaSqft} sq ft. Final price after the expert's survey.</p>}

      <div className="space-y-5">
        {groups.map((g) => (
          <div key={g._id}>
            <p className="text-sm font-black mb-2" style={{ color: 'var(--text-primary)' }}>{g.title}{!g.required && <span className="ml-1 text-[10px] font-semibold text-gray-400">optional</span>}</p>
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1">
              {g.options.map((o) => {
                const on = (selection[g._id] || []).includes(String(o._id));
                return (
                  <button
                    type="button"
                    key={o._id}
                    onClick={() => toggle(g, o)}
                    className={`relative w-[150px] sm:w-[170px] shrink-0 text-left rounded-xl border p-2 transition ${on ? 'bg-[#FBEEED]' : 'bg-white dark:bg-zinc-900'}`}
                    style={{ borderColor: on ? RED : 'var(--border)' }}
                  >
                    <div className="h-24 sm:h-28 rounded-lg bg-gray-100 overflow-hidden">
                      {o.imageUrl && <img src={toAssetUrl(o.imageUrl)} alt={o.title} className="w-full h-full object-cover" />}
                    </div>
                    {o.tag && <span className="inline-block mt-2 text-[10px] font-semibold px-2 py-0.5 rounded bg-gray-100 text-gray-600">{o.tag}</span>}
                    <p className="text-xs font-bold leading-snug mt-1.5" style={{ color: 'var(--text-primary)' }}>{o.title}</p>
                    <p className="text-sm font-black mt-1 flex items-center justify-between" style={{ color: 'var(--text-primary)' }}>
                      <span>{g.required ? inr(o.price) : (Number(o.price) > 0 ? `+ ${inr(o.price)}` : '₹0')}</span>
                      {on && <FiCheck style={{ color: RED }} />}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold px-3 py-2">
        <span>Your estimate is {inr(total)}</span>
        <span className="text-[10px] font-medium text-emerald-600/80">approximate</span>
      </div>
    </section>
  );
};
