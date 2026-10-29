import React, { useState, useEffect } from 'react';
import useAdminRole from '../../hooks/useAdminRole';
import { motion } from 'framer-motion';
import { FiFileText, FiSave, FiInfo, FiPlus, FiTrash2 } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { getSettings, updateSettings } from '../../services/settingsService';
import ClampedText from '../../../user/pages/Checkout/components/ClampedText';

// Relocated out of the Settings page's card-grid (was activeView === 'cancellation-policy')
// into its own sidebar entry — see adminMenu.json ("Cancellation Policy", SITE CONTENT). Same
// state, same fetch/save calls, same JSX as before; only now fetches its own copy of Settings on
// mount instead of sharing the parent Settings page's.
const CancellationPolicySettings = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayConfigure = canDo('cancellation_policy', 'configure');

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
    rescheduleButtonLabel: 'Go Back to Booking',
    checkoutNoteTitle: 'Note',
    checkoutNoteDesc: 'This is a base booking cost. Additional service cost is decided by the partner after service bill preparation.',
    showCheckoutPolicy: false,
    checkoutPolicyTitle: 'Cancellation policy',
    checkoutPolicyText: '',
    checkoutPolicyShowLink: true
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
            rescheduleButtonLabel: cfg.rescheduleButtonLabel || 'Go Back to Booking',
            checkoutNoteTitle: cfg.checkoutNoteTitle || 'Note',
            checkoutNoteDesc: cfg.checkoutNoteDesc || 'This is a base booking cost. Additional service cost is decided by the partner after service bill preparation.',
            showCheckoutPolicy: cfg.showCheckoutPolicy || false,
            checkoutPolicyTitle: cfg.checkoutPolicyTitle || 'Cancellation policy',
            checkoutPolicyText: cfg.checkoutPolicyText || '',
            checkoutPolicyShowLink: cfg.checkoutPolicyShowLink !== undefined ? cfg.checkoutPolicyShowLink : true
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

        {/* Cart & Checkout Note & Policy Section */}
        <div className="space-y-5 pt-4 border-t border-gray-100">
          <div>
            <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Cart & Checkout Page Info</h3>
            <p className="text-xs text-gray-500 mt-0.5">Configure the Customer Note and optional Cancellation Policy for Cart & Checkout</p>
          </div>

          {/* Note Card Configuration */}
          <div className="p-4 bg-gray-50 rounded-xl space-y-3 border border-gray-200">
            <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">Customer Note Box</h4>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Note Card Title</label>
                <input type="text" name="checkoutNoteTitle" value={cancellationSettings.checkoutNoteTitle || ''} onChange={handleCancellationChange} required
                  placeholder="e.g. Note"
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Note Description (Customer Message)</label>
                <textarea name="checkoutNoteDesc" value={cancellationSettings.checkoutNoteDesc || ''} onChange={handleCancellationChange} required rows="2"
                  placeholder="This is a base booking cost. Additional service cost is decided by the partner after service bill preparation."
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm resize-none" />
              </div>
            </div>
          </div>

          {/* Cancellation Policy on Checkout */}
          {!cancellationSettings.showCheckoutPolicy ? (
            <div className="p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-gray-800">Checkout Cancellation Policy</h4>
                <p className="text-xs text-gray-500">Currently no cancellation policy is displayed on the Cart & Checkout page.</p>
              </div>
              <button
                type="button"
                onClick={() => setCancellationSettings(prev => ({
                  ...prev,
                  showCheckoutPolicy: true,
                  checkoutPolicyTitle: prev.checkoutPolicyTitle || 'Cancellation policy'
                }))}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-sm transition-all shrink-0 cursor-pointer"
              >
                <FiPlus className="w-4 h-4" /> Add Cancellation Policy
              </button>
            </div>
          ) : (
            <div className="p-4 bg-white rounded-xl space-y-4 border-2 border-red-100 shadow-xs">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-gray-800">Checkout Cancellation Policy</h4>
                  <p className="text-xs text-gray-500">This policy text will be shown to customers in the checkout sidebar.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCancellationSettings(prev => ({
                    ...prev,
                    showCheckoutPolicy: false,
                    checkoutPolicyText: ''
                  }))}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <FiTrash2 className="w-3.5 h-3.5" /> Remove Policy
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Policy Title</label>
                  <input
                    type="text"
                    name="checkoutPolicyTitle"
                    value={cancellationSettings.checkoutPolicyTitle || ''}
                    onChange={handleCancellationChange}
                    placeholder="e.g. Cancellation policy"
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Policy Summary Text</label>
                  <textarea
                    name="checkoutPolicyText"
                    value={cancellationSettings.checkoutPolicyText || ''}
                    onChange={handleCancellationChange}
                    rows="3"
                    placeholder="Write your custom cancellation policy here (e.g. Free cancellations if done before service starts or if partner is not assigned)..."
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none text-sm resize-none"
                  />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="checkoutPolicyShowLink"
                    checked={cancellationSettings.checkoutPolicyShowLink !== false}
                    onChange={(e) => setCancellationSettings(prev => ({ ...prev, checkoutPolicyShowLink: e.target.checked }))}
                    className="w-4 h-4 text-red-600 rounded border-gray-300 focus:ring-red-500 cursor-pointer"
                  />
                  <label htmlFor="checkoutPolicyShowLink" className="text-xs text-gray-600 font-medium cursor-pointer select-none">
                    Show "Read cancellation policy" link button to view full policy page
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Live Customer Preview */}
          <div className="mt-4 p-4 bg-gray-50 rounded-xl border border-gray-200">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-3">Live Customer Preview (Cart / Checkout Page)</span>
            <div className="space-y-3 max-w-md mx-auto bg-white p-4 rounded-xl border border-gray-200 shadow-xs">
              {/* Note Preview */}
              <div className="bg-blue-50/40 border border-blue-100 rounded-lg p-3 flex items-start gap-3">
                <div className="bg-blue-100/50 p-1.5 rounded-full shrink-0 mt-0.5 text-blue-600">
                  <FiInfo className="w-4 h-4" />
                </div>
                <div>
                  <h5 className="text-xs font-bold text-blue-600 mb-0.5">{cancellationSettings.checkoutNoteTitle || 'Note'}</h5>
                  <p className="text-xs text-gray-600 leading-relaxed">
                    {cancellationSettings.checkoutNoteDesc || 'This is a base booking cost. Additional service cost is decided by the partner after service bill preparation.'}
                  </p>
                </div>
              </div>

              {/* Policy Preview (if enabled) */}
              {cancellationSettings.showCheckoutPolicy && (
                <div className="border border-gray-200 rounded-lg p-3 bg-white">
                  <h5 className="text-xs font-bold text-gray-800 mb-1">{cancellationSettings.checkoutPolicyTitle || 'Cancellation policy'}</h5>
                  <ClampedText
                    text={cancellationSettings.checkoutPolicyText || 'Write your cancellation policy text above to preview it here.'}
                    lines={4}
                    className="text-[11px] text-gray-500 leading-relaxed"
                    linkColor="#dc2626"
                  />
                  {cancellationSettings.checkoutPolicyShowLink !== false && (
                    <span className="text-xs font-medium text-red-600 hover:underline cursor-pointer">Read cancellation policy</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-4 border-t border-gray-100">
          <button data-perm-locked={!(mayConfigure) || undefined} type="submit" disabled={!(mayConfigure) || (cancellationLoading)}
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
