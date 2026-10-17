import React, { useState, useEffect } from 'react';
import { FiCheckCircle, FiShield, FiAlertCircle, FiPackage, FiX, FiInfo } from 'react-icons/fi';
import { motion, AnimatePresence } from 'framer-motion';
import { configService } from '../../../../services/configService';
import useOnlinePaymentDisabled from '../../../../hooks/useOnlinePaymentDisabled';

const PaymentVerificationModal = ({ isOpen, onClose, booking, onPayOnline, onPayCash }) => {
  const onlineDisabled = useOnlinePaymentDisabled();
  const [isOnlinePaymentEnabled, setIsOnlinePaymentEnabled] = useState(true);
  const [configLoading, setConfigLoading] = useState(true);

  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const res = await configService.getSettings();
        if (res.success && res.settings) {
          setIsOnlinePaymentEnabled(res.settings.isOnlinePaymentEnabled !== false);
        }
      } catch (error) {
        console.error('Error fetching payment config:', error);
      } finally {
        setConfigLoading(false);
      }
    };

    if (isOpen) {
      fetchConfig();
    }
  }, [isOpen]);

  if (!isOpen || !booking) return null;

  // --- 1. Total & Breakdown Calculations ---
  const isPlanBenefit = booking.paymentMethod === 'plan_benefit';
  const bill = booking.bill;

  // Base Logic (Services)
  const originalBase = bill ? (bill.originalServiceBase || 0) : (parseFloat(booking.basePrice) || 0);

  // Extra Services
  const allBillServices = bill?.services || [];
  const services = allBillServices.filter(s => !s.isOriginal);
  const originalServiceFromBill = allBillServices.find(s => s.isOriginal);

  let extraServiceBase = 0;
  let extraServiceGST = 0;

  services.forEach(s => {
    // s.price is already the LINE base (customer price × quantity, minus GST) — see
    // createOrUpdateBill in vendorBillController.js. Unlike parts below, it must NOT be
    // multiplied by quantity again here, or a 2+ quantity add-on's base doubles/triples.
    const base = parseFloat(s.price) || 0;
    const gst = parseFloat(s.gstAmount) || 0;
    extraServiceBase += base;
    extraServiceGST += gst;
  });

  const totalServiceBase = originalBase + extraServiceBase;

  // Parts & Custom Items
  const parts = bill?.parts || [];
  const customItems = bill?.customItems || [];

  let partsBase = 0;

  parts.forEach(p => {
    const qty = parseFloat(p.quantity) || 1;
    partsBase += ((parseFloat(p.price) || 0) * qty);
  });

  customItems.forEach(c => {
    const qty = parseFloat(c.quantity) || 1;
    partsBase += ((parseFloat(c.price) || 0) * qty);
  });

  // Tax Logic — when no bill exists, use the stored tax from booking (GST is already included in customer price)
  const originalGST = bill ? (bill.originalGST || 0) : (parseFloat(booking.tax) || 0);
  const totalGST = originalGST + extraServiceGST;

  // Instant Booking Markup
  const instantMarkup = parseFloat(booking.instantMarkupCharged) || 0;

  // Promo/voucher/loyalty are platform-funded discounts already subtracted from
  // booking.finalAmount at booking creation (see userBookingController.js) — never from the
  // vendor's payout, and never from bill.grandTotal either.
  const promoDiscountAmount = parseFloat(booking.promoDiscountAmount) || 0;
  const voucherDiscountAmount = parseFloat(booking.voucherDiscountAmount) || 0;
  const loyaltyDiscountAmount = parseFloat(booking.loyaltyDiscountAmount) || 0;
  const totalDiscounts = promoDiscountAmount + voucherDiscountAmount + loyaltyDiscountAmount;

  // bill.grandTotal (when a bill exists) is a GROSS figure — built from base price + GST +
  // instant markup, with NONE of the discounts above applied (see vendorBillController.js's own
  // "grandTotal is GROSS" comment). booking.finalAmount/userPayableAmount IS the actually-owed,
  // already-net figure, so it has to win over the raw bill total — this used to prefer
  // bill.grandTotal first, which showed the customer the pre-discount amount with no explanation
  // anywhere on screen for the gap (e.g. ₹249 shown instead of the real ₹234 after a ₹15 promo).
  const grossTotal = bill?.grandTotal || ((parseFloat(booking.finalAmount) || 0) + totalDiscounts);
  const finalTotal = (booking.userPayableAmount ?? booking.finalAmount) ?? grossTotal;

  const isCashPayment = booking.paymentMethod === 'pay_at_home' || booking.paymentMethod === 'cash';

  // Multi-visit resolution
  const totalVisits = booking.totalVisits || (Array.isArray(booking.visits) && booking.visits.length > 0 ? booking.visits.length : 1);
  const currentVisitNumber = typeof booking.currentVisit === 'object' ? booking.currentVisit?.visitNumber : (booking.currentVisit || 1);
  const isMultiVisit = totalVisits > 1;

  // --- 2. Identity Helpers ---
  const categoryName = booking.serviceCategory || 'General';
  const brandName = booking.brandName || booking.bookedItems?.[0]?.sectionTitle || '';
  const serviceName = booking.serviceName || 'Service Request';

  const CategoryIcon = booking.categoryIcon ? (
    <img src={booking.categoryIcon} alt={categoryName} className="w-full h-full object-cover" />
  ) : (
    <span className="text-2xl font-black uppercase text-brand">{categoryName.charAt(0)}</span>
  );

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ type: "spring", bounce: 0.3 }}
          className="bg-white dark:bg-card-bg w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl relative max-h-[90vh] flex flex-col border border-border-color"
        >
          {/* Header */}
          <div className="relative bg-white dark:bg-card-bg border-b border-border-color p-4 md:p-5 shrink-0 text-center">
            <button
              onClick={onClose}
              className="absolute top-3 right-3 p-1.5 md:p-2 bg-gray-100 hover:bg-gray-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 rounded-full transition-colors text-secondary-text hover:text-dark-text cursor-pointer"
            >
              <FiX className="w-4 h-4 md:w-5 md:h-5" />
            </button>

            <div className="flex flex-col items-center text-center mt-1">
              <div className="w-12 h-12 md:w-14 md:h-14 bg-brand/10 border border-brand/20 rounded-2xl flex items-center justify-center shadow-xs mb-2 text-brand overflow-hidden">
                {CategoryIcon}
              </div>
              <h3 className="text-dark-text font-bold text-base md:text-lg">
                {isMultiVisit ? `Visit ${currentVisitNumber} Payment Verification` : 'Payment Verification'}
              </h3>
              <p className="text-secondary-text text-xs mt-0.5">
                {isMultiVisit ? `Review bill for Visit ${currentVisitNumber} and complete payment` : 'Review bill and complete payment'}
              </p>
              {isMultiVisit && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand/10 border border-brand/20 text-brand text-[11px] font-bold">
                  Visit {currentVisitNumber} of {totalVisits}
                </div>
              )}
            </div>
          </div>

          <div className="p-3.5 md:p-5 overflow-y-auto custom-scrollbar flex-1">
            {/* Booking Identity Card */}
            <div className="bg-light-bg rounded-md p-3 md:p-4 border border-border-color mb-3 md:mb-5 relative overflow-hidden">
              <div className="flex flex-col gap-1 relative z-10">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-[9px] md:text-[10px] font-black uppercase tracking-wider text-brand bg-brand/10 border border-brand/20 px-1.5 md:px-2 py-0.5 rounded-md">
                    {categoryName}
                  </span>
                  {brandName && (
                    <div className="flex items-center gap-1 bg-card-bg border border-border-color px-1.5 md:px-2 py-0.5 rounded-md">
                      {booking.brandIcon && <img src={booking.brandIcon} alt={brandName} className="w-3 h-3 object-contain" />}
                      <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-wider text-secondary-text">
                        {brandName}
                      </span>
                    </div>
                  )}
                </div>
                <h4 className="text-sm md:text-lg font-bold text-dark-text leading-tight">
                  {serviceName}
                </h4>
                <p className="text-[10px] md:text-xs text-secondary-text font-mono mt-0.5">
                  ID: #{booking.bookingNumber || booking._id?.slice(-8).toUpperCase()}
                </p>
              </div>
              <FiPackage className="absolute -bottom-2 -right-2 w-12 h-12 md:w-16 md:h-16 text-divider/40 rotate-[-15deg] z-0" />
            </div>

            {/* Bill Details */}
            <div className="space-y-3 md:space-y-4">
              {(() => {
                const amountAlreadyPaid = ['success', 'paid', 'completed', 'collected_by_vendor'].includes(booking.paymentStatus?.toLowerCase()) 
                  ? finalTotal 
                  : 0;
                const netAmountPayable = Math.max(0, finalTotal - amountAlreadyPaid);

                return (
                  <div className="flex justify-between items-end border-b border-border-color pb-2">
                    <div>
                      <p className="text-[10px] md:text-xs font-bold text-secondary-text uppercase tracking-wide">Net Amount Payable</p>
                      {amountAlreadyPaid > 0 && (
                        <p className="text-[9px] md:text-[10px] text-secondary-text/80 font-bold mt-0.5">
                          Total Bill: ₹{finalTotal.toFixed(2)} | Already Paid: -₹{amountAlreadyPaid.toFixed(2)}
                        </p>
                      )}
                    </div>
                    <p className="text-xl md:text-3xl font-bold text-brand font-mono">
                      ₹{netAmountPayable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                );
              })()}

              {/* 1. Services */}
              <div>
                <div className="flex items-center gap-2 mb-1.5 md:mb-2">
                  <FiCheckCircle className="w-3.5 h-3.5 text-brand" />
                  <span className="text-[10px] md:text-xs font-bold text-secondary-text uppercase tracking-wide">Services</span>
                </div>
                <div className="space-y-1.5 md:space-y-2 pl-1">
                  <div className="flex justify-between text-[11px] md:text-xs text-dark-text">
                    <span>{originalServiceFromBill?.name || booking.serviceName || 'Service'}</span>
                    {isPlanBenefit ? (
                      <div className="flex items-center gap-1.5">
                        <span className="line-through text-secondary-text">₹{originalBase.toFixed(2)}</span>
                        <span className="text-[9px] font-bold text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 px-1.5 rounded">FREE</span>
                      </div>
                    ) : (
                      <span className="font-medium font-mono">₹{originalBase.toFixed(2)}</span>
                    )}
                  </div>
                  {services.map((s, idx) => (
                    <div key={idx} className="flex justify-between text-[11px] md:text-xs text-dark-text">
                      <span>{s.name} x {s.quantity}</span>
                      {/* s.price is already the LINE base, GST excluded (see extraServiceBase
                          above) — same convention the original service line above uses
                          (originalBase, also base-only). GST itself is never itemised to the
                          customer (see below); "Total Service" folds it back in silently. */}
                      <span className="font-medium font-mono">₹{(parseFloat(s.price) || 0).toFixed(2)}</span>
                    </div>
                  ))}
                  {/* GST is not broken out for the user — same "don't show taxes to the
                      customer" rule the Booking Details payment summary follows. Total Service
                      below already includes it, just not itemised as a separate line. */}
                  <div className="flex justify-between text-[11px] md:text-xs font-bold text-dark-text pt-1 border-t border-dashed border-border-color mt-1">
                    <span>Total Service</span>
                    <span>₹{(totalServiceBase + originalGST + extraServiceGST).toFixed(2)}</span>
                  </div>

                  {/* Discount — comes off the service amount, so it sits right under "Total
                      Service", before parts / visiting / instant fees are added on. It is also
                      the gap between the gross bill total and the Net Amount Payable at the top. */}
                  {promoDiscountAmount > 0 && (
                    <div className="flex justify-between text-[11px] md:text-xs font-bold text-emerald-600">
                      <span className="uppercase tracking-wide">Promo Discount{booking.promoCode ? ` (${booking.promoCode})` : ''}</span>
                      <span className="font-mono">-₹{promoDiscountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  {voucherDiscountAmount > 0 && (
                    <div className="flex justify-between text-[11px] md:text-xs font-bold text-emerald-600">
                      <span className="uppercase tracking-wide">Gift Voucher{booking.voucherCode ? ` (${booking.voucherCode})` : ''}</span>
                      <span className="font-mono">-₹{voucherDiscountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  {loyaltyDiscountAmount > 0 && (
                    <div className="flex justify-between text-[11px] md:text-xs font-bold text-emerald-600">
                      <span className="uppercase tracking-wide">Loyalty Points Redeemed</span>
                      <span className="font-mono">-₹{loyaltyDiscountAmount.toFixed(2)}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Parts */}
              {(parts.length > 0 || customItems.length > 0) && (
                <div>
                  <div className="flex items-center gap-2 mb-1.5 md:mb-2 mt-3 md:mt-4">
                    <FiPackage className="w-3.5 h-3.5 text-orange-500" />
                    <span className="text-[10px] md:text-xs font-bold text-secondary-text uppercase tracking-wide">Parts & Materials</span>
                  </div>
                  <div className="space-y-1.5 md:space-y-2 pl-1">
                    {parts.map((p, idx) => (
                      <div key={`p-${idx}`} className="flex justify-between text-[11px] md:text-xs text-dark-text">
                        <span>{p.name} <span className="text-secondary-text">x{p.quantity}</span></span>
                        <span className="font-medium font-mono">₹{(p.price * p.quantity).toFixed(2)}</span>
                      </div>
                    ))}
                    {customItems.map((c, idx) => (
                      <div key={`c-${idx}`} className="flex justify-between text-[11px] md:text-xs text-dark-text">
                        <span>{c.name} <span className="text-secondary-text">x{c.quantity}</span></span>
                        <span className="font-medium font-mono">₹{(c.price * c.quantity).toFixed(2)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between text-[11px] md:text-xs font-bold text-dark-text pt-1">
                      <span>Total Parts</span>
                      <span>₹{partsBase.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Visiting Charges */}
              {(booking.visitingCharges > 0 || bill?.visitingCharges > 0) && (
                <div className="mt-3 md:mt-4 pt-2 border-t border-border-color">
                  <div className="flex justify-between text-[11px] md:text-xs font-bold text-dark-text">
                    <span className="flex items-center gap-2 uppercase tracking-wide">
                      <FiInfo className="w-3.5 h-3.5 text-blue-400" /> Visiting Charges
                    </span>
                    <span className="font-mono">₹{(bill?.visitingCharges || booking.visitingCharges || 0).toFixed(2)}</span>
                  </div>
                </div>
              )}

              {/* 4. Transport Charges */}
              {(bill?.transportCharges > 0) && (
                <div className="mt-2 pt-2 border-t border-border-color">
                  <div className="flex justify-between text-[11px] md:text-xs font-bold text-dark-text">
                    <span className="flex items-center gap-2 uppercase tracking-wide">
                      <FiPackage className="w-3.5 h-3.5 text-blue-400" /> Transport Charges
                    </span>
                    <span className="font-mono">₹{(bill.transportCharges).toFixed(2)}</span>
                  </div>
                </div>
              )}

              {/* 5. Instant Booking Fee — instantMarkup was already computed above but never
                  actually rendered anywhere in this modal, so an instant booking's Net Amount
                  Payable (which DOES include it, via bill.grandTotal/booking.finalAmount) was
                  always higher than every itemised line below it summed to, by exactly this fee —
                  with nothing on screen explaining the gap. */}
              {instantMarkup > 0 && (
                <div className="mt-2 pt-2 border-t border-border-color">
                  <div className="flex justify-between text-[11px] md:text-xs font-bold text-dark-text">
                    <span className="flex items-center gap-2 uppercase tracking-wide">
                      ⚡ Instant Booking Fee
                    </span>
                    <span className="font-mono">₹{instantMarkup.toFixed(2)}</span>
                  </div>
                </div>
              )}

            </div>

            {/* Actions */}
            <div className="mt-5 md:mt-8 space-y-2.5 md:space-y-3">
              {['success', 'paid', 'completed', 'collected_by_vendor'].includes(booking.paymentStatus?.toLowerCase()) ? (
                <div className="bg-green-500/10 border border-green-500/20 rounded-md p-3 md:p-4 flex items-center gap-3">
                  <div className="w-8 h-8 md:w-10 md:h-10 bg-card-bg rounded-full flex items-center justify-center text-green-500 shadow-xs shrink-0 border border-border-color">
                    <FiCheckCircle className="w-4 h-4 md:w-5 md:h-5" />
                  </div>
                  <div>
                    <p className="text-green-500 font-bold text-xs md:text-sm">Payment Verified</p>
                    <p className="text-secondary-text text-[10px] md:text-xs">Transaction completed successfully.</p>
                  </div>
                </div>
              ) : (
                <>
                  {/* Online Pay - CONDITIONALLY RENDERED */}
                  {!isCashPayment && !configLoading && isOnlinePaymentEnabled && !onlineDisabled ? (
                    <button
                      onClick={onPayOnline}
                      className="w-full py-2.5 md:py-3.5 rounded-md bg-brand text-white font-bold text-xs md:text-sm flex items-center justify-center gap-2 shadow-md active:scale-95 transition-all hover:bg-brand-light"
                    >
                      Pay Online Securely
                    </button>
                  ) : (
                    !isCashPayment && !configLoading && (
                      <div className="bg-amber-500/10 border border-amber-500/20 rounded-md p-2.5 md:p-3 flex items-start gap-2">
                        <FiAlertCircle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                        <p className="text-[10px] font-bold text-amber-500 uppercase tracking-tight">
                           Online payment temporarily unavailable. Please pay by cash.
                        </p>
                      </div>
                    )
                  )}

                  {!isCashPayment && (
                    <>
                      <div className="relative py-1 md:py-2 text-center">
                        <span className="bg-card-bg px-2 text-[10px] font-bold text-secondary-text relative z-10 uppercase tracking-wider">OR</span>
                        <div className="absolute top-1/2 left-0 right-0 h-px bg-border-color z-0"></div>
                      </div>
                      <button
                        onClick={onPayCash}
                        className="w-full py-2.5 md:py-3.5 rounded-md bg-light-bg text-secondary-text border border-border-color font-bold text-xs md:text-sm flex items-center justify-center gap-2 active:scale-95 transition-all hover:bg-card-bg"
                      >
                        Pay by Cash
                      </button>
                    </>
                  )}

                  {/* Cash Code */}
                  {isCashPayment && !(booking.customerConfirmationOTP || booking.paymentOtp) && (
                    <div className="bg-gray-50 dark:bg-zinc-800/60 border border-border-color rounded-xl p-3.5 md:p-4 text-center">
                      <p className="text-xs font-bold text-dark-text mb-1">Paying in Cash</p>
                      <p className="text-[11px] text-secondary-text leading-normal">
                        Please pay ₹{finalTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })} in cash to the professional. Once they initiate collection, the verification OTP will appear here.
                      </p>
                    </div>
                  )}

                  {(booking.customerConfirmationOTP || booking.paymentOtp) && !booking.adminNoOtp && (
                    <div className="bg-gray-50 dark:bg-zinc-800/60 border border-border-color rounded-xl p-3.5 md:p-4 text-center shadow-xs">
                      <p className="text-xs font-bold text-dark-text mb-2">Paying Cash? Share Verification Code</p>
                      <div className="bg-white dark:bg-zinc-900 border-2 border-dashed border-brand/40 rounded-xl py-2 px-5 inline-block mb-1 shadow-xs">
                        <span className="text-2xl md:text-3xl font-black font-mono text-brand tracking-[0.25em]">
                          {booking.customerConfirmationOTP || booking.paymentOtp || '....'}
                        </span>
                      </div>
                      <p className="text-[11px] text-secondary-text mt-1.5">Share with professional to confirm cash payment</p>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default PaymentVerificationModal;
