import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FiFileText, FiSave } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { getSettings, updateSettings } from '../../services/settingsService';

// Relocated out of the Settings page's card-grid (was activeView === 'cancellation-policy')
// into its own sidebar entry — see adminMenu.json ("Cancellation Policy", SITE CONTENT). Same
// state, same fetch/save calls, same JSX as before; only now fetches its own copy of Settings on
// mount instead of sharing the parent Settings page's.
const CancellationPolicySettings = () => {
  const [cancellationSettings, setCancellationSettings] = useState({
    freeCancellationTitle: 'Free Cancellation',
    freeCancellationDesc: 'Until professional is assigned',
    lateFeeTitle: 'Late Fee',
    lateFeeDesc: 'If cancelled after assignment',
    stage1Title: 'Before Journey Start',
    stage1Desc: 'Any time before professional starts travel',
    stage1RefundText: 'Full Refund • No Fee',
    stage2Title: 'Journey Started',
    stage2Desc: 'When professional is on the way',
    stage2RefundText: '₹{penalty} Cancellation Penalty Applies',
    stage3Title: 'Professional Arrived',
    stage3Desc: 'When professional reaches your location',
    stage3RefundText: '₹{visitingCharges} Visiting Charges Apply',
    whyChargeTitle: 'Why do we charge a fee?',
    whyChargeSubtitle: 'To support our professionals time & effort',
    whyChargeDetails: 'Our service partners reserve their time exclusively for your booking and may travel significant distances. The cancellation fee compensates them for their lost time and travel expenses if a confirmed booking is cancelled last minute.',
    rescheduleTitle: 'Need to change plans?',
    rescheduleDesc: 'Instead of cancelling, you can reschedule your booking for free up to 2 hours before the service time.',
    rescheduleButtonLabel: 'Go Back to Booking'
  });
  const [cancellationLoading, setCancellationLoading] = useState(false);

  useEffect(() => {
    const loadCancellationSettings = async () => {
      try {
        const res = await getSettings();
        if (res.success && res.settings?.cancellationPageConfig) {
          const cfg = res.settings.cancellationPageConfig;
          setCancellationSettings({
            freeCancellationTitle: cfg.freeCancellationTitle || 'Free Cancellation',
            freeCancellationDesc: cfg.freeCancellationDesc || 'Until professional is assigned',
            lateFeeTitle: cfg.lateFeeTitle || 'Late Fee',
            lateFeeDesc: cfg.lateFeeDesc || 'If cancelled after assignment',
            stage1Title: cfg.stage1Title || 'Before Journey Start',
            stage1Desc: cfg.stage1Desc || 'Any time before professional starts travel',
            stage1RefundText: cfg.stage1RefundText || 'Full Refund • No Fee',
            stage2Title: cfg.stage2Title || 'Journey Started',
            stage2Desc: cfg.stage2Desc || 'When professional is on the way',
            stage2RefundText: cfg.stage2RefundText || '₹{penalty} Cancellation Penalty Applies',
            stage3Title: cfg.stage3Title || 'Professional Arrived',
            stage3Desc: cfg.stage3Desc || 'When professional reaches your location',
            stage3RefundText: cfg.stage3RefundText || '₹{visitingCharges} Visiting Charges Apply',
            whyChargeTitle: cfg.whyChargeTitle || 'Why do we charge a fee?',
            whyChargeSubtitle: cfg.whyChargeSubtitle || 'To support our professionals time & effort',
            whyChargeDetails: cfg.whyChargeDetails || 'Our service partners reserve their time exclusively for your booking and may travel significant distances. The cancellation fee compensates them for their lost time and travel expenses if a confirmed booking is cancelled last minute.',
            rescheduleTitle: cfg.rescheduleTitle || 'Need to change plans?',
            rescheduleDesc: cfg.rescheduleDesc || 'Instead of cancelling, you can reschedule your booking for free up to 2 hours before the service time.',
            rescheduleButtonLabel: cfg.rescheduleButtonLabel || 'Go Back to Booking'
          });
        }
      } catch (error) {
        console.error('Error loading cancellation policy settings:', error);
      }
    };
    loadCancellationSettings();
  }, []);

  const handleCancellationChange = (e) => {
    const { name, value } = e.target;
    setCancellationSettings(prev => ({ ...prev, [name]: value }));
  };

  const handleCancellationSave = async (e) => {
    e.preventDefault();
    setCancellationLoading(true);
    try {
      await updateSettings({ cancellationPageConfig: cancellationSettings });
      toast.success('Cancellation policy settings updated');
    } catch (error) {
      toast.error('Failed to update cancellation policy settings');
    } finally {
      setCancellationLoading(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      className="max-w-3xl mx-auto bg-white rounded-xl p-8 shadow-sm border border-gray-100">
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2 bg-red-100 rounded-lg">
          <FiFileText className="w-5 h-5 text-red-600" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-gray-800">Cancellation Policy Config</h2>
          <p className="text-xs text-gray-500">Configure texts and info shown to customers on the Cancellation Policy page</p>
        </div>
      </div>

      <form onSubmit={handleCancellationSave} className="space-y-6">
        {/* Highlights section */}
        <div className="space-y-4 pt-4 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Key Highlights</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Free Cancellation Title</label>
              <input type="text" name="freeCancellationTitle" value={cancellationSettings.freeCancellationTitle} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Free Cancellation Description</label>
              <input type="text" name="freeCancellationDesc" value={cancellationSettings.freeCancellationDesc} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Late Fee Title</label>
              <input type="text" name="lateFeeTitle" value={cancellationSettings.lateFeeTitle} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Late Fee Description</label>
              <input type="text" name="lateFeeDesc" value={cancellationSettings.lateFeeDesc} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
          </div>
        </div>

        {/* Timeline Stages section */}
        <div className="space-y-4 pt-4 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Cancellation Timeline Stages</h3>

          {/* Stage 1 */}
          <div className="p-4 bg-gray-50 rounded-xl space-y-3 border border-gray-200">
            <span className="text-xs font-bold text-green-600 uppercase">Stage 1 (Before Journey Start)</span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Stage Title</label>
                <input type="text" name="stage1Title" value={cancellationSettings.stage1Title} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Stage Description</label>
                <input type="text" name="stage1Desc" value={cancellationSettings.stage1Desc} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Refund Text</label>
                <input type="text" name="stage1RefundText" value={cancellationSettings.stage1RefundText} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
            </div>
          </div>

          {/* Stage 2 */}
          <div className="p-4 bg-gray-50 rounded-xl space-y-3 border border-gray-200">
            <span className="text-xs font-bold text-orange-600 uppercase">Stage 2 (Journey Started)</span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Stage Title</label>
                <input type="text" name="stage2Title" value={cancellationSettings.stage2Title} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Stage Description</label>
                <input type="text" name="stage2Desc" value={cancellationSettings.stage2Desc} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Refund Text (use &#123;penalty&#125; for fee value)</label>
                <input type="text" name="stage2RefundText" value={cancellationSettings.stage2RefundText} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
            </div>
          </div>

          {/* Stage 3 */}
          <div className="p-4 bg-gray-50 rounded-xl space-y-3 border border-gray-200">
            <span className="text-xs font-bold text-red-600 uppercase">Stage 3 (Professional Arrived)</span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Stage Title</label>
                <input type="text" name="stage3Title" value={cancellationSettings.stage3Title} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Stage Description</label>
                <input type="text" name="stage3Desc" value={cancellationSettings.stage3Desc} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Refund Text (use &#123;visitingCharges&#125; for fee value)</label>
                <input type="text" name="stage3RefundText" value={cancellationSettings.stage3RefundText} onChange={handleCancellationChange} required
                  className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none" />
              </div>
            </div>
          </div>
        </div>

        {/* FAQ section */}
        <div className="space-y-4 pt-4 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Fee FAQ / Explainer</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Section Title</label>
              <input type="text" name="whyChargeTitle" value={cancellationSettings.whyChargeTitle} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Section Subtitle</label>
              <input type="text" name="whyChargeSubtitle" value={cancellationSettings.whyChargeSubtitle} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-500 mb-1">FAQ Description Text</label>
              <textarea name="whyChargeDetails" value={cancellationSettings.whyChargeDetails} onChange={handleCancellationChange} required rows="4"
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm resize-none" />
            </div>
          </div>
        </div>

        {/* Reschedule section */}
        <div className="space-y-4 pt-4 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Rescheduling Alternative</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Alternative Title</label>
              <input type="text" name="rescheduleTitle" value={cancellationSettings.rescheduleTitle} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Button Label</label>
              <input type="text" name="rescheduleButtonLabel" value={cancellationSettings.rescheduleButtonLabel} onChange={handleCancellationChange} required
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-500 mb-1">Alternative Description</label>
              <textarea name="rescheduleDesc" value={cancellationSettings.rescheduleDesc} onChange={handleCancellationChange} required rows="3"
                className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm resize-none" />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-4 border-t border-gray-100">
          <button type="submit" disabled={cancellationLoading}
            className="px-8 py-3 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-red-100 transition-all">
            {cancellationLoading ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-5 h-5" />}
            Save Policy Settings
          </button>
        </div>
      </form>
    </motion.div>
  );
};

export default CancellationPolicySettings;
