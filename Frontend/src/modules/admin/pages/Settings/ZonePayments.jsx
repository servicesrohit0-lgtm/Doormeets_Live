import React, { useCallback, useEffect, useState } from 'react';
import { FiCreditCard, FiLoader, FiAlertCircle, FiCheckCircle } from 'react-icons/fi';
import api from '../../../../services/api';

/**
 * Settings > Zone-wise payments.
 *
 * Per zone: switch COD (pay at home) and online payment on or off. COD off = customers booking in that zone only
 * get online payment; online off = only pay at home. At least one must stay on. Each switch saves at once.
 */
const Switch = ({ on, disabled, onClick, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${on ? 'bg-emerald-500' : 'bg-gray-300'}`}>
    <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
  </button>
);

const ZonePayments = ({ maySettings = true }) => {
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/admin/zone-payments');
      setZones(res.data?.zones || []);
    } catch (e) {
      setStatus({ type: 'error', text: e?.response?.data?.message || 'Could not load the zones. Refresh and try again.' });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (zone, key) => {
    const next = { codEnabled: zone.codEnabled, onlinePaymentEnabled: zone.onlinePaymentEnabled, [key]: !zone[key] };
    if (!next.codEnabled && !next.onlinePaymentEnabled) {
      setStatus({ type: 'error', text: 'Keep at least one way to pay switched on for this zone.' });
      return;
    }
    setBusy(`${zone._id}:${key}`);
    setStatus(null);
    try {
      const res = await api.put(`/admin/zone-payments/${zone._id}`, next);
      setZones((list) => list.map((z) => (z._id === zone._id ? { ...z, ...res.data.zone } : z)));
      setStatus({ type: 'success', text: res.data.message });
    } catch (e) {
      setStatus({ type: 'error', text: e?.response?.data?.message || 'Could not save. Try again.' });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><FiCreditCard /></span>
        <div>
          <h3 className="text-base font-bold text-gray-900">Zone-wise payments</h3>
          <p className="text-xs text-gray-500 mt-0.5">Choose how customers can pay in each zone. If you switch COD off for a zone, customers there only see online payment (and the other way round).</p>
        </div>
      </div>

      {status && (
        <p className={`mt-3 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${status.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
          {status.type === 'success' ? <FiCheckCircle /> : <FiAlertCircle />} {status.text}
        </p>
      )}

      {loading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-500"><FiLoader className="animate-spin" /> Loading zones…</p>
      ) : zones.length === 0 ? (
        <p className="mt-4 text-sm text-gray-400">No zones yet.</p>
      ) : (
        <div className="mt-4 overflow-hidden rounded-xl border border-gray-100">
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 bg-gray-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-gray-500">
            <span>Zone</span><span className="w-24 text-center">COD</span><span className="w-24 text-center">Online pay</span>
          </div>
          {zones.map((z) => (
            <div key={z._id} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-6 border-t border-gray-100 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-gray-900">{z.name}</p>
                <p className="text-[11px] text-gray-400">
                  {z.codEnabled && z.onlinePaymentEnabled ? 'COD and online' : z.codEnabled ? 'COD only' : 'Online only'}
                  {z.isActive ? '' : ' · zone inactive'}
                </p>
              </div>
              <div className="flex w-24 justify-center">
                <Switch on={z.codEnabled} label={`COD in ${z.name}`} disabled={!maySettings || busy === `${z._id}:codEnabled`} onClick={() => toggle(z, 'codEnabled')} />
              </div>
              <div className="flex w-24 justify-center">
                <Switch on={z.onlinePaymentEnabled} label={`Online payment in ${z.name}`} disabled={!maySettings || busy === `${z._id}:onlinePaymentEnabled`} onClick={() => toggle(z, 'onlinePaymentEnabled')} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ZonePayments;
