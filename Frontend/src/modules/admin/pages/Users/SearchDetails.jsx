import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiSearch, FiPhone, FiMessageSquare, FiCalendar, FiShoppingBag, FiClock, FiUser, FiBriefcase } from 'react-icons/fi';
import PersonTickets from './PersonTickets';
import IvrCallButton from '../../components/IvrCallButton';
import adminCrmService from '../../../../services/adminCrmService';

const dateTime = (value) => value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const money = (value) => value == null ? '—' : `INR ${Number(value).toLocaleString('en-IN')}`;
const statusClass = (status) => status === 'completed' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700';

const SearchDetails = () => {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [searchedPhone, setSearchedPhone] = useState('');
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState({});
  const [error, setError] = useState('');

  const search = async (event) => {
    event.preventDefault();
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) { setError('Enter a valid 10-digit mobile number.'); return; }
    setLoading(true); setError(''); setSearched(true); setSearchedPhone(digits); setResults([]);
    try {
      const response = await adminCrmService.searchDetails(digits);
      setResults(response.data || []);
    } catch (err) {
      setError(err.message || 'Could not load the platform details.');
    } finally { setLoading(false); }
  };

  const loadMore = async (item, kind) => {
    const key = `${item.type}-${item.profile._id}-${kind}`;
    setLoadingMore((current) => ({ ...current, [key]: true }));
    setError('');
    try {
      const offsets = kind === 'bookings' ? { bookingsOffset: item.bookings.length } : { logsOffset: item.logs.length };
      const response = await adminCrmService.searchDetails(searchedPhone, offsets);
      const next = (response.data || []).find((row) => row.type === item.type && String(row.profile._id) === String(item.profile._id));
      if (!next) return;
      setResults((current) => current.map((row) => {
        if (row.type !== item.type || String(row.profile._id) !== String(item.profile._id)) return row;
        return kind === 'bookings'
          ? { ...row, bookings: [...row.bookings, ...next.bookings] }
          : { ...row, logs: [...row.logs, ...next.logs] };
      }));
    } catch (err) {
      setError(err.message || 'Could not load more history.');
    } finally { setLoadingMore((current) => ({ ...current, [key]: false })); }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-gray-900">Search Details</h1>
        <p className="mt-1 text-sm text-gray-500">Search by phone number to view a user or vendor profile, booking history, and support call logs.</p>
      </header>

      <form onSubmit={search} className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:flex-row">
        <label className="relative flex-1">
          <FiPhone className="absolute left-3 top-3.5 h-4 w-4 text-gray-400" />
          <input type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile number" maxLength={16}
            className="w-full rounded-lg border border-gray-200 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20" />
        </label>
        <button type="submit" disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          <FiSearch className="h-4 w-4" /> {loading ? 'Searching...' : 'Search details'}
        </button>
      </form>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {loading && <p className="py-8 text-center text-sm text-gray-500">Loading platform details...</p>}
      {!loading && searched && !error && results.length === 0 && <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">No user or vendor was found for this number.</div>}

      {!loading && results.map((item) => {
        const p = item.profile;
        const vendor = item.type === 'vendor';
        const address = vendor ? p.address?.fullAddress || [p.address?.addressLine1, p.address?.addressLine2, p.address?.city, p.address?.state, p.address?.pincode].filter(Boolean).join(', ') : (p.addresses || []).map((a) => [a.addressLine1, a.addressLine2, a.city, a.state, a.pincode].filter(Boolean).join(', ')).filter(Boolean).join(' · ');
        const bookingKey = `${item.type}-${p._id}-bookings`;
        const logsKey = `${item.type}-${p._id}-logs`;
        return (
          <article key={`${item.type}-${p._id}`} className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">{vendor ? <FiBriefcase /> : <FiUser />}</span>
                <div>
                  <h2 className="text-lg font-bold text-gray-900">{p.businessName || p.name || 'Unnamed'}</h2>
                  <p className="text-sm text-gray-500">{vendor ? 'Vendor' : 'User'} · {p.phone}{p.email ? ` · ${p.email}` : ''}</p>
                  <p className="mt-1 text-xs text-gray-400">Joined {dateTime(p.createdAt)}{address ? ` · ${address}` : ''}</p>
              {vendor && p.alternatePhone && <p className="mt-1 text-xs text-gray-400">Alternate phone: {p.alternatePhone}</p>}
                </div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${p.isActive === false ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>{p.isActive === false ? 'Inactive' : vendor ? (p.approvalStatus || 'Active') : 'Active'}</span>
                {!vendor && p.crm?.ivrAgentId?.number && p.isActive !== false && <IvrCallButton userId={p._id} agent={p.crm.ivrAgentId} />}
                <button
                  type="button"
                  onClick={() => navigate('/admin/support', { state: { newTicket: { recipientType: item.type, recipient: { _id: p._id, name: p.name || '', businessName: p.businessName || '', phone: p.phone || '', email: p.email || '' } } } })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                  title={`Open a support ticket for this ${vendor ? 'vendor' : 'user'}`}
                >
                  <FiMessageSquare className="h-3.5 w-3.5" /> Create ticket
                </button>
              </div>
            </div>

            <section className="grid gap-2 text-sm sm:grid-cols-2">
              <p><b className="text-gray-700">Support priority:</b> <span className="text-gray-600">{p.crm?.priority?.name || '—'}</span></p>
              <p><b className="text-gray-700">Next call:</b> <span className="text-gray-600">{dateTime(p.crm?.followUpDate)}</span></p>
              <p><b className="text-gray-700">Last call:</b> <span className="text-gray-600">{dateTime(p.crm?.lastContactedAt)}</span></p>
              <p><b className="text-gray-700">Zone:</b> <span className="text-gray-600">{p.crm?.zoneId?.name || (p.zoneIds || []).map((z) => z.name).filter(Boolean).join(', ') || '—'}</span></p>
              {!vendor && <p><b className="text-gray-700">Lead source:</b> <span className="text-gray-600">{p.crm?.leadSource?.name || '—'}</span></p>}
              {!vendor && <p><b className="text-gray-700">Loyalty points:</b> <span className="text-gray-600">{p.loyaltyPoints ?? '—'}</span></p>}
              {p.crm?.tags?.length > 0 && <p className="sm:col-span-2"><b className="text-gray-700">Tags:</b> <span className="text-gray-600">{p.crm.tags.map((t) => t.name || t).join(', ')}</span></p>}
              {!vendor && p.crm?.serviceRequirements?.length > 0 && <p className="sm:col-span-2"><b className="text-gray-700">Requested services:</b> <span className="text-gray-600">{p.crm.serviceRequirements.map((s) => s.title || s).join(', ')}</span></p>}
              {p.crm?.note && <p className="sm:col-span-2"><b className="text-gray-700">Support note:</b> <span className="whitespace-pre-wrap text-gray-600">{p.crm.note}</span></p>}
            </section>

            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">Total bookings</p><p className="mt-1 text-xl font-bold text-gray-900">{item.bookingCount}</p></div>
              {Object.entries(item.bookingStatusCounts || {}).map(([status, count]) => <div key={status} className="rounded-xl bg-gray-50 p-3"><p className="text-xs capitalize text-gray-500">{status.replace(/_/g, ' ')}</p><p className="mt-1 text-xl font-bold text-gray-900">{count}</p></div>)}
              <div className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">Support calls logged</p><p className="mt-1 text-xl font-bold text-gray-900">{item.callCount}</p></div>
              <div className="rounded-xl bg-indigo-50 p-3"><p className="text-xs text-indigo-600">Support tickets</p><p className="mt-1 text-xl font-bold text-indigo-900">{item.tickets?.total ?? 0}</p></div>
            </section>

            <PersonTickets tickets={item.tickets} type={item.type} />

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-bold text-gray-800"><FiShoppingBag /> Booking history ({item.bookingCount})</h3>
              {item.bookings.length === 0 ? <p className="text-sm text-gray-500">No bookings found.</p> : <div className="overflow-x-auto rounded-lg border border-gray-100"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-gray-50 text-xs uppercase text-gray-500"><tr><th className="px-3 py-2">Booking</th><th className="px-3 py-2">Service</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Created</th><th className="px-3 py-2">Scheduled</th></tr></thead><tbody>{item.bookings.map((b) => <tr key={b._id} className="border-t border-gray-100"><td className="px-3 py-2 font-semibold"><Link to={`/admin/bookings/${b._id}`} className="text-blue-600 hover:text-blue-800 hover:underline" title="Open this booking">{b.bookingNumber || b.shortReference || '—'}</Link></td><td className="px-3 py-2">{b.serviceName || b.serviceCategory || '—'}</td><td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${statusClass(b.status)}`}>{b.status}</span></td><td className="px-3 py-2">{money(b.finalAmount ?? b.totalAmount)}</td><td className="px-3 py-2">{dateTime(b.createdAt)}</td><td className="px-3 py-2">{dateTime(b.scheduledDate)}</td></tr>)}</tbody></table></div>}
              {item.bookings.length < item.bookingCount && <button type="button" onClick={() => loadMore(item, 'bookings')} disabled={loadingMore[bookingKey]} className="mt-3 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">{loadingMore[bookingKey] ? 'Loading...' : `Load more bookings (${item.bookings.length} of ${item.bookingCount})`}</button>}
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-bold text-gray-800"><FiClock /> Call & support logs ({item.logsTotal})</h3>
              {item.logs.length === 0 ? <p className="text-sm text-gray-500">No support logs found.</p> : <div className="space-y-2">{item.logs.map((log) => <div key={log._id} className="rounded-lg border border-gray-100 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold capitalize text-gray-800">{log.kind === 'call' ? 'Call logged' : `Support ${log.kind}`}</span><span className="flex items-center gap-1 text-xs text-gray-500"><FiCalendar /> {dateTime(log.calledAt || log.at)}</span></div><p className="mt-1 text-xs text-gray-500">By {log.by}</p>{log.changes?.length > 0 && <ul className="mt-2 space-y-1 text-xs text-gray-600">{log.changes.map((change, i) => <li key={`${change.field}-${i}`}><b>{change.label}:</b> {change.from || '—'} → {change.to || '—'}</li>)}</ul>}</div>)}</div>}
              {item.logs.length < item.logsTotal && <button type="button" onClick={() => loadMore(item, 'logs')} disabled={loadingMore[logsKey]} className="mt-3 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">{loadingMore[logsKey] ? 'Loading...' : `Load more logs (${item.logs.length} of ${item.logsTotal})`}</button>}
            </section>
          </article>
        );
      })}
    </div>
  );
};

export default SearchDetails;
