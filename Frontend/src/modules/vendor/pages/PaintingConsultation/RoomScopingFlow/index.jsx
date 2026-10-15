import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { createRoomFromTemplate } from './constants';
import { FiAlertCircle } from 'react-icons/fi';

import AddAreasStep from './AddAreasStep';
import RoomScopingStep from './RoomScopingStep';
import QuoteSummaryStep from './QuoteSummaryStep';
import FinalDetailsStep from './FinalDetailsStep';
import {
  getQuotationByConsultationId,
  saveQuotationDraft,
  updateQuotationDraft,
  submitQuotationToAdmin,
  getPaintingBrands,
  getTemplatesForVendor,
  getTemplateForConsultation
} from '../../../services/paintingConsultationService';

/** Strips the client-only `_localId` fields before anything goes over the wire. */
const stripLocalIds = (rooms) =>
  rooms.map((room) => {
    const clean = { ...room };
    delete clean._localId;
    clean.walls = (room.walls || []).map((wall) => {
      const cleanWall = { ...wall };
      delete cleanWall._localId;
      return cleanWall;
    });
    return clean;
  });

const ConfirmDialog = ({ onConfirm, onCancel }) => (
  <AnimatePresence>
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        className="bg-white rounded-2xl p-5 max-w-sm w-full"
      >
        <div className="w-12 h-12 bg-amber-100 rounded-2xl flex items-center justify-center mb-3">
          <FiAlertCircle className="text-amber-600 text-xl" />
        </div>
        <h3 className="font-black text-gray-900 text-lg">Have you added everything?</h3>
        <p className="text-sm text-gray-500 mt-1">
          Confirm you've added every room and area that needs to be painted. You can still edit
          individual rooms afterwards, but pricing is generated from what's added right now.
        </p>
        <div className="flex gap-2 mt-4">
          <button onClick={onCancel} className="flex-1 py-3 rounded-xl bg-gray-100 text-gray-700 font-bold text-sm">
            Go Back
          </button>
          <button onClick={onConfirm} className="flex-1 py-3 rounded-xl bg-orange-500 text-white font-bold text-sm">
            Yes, Continue
          </button>
        </div>
      </motion.div>
    </motion.div>
  </AnimatePresence>
);

/**
 * The Urban-Company-style vendor quotation flow — orchestrates Add Areas -> Room Scoping ->
 * (confirm) -> Quote Summary -> Final Details -> Generate. Mounted in place of the old
 * brand-picker VendorQuoteWizard by the parent PaintingConsultations router, with the identical
 * `{ consultation, onBack, onComplete }` prop contract so nothing else in that router changes.
 *
 * The OTP gate itself is not part of this component — InspectionTracker (rendered by the parent
 * before this ever mounts) already owns "verify arrival OTP before scoping starts"; this flow
 * only ever mounts once a consultation is already at INSPECTION_IN_PROGRESS or QUOTE_GENERATED.
 */
const RoomScopingFlow = ({ consultation, onBack, onComplete }) => {
  const [step, setStep] = useState('areas'); // areas | scoping | summary | details
  const [rooms, setRooms] = useState([]);
  const [activeRoomId, setActiveRoomId] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);

  const [quoteId, setQuoteId] = useState(null);
  const [quote, setQuote] = useState(null);
  const [pricing, setPricing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);

  const [brands, setBrands] = useState([]);
  const [unpricedRooms, setUnpricedRooms] = useState([]);
  const [templateName, setTemplateName] = useState('');
  const [templateRooms, setTemplateRooms] = useState(null);

  const [details, setDetails] = useState({
    painterDays: 0,
    jobStartDate: '',
    painterCategory: 'POD',
    discountType: 'NONE',
    discountValue: 0
  });

  // Load an in-progress draft (if the vendor left and came back), the product catalog, and the
  // admin-managed room library, in parallel.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [existing, brandRes, tmplRes] = await Promise.all([
          getQuotationByConsultationId(consultation._id),
          getPaintingBrands(),
          getTemplatesForVendor()
        ]);
        if (cancelled) return;

        if (brandRes?.success) setBrands(brandRes.data || []);
        if (tmplRes?.success && tmplRes.data?.length) {
          const t = tmplRes.data[0];
          setTemplateRooms({
            interior: (t.roomLibrary || [])
              .filter((r) => r.type !== 'Exterior')
              .map((r) => ({ code: r.code, name: r.name, icon: '🏠' })),
            exterior: (t.exteriorZones || []).map((z) => ({ code: z.type, name: z.name, icon: '🌤️' }))
          });
        }

        if (existing?.success && existing.data && ['DRAFT', 'ADMIN_REJECTED', 'REVISION_REQUESTED'].includes(existing.data.status)) {
          const q = existing.data;
          setQuoteId(q._id);
          setQuote(q);
          if (Array.isArray(q.rooms) && q.rooms.length) {
            setRooms(q.rooms.map((r) => ({ ...r, _localId: `resumed_${r.roomCode}_${Math.random()}`, walls: (r.walls || []).map((w) => ({ ...w, _localId: `resumed_wall_${Math.random()}` })) })));
          }
          setDetails({
            painterDays: q.painterDays || 0,
            jobStartDate: q.jobStartDate ? new Date(q.jobStartDate).toISOString().split('T')[0] : '',
            painterCategory: q.painterCategory || 'POD',
            discountType: q.discount?.type || 'NONE',
            discountValue: q.discount?.value || 0
          });
        } else {
          // No draft yet: pre-fill the rooms from the admin's template for this property type
          // (e.g. 2BHK -> Bedroom 1, Bedroom 2, Hall 1, Hall 2, Kitchen ...).
          try {
            const tRes = await getTemplateForConsultation(consultation._id);
            if (!cancelled && tRes?.success && tRes.data?.rooms?.length) {
              setRooms(tRes.data.rooms.map(createRoomFromTemplate));
              setTemplateName(tRes.data.name || tRes.data.propertyType || '');
            }
          } catch (tErr) {
            console.error('Could not load the property template:', tErr);
          }
        }
      } catch (err) {
        console.error('Failed to load painting quote context:', err);
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    })();
    return () => { cancelled = true; };
  }, [consultation._id]);

  // ── Room list management ────────────────────────────────────────────────────────
  const addRoom = (room) => setRooms((prev) => [...prev, room]);
  const removeRoom = (localId) => setRooms((prev) => prev.filter((r) => r._localId !== localId));
  const openRoom = (room) => { setActiveRoomId(room._localId); setStep('scoping'); };
  const updateActiveRoom = (nextRoom) =>
    setRooms((prev) => prev.map((r) => (r._localId === nextRoom._localId ? nextRoom : r)));

  const activeRoom = rooms.find((r) => r._localId === activeRoomId);

  // ── Pricing: (re)creates or updates the draft quotation from the current rooms[] ──
  // Accepts optional overrides for both `rooms` and `details` so a caller that just changed one
  // of them (e.g. a room's paint product) can price the NEW value immediately, rather than
  // racing this callback's own closure against a `setRooms`/`setDetails` that hasn't committed
  // to a re-render yet.
  const priceQuote = useCallback(async (overrideDetails, overrideRooms) => {
    const d = overrideDetails || details;
    const r = overrideRooms || rooms;
    const payload = {
      consultationId: consultation._id,
      rooms: stripLocalIds(r),
      discount: { type: d.discountType, value: Number(d.discountValue) || 0, reason: '' },
      painterCategory: d.painterCategory,
      painterDays: Number(d.painterDays) || 0,
      jobStartDate: d.jobStartDate || null
    };

    setPricing(true);
    try {
      const res = quoteId
        ? await updateQuotationDraft(quoteId, payload)
        : await saveQuotationDraft(payload);

      if (!res.success) {
        toast.error(res.message || 'Failed to price the quotation');
        return null;
      }
      if (!quoteId) setQuoteId(res.data._id);
      setQuote(res.data);
      setUnpricedRooms(res.unpricedRooms || []);
      return res.data;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to price the quotation');
      return null;
    } finally {
      setPricing(false);
    }
  }, [consultation._id, details, quoteId, rooms]);

  // ── Step transitions ────────────────────────────────────────────────────────────
  const handleContinueFromAreas = () => setShowConfirm(true);

  const handleConfirmed = async () => {
    setShowConfirm(false);
    setStep('summary');
    await priceQuote();
  };

  const handleChangeRoomTier = async (roomLocalId, brandId, tierId) => {
    const nextRooms = rooms.map((r) => (r._localId === roomLocalId ? { ...r, brandId, tierId } : r));
    setRooms(nextRooms);
    // Price the freshly-computed array directly — see priceQuote's override params.
    await priceQuote(details, nextRooms);
  };

  // One tap: use the same brand + tier for every room.
  const handleApplyTierToAll = async (brandId, tierId) => {
    const nextRooms = rooms.map((r) => ({ ...r, brandId, tierId }));
    setRooms(nextRooms);
    await priceQuote(details, nextRooms);
  };

  const handleContinueToDetails = () => setStep('details');

  const handleDetailsChange = (next) => {
    setDetails(next);
  };

  const handleGenerate = async () => {
    const priced = await priceQuote(details);
    if (!priced) return;

    setSubmitting(true);
    try {
      const res = await submitQuotationToAdmin(priced._id);
      if (res.success) {
        toast.success('🎉 Quote submitted to admin for approval!');
        onComplete?.();
      } else {
        toast.error(res.message || 'Failed to submit quotation');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit quotation');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInitial) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // If the quotation has already left DRAFT (submitted/approved/etc), this screen is read-only
  // territory that belongs to InspectionTracker's "Quote Submitted" confirmation, not here.
  if (quote && !['DRAFT', 'ADMIN_REJECTED', 'REVISION_REQUESTED'].includes(quote.status)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 px-6 text-center">
        <div className="text-5xl mb-3">🎉</div>
        <h2 className="font-black text-gray-900 text-lg">Quote already submitted</h2>
        <p className="text-sm text-gray-500 mt-1">This quotation is at "{quote.status}" and can no longer be edited here.</p>
        <button onClick={onBack} className="mt-4 px-5 py-2.5 bg-orange-500 text-white rounded-xl font-bold text-sm">
          Back
        </button>
      </div>
    );
  }

  return (
    <>
      {step === 'areas' && (
        <AddAreasStep
          rooms={rooms}
          templateRooms={templateRooms}
          templateName={templateName}
          onAddRoom={addRoom}
          onRemoveRoom={removeRoom}
          onOpenRoom={openRoom}
          onContinue={handleContinueFromAreas}
        />
      )}

      {step === 'scoping' && activeRoom && (
        <RoomScopingStep
          room={activeRoom}
          onChange={updateActiveRoom}
          onBack={() => setStep('areas')}
          onDone={() => setStep('areas')}
        />
      )}

      {step === 'summary' && (
        <QuoteSummaryStep
          quote={quote}
          loading={pricing}
          rooms={rooms}
          brands={brands}
          unpricedRooms={unpricedRooms}
          onEditRoom={openRoom}
          onChangeRoomTier={handleChangeRoomTier}
          onApplyTierToAll={handleApplyTierToAll}
          onBack={() => setStep('areas')}
          onContinue={handleContinueToDetails}
        />
      )}

      {step === 'details' && (
        <FinalDetailsStep
          details={details}
          onChange={handleDetailsChange}
          grandTotal={quote?.summary?.grandTotal || 0}
          pricing={pricing}
          onRecalculate={priceQuote}
          submitting={submitting}
          onBack={() => setStep('summary')}
          onGenerate={handleGenerate}
        />
      )}

      {showConfirm && (
        <ConfirmDialog onConfirm={handleConfirmed} onCancel={() => setShowConfirm(false)} />
      )}
    </>
  );
};

export default RoomScopingFlow;
