import React, { useEffect, useMemo, useState } from 'react';
import { FiDollarSign, FiUser, FiBriefcase, FiCheckCircle, FiAlertCircle, FiChevronDown, FiClock } from 'react-icons/fi';
import { adminTransactionService } from '../../../../services/adminTransactionService';
import { formatCurrency } from '../../utils/adminHelpers';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sum = (rows, pick) => round2(rows.reduce((s, r) => s + (Number(pick(r)) || 0), 0));

// Plain-English label for each ledger row shown in the timeline.
const EVENT_LABELS = {
  payment: 'Customer paid online',
  online_collection: 'Online payment recorded against vendor',
  cash_collection: 'Vendor collected cash — admin share due',
  earnings_credit: 'Earnings credited to vendor wallet',
  booking_acceptance: 'Lead acceptance fee taken from vendor',
  lead_freeze: 'Lead fee frozen from vendor (held, not income)',
  lead_unfreeze: 'Lead fee returned to vendor',
  credit: 'Loyalty points given to customer',
  refund: 'Refund'
};

// 'debit' is reused for both a wallet-balance payment and a loyalty-points redemption —
// paymentMethod/metadata is what tells them apart (see userBookingController.js).
const isLoyaltyRow = (t) => t.type === 'debit' && t.metadata?.type === 'loyalty_points';
const labelFor = (t, vendorQr = false) => {
  if (t.type === 'debit') {
    if (isLoyaltyRow(t)) return 'Loyalty points redeemed by customer';
    if (t.paymentMethod === 'wallet') return 'Customer paid from wallet balance';
  }
  if (t.type === 'cash_collection' && vendorQr) return 'Vendor QR payment recorded — admin share due';
  return EVENT_LABELS[t.type] || t.type;
};
// A loyalty row's `amount` is a point count, not ₹ — every other row's `amount` is ₹.
const valueFor = (t) => (isLoyaltyRow(t) ? `${t.amount} pts` : formatCurrency(t.amount));

const formatWhen = (d) =>
  new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Where every rupee of one booking actually went — read straight from that booking's ledger
 * (Transaction rows), so it's the same source the vendor's wallet uses and can't drift from it.
 * Works for all three ways a booking can be paid: fully online, fully cash, or a mix (e.g. an
 * online booking with a cash add-on).
 */
const PaymentTrail = ({ booking }) => {
  const [txs, setTxs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showTimeline, setShowTimeline] = useState(false);

  useEffect(() => {
    if (!booking?._id || !booking?.bookingNumber) return undefined;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        // Search matches on booking number; the result can include other bookings whose number
        // merely contains it, so keep only this booking's own rows.
        const res = await adminTransactionService.getAllTransactions({
          search: booking.bookingNumber,
          limit: 100,
          page: 1
        });
        if (cancelled) return;
        const mine = (res?.data || []).filter(
          (t) => String(t.bookingId?._id || t.bookingId) === String(booking._id) && t.status !== 'failed'
        );
        setTxs(mine.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)));
      } catch (err) {
        console.error('Payment trail load failed:', err);
        if (!cancelled) setTxs([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [booking?._id, booking?.bookingNumber, booking?.status, booking?.paymentStatus, booking?.updatedAt]);

  const figures = useMemo(() => {
    const ofType = (type) => txs.filter((t) => t.type === type);
    const onlinePaid = sum(ofType('payment'), (t) => t.amount);
    // Wallet-balance payment (full payment via processWalletPayment, or the partial amount
    // applied at booking creation up to Settings.maxWalletUsagePercentage) — both log a
    // type:'debit', paymentMethod:'wallet' row against this bookingId.
    const walletPaid = sum(
      ofType('debit').filter((t) => t.paymentMethod === 'wallet'),
      (t) => t.amount
    );
    // Loyalty points redeemed as a discount — logged as amount = points (not ₹), converted here
    // using the same 1-point-per-metadata assumption the row's own amount already encodes as ₹
    // via loyaltyDiscountAmount on the booking, so we read that instead of the point count.
    const loyaltyRedeemed = ofType('debit').some((t) => t.metadata?.type === 'loyalty_points');
    const cashRows = ofType('cash_collection');
    // A cash row's metadata carries how much cash the vendor actually took (whole job, or an
    // add-on's amount) — its own `amount` is only the admin's share of that.
    const cashCollected = sum(cashRows, (t) => t.metadata?.totalCashCollected ?? t.metadata?.addonAmount ?? 0);
    const adminDue = sum(cashRows, (t) => t.amount);
    const vendorEarned = sum(ofType('earnings_credit'), (t) => t.amount);
    const leadFee = sum(ofType('booking_acceptance'), (t) => t.amount);
    const refunded = sum(ofType('refund').filter((t) => t.userId), (t) => t.amount);
    return {
      onlinePaid,
      walletPaid,
      loyaltyRedeemed,
      cashCollected,
      adminDue,
      vendorEarned,
      leadFee,
      refunded,
      totalPaid: round2(onlinePaid + walletPaid + cashCollected)
    };
  }, [txs]);

  const vendorName = booking.vendorId?.businessName || booking.vendorId?.name || 'Vendor';
  const isVendorQr = String(booking.paymentMethod || '').toLowerCase() === 'vendor_qr' || booking.vendorQrPayment?.status === 'verified';
  const modeParts = [
    figures.onlinePaid > 0 && 'Online',
    figures.walletPaid > 0 && 'Wallet',
    figures.cashCollected > 0 && (isVendorQr ? 'Vendor QR' : 'Cash')
  ].filter(Boolean);
  const mode = modeParts.length ? modeParts.join(' + ') : null;
  const settled = ['completed'].includes(String(booking.status).toLowerCase());
  const platformProfit = booking.platformProfit ?? null;

  const Row = ({ label, sub, value, tone = 'text-gray-900', strong = false }) => (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className={`text-xs ${strong ? 'font-bold text-gray-800' : 'font-medium text-gray-600'}`}>{label}</p>
        {sub && <p className="text-[10px] text-gray-400 leading-snug">{sub}</p>}
      </div>
      <p className={`text-sm tabular-nums shrink-0 ${strong ? 'font-extrabold' : 'font-semibold'} ${tone}`}>{value}</p>
    </div>
  );

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
          <FiDollarSign className="text-emerald-600" /> Payment &amp; Settlement Trail
        </h3>
        {mode && (
          <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
            {mode}
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-10 flex justify-center">
          <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : txs.length === 0 ? (
        <p className="text-xs text-gray-400 text-center py-8 px-5">No payment has been recorded for this booking yet.</p>
      ) : (
        <div className="p-5 space-y-4">
          {/* 1. Customer paid */}
          <section>
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5 mb-1">
              <FiUser className="w-3 h-3" /> Customer paid
            </p>
            <div className="divide-y divide-gray-50">
              <Row label="Paid online" sub="Received by the platform (Razorpay)" value={formatCurrency(figures.onlinePaid)} tone={figures.onlinePaid ? 'text-blue-700' : 'text-gray-300'} />
              <Row label="Paid from wallet" sub="Deducted from customer's wallet balance" value={formatCurrency(figures.walletPaid)} tone={figures.walletPaid ? 'text-purple-700' : 'text-gray-300'} />
              <Row label={isVendorQr ? 'Paid via vendor QR' : 'Paid in cash'} sub={isVendorQr ? `Transferred directly to ${vendorName}; UTR verified by admin` : `Handed to ${vendorName}`} value={formatCurrency(figures.cashCollected)} tone={figures.cashCollected ? 'text-amber-700' : 'text-gray-300'} />
            </div>
            <div className="flex items-center justify-between mt-1 pt-2 border-t border-gray-200">
              <p className="text-xs font-bold text-gray-800">Total paid by customer</p>
              <p className="text-base font-extrabold text-gray-900 tabular-nums">{formatCurrency(figures.totalPaid)}</p>
            </div>
            {figures.loyaltyRedeemed && (
              <p className="text-[10px] text-gray-400 mt-1">Loyalty points were also redeemed as a discount on this booking (shown in the pricing card above).</p>
            )}
          </section>

          {/* 2. Vendor */}
          <section className="rounded-lg bg-emerald-50/50 border border-emerald-100 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5 mb-1">
              <FiBriefcase className="w-3 h-3" /> {vendorName}
            </p>
            <div className="divide-y divide-emerald-100/60">
              <Row
                label={figures.cashCollected > 0 ? 'Vendor earning (from cash)' : 'Earning credited to wallet'}
                sub={figures.cashCollected > 0 ? "Kept from the cash in hand — not added to the vendor's wallet" : "Already added to the vendor's wallet"}
                value={formatCurrency(figures.vendorEarned)} tone="text-emerald-700" strong />
              {figures.cashCollected > 0 && (
                <Row label={isVendorQr ? 'Vendor QR amount received' : 'Cash held by vendor'} sub={isVendorQr ? 'Transferred by customer directly to vendor' : 'Collected from the customer on the spot'} value={formatCurrency(figures.cashCollected)} tone="text-amber-700" />
              )}
              {figures.leadFee > 0 && (
                <Row label="Lead fee paid to admin" sub="Taken from the vendor's credits when they accepted" value={formatCurrency(figures.leadFee)} tone="text-gray-700" />
              )}
            </div>
          </section>

          {/* 3. What admin still has to collect / has kept */}
          {figures.adminDue > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-3">
              <span className="h-8 w-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <FiAlertCircle className="w-4 h-4" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-amber-900">Admin to collect from vendor</p>
                <p className="text-[11px] text-amber-800/80 leading-snug mt-0.5">
                  {vendorName} {isVendorQr ? 'received' : 'took'} {formatCurrency(figures.cashCollected)} {isVendorQr ? 'through their QR' : 'in cash'} and keeps their own earning; this is the platform&apos;s share and is added to the vendor&apos;s COD dues.
                </p>
              </div>
              <p className="text-lg font-extrabold text-amber-900 tabular-nums shrink-0">{formatCurrency(figures.adminDue)}</p>
            </div>
          ) : (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 flex items-center gap-3">
              <span className="h-8 w-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <FiCheckCircle className="w-4 h-4" />
              </span>
              <p className="text-xs font-semibold text-emerald-900">
                {settled ? 'Nothing to collect from the vendor — everything was paid online and settled.' : 'No cash is due from the vendor so far.'}
              </p>
            </div>
          )}

          {platformProfit !== null && settled && (
            <div className="flex items-center justify-between rounded-lg bg-indigo-50/60 border border-indigo-100 px-3.5 py-2.5">
              <div>
                <p className="text-xs font-bold text-indigo-900">Platform profit on this booking</p>
                <p className="text-[10px] text-indigo-500">After GST on margin{Number(booking.promoDiscountAmount) > 0 ? ' and the promo share' : ''}</p>
              </div>
              <p className="text-base font-extrabold text-indigo-800 tabular-nums">{formatCurrency(platformProfit)}</p>
            </div>
          )}

          {figures.refunded > 0 && (
            <p className="text-[11px] text-rose-600 font-medium">Refunded to customer: {formatCurrency(figures.refunded)}</p>
          )}

          {/* Ledger timeline */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowTimeline((v) => !v)}
              className="w-full flex items-center justify-between text-[11px] font-semibold text-gray-500 hover:text-gray-700 cursor-pointer"
            >
              <span className="flex items-center gap-1.5"><FiClock className="w-3 h-3" /> Step-by-step ledger ({txs.length})</span>
              <FiChevronDown className={`w-3.5 h-3.5 transition-transform ${showTimeline ? 'rotate-180' : ''}`} />
            </button>
            {showTimeline && (
              <ol className="mt-2 space-y-2 border-l-2 border-gray-100 ml-1.5 pl-4">
                {txs.map((t) => (
                  <li key={t._id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-blue-400" />
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-gray-700">{labelFor(t, isVendorQr)}</p>
                        <p className="text-[10px] text-gray-400">{formatWhen(t.createdAt)}</p>
                      </div>
                      <p className="text-xs font-bold text-gray-800 tabular-nums shrink-0">{valueFor(t)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PaymentTrail;
