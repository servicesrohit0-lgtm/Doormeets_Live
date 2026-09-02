import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiPercent, FiChevronDown } from 'react-icons/fi';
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

  // Which source's drill-down is open, if any: 'credit' | 'vendor_withheld' | 'gst' | 'parts'.
  // 'credit' pulls from the credit-purchase history endpoint (its rows aren't bookings at all).
  // The other three all come from VendorBill rows tied to a booking, so they share one fetch via
  // the same earnings-breakdown endpoint the "Tax Earnings" tab uses, filtered by taxType.
  const [openSource, setOpenSource] = useState(null);
  const [creditRows, setCreditRows] = useState([]);
  const [creditLoading, setCreditLoading] = useState(false);
  const [bookingRows, setBookingRows] = useState({}); // keyed by source: vendor_withheld | gst | parts
  const [bookingRowsLoading, setBookingRowsLoading] = useState(false);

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

  const toggleCreditSource = async () => {
    if (openSource === 'credit') {
      setOpenSource(null);
      return;
    }
    setOpenSource('credit');
    if (creditRows.length > 0) return; // already fetched once this visit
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

  const toggleBookingSource = async (source) => {
    if (openSource === source) {
      setOpenSource(null);
      return;
    }
    setOpenSource(source);
    if (bookingRows[source]) return; // already fetched once this visit
    try {
      setBookingRowsLoading(true);
      const res = await adminTransactionService.getEarningsBreakdown({ taxType: source, limit: 50 });
      if (res.success) {
        setBookingRows(prev => ({ ...prev, [source]: res.data }));
      }
    } catch (err) {
      console.error('Error fetching GST source breakdown:', err);
      toast.error('Failed to load GST source details');
    } finally {
      setBookingRowsLoading(false);
    }
  };

  const SOURCE_AMOUNT_FIELD = {
    vendor_withheld: (row) => (row.vendorSgstAmount || 0) + (row.vendorCgstAmount || 0),
    gst: (row) => row.platformGstAmount || 0,
    parts: (row) => row.partsGstAmount || 0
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
            <div
              onClick={() => toggleBookingSource('vendor_withheld')}
              className={`bg-white p-4 rounded-xl shadow-sm border flex items-center justify-between cursor-pointer hover:shadow-md transition-all ${openSource === 'vendor_withheld' ? 'border-red-300 ring-1 ring-red-200' : 'border-gray-100 hover:border-red-300'}`}
            >
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider flex items-center gap-1">
                  Vendor Tax Withheld
                  <FiChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${openSource === 'vendor_withheld' ? 'rotate-180' : ''}`} />
                </p>
                <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.vendorTaxWithheld)}</h3>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">Vendor's own SGST+CGST — held for remittance, not platform profit</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-red-100 flex items-center justify-center text-red-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
            <div
              onClick={() => toggleBookingSource('gst')}
              className={`bg-white p-4 rounded-xl shadow-sm border flex items-center justify-between cursor-pointer hover:shadow-md transition-all ${openSource === 'gst' ? 'border-orange-300 ring-1 ring-orange-200' : 'border-gray-100 hover:border-orange-300'}`}
            >
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider flex items-center gap-1">
                  Platform Margin GST
                  <FiChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${openSource === 'gst' ? 'rotate-180' : ''}`} />
                </p>
                <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.platformMarginGst)}</h3>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">Admin's own GST liability on its margin</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
            <div
              onClick={() => toggleBookingSource('parts')}
              className={`bg-white p-4 rounded-xl shadow-sm border flex items-center justify-between cursor-pointer hover:shadow-md transition-all ${openSource === 'parts' ? 'border-purple-300 ring-1 ring-purple-200' : 'border-gray-100 hover:border-purple-300'}`}
            >
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider flex items-center gap-1">
                  Parts GST
                  <FiChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${openSource === 'parts' ? 'rotate-180' : ''}`} />
                </p>
                <h3 className="text-xl font-bold text-gray-800 mt-1">{formatCurrency(gstOverview.partsGst)}</h3>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">On vendor-added parts/custom items — kept fully by admin</p>
              </div>
              <div className="h-10 w-10 rounded-full bg-purple-100 flex items-center justify-center text-purple-600 shrink-0">
                <FiPercent className="w-5 h-5" />
              </div>
            </div>
            <div
              onClick={toggleCreditSource}
              className={`bg-white p-4 rounded-xl shadow-sm border flex items-center justify-between cursor-pointer hover:shadow-md transition-all ${openSource === 'credit' ? 'border-amber-300 ring-1 ring-amber-200' : 'border-gray-100 hover:border-amber-300'}`}
            >
              <div>
                <p className="text-gray-500 text-xs font-medium uppercase tracking-wider flex items-center gap-1">
                  Credit Purchase GST
                  <FiChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${openSource === 'credit' ? 'rotate-180' : ''}`} />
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

        {/* Credit Purchase GST source list — every purchase that contributed to that card's
            total, same data the Credit Purchase History table on Settings → Credit Packages
            shows (GET /admin/credit-packages/history), expanding inline right below the cards
            instead of a popup. */}
        <AnimatePresence>
          {openSource === 'credit' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="mt-4 border-t border-dashed border-gray-200 pt-4">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                  Where Credit Purchase GST came from
                </p>
                <div className="overflow-x-auto border border-gray-100 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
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
                {!creditLoading && creditRows.length > 0 && (
                  <p className="text-[11px] text-gray-400 mt-2">
                    {creditRows.length} of the most recent purchases shown — full list under Settings → Credit Packages.
                  </p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Vendor Tax Withheld / Platform Margin GST / Parts GST drill-down — every completed
            booking that contributed to that card's total, same per-booking rows the "Tax
            Earnings" tab's table shows, filtered to just this source. */}
        <AnimatePresence>
          {['vendor_withheld', 'gst', 'parts'].includes(openSource) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="mt-4 border-t border-dashed border-gray-200 pt-4">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                  Where {openSource === 'vendor_withheld' ? 'Vendor Tax Withheld' : openSource === 'gst' ? 'Platform Margin GST' : 'Parts GST'} came from
                </p>
                <div className="overflow-x-auto border border-gray-100 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                        <th className="p-3">Booking</th>
                        <th className="p-3">Vendor</th>
                        <th className="p-3">Service</th>
                        <th className="p-3">GST</th>
                        <th className="p-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {bookingRowsLoading ? (
                        <tr><td colSpan="5" className="p-8 text-center text-gray-500">
                          <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600 mx-auto"></div>
                        </td></tr>
                      ) : !bookingRows[openSource] || bookingRows[openSource].length === 0 ? (
                        <tr><td colSpan="5" className="p-8 text-center text-gray-500">No bookings contributed to this yet.</td></tr>
                      ) : (
                        bookingRows[openSource].map(row => (
                          <tr key={row._id} className="hover:bg-gray-50 transition-colors text-sm">
                            <td className="p-3 font-semibold text-gray-800">#{row.bookingNumber}</td>
                            <td className="p-3">
                              <p className="font-medium text-gray-700">{row.vendor?.businessName || row.vendor?.name || '—'}</p>
                            </td>
                            <td className="p-3 text-gray-600 text-xs">{row.serviceName}</td>
                            <td className="p-3 font-semibold text-gray-800">
                              {formatCurrency(SOURCE_AMOUNT_FIELD[openSource](row))}
                            </td>
                            <td className="p-3 text-gray-500 text-xs">{formatDate(row.createdAt)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {!bookingRowsLoading && bookingRows[openSource]?.length > 0 && (
                  <p className="text-[11px] text-gray-400 mt-2">
                    {bookingRows[openSource].length} of the most recent contributing bookings shown — full, searchable list under the "Tax Earnings" tab.
                  </p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
};

export default GstOverview;
