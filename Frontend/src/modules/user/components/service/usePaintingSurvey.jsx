import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { FiCheck, FiX } from 'react-icons/fi';
import api from '../../../../services/api';
import { cartService } from '../../../../services/cartService';

// Painting properties (2BHK, 3BHK ...) are ordinary service pages. What differs is only the action:
// "Book Survey" — pick Interior / Exterior (only what the property's template offers), then the
// survey (fee set by admin for the customer's zone) goes to the cart.

const OPTIONS = [
  { key: 'interior', label: 'Interior Painting', hint: 'Walls & ceilings inside' },
  { key: 'exterior', label: 'Exterior Painting', hint: 'Outer walls' },
  { key: 'both', label: 'Interior + Exterior', hint: 'Complete painting' }
];

const usePaintingSurvey = (service, preferredBrand = '') => {
  const navigate = useNavigate();
  const enabled = !!service?.isPaintingProperty;
  const categoryId = service?.categoryId ? String(service.categoryId) : '';
  const serviceId = String(service?.id || service?._id || '');

  const [target, setTarget] = useState(null); // { serviceId, categoryId, consultationFee, available }
  const [error, setError] = useState('');
  const [scopes, setScopes] = useState({ interior: true, exterior: true });
  const [startingRate, setStartingRate] = useState(null);
  const [propertyType, setPropertyType] = useState(service?.paintingPropertyType || '');
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const zoneId = localStorage.getItem('user_zone_id') || undefined;
        const [t, tpl] = await Promise.all([
          api.get('/public/painting/survey-target', { params: { zoneId, categoryId: categoryId || undefined } }),
          api.get('/public/painting/templates', { params: { categoryId: categoryId || undefined } })
        ]);
        if (cancelled) return;
        const d = t.data?.data;
        setTarget(d || null);
        setError(d && d.available === false ? 'Painting survey is not available in your area yet.' : '');
        const mine = (tpl.data?.data || []).find((x) => String(x.serviceId) === serviceId);
        if (mine) { setScopes(mine.scopes || { interior: true, exterior: true }); setPropertyType(mine.propertyType || mine.id); }
        setStartingRate(tpl.data?.startingRatePerSqft || null);
      } catch (e) {
        if (!cancelled) setError(e?.response?.data?.message || 'Painting survey is not available right now.');
      }
    })();
    return () => { cancelled = true; };
  }, [enabled, categoryId, serviceId]);

  const canInterior = !!scopes.interior;
  const canExterior = !!scopes.exterior;
  const choices = OPTIONS.filter((o) => (o.key === 'interior' ? canInterior : o.key === 'exterior' ? canExterior : canInterior && canExterior));

  const book = useCallback(async (picked) => {
    if (!target?.serviceId) { toast.error(error || 'Painting survey is not available right now.'); return; }
    setBusy(true);
    try {
      const fee = Number(target.consultationFee) || 0;
      const title = `Painting Site Survey - ${service.title}`;
      const label = OPTIONS.find((o) => o.key === picked)?.label || 'Painting';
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
          subtitle: fee > 0 ? 'On-site painting inspection' : 'Free on-site painting inspection',
          price: fee,
          originalPrice: fee,
          duration: '45-60 Mins',
          description: 'On-site painting inspection and laser measurement survey.',
          imageUrl: service.iconUrl || service.icon || service.image || '',
          features: ['Laser Area Measurement', 'Moisture Test', 'Detailed Quote']
        },
        dynamicFields: [
          { name: 'propertyType', label: 'Property Type', value: propertyType },
          { name: 'projectType', label: 'Project Type', value: picked === 'exterior' ? 'EXTERIOR' : 'INTERIOR' },
          { name: 'scope', label: 'Scope', value: label },
          ...(preferredBrand ? [{ name: 'preferredBrand', label: 'Preferred Brand', value: preferredBrand }] : [])
        ]
      });
      toast.success(`${service.title} survey added to checkout!`);
      setOpen(false);
      navigate('/user/cart');
    } catch (e) {
      toast.error(e?.response?.data?.message || e?.message || 'Failed to prepare checkout');
    } finally {
      setBusy(false);
    }
  }, [target, error, service, propertyType, preferredBrand, navigate]);

  // the button entry point
  const start = useCallback(() => {
    if (error) { toast.error(error); return; }
    if (choices.length === 1) { book(choices[0].key); return; } // nothing to choose
    setChoice('');
    setOpen(true);
  }, [error, choices, book]);

  const modal = open ? createPortal(
    <div className="fixed inset-0 z-[120] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !busy && setOpen(false)}>
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-gray-900">What do you want painted?</h3>
            <p className="text-xs text-gray-500 mt-0.5">{service.title} · our expert will visit and measure every room.</p>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="p-2 rounded-full hover:bg-gray-100" aria-label="Close"><FiX /></button>
        </div>
        <div className="space-y-2">
          {choices.map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => setChoice(o.key)}
              className={`w-full flex items-center justify-between gap-3 text-left rounded-2xl border px-4 py-3 transition ${choice === o.key ? 'border-[#B33A35] bg-[#FBEEED]' : 'border-gray-200 hover:bg-gray-50'}`}
            >
              <span>
                <span className="block text-sm font-bold text-gray-900">{o.label}</span>
                <span className="block text-[11px] text-gray-500">{o.hint}</span>
              </span>
              {choice === o.key && <FiCheck className="text-[#B33A35]" />}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-500 font-semibold">Survey fee</span>
          <span className="font-black text-gray-900">{Number(target?.consultationFee) > 0 ? `₹${target.consultationFee}` : 'Free'}</span>
        </div>
        <button
          type="button"
          disabled={!choice || busy}
          onClick={() => book(choice)}
          className="w-full py-3.5 rounded-2xl bg-[#B33A35] hover:bg-[#9E2E2A] text-white text-sm font-extrabold disabled:opacity-50"
        >
          {busy ? 'Please wait…' : 'Confirm & Book Survey'}
        </button>
      </div>
    </div>,
    document.body
  ) : null;

  return {
    enabled,
    start,
    modal,
    fee: Number(target?.consultationFee) || 0,
    available: !error && (target ? target.available !== false : true),
    error,
    startingRate
  };
};

export default usePaintingSurvey;
