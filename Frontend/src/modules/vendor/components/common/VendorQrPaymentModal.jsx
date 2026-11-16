import React, { useEffect, useState } from 'react';
import { FiX, FiUploadCloud, FiCheckCircle } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import vendorWalletService from '../../../../services/vendorWalletService';

const VendorQrPaymentModal = ({ isOpen, bookingId, onClose, onSubmitted }) => {
  const [details, setDetails] = useState(null);
  const [utr, setUtr] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !bookingId) return;
    let active = true;
    setLoading(true);
    vendorWalletService.getVendorPaymentQr(bookingId)
      .then((result) => { if (active) setDetails(result.data); })
      .catch((error) => {
        if (active) {
          toast.error(error?.response?.data?.message || error?.message || 'Could not load vendor QR');
          onClose();
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isOpen, bookingId]);

  const submit = async (event) => {
    event.preventDefault();
    if (utr.trim().length < 6) return toast.error('Enter the UTR or transaction reference from the payment app');
    try {
      setSubmitting(true);
      const result = await vendorWalletService.submitVendorQrPayment(bookingId, utr.trim());
      toast.success(result.message || 'Payment sent for admin verification');
      onSubmitted?.();
      onClose();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not submit payment reference');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[11000] bg-black/60 flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div><h2 className="font-bold text-gray-900">Vendor UPI QR</h2><p className="text-xs text-gray-500">Customer scans this QR to pay the vendor</p></div>
          <button type="button" onClick={onClose} className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg"><FiX /></button>
        </div>
        <div className="p-5">
          {loading ? <p className="py-10 text-center text-sm text-gray-500">Loading QR…</p> : details && (
            <>
              <div className="text-center mb-3"><p className="text-xs text-gray-500">Pay {details.vendorName || 'vendor'}</p><p className="text-2xl font-black text-gray-900">₹{Number(details.amount || 0).toLocaleString('en-IN')}</p></div>
              <div className="mx-auto w-56 h-56 p-2 border rounded-xl bg-white"><img src={details.qrImageUrl} alt="Vendor UPI payment QR" className="w-full h-full object-contain" /></div>
              {details.claim?.status === 'pending' ? (
                <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800 flex gap-2"><FiUploadCloud className="shrink-0 mt-0.5" /> Submitted UTR {details.claim.utr}. Waiting for admin verification.</div>
              ) : details.claim?.status === 'rejected' ? (
                <p className="mt-3 text-xs text-red-600">Previous payment was rejected: {details.claim.rejectionReason}. Submit the correct UTR after checking the payment.</p>
              ) : null}
              {details.claim?.status !== 'pending' && (
                <form onSubmit={submit} className="mt-4 space-y-3">
                  <label className="block text-xs font-semibold text-gray-700">Payment UTR / transaction reference
                    <input value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={40} className="mt-1 w-full border rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500" placeholder="Enter reference after customer pays" />
                  </label>
                  <p className="text-[11px] text-gray-500">Admin will verify the UTR before the booking is marked paid. Do not submit before payment is received.</p>
                  <button disabled={submitting} className="w-full rounded-lg bg-emerald-600 text-white font-bold py-2.5 disabled:opacity-50 flex items-center justify-center gap-2"><FiCheckCircle />{submitting ? 'Submitting…' : 'Submit for verification'}</button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default VendorQrPaymentModal;
