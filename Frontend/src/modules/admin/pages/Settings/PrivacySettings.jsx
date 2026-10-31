import React, { useState, useEffect } from 'react';
import useAdminRole from '../../hooks/useAdminRole';
import { motion } from 'framer-motion';
import { FiShield } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { getSettings, updateSettings } from '../../services/settingsService';

// Relocated out of the Settings page's card-grid (was activeView === 'privacy') into its own
// sidebar entry — see adminMenu.json ("Privacy & Data", SITE CONTENT). The old inline form
// already saved only these two fields (`updateSettings({ privacyPolicy, termsAndConditions })`),
// never the full shared `supportSettings` object System & Support's Contact card uses — so this
// page gets its own small, scoped local state instead of duplicating that bigger one. Contact &
// Support (support email/phone/socials) stays exactly where it is, in System & Support.
const PrivacySettings = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayConfigure = canDo('privacy', 'configure');

  const [legalSettings, setLegalSettings] = useState({
    privacyPolicy: '',
    termsAndConditions: ''
  });
  const [privacyLoading, setPrivacyLoading] = useState(false);

  useEffect(() => {
    const loadLegalSettings = async () => {
      try {
        const res = await getSettings();
        if (res.success && res.settings) {
          setLegalSettings({
            privacyPolicy: res.settings.privacyPolicy || '',
            termsAndConditions: res.settings.termsAndConditions || ''
          });
        }
      } catch (error) {
        console.error('Error loading privacy/terms settings:', error);
      }
    };
    loadLegalSettings();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setPrivacyLoading(true);
    try {
      await updateSettings({
        privacyPolicy: legalSettings.privacyPolicy,
        termsAndConditions: legalSettings.termsAndConditions
      });
      toast.success('Legal Policies & Terms updated successfully');
    } catch (error) {
      toast.error('Failed to update Legal Policies & Terms');
    } finally {
      setPrivacyLoading(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
      <div className="max-w-3xl mx-auto bg-white rounded-xl p-8 shadow-sm border border-gray-100">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-indigo-100 rounded-lg">
            <FiShield className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-800 uppercase tracking-wide">Privacy Policy & Data Agreement</h2>
            <p className="text-xs text-gray-500">Configure dynamically the user privacy policy and data agreement terms</p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-6">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5 font-bold">Privacy Policy Terms</label>
            <textarea
              value={legalSettings.privacyPolicy}
              onChange={(e) => setLegalSettings(prev => ({ ...prev, privacyPolicy: e.target.value }))}
              required
              rows="10"
              placeholder="Enter full privacy agreement content here..."
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 transition-all font-semibold text-gray-800 text-xs leading-relaxed mb-4"
            />

            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5 font-bold">Terms & Conditions</label>
            <textarea
              value={legalSettings.termsAndConditions}
              onChange={(e) => setLegalSettings(prev => ({ ...prev, termsAndConditions: e.target.value }))}
              required
              rows="10"
              placeholder="Enter full terms and conditions content here..."
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 transition-all font-semibold text-gray-800 text-xs leading-relaxed"
            />
          </div>

          <div className="flex justify-end pt-4 border-t border-gray-100">
            <button data-perm-locked={!(mayConfigure) || undefined}
              type="submit"
              disabled={!(mayConfigure) || (privacyLoading)}
              className="px-6 py-2.5 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-indigo-200 text-xs font-bold uppercase tracking-wider"
            >
              {privacyLoading ? 'Saving...' : 'Save Legal Policies'}
            </button>
          </div>
        </form>
      </div>
    </motion.div>
  );
};

export default PrivacySettings;
