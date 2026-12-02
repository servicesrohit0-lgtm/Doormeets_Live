import React, { useEffect, useState } from 'react';
import { FiLoader } from 'react-icons/fi';
import { getPaintingRevenue } from '../../../../services/adminDashboardService';

/**
 * Admin dashboard: painting revenue (the painting work) and, month by month, painting + every other booking added up.
 *   painting revenue = value of the painting jobs completed in that month
 *   other bookings   = completed, paid bookings of the month (the survey fee included)
 */
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

const Stat = ({ label, value, hint, tone = 'text-gray-900' }) => (
  <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
    <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{label}</p>
    <p className={`mt-1 text-xl font-extrabold ${tone}`}>{value}</p>
    {hint ? <p className="mt-0.5 text-[11px] text-gray-500">{hint}</p> : null}
  </div>
);

const PaintingRevenue = () => {
  const [months, setMonths] = useState(12);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getPaintingRevenue({ months })
      .then((r) => { if (alive) { setData(r.data); setError(''); } })
      .catch(() => { if (alive) setError('Could not load the painting revenue.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [months]);

  const p = data?.painting;
  const monthly = data?.monthly || [];
  const top = Math.max(1, ...monthly.map((m) => m.total));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-gray-800">Painting Revenue</h2>
          <p className="text-xs text-gray-500">The painting work (completed jobs), and the month total with every other booking added</p>
        </div>
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
          {[6, 12, 24].map((m) => (
            <button key={m} type="button" onClick={() => setMonths(m)} className={`px-3 py-1.5 rounded-md text-xs font-bold ${months === m ? 'bg-gray-900 text-white' : 'text-gray-500 hover:bg-gray-50'}`}>{m} months</button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <p className="flex items-center gap-2 text-sm text-gray-500"><FiLoader className="animate-spin" /> Loading…</p>
      ) : error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="This month · painting" value={inr(data.thisMonth.painting)} hint={`${data.thisMonth.paintingJobs || 0} job${data.thisMonth.paintingJobs === 1 ? '' : 's'} completed`} tone="text-[#B33A35]" />
            <Stat label="This month · total" value={inr(data.thisMonth.total)} hint={`painting ${inr(data.thisMonth.painting)} + other ${inr(data.thisMonth.otherBookings)}`} />
            <Stat label="Painting revenue · all time" value={inr(p.completedValue)} hint={`${p.completedJobs} completed job${p.completedJobs === 1 ? '' : 's'}`} tone="text-[#B33A35]" />
            <Stat label="In progress" value={inr(p.inProgressValue)} hint="jobs not completed yet" />
            <Stat label="Collected from customers" value={inr(p.collected)} hint={`online ${inr(p.collectedOnline)} · cash ${inr(p.collectedCash)}`} tone="text-emerald-700" />
            <Stat label="Still to collect" value={inr(p.toCollect)} hint="advance / balance not paid yet" tone="text-amber-700" />
            <Stat label="Platform profit" value={inr(p.platformProfit)} hint="from settled jobs, after GST" tone="text-blue-700" />
            <Stat label="Vendor payouts" value={inr(p.vendorPayouts)} hint={`${p.materialPaid ? `+ material ${inr(p.materialPaid)} · ` : ''}wallet ${inr(p.paidToWallet)} · cash kept ${inr(p.cashKept)}${p.adminDue ? ` · due to admin ${inr(p.adminDue)}` : ''}`} />
          </div>

          <div className="rounded-xl border border-gray-100 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
              <p className="text-sm font-bold text-gray-800">Month-wise revenue</p>
              <p className="flex items-center gap-3 text-[11px] font-semibold text-gray-500">
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#B33A35]" /> Painting</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-blue-500" /> Other bookings</span>
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] font-bold uppercase tracking-wide text-gray-400">
                    <th className="px-4 py-2">Month</th><th className="px-4 py-2 text-right">Painting</th><th className="px-4 py-2 text-right">Other bookings</th><th className="px-4 py-2 text-right">Total</th><th className="px-4 py-2 min-w-[160px]" />
                  </tr>
                </thead>
                <tbody>
                  {[...monthly].reverse().map((m) => (
                    <tr key={m.month} className="border-t border-gray-50">
                      <td className="px-4 py-2.5 font-semibold text-gray-800">{m.label}</td>
                      <td className="px-4 py-2.5 text-right text-gray-700">{inr(m.painting)}{m.paintingJobs ? <span className="ml-1 text-[10px] text-gray-400">({m.paintingJobs})</span> : null}</td>
                      <td className="px-4 py-2.5 text-right text-gray-700">{inr(m.otherBookings)}{m.otherCount ? <span className="ml-1 text-[10px] text-gray-400">({m.otherCount})</span> : null}</td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-gray-900">{inr(m.total)}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-gray-100" title={`${m.label}: ${inr(m.total)}`}>
                          <div className="h-full bg-[#B33A35]" style={{ width: `${(m.painting / top) * 100}%` }} />
                          <div className="h-full bg-blue-500" style={{ width: `${(m.otherBookings / top) * 100}%` }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-gray-200 bg-gray-50 font-extrabold text-gray-900">
                    <td className="px-4 py-2.5">Last {data.months} months</td>
                    <td className="px-4 py-2.5 text-right">{inr(data.periodTotals.painting)}</td>
                    <td className="px-4 py-2.5 text-right">{inr(data.periodTotals.otherBookings)}</td>
                    <td className="px-4 py-2.5 text-right">{inr(data.periodTotals.total)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
};

export default PaintingRevenue;
