import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { FiStar, FiCheckCircle, FiAward, FiMapPin } from 'react-icons/fi';
import { getVendorLeaderboard } from '../../services/vendorService';
import { zoneService } from '../../../../services/catalogService';

const MEDAL_COLORS = ['#facc15', '#94a3b8', '#c2703d']; // gold, silver, bronze

const Leaderboard = () => {
  const [zones, setZones] = useState([]);
  const [zoneId, setZoneId] = useState('all');
  const [sortBy, setSortBy] = useState('rating');
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    zoneService.getAll().then(res => setZones(res.zones || res.data || [])).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getVendorLeaderboard({ zoneId, sortBy, limit: 20 });
      if (res.success) setData(res.data || []);
    } catch {
      toast.error('Failed to load leaderboard');
    } finally {
      setLoading(false);
    }
  }, [zoneId, sortBy]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <FiAward className="text-amber-500" /> Vendor Leaderboard
          </h2>
          <p className="text-gray-500 dark:text-gray-400 text-xs mt-0.5">
            Top vendors ranked by rating and completed bookings — overall or by zone.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            value={zoneId}
            onChange={e => setZoneId(e.target.value)}
            className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white outline-none"
          >
            <option value="all">All Zones (Overall)</option>
            {zones.map(z => (
              <option key={z._id || z.id} value={z._id || z.id}>{z.name}</option>
            ))}
          </select>
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value)}
            className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white outline-none"
          >
            <option value="rating">Sort by Rating</option>
            <option value="completedJobs">Sort by Completed Bookings</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="text-gray-500 text-center py-16">Loading...</div>
      ) : data.length === 0 ? (
        <div className="bg-gray-50 dark:bg-gray-800/50 border border-dashed border-gray-300 dark:border-gray-700 rounded-2xl text-gray-500 text-center py-16">
          No approved vendors {zoneId !== 'all' ? 'in this zone' : ''} yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {data.map((v) => (
            <div
              key={v.vendorId}
              className="bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-sm rounded-2xl p-4 flex items-center gap-4"
            >
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center font-black text-sm flex-shrink-0"
                style={{
                  backgroundColor: v.rank <= 3 ? `${MEDAL_COLORS[v.rank - 1]}25` : '#f1f5f9',
                  color: v.rank <= 3 ? MEDAL_COLORS[v.rank - 1] : '#64748b',
                  border: `1.5px solid ${v.rank <= 3 ? MEDAL_COLORS[v.rank - 1] : '#e2e8f0'}`
                }}
              >
                {v.rank}
              </div>

              {v.photo ? (
                <img src={v.photo} alt={v.name} className="w-11 h-11 rounded-full object-cover border border-gray-200 flex-shrink-0" />
              ) : (
                <div className="w-11 h-11 rounded-full bg-[#347989]/10 border border-[#347989]/20 flex items-center justify-center text-[#347989] font-bold flex-shrink-0">
                  {(v.businessName || v.name || '?').charAt(0).toUpperCase()}
                </div>
              )}

              <div className="flex-1 min-w-0">
                <p className="text-gray-900 dark:text-white font-bold text-sm truncate">{v.businessName || v.name}</p>
                <p className="text-gray-400 text-xs truncate">{v.name}</p>
                {v.zones.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {v.zones.map(z => (
                      <span key={z.id} className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        <FiMapPin size={9} /> {z.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-4 flex-shrink-0">
                <div className="text-center">
                  <div className="flex items-center gap-1 justify-center text-amber-500 font-bold text-sm">
                    <FiStar className="fill-current" size={14} /> {v.rating.toFixed(1)}
                  </div>
                  <p className="text-[10px] text-gray-400 mt-0.5">{v.totalReviews} reviews</p>
                </div>
                <div className="text-center">
                  <div className="flex items-center gap-1 justify-center text-green-600 font-bold text-sm">
                    <FiCheckCircle size={14} /> {v.completedJobs}
                  </div>
                  <p className="text-[10px] text-gray-400 mt-0.5">completed</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default Leaderboard;
