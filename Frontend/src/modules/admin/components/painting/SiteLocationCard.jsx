import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiAlertTriangle, FiExternalLink, FiMapPin } from 'react-icons/fi';
import * as svc from '../../services/paintingService';

/**
 * The GPS check of one painting survey / job: where the site is, where each daily report came from,
 * and admin's controls (correct or reset the location, accept reports so a held advance is released).
 */

const mapLink = (p) => `https://www.google.com/maps?q=${p.lat},${p.lng}`;
const distance = (m) => (m >= 1000 ? `${Math.round(m / 100) / 10} km` : `${m} m`);
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const dayText = (key) => new Date(`${key}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

const MapAnchor = ({ point, children }) => (
  <a href={mapLink(point)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline">{children} <FiExternalLink className="h-3 w-3" /></a>
);

const reportChip = (r) => {
  if (r.clearedAt) return ['bg-emerald-50 text-emerald-700', `Accepted by ${r.clearedBy || 'admin'}`];
  if (r.status === 'ok') return ['bg-emerald-50 text-emerald-700', `At the site${r.distanceM !== null ? ` · ${distance(r.distanceM)}` : ''}`];
  if (r.status === 'far') return ['bg-red-50 text-red-700', `${distance(r.distanceM)} away`];
  if (r.status === 'missing') return ['bg-red-50 text-red-700', 'No location sent'];
  return ['bg-gray-100 text-gray-600', 'Not compared (no site location)'];
};

const SiteLocationCard = ({ consultationId, refresh, onChanged }) => {
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(''); // red toasts are hidden in this app

  const load = useCallback(async () => {
    try {
      const res = await svc.getPaintingSite(consultationId);
      if (res.success) setData(res.data);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not load the site location');
    }
  }, [consultationId]);
  useEffect(() => { load(); }, [load, refresh]);

  const run = async (key, fn) => {
    try {
      setBusy(key);
      setError('');
      const res = await fn();
      if (!res.success) return setError(res.message || 'Could not save');
      if (res.data) setData(res.data);
      toast.success(res.message || 'Saved');
      setText('');
      onChanged?.();
    } catch (e) {
      if (!e.isPendingApproval) setError(e.response?.data?.message || 'Could not save');
    } finally {
      setBusy('');
    }
  };

  if (!data) return error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null;

  const { site, pin, rules, job } = data;
  const farFromPin = site && site.pinDistanceM !== null && site.pinDistanceM > rules.radiusM;
  const held = job && job.flagged > 0;

  return (
    <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-gray-900"><FiMapPin className="text-blue-600" /> Site location (GPS)</p>
        <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${rules.enabled ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>{rules.enabled ? `Check on · ${distance(rules.radiusM)}` : 'Check off (Painting Settings)'}</span>
      </div>

      {data.address && <p className="text-xs text-gray-600">{data.address}</p>}

      {site ? (
        <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5 text-xs text-gray-700">
          <p>
            <b>{site.confirmedBy === 'admin' ? 'Set by admin' : 'Confirmed by vendor'}</b>
            {site.byName ? ` ${site.byName}` : ''} · {when(site.confirmedAt)}{site.accuracy ? ` · GPS ±${site.accuracy} m` : ''}
          </p>
          <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            <MapAnchor point={site}>Open site in Google Maps</MapAnchor>
            {pin && <MapAnchor point={pin}>Customer&apos;s booking pin</MapAnchor>}
          </p>
          {site.pinDistanceM !== null && (
            <p className={`mt-1.5 flex items-start gap-1.5 ${farFromPin ? 'font-bold text-red-700' : 'text-gray-500'}`}>
              {farFromPin && <FiAlertTriangle className="mt-0.5 shrink-0" />}
              {distance(site.pinDistanceM)} from the pin the customer booked with{farFromPin ? '. Check which one is right.' : '.'}
            </p>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
          <p>Not confirmed yet. The survey vendor confirms it at the customer&apos;s home before sending the quotation. Without it, work reports are not compared.</p>
          {pin && <p className="mt-1.5"><MapAnchor point={pin}>Customer&apos;s booking pin</MapAnchor></p>}
        </div>
      )}

      {held && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5">
          <p className="text-xs font-semibold text-red-800">
            {job.flagged} work report{job.flagged === 1 ? '' : 's'} from {job.vendorName || 'the vendor'} did not match the site.
            {job.advancePercent > 0 && !(job.advanceGiven > 0) ? ' The vendor advance is on hold.' : ''}
          </p>
          <button type="button" disabled={!!busy} onClick={() => { if (window.confirm('Accept the location of these reports?')) run('ok', () => svc.acceptPaintingLocations(job._id)); }}
            className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">Accept reports</button>
        </div>
      )}

      {job?.reports?.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100">
          {job.reports.map((r) => {
            const [tone, label] = reportChip(r);
            return (
              <li key={r.visitId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="text-xs font-semibold text-gray-800">{dayText(r.dayKey)}</span>
                <span className="flex items-center gap-3">
                  <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${tone}`}>{label}</span>
                  {r.lat !== null && r.lat !== undefined && <MapAnchor point={r}>Map</MapAnchor>}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="22.7196, 75.8577 or a Google Maps link" aria-label="Site location"
          className="min-w-[200px] flex-1 rounded-lg border border-gray-200 px-3 py-2 text-xs outline-none focus:border-blue-500" />
        <button type="button" disabled={!!busy || !text.trim()} onClick={() => run('set', () => svc.savePaintingSite(consultationId, { location: text }))}
          className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50">{site ? 'Change location' : 'Set location'}</button>
        {site && (
          <button type="button" disabled={!!busy} onClick={() => { if (window.confirm('Remove this location so the survey vendor can confirm it again?')) run('reset', () => svc.savePaintingSite(consultationId, { reset: true })); }}
            className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-50">Reset</button>
        )}
      </div>
    </div>
  );
};

export default SiteLocationCard;
