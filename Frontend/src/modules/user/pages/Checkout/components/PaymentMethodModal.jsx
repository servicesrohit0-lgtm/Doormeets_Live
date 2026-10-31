import React, { useState, useEffect } from 'react';
import { FiX, FiCreditCard, FiSmartphone, FiHome, FiInfo } from 'react-icons/fi';
import { themeColors } from '../../../../../theme';

/**
 * Payment method (Online / Pay At Home) is chosen here — a popup shown right when the customer
 * taps the main booking CTA, just before vendor search starts — instead of an always-visible
 * inline section on the checkout page itself.
 */
const PaymentMethodModal = ({
  isOpen,
  onClose,
  paymentMethod,
  setPaymentMethod,
  isCodAvailable = true,
  onlineDisabled = false,
  finalCodAdvanceAmount = 0,
  finalCodRemainingAmount = 0,
  onConfirm
}) => {
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.width = '100%';
    } else {
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
      setIsClosing(false);
    }
    return () => {
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
    };
  }, [isOpen]);

  const handleClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      onClose();
      setIsClosing(false);
    }, 200);
  };

  if (!isOpen && !isClosing) return null;

  return (
    <>
      <div
        className={`fixed inset-0 bg-black/50 z-50 transition-opacity ${isClosing ? 'opacity-0' : 'opacity-100'}`}
        onClick={handleClose}
      />
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
        <div
          className={`w-full sm:max-w-md rounded-t-2xl sm:rounded-md shadow-2xl transition-all duration-300 ${
            isClosing ? 'translate-y-4 opacity-0' : 'translate-y-0 opacity-100'
          }`}
          style={{ backgroundColor: 'var(--card-bg)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
            <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
              <FiCreditCard className="w-4 h-4" style={{ color: themeColors.button }} /> Payment Method
            </h2>
            <button onClick={handleClose} className="p-1 rounded-full" style={{ color: 'var(--text-secondary)' }}>
              <FiX className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 py-4">
            <div className={`grid gap-2.5 ${isCodAvailable && !onlineDisabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {!onlineDisabled && (<button
                type="button"
                onClick={() => setPaymentMethod('online')}
                className={`flex flex-col items-center gap-1 p-2.5 rounded-md border-2 transition-all min-h-[76px] justify-center ${
                  paymentMethod === 'online'
                    ? 'border-red-600 bg-transparent'
                    : 'border-gray-200 dark:border-zinc-700 hover:border-gray-300 bg-transparent'
                }`}
              >
                <FiSmartphone className="w-5 h-5" style={{ color: paymentMethod === 'online' ? '#dc2626' : 'var(--text-secondary)' }} />
                <span className="text-[11px] font-bold" style={{ color: paymentMethod === 'online' ? '#dc2626' : 'var(--text-secondary)' }}>Online Payment</span>
                <span className="text-[9px] text-gray-400 leading-none">UPI/Card/NetBank</span>
                {paymentMethod === 'online' && (
                  <span className="text-[9px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full mt-0.5">Selected ✓</span>
                )}
              </button>)}

              {isCodAvailable && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('pay_at_home')}
                  className={`flex flex-col items-center gap-1 p-2.5 rounded-md border-2 transition-all min-h-[76px] justify-center ${
                    paymentMethod === 'pay_at_home'
                      ? 'border-red-600 bg-transparent'
                      : 'border-gray-200 dark:border-zinc-700 hover:border-gray-300 bg-transparent'
                  }`}
                >
                  <FiHome className="w-5 h-5" style={{ color: paymentMethod === 'pay_at_home' ? '#dc2626' : 'var(--text-secondary)' }} />
                  <span className="text-[11px] font-bold" style={{ color: paymentMethod === 'pay_at_home' ? '#dc2626' : 'var(--text-secondary)' }}>Pay At Home</span>
                  <span className="text-[9px] text-gray-400 leading-none">Pay after service</span>
                  {paymentMethod === 'pay_at_home' && (
                    <span className="text-[9px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full mt-0.5">Selected ✓</span>
                  )}
                </button>
              )}
            </div>

            {!isCodAvailable && (
              <p className="mt-3 text-[10px] font-semibold text-gray-450 dark:text-gray-500 text-center">
                {onlineDisabled
                  ? "Pay At Home isn't available for this booking, and online payment isn't available for your account."
                  : "Pay At Home isn't available for this booking — please pay online."}
              </p>
            )}

            {isCodAvailable && paymentMethod === 'pay_at_home' && (
              <div className="mt-3 bg-red-50/50 dark:bg-zinc-900/50 border border-red-100 dark:border-zinc-800 rounded-lg p-3">
                <div className="flex items-start gap-2">
                  <FiInfo className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                  <div className="text-[11px] font-semibold text-gray-700 dark:text-gray-300 space-y-1">
                    <p className="leading-relaxed">
                      {finalCodAdvanceAmount > 0 ? (
                        <span>
                          As per booking rules, an advance payment of <strong className="text-red-600 font-extrabold">₹{finalCodAdvanceAmount}</strong> is required online to place this booking.
                        </span>
                      ) : (
                        <span>No advance payment is required for Pay At Home (COD).</span>
                      )}
                    </p>
                    <p className="text-[10px] text-gray-450 dark:text-gray-500 font-bold">
                      Remaining amount payable after service: <span className="text-gray-900 dark:text-gray-150">₹{finalCodRemainingAmount}</span>
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="px-4 pb-4">
            <button
              onClick={() => {
                handleClose();
                onConfirm();
              }}
              className="w-full py-2 sm:py-3 rounded-md text-xs sm:text-sm font-semibold text-white transition-colors"
              style={{ backgroundColor: themeColors.button }}
            >
              Find Partner
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

export default PaymentMethodModal;
