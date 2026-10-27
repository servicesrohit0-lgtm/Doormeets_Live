import React, { useState, useEffect } from 'react';
import { FiX, FiPlus, FiTrash2, FiCreditCard, FiClock, FiCheck, FiPlusCircle } from 'react-icons/fi';
import { toast } from 'react-hot-toast';

/**
 * CashCollectionModal
 * A unified component for collecting cash payments with support for extra items/services.
 */
const CashCollectionModal = ({
  isOpen,
  onClose,
  booking,
  onConfirm,
  onInitiateOTP,
  loading
}) => {
  const [extraItems, setExtraItems] = useState([]);
  const [step, setStep] = useState('summary'); // 'summary' or 'otp'
  const [otp, setOtp] = useState(['', '', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const isRevisit = booking?.bookingKind === 'revisit';

  // Fix potential undefined issue
  const safeExtraItems = Array.isArray(extraItems) ? extraItems : [];

  // Calculate base amount - For plan_benefit, base is ALWAYS 0 (covered by plan)
  const baseAmount = (() => {
    if (booking?.paymentMethod === 'plan_benefit') {
      return 0;
    }

    // booking.finalAmount is what the customer owes now (original service + instant fee + any add-ons,
    // less discounts/wallet) — the figure the backend collects and the customer's OTP message quotes.
    // It used to have workDoneDetails.items subtracted once an OTP was pending, but that list is a
    // display snapshot of the WHOLE bill (the original service included), so the original service's
    // price was being taken off the amount: ₹399 showed as ₹99.
    return booking?.finalAmount || parseFloat(booking?.price) || 0;
  })();

  const totalExtra = safeExtraItems.reduce((sum, item) => sum + (parseFloat(item.price || 0) * (item.qty || 1)), 0);
  const finalTotal = baseAmount + totalExtra;

  useEffect(() => {
    if (isOpen) {
      const pStatus = booking?.paymentStatus?.toLowerCase() || '';
      const isOnline = booking?.paymentMethod === 'online' || booking?.paymentMethod === 'Qr online';
      if (booking?.cashCollected || pStatus === 'collected_by_vendor') {
        onClose();
        return;
      }
      if ((pStatus === 'success' || pStatus === 'paid') && !isOnline) {
        onClose();
        return;
      }

      const hasOTP = !booking?.adminNoOtp && (booking?.customerConfirmationOTP || booking?.paymentOtp);

      if (hasOTP) {
        setStep('otp');
        // NEVER prefill extraItems from booking.workDoneDetails.items here — that field is a
        // DISPLAY snapshot of the WHOLE bill (original service + any real add-ons), written by
        // the self-job completion step purely for showing "what's in this bill" elsewhere in the
        // app. It is not a queue of "extra items still to submit". This modal's own extra-item
        // entry UI was already removed (see "Extra Items Section Removed" below) — nothing here
        // can add a genuine extra item anymore — so populating extraItems from it only ever
        // re-submitted the ORIGINAL service itself as if it were a brand-new add-on the next time
        // the OTP was verified, since the backend's fold-in logic (confirmCashCollection) has no
        // way to tell a genuine new add-on apart from the original service being resent this way.
        // That created a real, duplicate billed line (customer overcharged, vendor overpaid) any
        // time this modal was closed and reopened while an OTP was already pending.
        // The 4 code boxes rendered but nothing signalled they were the active input — a light
        // gray box on a light gray background with no cursor in it read as "not there" rather
        // than "tap here". Auto-focusing the first one puts a visible cursor in it immediately.
        setTimeout(() => document.getElementById('modal-otp-0')?.focus(), 150);
      } else {
        setStep('summary');
        setExtraItems([]);
        setOtp(['', '', '', '']);
      }
      setSubmitting(false);
    }
  }, [isOpen, booking?.id, booking?.customerConfirmationOTP, booking?.paymentOtp, booking?.paymentStatus]);

  const handleAddItem = () => {
    setExtraItems([...extraItems, { title: '', price: '', qty: 1 }]);
  };

  const handleUpdateItem = (index, field, value) => {
    const newItems = [...extraItems];
    newItems[index][field] = value;
    setExtraItems(newItems);
  };

  const handleRemoveItem = (index) => {
    setExtraItems(extraItems.filter((_, i) => i !== index));
  };

  useEffect(() => {
    const otpValue = otp.join('');
    if (otpValue.length === 4 && !submitting && !loading && step === 'otp') {
      handleVerify();
    }
  }, [otp]);

  const handleOtpChange = (index, value) => {
    const digit = value.replace(/[^0-9]/g, '').slice(-1);
    const newOtp = [...otp];
    newOtp[index] = digit;
    setOtp(newOtp);
    if (digit && index < 3) {
      const nextInput = document.getElementById(`modal-otp-${index + 1}`);
      if (nextInput) nextInput.focus();
    }
  };

  // Backspace on an empty box used to just sit there — the vendor had to manually tap back into
  // each previous box themselves to fix a mistake, which is exactly what "stuck on this screen,
  // have to cancel and redo it" looked like from the outside.
  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      const prevInput = document.getElementById(`modal-otp-${index - 1}`);
      if (prevInput) prevInput.focus();
    }
  };

  const handleInputFocus = (e) => {
    setTimeout(() => {
      e.target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 300);
  };

  const handleSendOTP = async () => {
    for (const item of extraItems) {
      if (!item.title || !item.price || parseFloat(item.price) <= 0) {
        toast.error('Please provide title and price for all extra items');
        return;
      }
    }

    const isPlanBenefit = booking?.paymentMethod === 'plan_benefit';
    const hasExtras = extraItems.length > 0 && totalExtra > 0;

    if (booking?.adminNoOtp) {
      setSubmitting(true);
      try {
        await onConfirm(finalTotal, extraItems, '');
        onClose();
        toast.success(isRevisit ? 'Revisit completed successfully' : 'Payment recorded successfully');
      } catch (error) {
        toast.error(error?.response?.data?.message || 'Failed to record payment');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (isPlanBenefit && !hasExtras) {
      setSubmitting(true);
      try {
        await onConfirm(0, [], '0000');
        onClose();
        toast.success('Bill finalized successfully!');
      } catch (error) {
        toast.error(error?.response?.data?.message || 'Failed to finalize');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await onInitiateOTP(finalTotal, extraItems);
      setStep('otp');
      setTimeout(() => document.getElementById('modal-otp-0')?.focus(), 150);
      toast.success('OTP sent to customer');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to send OTP');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async () => {
    const otpString = otp.join('');
    if (otpString.length !== 4) {
      toast.error('Please enter 4-digit OTP');
      return;
    }

    setSubmitting(true);
    try {
      await onConfirm(finalTotal, extraItems, otpString);
      onClose();
      toast.success(isRevisit ? 'Revisit completed successfully' : 'Payment recorded successfully');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Invalid OTP. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-opacity">
      {/* Modal Container */}
      <div className="bg-white w-full max-w-xs sm:max-w-sm rounded-[20px] overflow-hidden shadow-2xl animate-in slide-in-from-bottom-4 duration-300 max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 flex-shrink-0">
          <div>
            <h3 className="text-lg font-bold text-gray-900">{isRevisit ? 'Complete Revisit' : (step === 'summary' ? 'Collect Cash' : 'Verify OTP')}</h3>
            <p className="text-[10px] text-orange-600 font-bold uppercase tracking-wider mt-0.5">
              {isRevisit ? 'No customer payment' : (step === 'summary' ? 'Review Bill & Send OTP' : 'Enter Customer Code')}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded-lg transition-colors text-gray-400"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto custom-scrollbar flex-1 space-y-3">
          {step === 'summary' ? (
            <>
              {/* Base Amount Section */}
              {isRevisit ? (
                <div className="bg-emerald-50 rounded-xl p-3 border border-emerald-100">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-emerald-800">Customer charge</span>
                    <span className="text-sm font-black text-emerald-700">FREE</span>
                  </div>
                  <p className="text-[10px] text-emerald-700 mt-1">Completion OTP confirms the revisit work only.</p>
                </div>
              ) : booking?.paymentMethod === 'plan_benefit' ? (
                <div className="bg-emerald-50/50 rounded-xl p-3 border border-emerald-100/50 relative overflow-hidden">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-xs font-bold text-emerald-800">Base Service Cost</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-emerald-600/60 line-through font-medium">₹{(booking?.finalAmount || parseFloat(booking?.price) || 0).toLocaleString()}</span>
                      <span className="text-[10px] font-black text-emerald-600 bg-white/80 px-1.5 py-0.5 rounded border border-emerald-100">FREE ✓</span>
                    </div>
                  </div>
                  <p className="text-[10px] font-medium text-emerald-700">Covered by customer's membership plan</p>
                </div>
              ) : (
                <div className="bg-red-50/30 rounded-xl p-3 border border-red-100">
                  <div className="flex justify-between items-center mb-0.5">
                    <span className="text-xs font-bold text-red-900">Booking Amount</span>
                    <span className="text-base font-black text-red-600">₹{baseAmount.toLocaleString()}</span>
                  </div>
                  <p className="text-[10px] text-gray-500 font-medium">Original service booking amount</p>
                </div>
              )}

              {/* Extra Items Section Removed */}
            </>
          ) : (
            <div className="py-2 text-center">
              <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-2 text-red-600">
                <FiClock className="w-6 h-6 animate-pulse" />
              </div>
              <h4 className="font-bold text-sm text-gray-900 mb-1">Enter Confirmation Code</h4>
              <p className="text-[11px] text-gray-500 mb-4 px-2">
                {isRevisit ? 'Ask the customer for the 4-digit revisit completion code. No payment is collected.' : <>Ask customer for 4-digit code sent to their phone for <span className="font-bold text-gray-900">₹{finalTotal.toLocaleString()}</span>.</>}
              </p>

              <div className="flex gap-2 justify-center mb-4">
                {[0, 1, 2, 3].map((i) => (
                  <input
                    key={i}
                    id={`modal-otp-${i}`}
                    type="text"
                    inputMode="numeric"
                    value={otp[i]}
                    onChange={(e) => handleOtpChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    onFocus={handleInputFocus}
                    autoFocus={i === 0}
                    className="w-10 h-12 border-2 border-gray-300 rounded-xl text-center text-xl font-bold text-gray-900 focus:border-red-500 focus:outline-none bg-white shadow-xs transition-all"
                    maxLength={1}
                  />
                ))}
              </div>

              <button
                onClick={() => setStep('summary')}
                className="text-xs font-bold text-red-600 hover:underline"
              >
                Back to Edit Bill
              </button>
            </div>
          )}

          {/* Final Summary */}
          <div className="bg-gray-900 rounded-xl p-3.5 text-white shadow-md relative overflow-hidden group">
            <div className="relative z-10">
              <div className="flex justify-between items-center mb-1 text-gray-400 text-[10px] font-bold uppercase tracking-wider">
                <span>{isRevisit ? 'Revisit Summary' : 'Payment Summary'}</span>
                <span>{isRevisit ? 'Customer Charge' : 'Total Due'}</span>
              </div>
              <div className="flex justify-between items-center">
                <p className="text-xl font-black tracking-tight">₹{finalTotal.toLocaleString()}</p>
                <span className="px-2 py-0.5 bg-red-500/20 text-red-400 text-[9px] font-bold rounded border border-red-500/30">
                  {isRevisit ? 'COMPLETION OTP' : 'CASH COLLECTION'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-gray-50/50 border-t border-gray-100 flex-shrink-0">
          {step === 'summary' ? (
            <button
              onClick={handleSendOTP}
              disabled={submitting || loading}
              className="w-full py-2.5 rounded-xl font-bold text-xs text-white flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 hover:brightness-105"
              style={{
                background: booking?.paymentMethod === 'plan_benefit' && extraItems.length === 0
                  ? 'linear-gradient(135deg, #10B981, #059669)'
                  : 'linear-gradient(135deg, #E85D3F 0%, #d44d31 100%)',
                boxShadow: booking?.paymentMethod === 'plan_benefit' && extraItems.length === 0
                  ? '0 4px 12px rgba(16, 185, 129, 0.3)'
                  : '0 4px 12px rgba(232, 93, 63, 0.3)',
              }}
            >
              {submitting ? 'Processing...' : (
                booking?.paymentMethod === 'plan_benefit' && extraItems.length === 0
                  ? 'Finalize Bill'
                  : 'Send OTP to User'
              )}
              <FiArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={handleVerify}
              disabled={submitting || loading}
              className="w-full py-2.5 rounded-xl font-bold text-xs text-white flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 hover:brightness-105"
              style={{
                background: 'linear-gradient(135deg, #10B981, #059669)',
                boxShadow: '0 4px 12px rgba(16, 185, 129, 0.3)',
              }}
            >
              {submitting ? 'Verifying...' : (isRevisit ? 'Verify & Complete Revisit' : 'Verify & Record Cash')}
              <FiCheck className="w-4 h-4" />
            </button>
          )}
          <p className="text-[9px] text-gray-400 text-center italic mt-2">
            {isRevisit
              ? 'The code confirms completion only; the customer is not charged.'
              : step === 'summary'
              ? (booking?.paymentMethod === 'plan_benefit' && extraItems.length === 0
                ? 'No extra charges. Clicking will finalize the bill immediately.'
                : 'Clicking will finalize the bill and send a 4-digit code to the customer.')
              : 'Enter the code provided by the customer to finalize the transaction.'}
          </p>
        </div>
      </div>
    </div>
  );
};

// Internal icon for button
const FiArrowRight = ({ className }) => (
  <svg className={className} stroke="currentColor" fill="none" strokeWidth="2" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg">
    <line x1="5" y1="12" x2="19" y2="12"></line>
    <polyline points="12 5 19 12 12 19"></polyline>
  </svg>
);

export default CashCollectionModal;
