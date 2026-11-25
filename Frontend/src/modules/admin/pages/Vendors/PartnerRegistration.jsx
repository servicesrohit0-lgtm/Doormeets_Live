import React, { useEffect, useState } from 'react';
import { FiSave, FiRotateCcw, FiCheckCircle } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import CityManagement from '../Cities';
import IncompleteRegistrations from './IncompleteRegistrations';
import api from '../../../../services/api';
import useAdminRole from '../../hooks/useAdminRole';

const PartnerRegistration = () => {
  const { can } = useAdminRole();
  const mayEdit = can('vendors_partner_registration', 'edit');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(1);
  const [defaults, setDefaults] = useState({ consentTitle: '', consentText: '' });
  const [form, setForm] = useState({ consentTitle: '', consentText: '' });

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/admin/partner-registration');
        const d = res.data?.data || {};
        setForm({ consentTitle: d.consentTitle || '', consentText: d.consentText || '' });
        setDefaults(d.defaults || { consentTitle: '', consentText: '' });
        setVersion(d.version || 1);
      } catch (err) {
        toast.error('Could not load the partner registration settings');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async () => {
    try {
      setSaving(true);
      const res = await api.put('/admin/partner-registration', form);
      setVersion(res.data?.data?.version || version);
      toast.success('Saved. New partners will see this wording.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const shownTitle = form.consentTitle.trim() || defaults.consentTitle;
  const shownText = form.consentText.trim() || defaults.consentText;

  return (
    <div className="space-y-6">
      <IncompleteRegistrations />

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 sm:px-6 pt-5">
          <h3 className="text-base font-bold text-gray-900">Cities and zones for registration</h3>
          <p className="text-xs text-gray-500 mt-0.5">Add a city (like Indore), then Edit it to tick the zones partners can choose. Zones are given to the partner when you approve them.</p>
        </div>
        <CityManagement />
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-base font-bold text-gray-900">Declaration (concern) on the last page</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              The partner must tick this before Submit. Current version: v{version}. Changing the wording starts a new version.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-gray-500">Loading...</div>
        ) : (
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">Heading</label>
                <input
                  value={form.consentTitle}
                  onChange={(e) => setForm((p) => ({ ...p, consentTitle: e.target.value }))}
                  placeholder={defaults.consentTitle}
                  maxLength={120}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#B33A35]/30 focus:border-[#B33A35]"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">Declaration text</label>
                <textarea
                  value={form.consentText}
                  onChange={(e) => setForm((p) => ({ ...p, consentText: e.target.value }))}
                  rows={9}
                  maxLength={8000}
                  placeholder={defaults.consentText}
                  className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#B33A35]/30 focus:border-[#B33A35]"
                />
                <p className="text-[10px] text-gray-400 mt-1">Leave both empty to use the standard wording shown in grey. Line breaks are kept.</p>
              </div>
              <div className="flex gap-2 flex-wrap">
                <button
                  data-perm-locked={!mayEdit || undefined}
                  onClick={save}
                  disabled={!mayEdit || saving}
                  className="px-6 py-2.5 bg-[#B33A35] hover:bg-[#9E2E2A] text-white rounded-xl font-bold text-sm shadow flex items-center gap-2 disabled:opacity-50"
                >
                  <FiSave className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ consentTitle: '', consentText: '' })}
                  className="px-4 py-2.5 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl font-bold text-sm flex items-center gap-2"
                >
                  <FiRotateCcw className="w-4 h-4" /> Use standard wording
                </button>
              </div>
            </div>

            <div>
              <p className="text-sm font-bold text-gray-700 mb-1.5">How the partner sees it</p>
              <div className="rounded-2xl border border-gray-200 bg-[#F4F5F8] p-4">
                <div className="rounded-2xl bg-white border border-gray-100 p-4">
                  <p className="text-sm font-bold text-gray-900">{shownTitle}</p>
                  <p className="mt-2 text-xs text-gray-600 leading-relaxed whitespace-pre-line">{shownText}</p>
                  <label className="mt-4 flex items-start gap-2.5 p-3 rounded-xl bg-gray-50 border border-gray-100">
                    <span className="mt-0.5 w-4 h-4 rounded border border-[#B33A35] bg-[#B33A35] text-white flex items-center justify-center shrink-0">
                      <FiCheckCircle className="w-3 h-3" />
                    </span>
                    <span className="text-xs text-gray-700 font-medium">I have read and agree to the above.</span>
                  </label>
                  <div className="mt-3 w-full py-2.5 rounded-xl bg-[#B33A35] text-white text-xs font-bold text-center">Submit for review</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default PartnerRegistration;
