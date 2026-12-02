import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { FiArrowLeft, FiUser, FiHome, FiCamera, FiPackage, FiActivity, FiPlus, FiTrash2, FiEdit2, FiCheckSquare, FiAlertCircle, FiClock, FiCheck, FiX, FiLayers } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import MaterialList from '../../../../../../components/painting/MaterialList';
import RoomSummary from '../../../../../../components/painting/RoomSummary';
import { FaRupeeSign } from 'react-icons/fa';

const STATUS_LABELS = {
  SUBMITTED_TO_ADMIN: 'Waiting for your review',
  SENT_TO_CUSTOMER: 'With the customer',
  CUSTOMER_REJECTED: 'Declined by customer',
  UNDER_REVIEW: 'Under review',
  ADMIN_APPROVED: 'Approved',
  ADMIN_REJECTED: 'Rejected',
  REVISION_REQUESTED: 'Sent back to vendor'
};
const STATUS_STYLE = {
  SUBMITTED_TO_ADMIN: 'bg-amber-50 text-amber-700 border-amber-200',
  UNDER_REVIEW: 'bg-blue-50 text-blue-700 border-blue-200',
  ADMIN_APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ADMIN_REJECTED: 'bg-red-50 text-red-700 border-red-200',
  REVISION_REQUESTED: 'bg-purple-50 text-purple-700 border-purple-200',
  SENT_TO_CUSTOMER: 'bg-sky-50 text-sky-700 border-sky-200',
  CUSTOMER_REJECTED: 'bg-gray-100 text-gray-600 border-gray-200'
};
const REPAIR_LABELS = { NONE: 'Repaint only', PUTTY: 'Putty prep', PRIMER: 'Primer prep' };
const WATERPROOFING_LABELS = {
  TILE_GROUTING_HEAVY: 'Tile Grouting + Heavy Waterproofing',
  LIGHT_WATERPROOFING: 'Light Waterproofing',
  BRICK_WATERPROOFING: 'Brick Waterproofing',
  TERRACE_WATERPROOFING: 'Terrace Waterproofing'
};

/**
 * Read-only room-by-room breakdown of what the vendor actually scoped — the raw wall dimensions,
 * deductions, shade/repair choices, and any waterproofing, exactly as paintingRoomCalculator
 * computed them server-side. This is what an admin needs to sanity-check a quotation against
 * (does this area genuinely match a 2BHK?) beyond just the priced product/labour lines below it.
 */
const RoomBreakdown = ({ rooms: allRooms }) => {
  // the survey template lists every room of the property; only the rooms the vendor measured are part of the quotation
  const rooms = (allRooms || []).filter((r) => (r.sqft || 0) > 0 || (r.walls || []).some((w) => (w.netArea || 0) > 0) || (r.ceiling?.included && (r.ceiling.area || 0) > 0));
  if (rooms.length === 0) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
      <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
        <span className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center"><FiHome className="w-4 h-4" /></span> Room-by-room scope
      </h3>
      <div className="space-y-3">
        {rooms.map((room, ri) => {
          const ceilingArea = room.ceiling?.included ? room.ceiling.area || 0 : 0;
          return (
            <div key={ri} className="border border-gray-200 rounded-lg p-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-gray-800 text-sm">{room.name}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-600 uppercase">
                    {room.scope || 'INTERIOR'}
                  </span>
                  {room.furnishing && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-600">
                      {room.furnishing}
                    </span>
                  )}
                </div>
                <span className="text-xs text-gray-400">
                  {(room.doorsCount || 0)} door{room.doorsCount === 1 ? '' : 's'} · {(room.windowsCount || 0)} window{room.windowsCount === 1 ? '' : 's'}
                </span>
              </div>

              {room.pricing?.brandName ? (
                <div className="mt-2.5 flex items-center justify-between text-xs bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
                  <span className="font-semibold text-emerald-800">
                    {room.pricing.brandName} · {room.pricing.tierName} · ₹{room.pricing.ratePerSqft}/sqft × {room.pricing.area} sqft
                  </span>
                  <span className="font-bold text-emerald-800">₹{(room.pricing.cost || 0).toLocaleString('en-IN')}</span>
                </div>
              ) : (room.sqft > 0 && (
                <div className="mt-2.5 text-xs bg-red-50 border border-red-100 text-red-600 font-semibold rounded-lg px-3 py-2">
                  {room.blockType === 'EXTERIOR'
                    ? 'No exterior paint picked for this block — it is not priced.'
                    : 'No brand / tier picked for this room — it is not priced.'}
                </div>
              ))}

              <div className="mt-3 space-y-1.5">
                {(room.walls || []).map((wall, wi) => (
                  <div key={wi} className="flex items-center justify-between text-xs bg-gray-50 rounded-lg px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-bold text-gray-700 truncate">{wall.name}</span>
                      <span className="text-gray-400">{wall.width}ft × {wall.height}ft</span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-500 font-semibold">
                        {wall.shade === 'DARK' ? 'Dark' : 'Light'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-500 font-semibold">
                        {REPAIR_LABELS[wall.repairType] || 'Repaint only'}
                      </span>
                      {wall.paintingRequired === false && (
                        <span className="px-1.5 py-0.5 rounded bg-red-50 border border-red-200 text-red-500 font-semibold">
                          Not painted
                        </span>
                      )}
                      {wall.paintingRequired !== false && wall.puttyCoats > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700 font-semibold">
                          Putty {wall.puttyCoats} coat{wall.puttyCoats === 1 ? '' : 's'}{wall.puttyCost > 0 ? ` · ₹${Number(wall.puttyCost).toLocaleString('en-IN')}` : ''}
                        </span>
                      )}
                      {wall.paintingRequired !== false && wall.colorName && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-600 font-semibold">
                          <span className="w-3 h-3 rounded-sm border border-black/10" style={wall.colorImage ? { backgroundImage: `url(${wall.colorImage})`, backgroundSize: 'cover' } : { background: wall.colorHex || '#e5e7eb' }} />
                          {wall.colorName} ({wall.colorCode}){wall.colorCost > 0 ? ` · ₹${Number(wall.colorCost).toLocaleString('en-IN')}` : ''}
                        </span>
                      )}
                      {(wall.waterproofing || []).length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-600 font-semibold">
                          💧 {wall.waterproofing.map((wp) => WATERPROOFING_LABELS[wp.type] || wp.type).join(', ')}
                        </span>
                      )}
                    </div>
                    <span className="font-bold text-gray-800 shrink-0 ml-2">
                      {wall.grossArea || 0} − {wall.deductionArea || 0} = {wall.netArea || 0} sqft
                    </span>
                  </div>
                ))}

                {/* paint put on the deducted doors / windows (priced from the rate card) */}
                {(room.walls || []).flatMap((w) => ['doors', 'windows'].flatMap((k) => (w.deductions?.[k] || [])
                  .filter((d) => d.paintName)
                  .map((d, di) => ({ key: `${w.name}-${k}-${di}`, wall: w.name, kind: k === 'doors' ? 'Door' : 'Window', ...d })))).map((d) => (
                  <div key={d.key} className="flex items-center justify-between text-xs bg-violet-50 border border-violet-100 rounded-lg px-3 py-2">
                    <span className="font-semibold text-violet-800">{d.kind} on {d.wall} · {d.width}×{d.height} = {d.area} sqft · {d.paintName} @ ₹{d.paintRate}/sqft</span>
                    <span className="font-bold text-violet-800">₹{Number(d.paintCost || 0).toLocaleString('en-IN')}</span>
                  </div>
                ))}

                {ceilingArea > 0 && (
                  <div className="flex items-center justify-between text-xs bg-orange-50 rounded-lg px-3 py-2">
                    <span className="font-bold text-orange-700">Ceiling</span>
                    <span className="font-bold text-orange-700">{ceilingArea} sqft</span>
                  </div>
                )}

                {/* what this room costs and the material it needs */}
                <RoomSummary room={room} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const QuotationReview = ({ quotationId, onBack }) => {
  // the advance % the customer pays after confirming (rate card) — shown on the summary
  const [advancePercent, setAdvancePercent] = useState(0);
  // the vendor's % of the labour (Painting Settings)
  const [vendorLabourPercent, setVendorLabourPercent] = useState(null);
  useEffect(() => {
    paintingService.getRateCard().then((r) => {
      setAdvancePercent(Number(r?.data?.advancePercent) || 0);
      setVendorLabourPercent(Number(r?.data?.payoutRules?.vendorLabourPercent ?? 100));
    }).catch(() => {});
  }, []);
  const [quotation, setQuotation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // Reference tables loaded from DB
  const [brands, setBrands] = useState([]);
  const [products, setProducts] = useState([]);
  const [labourRates, setLabourRates] = useState([]);

  // Local state for interactive editing (recalculates via dryRun PUT)
  const [editState, setEditState] = useState(null);

  // Approval Checklist
  const [checklist, setChecklist] = useState({
    measurements: false,
    products: false,
    labour: false,
    gst: false,
    charges: false,
    photos: false
  });

  // Remarks / Notes
  const [adminRemarks, setAdminRemarks] = useState('');
  const [internalNotes, setInternalNotes] = useState('');

  // Modals for actions
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [revisionReason, setRevisionReason] = useState('');

  // Version Comparison modal
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [compareV1, setCompareV1] = useState(1);
  const [compareV2, setCompareV2] = useState(1);

  useEffect(() => {
    loadQuotationDetails();
    loadReferenceData();
  }, [quotationId]);

  const loadQuotationDetails = async () => {
    try {
      setLoading(true);
      const res = await paintingService.getQuotationById(quotationId);
      if (res.success && res.data) {
        setQuotation(res.data);
        setEditState(res.data);
        // a simple ₹/sq ft quote has no products, labour or inspection photos to verify
        if (res.data?.categoryBreakdown) setChecklist((prev) => ({ ...prev, products: true, labour: true, photos: true }));
        setAdminRemarks(res.data.review?.adminRemarks || '');
        setInternalNotes(res.data.review?.internalNotes || '');
      } else {
        toast.error('Quotation not found');
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load quotation details');
    } finally {
      setLoading(false);
    }
  };

  const loadReferenceData = async () => {
    try {
      const [brandRes, productRes, rateRes] = await Promise.all([
        paintingService.getBrands(),
        paintingService.getProducts(),
        paintingService.getLabourRates()
      ]);
      if (brandRes.success) setBrands(brandRes.data);
      if (productRes.success) setProducts(productRes.data);
      if (rateRes.success) setLabourRates(rateRes.data);
    } catch (err) {
      console.error('Error loading reference lists:', err);
    }
  };

  // Perform dynamic dryRun recalculations on editState changes
  const triggerRecalculate = async (updatedState) => {
    try {
      // Create request payload
      const payload = {
        property: updatedState.property,
        products: updatedState.products.map(p => ({
          productId: p.productId._id || p.productId,
          selectedPackSize: p.selectedPackSize,
          appliedArea: p.appliedArea,
          quantityRequired: p.quantityRequired
        })),
        labour: updatedState.labour.map(l => ({
          labourRateId: l.labourRateId._id || l.labourRateId,
          area: l.area,
          pricePerSqFt: l.pricePerSqFt,
          workType: l.workType
        })),
        additionalCharges: updatedState.additionalCharges,
        discount: updatedState.discount,
        gstPercentage: updatedState.gst?.gstPercentage || 18,
        remarks: updatedState.remarks,
        attachments: updatedState.attachments,
        painterDays: updatedState.painterDays,
        jobStartDate: updatedState.jobStartDate,
        dryRun: true
      };

      const res = await paintingService.updateQuotation(quotationId, payload, true);
      if (res.success && res.data) {
        setEditState(res.data);
      }
    } catch (err) {
      console.error('Recalculation failed:', err);
      toast.error('Failed to update calculations');
    }
  };

  // Update a product selection row in editState
  const handleProductChange = (index, key, val) => {
    const updatedProducts = [...editState.products];
    if (key === 'productId') {
      const matchedProd = products.find(p => p._id === val);
      if (matchedProd) {
        updatedProducts[index] = {
          ...updatedProducts[index],
          productId: matchedProd,
          productName: matchedProd.productName,
          productCode: matchedProd.productCode,
          productType: matchedProd.productType,
          unitPrice: matchedProd.price,
          coverage: matchedProd.coverage?.value || 1,
          selectedPackSize: matchedProd.availablePackSizes?.[0] || { size: 1, unit: 'Litre' }
        };
      }
    } else if (key === 'packSizeIndex') {
      const prod = updatedProducts[index].productId;
      const sizeObj = prod.availablePackSizes?.[val];
      if (sizeObj) {
        updatedProducts[index].selectedPackSize = sizeObj;
      }
    } else if (key === 'quantityRequired') {
      updatedProducts[index].quantityRequired = Number(val);
    } else if (key === 'appliedArea') {
      updatedProducts[index].appliedArea = Number(val);
    }

    const updatedState = { ...editState, products: updatedProducts };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  // Add a product row
  const addProductRow = () => {
    const defaultProduct = products[0];
    if (!defaultProduct) return;

    const newRow = {
      productId: defaultProduct,
      productName: defaultProduct.productName,
      productCode: defaultProduct.productCode,
      productType: defaultProduct.productType,
      selectedPackSize: defaultProduct.availablePackSizes?.[0] || { size: 1, unit: 'Litre' },
      coverage: defaultProduct.coverage?.value || 1,
      unitPrice: defaultProduct.price,
      quantityRequired: 1,
      quantityPurchased: 1,
      subtotal: defaultProduct.price,
      appliedArea: 100
    };

    const updatedState = { ...editState, products: [...editState.products, newRow] };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  // Remove a product row
  const removeProductRow = (index) => {
    const updatedProducts = editState.products.filter((_, i) => i !== index);
    const updatedState = { ...editState, products: updatedProducts };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  // Update a labour row
  const handleLabourChange = (index, key, val) => {
    const updatedLabour = [...editState.labour];
    if (key === 'labourRateId') {
      const matchedRate = labourRates.find(r => r._id === val);
      if (matchedRate) {
        updatedLabour[index] = {
          ...updatedLabour[index],
          labourRateId: matchedRate,
          workType: matchedRate.workType,
          pricePerSqFt: matchedRate.pricePerSqft
        };
      }
    } else if (key === 'workType') {
      updatedLabour[index].workType = val;
    } else if (key === 'pricePerSqFt') {
      updatedLabour[index].pricePerSqFt = Number(val);
    } else if (key === 'area') {
      updatedLabour[index].area = Number(val);
    }

    const updatedState = { ...editState, labour: updatedLabour };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  // Add a labour row
  const addLabourRow = () => {
    const defaultRate = labourRates[0];
    if (!defaultRate) return;

    const newRow = {
      labourRateId: defaultRate,
      workType: defaultRate.workType,
      pricePerSqFt: defaultRate.pricePerSqft,
      area: 100,
      subtotal: defaultRate.pricePerSqft * 100
    };

    const updatedState = { ...editState, labour: [...editState.labour, newRow] };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  // Remove a labour row
  const removeLabourRow = (index) => {
    const updatedLabour = editState.labour.filter((_, i) => i !== index);
    const updatedState = { ...editState, labour: updatedLabour };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  // Update Additional Charges
  const handleAdditionalChargeChange = (index, key, val) => {
    const updatedCharges = [...editState.additionalCharges];
    updatedCharges[index][key] = key === 'amount' ? Number(val) : val;

    const updatedState = { ...editState, additionalCharges: updatedCharges };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  const addAdditionalChargeRow = () => {
    const newCharge = { title: 'New Service', amount: 0, remarks: '' };
    const updatedState = { ...editState, additionalCharges: [...editState.additionalCharges, newCharge] };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  const removeAdditionalChargeRow = (index) => {
    const updatedCharges = editState.additionalCharges.filter((_, i) => i !== index);
    const updatedState = { ...editState, additionalCharges: updatedCharges };
    setEditState(updatedState);
    triggerRecalculate(updatedState);
  };

  // --- Actions ---

  const handleStartReview = async () => {
    try {
      setActionLoading(true);
      const res = await paintingService.startReview(quotationId);
      if (res.success) {
        toast.success('Review session started.');
        loadQuotationDetails();
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to start review');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveChanges = async () => {
    try {
      setSaving(true);
      const payload = {
        property: editState.property,
        products: editState.products.map(p => ({
          productId: p.productId._id || p.productId,
          selectedPackSize: p.selectedPackSize,
          appliedArea: p.appliedArea,
          quantityRequired: p.quantityRequired
        })),
        labour: editState.labour.map(l => ({
          labourRateId: l.labourRateId._id || l.labourRateId,
          area: l.area,
          pricePerSqFt: l.pricePerSqFt,
          workType: l.workType
        })),
        additionalCharges: editState.additionalCharges,
        discount: editState.discount,
        gstPercentage: editState.gst?.gstPercentage || 18,
        remarks: editState.remarks,
        attachments: editState.attachments,
        painterDays: editState.painterDays,
        jobStartDate: editState.jobStartDate,
        reviewRemarks: adminRemarks,
        internalNotes,
        dryRun: false
      };

      const res = await paintingService.updateQuotation(quotationId, payload, false);
      if (res.success) {
        toast.success('Changes saved successfully and version incremented.');
        loadQuotationDetails();
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    // UI Validation Check
    if (!checklistDone || quotation.status === 'SUBMITTED_TO_ADMIN') {
      toast.error(quotation.status === 'SUBMITTED_TO_ADMIN' ? 'Click Start Review first.' : 'Please tick all the checks first.');
      return;
    }

    try {
      setActionLoading(true);
      const res = await paintingService.approveQuotation(quotationId, {
        adminRemarks,
        internalNotes
      });
      if (res.success) {
        toast.success('Quotation approved successfully! Locked as Read-only.');
        loadQuotationDetails();
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to approve quotation');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectSubmit = async () => {
    if (!rejectionReason.trim()) {
      toast.error('Please supply a rejection reason.');
      return;
    }
    try {
      setActionLoading(true);
      const res = await paintingService.rejectQuotation(quotationId, rejectionReason, {
        adminRemarks,
        internalNotes
      });
      if (res.success) {
        toast.success('Quotation rejected. Sent back to Vendor.');
        setShowRejectModal(false);
        setRejectionReason('');
        loadQuotationDetails();
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to reject quotation');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevisionSubmit = async () => {
    if (!revisionReason.trim()) {
      toast.error('Please supply a revision request reason.');
      return;
    }
    try {
      setActionLoading(true);
      const res = await paintingService.requestRevision(quotationId, revisionReason, {
        adminRemarks,
        internalNotes
      });
      if (res.success) {
        toast.success('Revision request sent back to vendor.');
        setShowRevisionModal(false);
        setRevisionReason('');
        loadQuotationDetails();
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to request revision');
    } finally {
      setActionLoading(false);
    }
  };

  // Check if read-only
  const isApproved = quotation?.status === 'ADMIN_APPROVED';
  const isReadOnly = isApproved || (quotation?.status !== 'SUBMITTED_TO_ADMIN' && quotation?.status !== 'UNDER_REVIEW');

  if (loading) {
    return <div className="p-8 text-center text-gray-500 font-medium">Loading Quotation details...</div>;
  }

  if (!quotation || !editState) {
    return <div className="p-8 text-center text-gray-500 font-medium">Quotation detail missing.</div>;
  }

  // Determine available comparison versions list
  const historyVersions = quotation.versions || [];

  // The simple per-sq-ft quote has no products / labour / photos to tick, so only the checks that exist count.
  const checklistKeys = Object.keys(checklist).filter((key) => !(quotation?.categoryBreakdown && ['products', 'labour', 'photos', 'charges'].includes(key)));
  const checklistDone = checklistKeys.every((k) => checklist[k]);
  const checklistLabel = (key) => (quotation?.categoryBreakdown && key === 'measurements' ? 'Area, rooms and rate are correct' :
    quotation?.categoryBreakdown && key === 'gst' ? 'GST and total are correct' :
    key === 'measurements' ? 'Measurements verified' :
    key === 'products' ? 'Products verified' :
    key === 'labour' ? 'Labour verified' :
    key === 'gst' ? 'GST verified' :
    key === 'charges' ? 'Additional charges verified' : 'Inspection photos reviewed');
  const approveBlockedReason = quotation.status === 'SUBMITTED_TO_ADMIN'
    ? 'First click "Start Review" at the top of the page.'
    : (!checklistDone ? `Tick all ${checklistKeys.length} checks above to unlock Approve.` : '');
  const inReview = quotation.status === 'SUBMITTED_TO_ADMIN' || quotation.status === 'UNDER_REVIEW';

  return (
    <div className="relative w-full space-y-5 px-3 py-4 sm:px-4 lg:px-5 xl:px-6 font-sans [&_h1]:!font-sans [&_h2]:!font-sans [&_h3]:!font-sans [&_h4]:!font-sans">
      {/* Header */}
      <div className="bg-white border border-gray-200 rounded-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-start gap-3 min-w-0">
            <button onClick={onBack} className="mt-0.5 p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer transition-colors" title="Back to quotations">
              <FiArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-6 px-2.5 rounded-md bg-slate-900 text-white font-mono text-[11px] font-bold inline-flex items-center">QT-{String(quotation._id).slice(-6).toUpperCase()}</span>
                <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md border text-[11px] font-semibold ${STATUS_STYLE[quotation.status] || 'bg-gray-50 text-gray-700 border-gray-200'}`}>
                  <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
                  {STATUS_LABELS[quotation.status] || quotation.status.replace(/_/g, ' ')}
                </span>
                <span className="h-6 px-2 rounded-md border border-gray-200 bg-gray-50 text-[11px] font-semibold text-gray-600 inline-flex items-center">Version {quotation.currentVersion}</span>
              </div>
              <h2 className="mt-1.5 text-xl font-extrabold text-gray-900 truncate">
                {quotation.customerName || quotation.customerId?.name || 'Customer'}
                <span className="font-semibold text-gray-400"> · {quotation.property?.propertyType || quotation.consultationId?.propertyType || 'Painting'}</span>
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {quotation.vendorId?.businessName || quotation.vendorId?.name ? `Prepared by ${quotation.vendorId.businessName || quotation.vendorId.name} · ` : ''}
                Updated {new Date(quotation.updatedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Grand total</p>
              <p className="text-2xl font-black tabular-nums text-gray-900">₹{Number(editState.summary?.grandTotal || 0).toLocaleString('en-IN')}</p>
            </div>
            {quotation.status === 'SUBMITTED_TO_ADMIN' && (
              <button
                onClick={handleStartReview}
                disabled={actionLoading}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 rounded-lg cursor-pointer text-sm transition-all disabled:opacity-50"
              >
                <FiActivity className="w-4 h-4" /> Start Review
              </button>
            )}
          </div>
        </div>

        {isApproved && (
          <div className="border-t border-emerald-100 bg-emerald-50/70 px-5 py-2.5 rounded-b-xl flex items-center gap-2 text-sm text-emerald-800">
            <FiCheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="flex-1"><b>Approved & locked.</b> Read-only — the painting job continues in the <b>Painting Jobs</b> tab.</span>
            <a href="/admin/user-categories/templates/PAINTING/manage?tab=jobs" className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">Open Painting Jobs →</a>
          </div>
        )}
      </div>

      {/* How to approve */}
      {inReview && (
        <div className="bg-white border border-gray-200 rounded-xl px-5 py-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-3">How to approve</p>
          <ol className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            {[
              { t: 'Start review', d: 'Click "Start Review" at the top right.', done: quotation.status !== 'SUBMITTED_TO_ADMIN' },
              { t: 'Check the quote', d: 'Check the measured area, selected products, rates and charges, then press Save Changes.', done: false },
              { t: 'Tick the checks', d: 'Tick the checks in the Summary box on the right.', done: quotation.status !== 'SUBMITTED_TO_ADMIN' && checklistDone },
              { t: 'Approve', d: 'Press "Approve Quotation" in the same box. The customer then sees the quote on their booking.', done: false }
            ].map((st, i) => (
              <li key={st.t} className="flex gap-2.5">
                <span className={`mt-0.5 w-6 h-6 shrink-0 rounded-full text-[11px] font-bold flex items-center justify-center ${st.done ? 'bg-emerald-500 text-white' : 'bg-blue-50 text-blue-700 border border-blue-200'}`}>{st.done ? '✓' : i + 1}</span>
                <span><span className="block font-semibold text-gray-900">{st.t}</span><span className="text-gray-600">{st.d}</span></span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Main Grid Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_330px] xl:gap-6">
        
        {/* Left column (Detailed configuration cards) */}
        <div className="min-w-0 space-y-5 xl:space-y-6">
          
          {/* 1. Customer & property */}
          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2 mb-4">
              <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center"><FiUser className="w-4 h-4" /></span> Customer & property
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
              {[
                ['Customer', quotation.customerName || quotation.customerId?.name || '—'],
                ['Phone', quotation.customerPhone || quotation.customerId?.phone || '—'],
                ['Property', quotation.property?.propertyType || quotation.consultationId?.propertyType || '—'],
                ['Address', quotation.consultationId?.address?.fullAddress
                  || (quotation.consultationId?.address ? [quotation.consultationId.address.addressLine || quotation.consultationId.address.street, quotation.consultationId.address.city].filter(Boolean).join(', ') : '—')]
              ].map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-[11px] font-semibold text-gray-400">{k}</dt>
                  <dd className="font-semibold text-gray-900 mt-0.5 break-words">{v}</dd>
                </div>
              ))}
            </dl>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-5">
              {[
                ['Interior', `${Math.round(((quotation.property?.interiorArea || 0) + (quotation.property?.ceilingArea || 0)) * 100) / 100} sq ft`],
                ['Exterior', `${quotation.property?.exteriorArea || 0} sq ft`],
                ['Rooms measured', (quotation.rooms || []).filter((r) => (r.sqft || 0) > 0 || (r.walls || []).some((w) => (w.netArea || 0) > 0)).length || '—'],
                ['Total area', quotation.areaSummary ? `${Math.round((quotation.areaSummary.netArea || 0) * 100) / 100} sq ft` : '—']
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{k}</p>
                  <p className="text-sm font-bold text-gray-900 mt-0.5">{v}</p>
                </div>
              ))}
            </div>

            {quotation.vendorNotes && (
              <p className="mt-4 text-sm text-gray-700 bg-amber-50/60 border border-amber-100 rounded-lg px-3 py-2"><b className="text-gray-900">Vendor's note:</b> {quotation.vendorNotes}</p>
            )}

            {quotation.attachments?.inspectionPhotos?.length > 0 && (
              <div className="mt-4">
                <p className="text-[11px] font-semibold text-gray-400 mb-2">Inspection photos</p>
                <div className="flex flex-wrap gap-2">
                  {quotation.attachments.inspectionPhotos.map((url, i) => (
                    <a href={url} target="_blank" rel="noreferrer" key={i} className="group relative w-16 h-16 rounded-lg overflow-hidden border border-gray-200">
                      <img src={url} alt={`Inspection ${i + 1}`} className="w-full h-full object-cover transition-transform group-hover:scale-110" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"><FiCamera className="text-white w-4 h-4" /></div>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 2b. Room-by-room scope, as the vendor actually measured it */}
          <RoomBreakdown rooms={quotation.rooms} />

          {/* The labour on this quote: the vendor gets a % of it (Painting Settings) */}
          {Number(quotation.labourSummary?.total) > 0 && (
            <div className="bg-white border border-gray-200 rounded-xl p-5">
              <h3 className="text-[15px] font-bold text-gray-900">
                Labour cost
                {quotation.applicationMethod?.name ? <span className="ml-2 px-2 py-0.5 rounded-full bg-blue-50 text-[11px] font-bold text-blue-700 align-middle">{quotation.applicationMethod.name}</span> : null}
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">Area × coats × the rate set on the brand / exterior paint. The vendor gets the % set in Settings › Painting Settings; the rest of the labour is the admin's. Material money goes to the vendor, to pay the shop.</p>
              <div className="mt-3 space-y-1.5">
                {(quotation.labourSummary.lines || []).map((l, i) => (
                  <div key={i} className="flex items-center justify-between text-xs bg-gray-50 rounded-lg px-3 py-2">
                    <span className="font-semibold text-gray-700">{l.label} <span className="font-medium text-gray-400">· {l.area} sqft × ₹{l.rate}/sqft{l.includedInPrice ? ' · inside the price' : ''}</span></span>
                    <span className="font-bold text-gray-800">₹{Number(l.cost || 0).toLocaleString('en-IN')}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t border-gray-100 pt-2 text-sm font-bold text-emerald-700">
                  <span>Total labour</span>
                  <span>₹{Number(quotation.labourSummary.total).toLocaleString('en-IN')}</span>
                </div>
                {vendorLabourPercent !== null && (
                  <div className="flex items-center justify-between text-xs font-semibold text-gray-600">
                    <span>Vendor share ({vendorLabourPercent}%, before tax and deductions)</span>
                    <span>₹{(Math.round(Number(quotation.labourSummary.total) * vendorLabourPercent) / 100).toLocaleString('en-IN')}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Material list: litres of paint, kg of putty / primer ... (PDF) */}
          <MaterialList materialList={quotation.materialList} fileName={`material-list-${quotation._id}`} meta={{ customer: quotation.customerId?.name, vendor: quotation.vendorId?.name }} />

          {/* Products & labour only exist on the old-style quotes; the simple ₹/sq ft quote prices area x tier below */}
          {!quotation.categoryBreakdown && (<>
          {/* 3. Products */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <FiPackage className="text-purple-500" /> Material & Products
              </h3>
              {!isReadOnly && (
                <button
                  onClick={addProductRow}
                  className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-xl cursor-pointer"
                >
                  <FiPlus /> Add Product
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left text-gray-600">
                <thead className="text-xs text-gray-400 uppercase bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="px-3 py-2.5">Brand</th>
                    <th className="px-3 py-2.5">Product</th>
                    <th className="px-3 py-2.5 w-24">Pack Size</th>
                    <th className="px-3 py-2.5 w-24">Volume (L/Kg)</th>
                    <th className="px-3 py-2.5 text-center w-24">Packs (Qty)</th>
                    <th className="px-3 py-2.5 text-right w-24">Unit Price</th>
                    <th className="px-3 py-2.5 text-right w-28">Subtotal</th>
                    {!isReadOnly && <th className="px-3 py-2.5 w-12 text-center"></th>}
                  </tr>
                </thead>
                <tbody>
                  {editState.products.map((item, index) => {
                    const activeProd = products.find(p => p._id === (item.productId._id || item.productId));
                    return (
                      <tr key={index} className="border-b border-gray-50 hover:bg-gray-50">
                        {/* Brand Select */}
                        <td className="px-3 py-2.5 min-w-[120px]">
                          {isReadOnly ? (
                            <span className="font-semibold text-gray-800">
                              {brands.find(b => b._id === (item.productId?.brandId || activeProd?.brandId))?.name || 'Brand'}
                            </span>
                          ) : (
                            <select
                              value={activeProd?.brandId || ''}
                              onChange={(e) => {
                                // Find first product of chosen brand to swap
                                const brandProds = products.filter(p => p.brandId === e.target.value);
                                if (brandProds.length > 0) {
                                  handleProductChange(index, 'productId', brandProds[0]._id);
                                }
                              }}
                              className="w-full bg-transparent outline-none border border-gray-200 rounded-lg py-1 px-1.5 font-semibold text-gray-700 focus:border-blue-500"
                            >
                              {brands.map(b => (
                                <option key={b._id} value={b._id}>{b.name}</option>
                              ))}
                            </select>
                          )}
                        </td>

                        {/* Product Select */}
                        <td className="px-3 py-2.5 min-w-[150px]">
                          {isReadOnly ? (
                            <div className="font-semibold text-gray-800">
                              {item.productName}
                              <p className="text-[10px] text-gray-400 font-normal">{item.productCode} ({item.productType})</p>
                            </div>
                          ) : (
                            <select
                              value={item.productId._id || item.productId}
                              onChange={(e) => handleProductChange(index, 'productId', e.target.value)}
                              className="w-full bg-transparent outline-none border border-gray-200 rounded-lg py-1 px-1.5 font-semibold text-gray-700 focus:border-blue-500"
                            >
                              {products
                                .filter(p => p.brandId === (activeProd?.brandId || p.brandId))
                                .map(p => (
                                  <option key={p._id} value={p._id}>{p.productName} ({p.productType})</option>
                                ))
                              }
                            </select>
                          )}
                        </td>

                        {/* Pack Size Select */}
                        <td className="px-3 py-2.5">
                          {isReadOnly ? (
                            <span className="font-bold text-gray-700">{item.selectedPackSize?.size} {item.selectedPackSize?.unit}</span>
                          ) : (
                            <select
                              value={activeProd?.availablePackSizes?.findIndex(s => s.size === item.selectedPackSize?.size) ?? 0}
                              onChange={(e) => handleProductChange(index, 'packSizeIndex', e.target.value)}
                              className="w-full bg-transparent outline-none border border-gray-200 rounded-lg py-1 px-1 font-semibold text-gray-700 focus:border-blue-500"
                            >
                              {activeProd?.availablePackSizes?.map((sizeObj, idx) => (
                                <option key={idx} value={idx}>{sizeObj.size} {sizeObj.unit}</option>
                              )) || <option value="0">1 Litre</option>}
                            </select>
                          )}
                        </td>

                        {/* Quantity input */}
                        <td className="px-3 py-2.5">
                          {isReadOnly ? (
                            <span className="font-bold text-gray-700">{item.quantityRequired}</span>
                          ) : (
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              value={item.quantityRequired}
                              onChange={(e) => handleProductChange(index, 'quantityRequired', e.target.value)}
                              className="w-full bg-transparent outline-none border border-gray-200 rounded-lg py-1 px-1.5 font-bold text-gray-800 text-center"
                            />
                          )}
                        </td>

                        {/* Packs Purchased (calculated pack count) */}
                        <td className="px-3 py-2.5 text-center font-bold text-gray-700">
                          {item.packBreakdown && item.packBreakdown.length > 0 ? (
                            <div className="text-xs space-y-0.5">
                              <span className="block text-sm">{item.quantityPurchased} Packs</span>
                              <span className="text-[10px] text-gray-400 font-normal">
                                ({item.packBreakdown.map(pb => `${pb.count}x${pb.size}L`).join(', ')})
                              </span>
                            </div>
                          ) : (
                            item.quantityPurchased || Math.ceil(item.quantityRequired / (item.selectedPackSize?.size || 1))
                          )}
                        </td>

                        {/* Unit Price */}
                        <td className="px-3 py-2.5 text-right font-semibold text-gray-700">
                          ₹{item.unitPrice}
                        </td>

                        {/* Subtotal */}
                        <td className="px-3 py-2.5 text-right font-semibold text-gray-900">
                          ₹{item.subtotal}
                        </td>

                        {/* Delete Row */}
                        {!isReadOnly && (
                          <td className="px-3 py-2.5 text-center">
                            <button onClick={() => removeProductRow(index)} className="p-1 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer">
                              <FiTrash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {editState.products.length === 0 && (
                    <tr>
                      <td colSpan="7" className="text-center py-6 text-gray-400 italic">No products added.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. Labour */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <FiLayers className="text-teal-500" /> Labour Configuration
              </h3>
              {!isReadOnly && (
                <button
                  onClick={addLabourRow}
                  className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-xl cursor-pointer"
                >
                  <FiPlus /> Add Labour
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left text-gray-600">
                <thead className="text-xs text-gray-400 uppercase bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="px-3 py-2.5">Work Type</th>
                    <th className="px-3 py-2.5 w-28 text-right">Area (sqft)</th>
                    <th className="px-3 py-2.5 w-28 text-right">Rate (₹/sqft)</th>
                    <th className="px-3 py-2.5 text-right w-32">Subtotal</th>
                    {!isReadOnly && <th className="px-3 py-2.5 w-12 text-center"></th>}
                  </tr>
                </thead>
                <tbody>
                  {editState.labour.map((item, index) => (
                    <tr key={index} className="border-b border-gray-50 hover:bg-gray-50">
                      {/* Work Type Input */}
                      <td className="px-3 py-2.5">
                        {isReadOnly ? (
                          <span className="font-semibold text-gray-800">{item.workType}</span>
                        ) : (
                          <input
                            type="text"
                            value={item.workType}
                            onChange={(e) => handleLabourChange(index, 'workType', e.target.value)}
                            className="bg-transparent border border-gray-200 rounded-lg py-1 px-2 font-semibold text-gray-700 w-full outline-none focus:border-blue-500"
                          />
                        )}
                      </td>

                      {/* Area */}
                      <td className="px-3 py-2.5">
                        {isReadOnly ? (
                          <div className="text-right font-bold text-gray-700">{item.area}</div>
                        ) : (
                          <input
                            type="number"
                            min="0"
                            value={item.area}
                            onChange={(e) => handleLabourChange(index, 'area', e.target.value)}
                            className="bg-transparent border border-gray-200 rounded-lg py-1 px-1 text-right font-bold text-gray-700 w-full outline-none focus:border-blue-500"
                          />
                        )}
                      </td>

                      {/* Rate */}
                      <td className="px-3 py-2.5">
                        {isReadOnly ? (
                          <div className="text-right font-bold text-gray-700">₹{item.pricePerSqFt}</div>
                        ) : (
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={item.pricePerSqFt}
                            onChange={(e) => handleLabourChange(index, 'pricePerSqFt', e.target.value)}
                            className="bg-transparent border border-gray-200 rounded-lg py-1 px-1 text-right font-bold text-gray-700 w-full outline-none focus:border-blue-500"
                          />
                        )}
                      </td>

                      {/* Subtotal */}
                      <td className="px-3 py-2.5 text-right font-semibold text-gray-900">
                        ₹{item.subtotal}
                      </td>

                      {/* Delete Labour Row */}
                      {!isReadOnly && (
                        <td className="px-3 py-2.5 text-center">
                          <button onClick={() => removeLabourRow(index)} className="p-1 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer">
                            <FiTrash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {editState.labour.length === 0 && (
                    <tr>
                      <td colSpan="5" className="text-center py-6 text-gray-400 italic">No labour costs configured.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          </>)}

          {/* 5. Price breakdown / additional charges */}
          {isReadOnly ? (
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-pink-50 text-pink-600 flex items-center justify-center"><FaRupeeSign className="w-3.5 h-3.5" /></span> Price breakdown
                </h3>
                <span className="text-xs font-semibold text-gray-400">{editState.additionalCharges.length} line{editState.additionalCharges.length === 1 ? '' : 's'}</span>
              </div>
              {editState.additionalCharges.length === 0 ? (
                <p className="px-5 py-6 text-sm text-gray-400 text-center">No price lines.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-400">
                    <tr><th className="px-5 py-2 text-left font-bold">Item</th><th className="px-3 py-2 text-left font-bold hidden sm:table-cell">Details</th><th className="px-5 py-2 text-right font-bold">Amount</th></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {editState.additionalCharges.map((item, index) => (
                      <tr key={index}>
                        <td className="px-5 py-2.5 font-semibold text-gray-900">{item.title}</td>
                        <td className="px-3 py-2.5 text-xs text-gray-500 hidden sm:table-cell">{item.remarks || '—'}</td>
                        <td className="px-5 py-2.5 text-right font-bold tabular-nums text-gray-900 whitespace-nowrap">₹{Number(item.amount || 0).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <FaRupeeSign className="text-pink-500" /> Additional Charges
              </h3>
              {!isReadOnly && (
                <button
                  onClick={addAdditionalChargeRow}
                  className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-xl cursor-pointer"
                >
                  <FiPlus /> Add Charge
                </button>
              )}
            </div>

            <div className="space-y-3">
              {editState.additionalCharges.map((item, index) => (
                <div key={index} className="flex flex-col sm:flex-row items-start sm:items-center gap-3 border-b border-gray-50 pb-3 sm:pb-0 sm:border-none">
                  {/* Title */}
                  <div className="flex-1 w-full">
                    {isReadOnly ? (
                      <span className="font-semibold text-gray-800">{item.title}</span>
                    ) : (
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => handleAdditionalChargeChange(index, 'title', e.target.value)}
                        placeholder="Transportation, furniture protection..."
                        className="w-full bg-transparent border border-gray-200 rounded-lg py-1 px-2 font-semibold text-gray-700 outline-none focus:border-blue-500"
                      />
                    )}
                  </div>

                  {/* Remarks */}
                  <div className="flex-1 w-full">
                    {isReadOnly ? (
                      <span className="text-xs text-gray-500 font-medium">{item.remarks}</span>
                    ) : (
                      <input
                        type="text"
                        value={item.remarks}
                        onChange={(e) => handleAdditionalChargeChange(index, 'remarks', e.target.value)}
                        placeholder="Remarks..."
                        className="w-full bg-transparent border border-gray-200 rounded-lg py-1 px-2 text-xs text-gray-600 outline-none focus:border-blue-500"
                      />
                    )}
                  </div>

                  {/* Amount */}
                  <div className="w-full sm:w-36 flex items-center gap-2">
                    {isReadOnly ? (
                      <span className="font-semibold text-gray-900 ml-auto">₹{item.amount}</span>
                    ) : (
                      <>
                        <span className="text-gray-400 font-bold">₹</span>
                        <input
                          type="number"
                          min="0"
                          value={item.amount}
                          onChange={(e) => handleAdditionalChargeChange(index, 'amount', e.target.value)}
                          className="w-full bg-transparent border border-gray-200 rounded-lg py-1 px-2 font-bold text-gray-800 text-right outline-none focus:border-blue-500"
                        />
                      </>
                    )}
                  </div>

                  {/* Remove Charge */}
                  {!isReadOnly && (
                    <button onClick={() => removeAdditionalChargeRow(index)} className="p-1 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer">
                      <FiTrash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              {editState.additionalCharges.length === 0 && (
                <div className="text-center py-4 text-gray-400 italic text-sm">No additional charges.</div>
              )}
            </div>
          </div>
          )}

          {/* 9 & 10. Remarks and Notes */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <h3 className="text-[15px] font-bold text-gray-900">Remarks & notes</h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold text-gray-500 mb-1.5">Admin remarks <span className="text-gray-400 font-medium">(visible to the vendor)</span></label>
                <textarea
                  disabled={isReadOnly}
                  value={adminRemarks}
                  onChange={(e) => setAdminRemarks(e.target.value)}
                  placeholder={isReadOnly ? 'No remarks.' : 'Notes, corrections required, or feedback for the vendor...'}
                  className="w-full min-h-[72px] border border-gray-200 rounded-lg p-3 text-sm text-gray-700 bg-white disabled:bg-gray-50 outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-gray-500 mb-1.5">Internal notes <span className="text-gray-400 font-medium">(admins only)</span></label>
                <textarea
                  disabled={isReadOnly}
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  placeholder={isReadOnly ? 'No internal notes.' : 'Private comments, audit findings, or admin-only discussion...'}
                  className="w-full min-h-[72px] border border-gray-200 rounded-lg p-3 text-sm text-gray-700 bg-white disabled:bg-gray-50 outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* 8. Version History timeline */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-5">
            <div className="flex justify-between items-center">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <FiClock className="text-blue-500" /> Version History & Timeline
              </h3>
              {historyVersions.length > 1 && (
                <button
                  onClick={() => {
                    setCompareV1(historyVersions[historyVersions.length - 2]?.version || 1);
                    setCompareV2(historyVersions[historyVersions.length - 1]?.version || 2);
                    setShowCompareModal(true);
                  }}
                  className="text-xs font-semibold text-blue-600 bg-blue-50 border border-blue-100 px-3.5 py-1.5 rounded-xl hover:bg-blue-100 transition-colors cursor-pointer"
                >
                  Compare Versions
                </button>
              )}
            </div>

            <div className="relative border-l border-gray-200 ml-4 pl-6 space-y-6">
              {historyVersions.map((v, idx) => (
                <div key={idx} className="relative">
                  {/* Dot */}
                  <span className="absolute -left-[31px] top-1.5 w-4 h-4 rounded-full border-2 border-white bg-blue-500 shadow-sm flex items-center justify-center">
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  </span>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-gray-900">Version {v.version}</span>
                      <span className="h-5 px-2 inline-flex items-center bg-slate-100 text-[11px] text-slate-600 font-semibold rounded-md">{v.changeSummary}</span>
                      {v.snapshot?.summary?.grandTotal !== undefined && <span className="h-5 px-2 inline-flex items-center bg-blue-50 text-[11px] text-blue-700 font-bold rounded-md tabular-nums">₹{Number(v.snapshot.summary.grandTotal).toLocaleString('en-IN')}</span>}
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      {v.changedByName || 'System'} <span className="text-gray-400">({String(v.changedByType || '').toLowerCase()})</span> · {new Date(v.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              ))}
              {historyVersions.length === 0 && (
                <div className="text-gray-400 text-sm italic py-2">No historical snapshots saved yet. Timeline begins upon vendor submission.</div>
              )}
            </div>
          </div>

        </div>

        {/* Right column (Sticky Summary Panel) */}
        <aside className="min-w-0">
          <div className="sticky top-6 space-y-6">
            
            {/* Sticky summary panel */}
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-5 py-3.5 flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-gray-900">Bill summary</h3>
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Incl. GST</span>
              </div>

              <div className="p-5">
              <div className="space-y-3 text-sm">
                {quotation.categoryBreakdown ? (
                  <>
                    {[['Interiors', quotation.categoryBreakdown.interiors], ['Exteriors', quotation.categoryBreakdown.exteriors], ['Doors/windows, waterproofing & others', quotation.categoryBreakdown.others], ['Delivery', quotation.categoryBreakdown.delivery]]
                      .filter(([, v]) => Number(v) > 0)
                      .map(([label, v]) => (
                        <div key={label} className="flex items-center justify-between gap-4">
                          <span className="text-gray-500">{label}</span>
                          <span className="font-semibold tabular-nums text-gray-900">₹{Number(v).toLocaleString('en-IN')}</span>
                        </div>
                      ))}
                    {(quotation.addOns || []).map((a) => (
                      <div key={a.addOnId} className="flex items-center justify-between gap-4">
                        <span className="text-gray-500">{a.name} <span className="text-[11px] text-gray-400">(add-on · ₹{a.pricePerSqft}/sq ft)</span></span>
                        <span className="font-semibold tabular-nums text-gray-900">₹{Number(a.cost).toLocaleString('en-IN')}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-gray-500">Material Cost</span>
                      <span className="font-semibold tabular-nums text-gray-900">₹{Number(editState.summary?.materialCost || 0).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-gray-500">Labour Cost</span>
                      <span className="font-semibold tabular-nums text-gray-900">₹{Number(editState.summary?.labourCost || 0).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-gray-500">Additional Charges</span>
                      <span className="font-semibold tabular-nums text-gray-900">₹{Number(editState.summary?.additionalCharges || 0).toLocaleString('en-IN')}</span>
                    </div>
                  </>
                )}
                {editState.summary?.discount > 0 && (
                  <div className="flex items-center justify-between gap-4 font-semibold text-emerald-600">
                    <span>Discount ({editState.discount?.type})</span>
                    <span className="tabular-nums">−₹{Number(editState.summary.discount).toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="mt-4 flex items-center justify-between rounded-xl bg-[#B33A35]/[0.07] px-4 py-3.5">
                  <span className="text-sm font-bold text-gray-800">Grand Total <span className="text-[11px] font-semibold text-gray-500">(incl. GST)</span></span>
                  <span className="text-xl font-black tabular-nums text-[#B33A35]">₹{Number(editState.summary?.grandTotal || 0).toLocaleString('en-IN')}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500">Pre-tax amount</span>
                  <span className="font-semibold tabular-nums text-gray-900">₹{Number(editState.summary?.preTax || ((editState.summary?.grandTotal || 0) - (editState.summary?.gst || 0))).toLocaleString('en-IN')}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500">GST ({editState.gst?.gstPercentage || 18}%) included</span>
                  <span className="font-semibold tabular-nums text-gray-900">₹{Number(editState.summary?.gst || 0).toLocaleString('en-IN')}</span>
                </div>
                {advancePercent > 0 && (
                  <div className="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-4 text-blue-900">
                      <span className="font-semibold">Advance ({advancePercent}%)</span>
                      <span className="font-bold tabular-nums">₹{Math.round((Number(editState.summary?.grandTotal || 0) * advancePercent) / 100).toLocaleString('en-IN')}</span>
                    </div>
                    <p className="text-[11px] text-blue-800/80">Paid by the customer in the app right after confirming. Change it in Settings → Painting Settings.</p>
                  </div>
                )}

                {quotation.customerConfirmedAt && (
                  <p className="text-[11px] font-semibold text-emerald-600">
                    Customer confirmed this bill on {new Date(quotation.customerConfirmedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    {(quotation.addOns || []).length > 0 ? ` with ${(quotation.addOns || []).map((a) => a.name).join(', ')}` : ' (no add-ons)'}.
                  </p>
                )}

                {/* End of the bill: total size, minus the doors / windows, = the size billed */}
                {quotation.areaSummary && (() => {
                  const a = quotation.areaSummary;
                  const fmt = (n) => `${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN')} sq ft`;
                  const minus = [['doors', a.doors], ['windows', a.windows], ['cupboards', a.cupboards]].filter(([, v]) => v && (v.count > 0 || v.area > 0));
                  return (
                    <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50/70 divide-y divide-gray-200/70 overflow-hidden">
                      <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">Area on this bill</p>
                      <div className="px-3.5 py-2 flex items-start justify-between gap-3">
                        <span className="text-gray-500 text-[13px] leading-snug">Total area{a.ceilingArea > 0 && <span className="block text-[11px] text-gray-400">walls {fmt(a.wallArea)} + ceiling {fmt(a.ceilingArea)}</span>}</span>
                        <span className="font-semibold tabular-nums text-gray-900 whitespace-nowrap">{fmt(a.totalArea)}</span>
                      </div>
                      {minus.map(([label, v]) => (
                        <div key={label} className="px-3.5 py-2 flex items-center justify-between gap-3">
                          <span className="text-gray-500 text-[13px]">Minus {v.count} {label}</span>
                          <span className="font-semibold tabular-nums text-gray-900 whitespace-nowrap">− {fmt(v.area)}</span>
                        </div>
                      ))}
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white font-bold text-gray-900">
                        <span className="text-[13px]">Area billed</span>
                        <span className="tabular-nums whitespace-nowrap">{fmt(a.netArea)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Approval checks */}
              {!isReadOnly && (
                <div className="mt-5 border-t border-gray-100 pt-5 space-y-2.5">
                  <p className="text-xs font-semibold text-gray-500">Before approving, tick:</p>
                  {checklistKeys.map((key) => (
                    <label key={key} className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={checklist[key]}
                        onChange={(e) => setChecklist((prev) => ({ ...prev, [key]: e.target.checked }))}
                        className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className="text-sm font-medium text-gray-800">{checklistLabel(key)}</span>
                    </label>
                  ))}
                </div>
              )}

              {/* Action Buttons Panel */}
              <div className="space-y-3 pt-5">
                {/* Save Changes button (updates and records a version) */}
                {!isReadOnly && (
                  <button
                    onClick={handleSaveChanges}
                    disabled={saving || actionLoading}
                    className="w-full flex items-center justify-center gap-2 bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 font-semibold py-2.5 rounded-lg cursor-pointer transition-all disabled:opacity-50 text-sm"
                  >
                    {saving ? 'Saving changes...' : 'Save Changes'}
                  </button>
                )}

                {/* Final Decision buttons */}
                {!isReadOnly && (
                  <>
                    <button
                      onClick={handleApprove}
                      disabled={saving || actionLoading || !!approveBlockedReason}
                      className={`w-full flex items-center justify-center gap-2 text-white font-semibold py-2.5 rounded-lg cursor-pointer transition-all text-sm ${
                        approveBlockedReason
                          ? 'bg-gray-300 cursor-not-allowed shadow-none'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      <FiCheck className="w-4 h-4" /> Approve Quotation
                    </button>
                    {approveBlockedReason && <p className="text-[11px] font-medium text-amber-700 -mt-1">{approveBlockedReason}</p>}

                    <div className="grid grid-cols-2 gap-3">
                      <button
                        onClick={() => setShowRevisionModal(true)}
                        disabled={saving || actionLoading}
                        className="flex items-center justify-center gap-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 font-semibold py-2.5 rounded-xl cursor-pointer text-xs transition-all disabled:opacity-50"
                      >
                        Request Revision
                      </button>

                      <button
                        onClick={() => setShowRejectModal(true)}
                        disabled={saving || actionLoading}
                        className="flex items-center justify-center gap-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-semibold py-2.5 rounded-xl cursor-pointer text-xs transition-all disabled:opacity-50"
                      >
                        Reject Quote
                      </button>
                    </div>
                  </>
                )}
              </div>
              </div>
            </div>

            {/* Audit Log Card */}
            <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <h3 className="text-[15px] font-bold text-gray-900 border-b border-gray-100 pb-2.5">Audit log</h3>
              <div className="space-y-3.5 text-xs">
                {quotation.reviewedAt && (
                  <div className="flex justify-between items-start">
                    <span className="font-semibold text-gray-400">Reviewed At:</span>
                    <span className="text-right text-gray-700 font-bold">
                      {new Date(quotation.reviewedAt).toLocaleDateString()}
                    </span>
                  </div>
                )}
                {quotation.approvedAt && (
                  <div className="flex justify-between items-start">
                    <span className="font-semibold text-gray-400">Approved At:</span>
                    <span className="text-right text-gray-700 font-bold">
                      {new Date(quotation.approvedAt).toLocaleDateString()}
                    </span>
                  </div>
                )}
                {quotation.rejectedAt && (
                  <div className="flex justify-between items-start">
                    <span className="font-semibold text-gray-400">Rejected At:</span>
                    <span className="text-right text-gray-700 font-bold">
                      {new Date(quotation.rejectedAt).toLocaleDateString()}
                    </span>
                  </div>
                )}
                {quotation.revisionRequestedAt && (
                  <div className="flex justify-between items-start">
                    <span className="font-semibold text-gray-400">Revision Req:</span>
                    <span className="text-right text-gray-700 font-bold">
                      {new Date(quotation.revisionRequestedAt).toLocaleDateString()}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-start">
                  <span className="font-semibold text-gray-400">Current Status:</span>
                  <span className="text-right font-bold text-blue-600">{STATUS_LABELS[quotation.status] || quotation.status}</span>
                </div>
              </div>
            </div>

          </div>
        </aside>

      </div>

      {/* --- Action Modals --- */}

      {/* Rejection Modal */}
      <AnimatePresence>
        {showRejectModal && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-white w-full max-w-md rounded-2xl shadow-xl overflow-hidden p-6 space-y-4">
              <div className="flex justify-between items-center border-b border-gray-100 pb-3">
                <h4 className="text-md font-semibold text-red-700 flex items-center gap-2"><FiAlertCircle /> Reject Quotation</h4>
                <button onClick={() => setShowRejectModal(false)} className="p-1 hover:bg-gray-100 rounded-lg cursor-pointer"><FiX className="w-5 h-5 text-gray-500" /></button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Rejection Reason (Mandatory, visible to Vendor)</label>
                  <textarea
                    required
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Enter reason for rejecting this quotation..."
                    className="w-full min-h-[120px] border border-gray-200 rounded-xl p-3 text-sm font-semibold outline-none focus:border-red-500 text-gray-700"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-gray-100 pt-3">
                <button onClick={() => setShowRejectModal(false)} className="px-4 py-2 border border-gray-200 text-gray-600 rounded-xl text-xs font-bold cursor-pointer hover:bg-gray-50">Cancel</button>
                <button onClick={handleRejectSubmit} className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold cursor-pointer shadow-md">Reject Quote</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Revision Modal */}
      <AnimatePresence>
        {showRevisionModal && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-white w-full max-w-md rounded-2xl shadow-xl overflow-hidden p-6 space-y-4">
              <div className="flex justify-between items-center border-b border-gray-100 pb-3">
                <h4 className="text-md font-semibold text-purple-700 flex items-center gap-2"><FiEdit2 /> Request Quotation Revision</h4>
                <button onClick={() => setShowRevisionModal(false)} className="p-1 hover:bg-gray-100 rounded-lg cursor-pointer"><FiX className="w-5 h-5 text-gray-500" /></button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Revision Reason (Mandatory, visible to Vendor)</label>
                  <textarea
                    required
                    value={revisionReason}
                    onChange={(e) => setRevisionReason(e.target.value)}
                    placeholder="Enter what vendor needs to adjust or recalculate in the quotation..."
                    className="w-full min-h-[120px] border border-gray-200 rounded-xl p-3 text-sm font-semibold outline-none focus:border-purple-500 text-gray-700"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-gray-100 pt-3">
                <button onClick={() => setShowRevisionModal(false)} className="px-4 py-2 border border-gray-200 text-gray-600 rounded-xl text-xs font-bold cursor-pointer hover:bg-gray-50">Cancel</button>
                <button onClick={handleRevisionSubmit} className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold cursor-pointer shadow-md">Request Revision</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Version Comparison Modal */}
      <AnimatePresence>
        {showCompareModal && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-white w-full max-w-4xl rounded-2xl shadow-xl overflow-hidden p-6 space-y-4 max-h-[90vh] flex flex-col">
              <div className="flex justify-between items-center border-b border-gray-100 pb-3 flex-shrink-0">
                <h4 className="text-lg font-bold text-gray-900 flex items-center gap-2"><FiClock /> Version Comparison</h4>
                <button onClick={() => setShowCompareModal(false)} className="p-1 hover:bg-gray-100 rounded-lg cursor-pointer"><FiX className="w-5 h-5 text-gray-500" /></button>
              </div>

              {/* Version Selectors */}
              <div className="flex gap-4 items-center bg-gray-50 p-3 rounded-xl border border-gray-200 flex-shrink-0 text-sm font-bold text-gray-700">
                <div className="flex items-center gap-2">
                  <span>Compare Old:</span>
                  <select value={compareV1} onChange={(e) => setCompareV1(Number(e.target.value))} className="border border-gray-200 rounded-lg p-1.5 font-bold">
                    {historyVersions.map(v => (
                      <option key={v.version} value={v.version}>v{v.version} ({v.changeSummary})</option>
                    ))}
                  </select>
                </div>
                <span>→</span>
                <div className="flex items-center gap-2">
                  <span>Compare New:</span>
                  <select value={compareV2} onChange={(e) => setCompareV2(Number(e.target.value))} className="border border-gray-200 rounded-lg p-1.5 font-bold">
                    {historyVersions.map(v => (
                      <option key={v.version} value={v.version}>v{v.version} ({v.changeSummary})</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Comparison Contents */}
              <div className="overflow-y-auto flex-1 space-y-6 py-4">
                {(() => {
                  const s1 = historyVersions.find(v => v.version === compareV1)?.snapshot;
                  const s2 = historyVersions.find(v => v.version === compareV2)?.snapshot;
                  if (!s1 || !s2) {
                    return <div className="text-gray-400 italic text-center py-10">Select valid versions to compare.</div>;
                  }

                  const differences = [];

                  // Compare Property
                  if (s1.property?.interiorArea !== s2.property?.interiorArea) {
                    differences.push({ label: 'Property Interior Area', oldVal: `${s1.property?.interiorArea} sqft`, newVal: `${s2.property?.interiorArea} sqft` });
                  }
                  if (s1.property?.exteriorArea !== s2.property?.exteriorArea) {
                    differences.push({ label: 'Property Exterior Area', oldVal: `${s1.property?.exteriorArea} sqft`, newVal: `${s2.property?.exteriorArea} sqft` });
                  }

                  // Compare products count / values
                  const lengthDiff = (s1.products?.length || 0) !== (s2.products?.length || 0);
                  if (lengthDiff) {
                    differences.push({ label: 'Products count', oldVal: s1.products?.length || 0, newVal: s2.products?.length || 0 });
                  }
                  s2.products?.forEach((p2, idx) => {
                    const p1 = s1.products?.[idx];
                    if (p1) {
                      if (p1.productCode !== p2.productCode) {
                        differences.push({ label: `Product #${idx + 1} Code`, oldVal: p1.productCode, newVal: p2.productCode });
                      }
                      if (p1.selectedPackSize?.size !== p2.selectedPackSize?.size) {
                        differences.push({ label: `Product #${idx + 1} Pack Size`, oldVal: `${p1.selectedPackSize?.size} ${p1.selectedPackSize?.unit}`, newVal: `${p2.selectedPackSize?.size} ${p2.selectedPackSize?.unit}` });
                      }
                      if (p1.quantityRequired !== p2.quantityRequired) {
                        differences.push({ label: `Product #${idx + 1} Quantity`, oldVal: p1.quantityRequired, newVal: p2.quantityRequired });
                      }
                      if (p1.subtotal !== p2.subtotal) {
                        differences.push({ label: `Product #${idx + 1} Subtotal`, oldVal: `₹${p1.subtotal}`, newVal: `₹${p2.subtotal}` });
                      }
                    }
                  });

                  // Compare Labour
                  if ((s1.labour?.length || 0) !== (s2.labour?.length || 0)) {
                    differences.push({ label: 'Labour config count', oldVal: s1.labour?.length || 0, newVal: s2.labour?.length || 0 });
                  }
                  s2.labour?.forEach((l2, idx) => {
                    const l1 = s1.labour?.[idx];
                    if (l1) {
                      if (l1.workType !== l2.workType) {
                        differences.push({ label: `Labour #${idx + 1} Work Type`, oldVal: l1.workType, newVal: l2.workType });
                      }
                      if (l1.pricePerSqFt !== l2.pricePerSqFt) {
                        differences.push({ label: `Labour #${idx + 1} Rate`, oldVal: `₹${l1.pricePerSqFt}/sqft`, newVal: `₹${l2.pricePerSqFt}/sqft` });
                      }
                      if (l1.area !== l2.area) {
                        differences.push({ label: `Labour #${idx + 1} Area`, oldVal: `${l1.area} sqft`, newVal: `${l2.area} sqft` });
                      }
                    }
                  });

                  // Additional charges
                  if (s1.additionalCharges?.length !== s2.additionalCharges?.length) {
                    differences.push({ label: 'Additional Charges Count', oldVal: s1.additionalCharges?.length || 0, newVal: s2.additionalCharges?.length || 0 });
                  }
                  s2.additionalCharges?.forEach((c2, idx) => {
                    const c1 = s1.additionalCharges?.[idx];
                    if (c1) {
                      if (c1.title !== c2.title || c1.amount !== c2.amount) {
                        differences.push({ label: `Charge #${idx + 1}`, oldVal: `${c1.title} (₹${c1.amount})`, newVal: `${c2.title} (₹${c2.amount})` });
                      }
                    }
                  });

                  // Discount, GST & summary costs
                  if (s1.discount?.type !== s2.discount?.type || s1.discount?.value !== s2.discount?.value) {
                    differences.push({ label: 'Discount', oldVal: `${s1.discount?.type}: ${s1.discount?.value}`, newVal: `${s2.discount?.type}: ${s2.discount?.value}` });
                  }
                  if (s1.gst?.gstPercentage !== s2.gst?.gstPercentage) {
                    differences.push({ label: 'GST Percentage', oldVal: `${s1.gst?.gstPercentage}%`, newVal: `${s2.gst?.gstPercentage}%` });
                  }
                  if (s1.summary?.materialCost !== s2.summary?.materialCost) {
                    differences.push({ label: 'Material Cost Summary', oldVal: `₹${s1.summary?.materialCost}`, newVal: `₹${s2.summary?.materialCost}` });
                  }
                  if (s1.summary?.labourCost !== s2.summary?.labourCost) {
                    differences.push({ label: 'Labour Cost Summary', oldVal: `₹${s1.summary?.labourCost}`, newVal: `₹${s2.summary?.labourCost}` });
                  }
                  if (s1.summary?.additionalCharges !== s2.summary?.additionalCharges) {
                    differences.push({ label: 'Additional Charges Summary', oldVal: `₹${s1.summary?.additionalCharges}`, newVal: `₹${s2.summary?.additionalCharges}` });
                  }
                  if (s1.summary?.grandTotal !== s2.summary?.grandTotal) {
                    differences.push({ label: 'Grand Total Summary', oldVal: `₹${s1.summary?.grandTotal}`, newVal: `₹${s2.summary?.grandTotal}` });
                  }

                  return (
                    <div className="space-y-4">
                      {differences.length === 0 ? (
                        <div className="text-gray-500 font-bold py-10 text-center">No differences found between v{compareV1} and v{compareV2}.</div>
                      ) : (
                        <div className="border border-gray-200 rounded-xl overflow-hidden shadow-sm bg-white divide-y divide-gray-100">
                          {differences.map((diff, i) => (
                            <div key={i} className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-sm font-semibold">
                              <span className="text-gray-500">{diff.label}</span>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="bg-red-50 text-red-700 border border-red-100 rounded-lg px-2.5 py-1 font-bold text-xs line-through">
                                  {diff.oldVal}
                                </span>
                                <span>→</span>
                                <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg px-2.5 py-1 font-bold text-xs">
                                  {diff.newVal}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="flex justify-end gap-3 border-t border-gray-100 pt-3 flex-shrink-0">
                <button onClick={() => setShowCompareModal(false)} className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer shadow-md">Close Comparison</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default QuotationReview;
