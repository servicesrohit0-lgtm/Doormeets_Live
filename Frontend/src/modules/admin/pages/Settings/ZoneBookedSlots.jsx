import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiSave, FiClock, FiLock, FiUnlock, FiMinus, FiPlus, FiAlertCircle, FiCheckCircle, FiRotateCcw, FiMessageSquare, FiMapPin, FiLoader } from 'react-icons/fi';
import { getSettings, updateSettings } from '../../services/settingsService';
import { zoneService } from '../../../../services/catalogService';

/**
 * Settings > Booking slots > Zone-wise booked slots.
 *
 * Per zone: close every scheduled slot for N days (counted from the moment of saving, so 1 day saved at
 * 5:21 pm closes slots until 5:21 pm the next day, then the zone goes back to normal by itself) and write
 * the message customers read meanwhile.
 *
 * Errors are shown here, in the page: the app silences red toasts, so a failed save used to be invisible.
 */

const MAX_DAYS = 90;
const PRESETS = [0, 1, 2, 3, 7];
const idOf = (rule) => String(rule?.zoneId?._id || rule?.zoneId || '');

const whenText = (value) => new Date(value).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
});

// what is compared and saved: one entry per zone, nothing else
const normalise = (zones, rules) => zones.map((z) => {
  const r = rules.find((x) => idOf(x) === String(z._id));
  return { zoneId: String(z._id), days: Number(r?.days || 0), message: String(r?.message || '').trim() };
});

const ZoneBookedSlots = ({ maySettings }) => {
  const [zones, setZones] = useState([]);
  const [draft, setDraft] = useState({});          // zoneId -> { days, message }, what the admin is editing
  const [saved, setSaved] = useState([]);          // the rules as the server has them (with blockedUntil)
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);      // { type: 'success' | 'error', text }

  const applyServer = useCallback((zoneList, rules) => {
    setSaved(rules);
    const next = {};
    zoneList.forEach((z) => {
      const r = rules.find((x) => idOf(x) === String(z._id));
      next[String(z._id)] = { days: Number(r?.days || 0), message: String(r?.message || '') };
    });
    setDraft(next);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [zoneRes, settingsRes] = await Promise.all([zoneService.getAll(), getSettings()]);
      const zoneList = Array.isArray(zoneRes?.zones) ? zoneRes.zones : [];
      setZones(zoneList);
      applyServer(zoneList, Array.isArray(settingsRes?.settings?.zoneSlotBookingDays) ? settingsRes.settings.zoneSlotBookingDays : []);
    } catch (error) {
      setStatus({ type: 'error', text: error?.response?.data?.message || 'Could not load the zone slot settings. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  }, [applyServer]);

  useEffect(() => { load(); }, [load]);

  const current = useMemo(() => zones.map((z) => ({
    zoneId: String(z._id),
    days: Number(draft[String(z._id)]?.days || 0),
    message: String(draft[String(z._id)]?.message || '').trim()
  })), [zones, draft]);
  const baseline = useMemo(() => normalise(zones, saved), [zones, saved]);
  const changedZones = useMemo(() => current.filter((c, i) => c.days !== baseline[i]?.days || c.message !== baseline[i]?.message), [current, baseline]);
  const dirty = changedZones.length > 0;

  // leaving the page with edits that were never saved is what made typed messages "disappear"
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = (zoneId, patch) => {
    setStatus(null);
    setDraft((d) => ({ ...d, [zoneId]: { ...d[zoneId], ...patch } }));
  };
  const setDays = (zoneId, value) => edit(zoneId, { days: Math.max(0, Math.min(MAX_DAYS, Math.floor(Number(value) || 0))) });

  const discard = () => { applyServer(zones, saved); setStatus(null); };

  const save = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const response = await updateSettings({ zoneSlotBookingDays: current });
      if (!response?.success) throw new Error(response?.message || 'The server did not accept the change.');
      // read it back: what the page shows afterwards is what is really stored
      const fresh = await getSettings();
      applyServer(zones, Array.isArray(fresh?.settings?.zoneSlotBookingDays) ? fresh.settings.zoneSlotBookingDays : []);
      setStatus({ type: 'success', text: `Saved. ${changedZones.length} zone${changedZones.length === 1 ? '' : 's'} updated.` });
    } catch (error) {
      setStatus({ type: 'error', text: error?.response?.data?.message || error?.message || 'Could not save. Nothing was changed.' });
    } finally {
      setSaving(false);
    }
  };

  const closedNow = current.filter((c) => c.days > 0).length;

  return (
    <section className="border-t border-gray-100 pt-6 mt-6" aria-labelledby="zone-booked-slots-title">
      {/* header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0"><FiLock className="w-5 h-5" /></span>
          <div>
            <h3 id="zone-booked-slots-title" className="text-base font-bold text-gray-900">Zone-wise booked slots</h3>
            <p className="text-sm text-gray-500 mt-0.5 max-w-2xl">
              Close all scheduled slots in a zone for a number of days. The time starts counting when you save, and the zone opens again by itself when it ends.
              Instant bookings are not affected.
            </p>
          </div>
        </div>
        {!loading && zones.length > 0 && (
          <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
            <span className={`px-2.5 py-1 rounded-full border ${closedNow ? 'bg-red-50 text-red-700 border-red-200' : 'bg-green-50 text-green-700 border-green-200'}`}>
              {closedNow ? `${closedNow} of ${zones.length} zones closed` : 'All zones open'}
            </span>
          </div>
        )}
      </div>

      {status && (
        <div role={status.type === 'error' ? 'alert' : 'status'}
          className={`mt-4 flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-sm ${status.type === 'error' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-green-50 border-green-200 text-green-800'}`}>
          {status.type === 'error' ? <FiAlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> : <FiCheckCircle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>{status.text}</span>
        </div>
      )}

      {/* body */}
      {loading ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-gray-500"><FiLoader className="w-4 h-4 animate-spin" /> Loading zones…</p>
      ) : zones.length === 0 ? (
        <p className="mt-5 text-sm text-gray-500 bg-gray-50 border border-gray-200 rounded-xl p-4">No zones are available for your admin account.</p>
      ) : (
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {zones.map((zone) => {
            const zoneId = String(zone._id);
            const d = draft[zoneId] || { days: 0, message: '' };
            const savedRule = saved.find((x) => idOf(x) === zoneId);
            const isSavedClosed = Number(savedRule?.days || 0) > 0;
            const daysChanged = d.days !== Number(savedRule?.days || 0);
            const edited = changedZones.some((c) => c.zoneId === zoneId);
            const closed = d.days > 0;

            return (
              <article key={zoneId} className={`rounded-2xl border bg-white shadow-sm overflow-hidden ${edited ? 'border-blue-300 ring-1 ring-blue-200' : 'border-gray-200'}`}>
                {/* zone header */}
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-100 bg-gray-50/70">
                  <div className="flex items-center gap-2 min-w-0">
                    <FiMapPin className="w-4 h-4 text-gray-400 shrink-0" />
                    <h4 className="text-sm font-bold text-gray-900 truncate">{zone.name}</h4>
                    {edited && <span className="text-[10px] font-bold uppercase tracking-wide text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">Edited</span>}
                  </div>
                  <span className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full border ${isSavedClosed ? 'bg-red-50 text-red-700 border-red-200' : 'bg-green-50 text-green-700 border-green-200'}`}>
                    {isSavedClosed ? <FiLock className="w-3 h-3" /> : <FiUnlock className="w-3 h-3" />}
                    {isSavedClosed ? 'Closed' : 'Open'}
                  </span>
                </div>

                <div className="p-4 space-y-4">
                  {/* duration */}
                  <div>
                    <label htmlFor={`days-${zoneId}`} className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">Close slots for</label>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-stretch rounded-lg border border-gray-200 overflow-hidden bg-white">
                        <button type="button" disabled={!maySettings || d.days <= 0} onClick={() => setDays(zoneId, d.days - 1)} aria-label="One day less"
                          className="px-2.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><FiMinus className="w-4 h-4" /></button>
                        <input id={`days-${zoneId}`} type="number" min="0" max={MAX_DAYS} step="1" value={d.days} disabled={!maySettings}
                          onChange={(e) => setDays(zoneId, e.target.value)}
                          className="w-14 py-2 text-center text-sm font-bold text-gray-900 border-x border-gray-200 outline-none focus:bg-blue-50" />
                        <button type="button" disabled={!maySettings || d.days >= MAX_DAYS} onClick={() => setDays(zoneId, d.days + 1)} aria-label="One day more"
                          className="px-2.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><FiPlus className="w-4 h-4" /></button>
                      </div>
                      <span className="text-sm text-gray-500">day{d.days === 1 ? '' : 's'}</span>
                      <div className="flex flex-wrap gap-1.5 sm:ml-auto">
                        {PRESETS.map((p) => (
                          <button key={p} type="button" disabled={!maySettings} onClick={() => setDays(zoneId, p)}
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${d.days === p ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
                            {p === 0 ? 'Off' : `${p}d`}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* when it opens again */}
                    <div className={`mt-2.5 flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${closed ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-gray-50 border border-gray-200 text-gray-500'}`}>
                      <FiClock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>
                        {!closed && 'Normal availability. No slot is closed.'}
                        {closed && isSavedClosed && !daysChanged && savedRule?.blockedUntil && (
                          <>Closed until <b>{whenText(savedRule.blockedUntil)}</b>. After that this goes back to 0 by itself.</>
                        )}
                        {closed && (daysChanged || !savedRule?.blockedUntil) && (
                          <>When you save, slots close for {d.days * 24} hours and open again on <b>{whenText(Date.now() + d.days * 24 * 60 * 60 * 1000)}</b>.</>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* customer message */}
                  <div>
                    <label htmlFor={`msg-${zoneId}`} className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">
                      <FiMessageSquare className="w-3.5 h-3.5" /> Message for customers
                    </label>
                    <textarea id={`msg-${zoneId}`} rows={3} maxLength={300} value={d.message} disabled={!maySettings}
                      onChange={(e) => edit(zoneId, { message: e.target.value })}
                      placeholder="e.g. All slots in Indore are full right now. Please check again later."
                      className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 resize-none" />
                    <div className="mt-1 flex items-center justify-between text-[11px] text-gray-400">
                      <span>Leave empty to show the standard message.</span>
                      <span>{d.message.length}/300</span>
                    </div>
                  </div>

                  {/* what the customer sees */}
                  {closed && (
                    <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-3 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">Customer sees</p>
                      <p className="text-xs text-gray-700 leading-relaxed">
                        {d.message.trim() || 'All time slots in this zone are marked booked for now.'}{' '}
                        <span className="text-gray-500">Bookings open again on {whenText(daysChanged || !savedRule?.blockedUntil ? Date.now() + d.days * 24 * 60 * 60 * 1000 : savedRule.blockedUntil)}.</span>
                      </p>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* save bar: always visible while there is something unsaved */}
      {(dirty || saving) && (
        <div className="sticky bottom-3 z-20 mt-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white/95 backdrop-blur px-4 py-3 shadow-lg">
            <p className="text-sm text-gray-700 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
              <b>{changedZones.length}</b> zone{changedZones.length === 1 ? '' : 's'} with unsaved changes
              <span className="text-gray-400 hidden sm:inline">· not saved until you press Save</span>
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={discard} disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                <FiRotateCcw className="w-4 h-4" /> Discard
              </button>
              <button type="button" onClick={save} disabled={!maySettings || saving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                {saving ? <FiLoader className="w-4 h-4 animate-spin" /> : <FiSave className="w-4 h-4" />} Save zone slots
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default ZoneBookedSlots;
