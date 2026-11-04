import React, { useState } from 'react';
import { FiX, FiMapPin, FiPhone } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminCrmService from '../../../../services/adminCrmService';
import ChipPicker from '../Users/ChipPicker';

/**
 * Support details of one vendor (Admin > Vendor Management > Signup Vendors / Active Vendors).
 *
 * Like the Users form it starts empty every time: opening it means "write down this round of
 * contact". Whatever is left empty is cleared on save, and what was there before is kept in CRM Logs.
 */

const label = 'block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5';
const input = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500/25 focus:border-green-500';

const pad = (n) => String(n).padStart(2, '0');
/** A Date as the browser's datetime-local value, in the admin's own time. */
const asDateTimeInput = (v) => {
  const d = v ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const nowInput = () => asDateTimeInput(new Date());

const VendorSupportForm = ({ vendor, labels, canManageLabels = true, callMode = false, callStartedAt = null, onLabelsChanged, onClose, onSaved }) => {
  // Starting an IVR call does not prove the parties connected; the admin records completion explicitly.
  const [form, setForm] = useState({ followUpDate: '', callDone: !!(callMode && callStartedAt), contactedAt: callMode && callStartedAt ? asDateTimeInput(callStartedAt) : '', priority: '', tags: [], note: '' });
  const [creating, setCreating] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const createLabel = (kind) => async (name) => {
    try {
      setCreating(kind);
      const res = await adminCrmService.tags.create({ name, kind });
      if (res.success) {
        if (!res.existed) toast.success(res.message);
        await onLabelsChanged();
        return res.data;
      }
    } catch (err) {
      toast.error(err.message || 'Could not create it');
    } finally {
      setCreating('');
    }
    return null;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (form.callDone && !form.contactedAt) return toast.error('Pick the date and time of the call.');
    if (form.callDone && new Date(form.contactedAt) > new Date()) return toast.error('The call cannot be in the future.');
    try {
      setSaving(true);
      const res = await adminCrmService.vendors.update(vendor._id, {
        followUpDate: form.followUpDate ? new Date(form.followUpDate).toISOString() : null,
        lastContactedAt: form.callDone ? form.contactedAt : null,
        priority: form.priority || null,
        tags: form.tags,
        note: form.note.trim()
      });
      if (res.success) { toast.success(res.message || 'Saved'); onSaved({ callDone: form.callDone }); }
    } catch (err) {
      toast.error(err.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
      <form onSubmit={submit} className={`bg-white rounded-2xl w-full ${callMode ? 'max-w-5xl' : 'max-w-xl'} my-6 shadow-2xl`}>
        <div className="flex items-start justify-between px-5 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-gray-900">Support details</h3>
            <p className="text-sm text-gray-700 font-semibold truncate">{vendor.businessName || vendor.name}</p>
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-gray-500 mt-0.5">
              <span className="inline-flex items-center gap-1"><FiPhone className="w-3 h-3" />{vendor.phone}</span>
              {vendor.zones.length > 0 && (
                <span className="inline-flex items-center gap-1"><FiMapPin className="w-3 h-3" />{vendor.zones.map((z) => z.name).join(', ')}</span>
              )}
              <span className="capitalize">{vendor.approvalStatus}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
        </div>

        <div className={`p-5 ${callMode ? 'grid grid-cols-1 gap-4 lg:grid-cols-2' : 'space-y-5'}`}>
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            <b>This form starts empty each time.</b> Fill in what came out of this call and save.
            Anything you leave empty is cleared on their record — what was there before is kept in CRM Logs.
          </p>

          <div>
            <span className={label}>Next call on</span>
            <input type="datetime-local" className={input} value={form.followUpDate} onChange={set('followUpDate')} />
            <span className="block text-xs text-gray-500 mt-1">A reminder: the day support should ring them again.</span>
          </div>

          {callMode && callStartedAt ? (
            <section className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
              <b>Call time recorded:</b> {new Date(callStartedAt).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
              <span className="block text-xs text-green-700 mt-0.5">Saved automatically from the moment the number was tapped.</span>
            </section>
          ) : (
          <section className="rounded-lg border border-gray-200 bg-gray-50/70 p-3">
            <label className="flex items-center gap-2.5 cursor-pointer w-fit">
              <input type="checkbox" className="w-4 h-4 accent-green-600" checked={form.callDone}
                onChange={(e) => setForm((f) => ({ ...f, callDone: e.target.checked, contactedAt: e.target.checked ? (f.contactedAt || nowInput()) : f.contactedAt }))} />
              <span className="text-sm font-bold text-gray-800">Call done</span>
              <span className="text-xs text-gray-500">Tick it after support has already rung them</span>
            </label>
            {form.callDone && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div>
                  <span className={label}>They were called on</span>
                  <input type="datetime-local" className={input} value={form.contactedAt} max={nowInput()}
                    onChange={(e) => setForm((f) => ({ ...f, contactedAt: e.target.value }))} />
                </div>
                <button type="button" onClick={() => setForm((f) => ({ ...f, contactedAt: nowInput() }))}
                  className="px-3 py-2.5 border border-gray-200 bg-white rounded-lg text-sm font-semibold text-gray-700 hover:bg-gray-50">Just now</button>
              </div>
            )}
          </section>
          )}

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ChipPicker title="Priority" items={labels.priorities} value={form.priority} canCreate={canManageLabels}
              onChange={(v) => setForm((f) => ({ ...f, priority: v }))} onCreate={createLabel('priority')}
              creating={creating === 'priority'} emptyHint="No priority yet — create one" />
            <ChipPicker title="Tags" items={labels.tags} value={form.tags} multi canCreate={canManageLabels}
              onChange={(v) => setForm((f) => ({ ...f, tags: v }))} onCreate={createLabel('tag')}
              creating={creating === 'tag'} emptyHint="No tag yet — create one" />
          </section>

          <div>
            <span className={label}>Note for support</span>
            <textarea rows={3} maxLength={2000} className={input} value={form.note} onChange={set('note')}
              placeholder="What was discussed, what documents are missing, when to call back…" />
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-60">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default VendorSupportForm;
