import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import { FiStar, FiCheckCircle, FiMapPin, FiSearch, FiDownload, FiChevronLeft, FiChevronRight, FiChevronDown, FiAward } from 'react-icons/fi';
import { getVendorLeaderboard } from '../../services/vendorService';
import { zoneService } from '../../../../services/catalogService';

const BRAND = '#b4332b';
const PAGE_SIZE = 10;
const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const initials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'V';

const Avatar = ({ vendor, size, ring }) => (
  <div
    className="rounded-full overflow-hidden flex items-center justify-center font-medium text-white flex-shrink-0"
    style={{ width: size, height: size, background: '#64748b', boxShadow: ring ? `0 0 0 3px #fff, 0 0 0 5px ${ring}` : undefined, fontSize: size / 3 }}
  >
    {vendor?.photo ? <img src={vendor.photo} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : initials(vendor?.name || vendor?.businessName)}
  </div>
);

// small rising line made from a vendor's own numbers (rating vs. completed jobs vs. reviews)
const Spark = ({ values }) => {
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - (v / max) * 24}`).join(' ');
  return (
    <svg viewBox="0 0 100 30" className="w-16 h-6" preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={BRAND} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
};

const Bar = ({ label, value, total, text }) => {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-[11px] text-gray-600 mb-1"><span>{label} : {pct}%</span><span className="font-medium">{text}</span></div>
      <div className="h-1 rounded-full bg-gray-200"><div className="h-1 rounded-full" style={{ width: `${pct}%`, background: BRAND }} /></div>
    </div>
  );
};

const Leaderboard = () => {
  const [zones, setZones] = useState([]);
  const [zoneId, setZoneId] = useState('all');
  const [sortBy, setSortBy] = useState('rating');
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);

  useEffect(() => {
    zoneService.getAll().then((res) => setZones(res.zones || res.data || [])).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getVendorLeaderboard({ zoneId, sortBy, limit: 100 });
      if (res.success) { setData(res.data || []); setSelectedId(null); setPage(1); }
    } catch {
      toast.error('Failed to load leaderboard');
    } finally {
      setLoading(false);
    }
  }, [zoneId, sortBy]);
  useEffect(() => { load(); }, [load]);

  const top3 = data.slice(0, 3);
  const maxJobs = Math.max(...data.map((v) => v.completedJobs), 1);
  const maxReviews = Math.max(...data.map((v) => v.totalReviews), 1);
  const selected = data.find((v) => v.vendorId === selectedId) || data[0] || null;
  const totals = useMemo(() => ({
    jobs: data.reduce((n, v) => n + v.completedJobs, 0),
    avg: data.length ? data.reduce((n, v) => n + v.rating, 0) / data.length : 0
  }), [data]);

  const q = search.trim().toLowerCase();
  const filtered = data.filter((v) => !q || `${v.name} ${v.businessName} ${v.zones.map((z) => z.name).join(' ')}`.toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const download = () => {
    const head = ['Rank', 'Name', 'Business', 'Zones', 'Rating', 'Reviews', 'Completed bookings'];
    const body = filtered.map((v) => [v.rank, v.name, v.businessName, v.zones.map((z) => z.name).join(' | '), v.rating.toFixed(1), v.totalReviews, v.completedJobs]);
    const csv = [head, ...body].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'vendor-leaderboard.csv'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const selectCls = 'appearance-none bg-white border border-gray-300 rounded-lg pl-4 pr-9 py-2 text-sm text-gray-700 outline-none focus:ring-2 focus:ring-gray-200';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-6 items-start">
      <div className="min-w-0 space-y-6">
        {/* header */}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-normal text-gray-800">Leaderboard for</h2>
          <div className="relative">
            <select value={zoneId} onChange={(e) => setZoneId(e.target.value)} className={selectCls}>
              <option value="all">All Zones</option>
              {zones.map((z) => <option key={z._id || z.id} value={z._id || z.id}>{z.name}</option>)}
            </select>
            <FiChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          </div>
          <div className="relative ml-auto">
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={selectCls}>
              <option value="rating">Rank by Rating</option>
              <option value="completedJobs">Rank by Completed Bookings</option>
            </select>
            <FiChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          </div>
        </div>

        {loading ? (
          <div className="text-gray-500 text-center py-20">Loading...</div>
        ) : data.length === 0 ? (
          <div className="bg-white border border-dashed border-gray-300 rounded-2xl text-gray-500 text-center py-20">No approved vendors {zoneId !== 'all' ? 'in this zone' : ''} yet.</div>
        ) : (
          <>
            {/* top 3 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {top3.map((v) => (
                <button key={v.vendorId} type="button" onClick={() => setSelectedId(v.vendorId)}
                  className="bg-white rounded-xl hover:border-gray-300 transition-colors text-center pt-4 px-4 pb-3 border border-gray-100">
                  <div className="flex justify-center"><Avatar vendor={v} size={56}  /></div>
                  <p className="mt-2 text-xs font-medium text-gray-900 truncate">{v.name || v.businessName}</p>
                  <p className="text-[10px] text-gray-500 truncate">{v.zones.map((z) => z.name).join(', ') || v.businessName || 'Vendor'}</p>
                  <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between">
                    <div className="text-right">
                      <p className="text-lg font-medium text-gray-800 leading-none">{v.completedJobs}</p>
                      <p className="text-[10px] text-gray-400 mt-1">Completed bookings</p>
                    </div>
                  </div>
                  <p className="mt-2 pt-2 border-t border-gray-100 text-base text-gray-800">{v.rank}<sup className="text-[10px]">{ordinal(v.rank)}</sup> <span className="text-sm">Rank</span></p>
                </button>
              ))}
            </div>

            {/* table */}
            <div className="bg-white rounded-xl border border-gray-200">
              <div className="flex flex-wrap items-center gap-4 px-4 py-3 border-b border-gray-200">
                <div className="relative w-56">
                  <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                  <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search here"
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-gray-300 rounded-md outline-none focus:ring-2 focus:ring-gray-200" />
                </div>
                <button type="button" onClick={download} className="flex items-center gap-1.5 text-xs text-gray-600 hover:text-gray-900"><FiDownload /> Download</button>
                <div className="ml-auto flex items-center gap-2 text-xs text-gray-600">
                  <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1 border border-gray-300 rounded disabled:opacity-40"><FiChevronLeft /></button>
                  Page <span className="px-2 py-0.5 border border-gray-300 rounded">{page}</span> of {pages}
                  <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="p-1 border border-gray-300 rounded disabled:opacity-40"><FiChevronRight /></button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-xs text-gray-700">
                  <thead>
                    <tr className="text-[11px] font-medium text-gray-800 border-b border-gray-200">
                      <th className="px-4 py-4 text-left">Rank</th>
                      <th className="px-2" />
                      <th className="px-4 text-left">NAME</th>
                      <th className="px-4 text-left">ZONE</th>
                      <th className="px-4 text-center">Rating</th>
                      <th className="px-4 text-center">Reviews</th>
                      <th className="px-4 text-center">Completed bookings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((v) => (
                      <tr key={v.vendorId} onClick={() => setSelectedId(v.vendorId)}
                        className={`border-b border-gray-100 cursor-pointer hover:bg-gray-50 ${selected?.vendorId === v.vendorId ? 'bg-gray-50' : ''}`}>
                        <td className="px-4 py-3.5 font-medium">{v.rank}</td>
                        <td className="px-2"><Avatar vendor={v} size={30} /></td>
                        <td className="px-4"><p className="text-sm font-medium text-gray-900">{v.name || v.businessName}</p>{v.businessName && v.businessName !== v.name && <p className="text-xs text-gray-400">{v.businessName}</p>}</td>
                        <td className="px-4">
                          <span className="inline-flex flex-wrap gap-1">
                            {v.zones.length ? v.zones.map((z) => <span key={z.id} className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600"><FiMapPin size={9} />{z.name}</span>) : '—'}
                          </span>
                        </td>
                        <td className="px-4 text-center"><span className="inline-flex items-center gap-1 text-gray-700"><FiStar className="text-amber-400 fill-current" size={12} />{v.rating.toFixed(1)}</span></td>
                        <td className="px-4 text-center">{v.totalReviews}</td>
                        <td className="px-4 text-center font-medium">{v.completedJobs}</td>
                      </tr>
                    ))}
                    {rows.length === 0 && <tr><td colSpan={7} className="text-center py-10 text-gray-400">No vendor matches your search.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {/* selected vendor panel */}
      {!loading && selected && (
        <aside className="bg-white rounded-xl border border-gray-200 p-5 xl:sticky xl:top-4">
          <div className="flex justify-center"><Avatar vendor={selected} size={116}  /></div>
          <p className="mt-4 text-xl font-medium text-center text-gray-900">{selected.name || selected.businessName}</p>
          <p className="text-xs text-center text-gray-400">Rank {selected.rank}{ordinal(selected.rank)}{selected.zones[0] ? ` · ${selected.zones.map((z) => z.name).join(', ')}` : ''}</p>
          <div className="mt-5 pt-5 border-t border-gray-100">
            <p className="text-[11px] text-center tracking-wide text-gray-500">OVERVIEW</p>
            <div className="mt-3 flex items-center justify-center gap-6">
              <div className="text-center"><p className="text-xl font-medium text-gray-800">{totals.jobs}</p><p className="text-[10px] text-gray-400">Total bookings</p></div>
              <div className="w-px h-8 bg-gray-200" />
              <div className="text-center"><p className="text-xl font-medium text-gray-800">{totals.avg.toFixed(1)}</p><p className="text-[10px] text-gray-400">Average rating</p></div>
            </div>
          </div>
          <div className="mt-5 pt-5 border-t border-gray-100 space-y-4">
            <Bar label="Rating" value={selected.rating} total={5} text={`${selected.rating.toFixed(1)}/5`} />
            <Bar label="Completed" value={selected.completedJobs} total={maxJobs} text={`${selected.completedJobs}/${maxJobs}`} />
            <Bar label="Reviews" value={selected.totalReviews} total={maxReviews} text={`${selected.totalReviews}/${maxReviews}`} />
          </div>
          <p className="mt-5 text-[11px] text-gray-400 flex items-center gap-1"><FiAward /> Click any vendor to see their numbers here.</p>
        </aside>
      )}
    </div>
  );
};

export default Leaderboard;
