import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiDownload, FiRefreshCw, FiPercent, FiLoader } from 'react-icons/fi';
import api from '../../../../services/api';

/**
 * Admin > Payments > TDS: only the TDS report.
 * Every rupee of TDS withheld from vendors (1% of the vendor's profit after SGST / CGST, taken on every booking and on
 * painting jobs), booking by booking or vendor by vendor, with CSV download for deposit and filing.
 */
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const istDay = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
const ymd = (d) => new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const monthStart = () => { const n = new Date(); return ymd(new Date(Date.UTC(n.getFullYear(), n.getMonth(), 1) - 5.5 * 3600 * 1000)); };

const TdsReport = () => {
  const [startDate, setStartDate] = useState(monthStart());
  const [endDate, setEndDate] = useState(ymd(new Date()));
  const [source, setSource] = useState('');
  const [view, setView] = useState('detail');
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  const params = useMemo(() => ({ startDate, endDate, ...(source ? { source } : {}), view }), [startDate, endDate, source, view]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await api.get('/admin/payments/tds', { params });
      setRows(res.data?.data || []); setTotals(res.data?.totals || null);
    } catch (e) {
      setError(e?.response?.data?.message || 'Could not load the TDS report.');
    } finally { setLoading(false); }
  }, [params]);
  useEffect(() => { load(); }, [load]);

  const download = async () => {
    setDownloading(true);
    try {
      const res = await api.get('/admin/payments/tds', { params: { ...params, format: 'csv' }, responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url; a.download = `tds_${view === 'vendor' ? 'vendor_wise' : view === 'service' ? 'service_wise' : 'register'}_${startDate}_to_${endDate}.csv`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a); window.URL.revokeObjectURL(url);
      toast.success('TDS report downloaded');
    } catch { setError('Could not download the report. Try again.'); }
    finally { setDownloading(false); }
  };

  const Card = ({ label, value, hint, tone = 'text-gray-900' }) => (
    <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
      <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-1 text-xl font-extrabold ${tone}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-gray-500">{hint}</p>}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><FiPercent /> TDS report</h1>
          <p className="mt-0.5 text-xs text-gray-500">TDS withheld from vendors: 1% of the vendor profit after SGST / CGST, on every booking and painting job. Dated by the day it was deducted.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
          <span className="text-xs text-gray-400">to</span>
          <input type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
          <button type="button" onClick={load} className="rounded-lg border border-gray-200 bg-white p-2.5 text-gray-600 hover:bg-gray-50" title="Refresh"><FiRefreshCw className={loading ? 'animate-spin' : ''} /></button>
          <button type="button" onClick={download} disabled={downloading || !rows.length} className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-black disabled:opacity-50">
            {downloading ? <FiLoader className="animate-spin" /> : <FiDownload />} Download CSV
          </button>
        </div>
      </div>

      {totals && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card label="Total TDS" value={inr(totals.totalTds)} hint={`${totals.entries} entr${totals.entries === 1 ? 'y' : 'ies'} · ${totals.vendors} vendor${totals.vendors === 1 ? '' : 's'}`} tone="text-[#B33A35]" />
          <Card label="Vendor profit (TDS base)" value={inr(totals.totalBase)} hint="the amount the TDS was cut from" />
          <Card label="From bookings" value={inr(totals.bySource?.Booking)} />
          <Card label="From painting jobs" value={inr(totals.bySource?.['Painting job'])} hint={totals.bySource?.Withdrawal ? `old withdrawal TDS ${inr(totals.bySource.Withdrawal)}` : ''} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
          {[['detail', 'Booking-wise'], ['service', 'Service-wise'], ['vendor', 'Vendor-wise']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setView(k)} className={`rounded-md px-3 py-1.5 text-xs font-bold ${view === k ? 'bg-gray-900 text-white' : 'text-gray-500 hover:bg-gray-50'}`}>{l}</button>
          ))}
        </div>
        <select value={source} onChange={(e) => setSource(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <option value="">All sources</option>
          <option value="booking">Bookings</option>
          <option value="painting">Painting jobs</option>
          <option value="withdrawal">Old withdrawals</option>
        </select>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}

      <div className="overflow-x-auto rounded-xl border border-gray-100 bg-white shadow-sm">
        {view === 'service' ? (
          <table className="w-full text-sm">
            <thead><tr className="bg-gray-50 text-left text-[11px] font-bold uppercase tracking-wide text-gray-500">
              <th className="px-4 py-3">Service</th><th className="px-4 py-3 text-right">Bookings</th><th className="px-4 py-3 text-right">Booking amount</th><th className="px-4 py-3 text-right">Vendor profit</th><th className="px-4 py-3 text-right">TDS</th>
            </tr></thead>
            <tbody>
              {rows.map((v, i) => (
                <tr key={i} className="border-t border-gray-50">
                  <td className="px-4 py-2.5 font-semibold text-gray-900">{v.service}</td>
                  <td className="px-4 py-2.5 text-right">{v.entries}</td>
                  <td className="px-4 py-2.5 text-right">{inr(v.bookingAmount)}</td>
                  <td className="px-4 py-2.5 text-right">{inr(v.tdsBase)}</td>
                  <td className="px-4 py-2.5 text-right font-bold text-gray-900">{inr(v.tds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : view === 'vendor' ? (
          <table className="w-full text-sm">
            <thead><tr className="bg-gray-50 text-left text-[11px] font-bold uppercase tracking-wide text-gray-500">
              <th className="px-4 py-3">Vendor</th><th className="px-4 py-3">PAN</th><th className="px-4 py-3 text-right">Entries</th><th className="px-4 py-3 text-right">Vendor profit</th><th className="px-4 py-3 text-right">TDS</th>
            </tr></thead>
            <tbody>
              {rows.map((v, i) => (
                <tr key={i} className="border-t border-gray-50">
                  <td className="px-4 py-2.5"><span className="font-semibold text-gray-900">{v.vendor}</span><span className="block text-[11px] text-gray-400">{v.vendorPhone}</span></td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-600">{v.vendorPan || 'null'}</td>
                  <td className="px-4 py-2.5 text-right">{v.entries}</td>
                  <td className="px-4 py-2.5 text-right">{inr(v.tdsBase)}</td>
                  <td className="px-4 py-2.5 text-right font-bold text-gray-900">{inr(v.tds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="bg-gray-50 text-left text-[11px] font-bold uppercase tracking-wide text-gray-500">
              <th className="px-4 py-3">Date</th><th className="px-4 py-3">Source</th><th className="px-4 py-3">Booking / Job</th><th className="px-4 py-3">Vendor</th><th className="px-4 py-3">PAN</th>
              <th className="px-4 py-3 text-right">Vendor profit</th><th className="px-4 py-3 text-right">Rate</th><th className="px-4 py-3 text-right">TDS</th><th className="px-4 py-3">Customer GST no.</th>
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-gray-50">
                  <td className="px-4 py-2.5 whitespace-nowrap text-gray-600">{r.date ? istDay(r.date) : '—'}</td>
                  <td className="px-4 py-2.5"><span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-600">{r.source}</span></td>
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold text-gray-800">{r.reference}</td>
                  <td className="px-4 py-2.5"><span className="font-semibold text-gray-900">{r.vendor}</span><span className="block text-[11px] text-gray-400">{r.vendorPhone}</span></td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-600">{r.vendorPan || 'null'}</td>
                  <td className="px-4 py-2.5 text-right">{inr(r.tdsBase)}</td>
                  <td className="px-4 py-2.5 text-right text-gray-500">{r.tdsRate}%</td>
                  <td className="px-4 py-2.5 text-right font-bold text-gray-900">{inr(r.tds)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-600">{r.customerGstNo || 'null'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!loading && rows.length === 0 && <p className="px-4 py-10 text-center text-sm text-gray-400">No TDS was withheld in this period.</p>}
        {loading && <p className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-gray-500"><FiLoader className="animate-spin" /> Loading…</p>}
      </div>
    </div>
  );
};

export default TdsReport;
