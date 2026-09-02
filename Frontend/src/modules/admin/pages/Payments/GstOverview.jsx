import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FiPercent, FiX, FiExternalLink } from 'react-icons/fi';
import { adminTransactionService } from '../../../../services/adminTransactionService';
import api from '../../../../services/api';
import toast from 'react-hot-toast';

const formatCurrency = (amount) => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0
  }).format(amount || 0);
};

const formatDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Platform-wide GST, one card per source, plus a grand total — its own sidebar page (Payments →
 * GST Overview) so admin doesn't have to open Tax Earnings and scroll down to find it. Same data
 * (adminTransactionService.getGstOverview, backed by controllers/adminControllers/
 * adminTransactionController.js#getGstOverview) and same card as the one embedded under the Tax
 * Earnings tab in PaymentOverview.jsx — both read from the same endpoint, so they can never
 * disagree.
 */
const GstOverview = () => {
  const [gstOverview, setGstOverview] = useState(null);
  const [loading, setLoading] = useState(true);

  // Which source's drill-down modal is open, if any. Only 'credit' is wired up so far — it's
  // the one source whose contributing transactions aren't bookings (Vendor Tax Withheld/
  // Platform Margin GST/Parts GST all come from VendorBill rows tied to a booking, already
  // browsable via the "Tax Earnings" tab's per-booking table; credit purchases have no
  // equivalent list anywhere else on this page).
  const [openSource, setOpenSource] = useState(null);
  const [creditRows, setCreditRows] = useState([]);
  const [creditLoading, setCreditLoading] = useState(false);

  useEffect(() => {
    fetchGstOverview();
  }, []);

  const fetchGstOverview = async () => {
    try {
      setLoading(true);
      const res = await adminTransactionService.getGstOverview();
      if (res.success) {
        setGstOverview(res.data);
      }
    } catch (err) {
      console.error('Error fetching GST overview:', err);
      toast.error('Failed to load GST overview');
    } finally {
      setLoading(false);
    }
  };

  const openCreditSource = async () => {
    setOpenSource('credit');
    try {
      setCreditLoading(true);
      const res = await api.get('/admin/credit-packages/history', { params: { limit: 50 } });
      if (res.data.success) {
        setCreditRows(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching credit purchase source:', err);
      toast.error('Failed to load credit purchase details');
    } finally {
      setCreditLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5">
        <div className="mb-4">
          <h3 className="text-sm font-bold text-gray-800">GST Overview</h3>
          <p className="text-xs text-gray-500 mt-0.5">Every GST-bearing source on the platform, and what each one has collected so far — click a card to see exactly where it came from</p>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : !gstOverview ? (
          <p className="text-sm text-gray-500 py-8 text-center">Failed to load GST overview.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider">Vendor Tax Withheld</p>
                <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.vendorTaxWithheld)}</h3>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">Vendor's own SGST+CGST — held for remittance, not platform profit</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-red-100 flex items-center justify-center text-red-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider">Platform Margin GST</p>
                <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.platformMarginGst)}</h3>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">Admin's own GST liability on its margin</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider">Parts GST</p>
                <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.partsGst)}</h3>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">On vendor-added parts/custom items — kept fully by admin</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-purple-100 flex items-center justify-center text-purple-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
            <div
              onClick={openCreditSource}
              className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between cursor-pointer hover:shadow-md hover:border-amber-300 transition-all"
            >
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider flex items-center gap-1">
                  Credit Purchase GST <FiExternalLink className="w-3 h-3 text-gray-400" />
                </p>
                <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.creditPurchaseGst)}</h3>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">Vendors buying credit packages — click to see which ones</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border-2 border-blue-200 flex items-center justify-between">
              <div>
                <p className="text-blue-600 text-xs font-bold uppercase tracking-wider">Overall GST</p>
                <h3 className="text-xl font-bold text-blue-700 mt-1">{formatCurrency(gstOverview.overallGst)}</h3>
                <p className="text-[10px] text-blue-400 mt-1 leading-snug">Sum of all four sources — the platform's full GST footprint</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Credit Purchase GST source drill-down — every purchase that contributed to that card's
          total, same data the Credit Purchase History table on Settings → Credit Packages shows
          (GET /admin/credit-packages/history), just surfaced right where the question comes up. */}
      {openSource === 'credit' && (
        <div className="fixed inset-0 bg-black/50 z-[99999] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between p-5 border-b border-gray-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600">
                  <FiPercent className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-800">Where Credit Purchase GST came from</h3>
                  <p className="text-xs text-gray-400">Every vendor credit package purchase that collected GST</p>
                </div>
              </div>
              <button
                onClick={() => setOpenSource(null)}
                className="text-gray-400 hover:text-gray-600 transition-colors p-1.5 hover:bg-gray-100 rounded-lg"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-gray-50">
                  <tr className="border-b border-gray-100 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                    <th className="p-3">Vendor</th>
                    <th className="p-3">Package</th>
                    <th className="p-3">Credits</th>
                    <th className="p-3">Base Price</th>
                    <th className="p-3">GST</th>
                    <th className="p-3">Total Paid</th>
                    <th className="p-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {creditLoading ? (
                    <tr><td colSpan="7" className="p-8 text-center text-gray-500">
                      <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600 mx-auto"></div>
                    </td></tr>
                  ) : creditRows.length === 0 ? (
                    <tr><td colSpan="7" className="p-8 text-center text-gray-500">No credit purchases yet.</td></tr>
                  ) : (
                    creditRows.map(tx => (
                      <tr key={tx._id} className="hover:bg-gray-50 transition-colors text-sm">
                        <td className="p-3">
                          <p className="font-semibold text-gray-800">{tx.vendorId?.businessName || tx.vendorId?.name || '—'}</p>
                          <p className="text-xs text-gray-400">{tx.vendorId?.phone || ''}</p>
                        </td>
                        <td className="p-3 text-gray-700">{tx.paymentDetails?.packageId?.name || '—'}</td>
                        <td className="p-3 font-bold text-blue-600">{tx.amount}</td>
                        <td className="p-3 text-gray-700">{formatCurrency(tx.basePrice)}</td>
                        <td className="p-3">
                          <span className="font-semibold text-amber-700">{formatCurrency(tx.gstAmount)}</span>
                          {tx.gstPercentage > 0 && <span className="text-[10px] text-gray-400 ml-1">({tx.gstPercentage}%)</span>}
                        </td>
                        <td className="p-3 font-bold text-gray-900">{formatCurrency(tx.totalPaid || tx.amount * 10)}</td>
                        <td className="p-3 text-gray-500 text-xs">{formatDate(tx.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-4 border-t border-gray-100 flex justify-between items-center shrink-0 bg-gray-50 rounded-b-2xl">
              <span className="text-xs text-gray-500">
                {creditRows.length} of the most recent purchases shown — full list under Settings → Credit Packages.
              </span>
              <button
                onClick={() => setOpenSource(null)}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold hover:bg-gray-200 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export default GstOverview;
