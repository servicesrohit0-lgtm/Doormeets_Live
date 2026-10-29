import React, { useState, useEffect } from 'react';
import useAdminRole from '../../hooks/useAdminRole';
import { motion } from 'framer-motion';
import { FiFileText, FiSave } from 'react-icons/fi';
import { FaRupeeSign } from 'react-icons/fa';
import { toast } from 'react-hot-toast';
import { getSettings, updateSettings } from '../../services/settingsService';
import ImageUploader from '../../components/ImageUploader';

// Relocated out of the Settings page's card-grid (was activeView === 'financial') into its own
// sidebar entry — see adminMenu.json ("Financial Info", FINANCIAL MANAGEMENT).
//
// One deliberate behavior refinement made while moving this: the old inline form saved via
// `updateSettings(financialSettings)` — the *entire* shared financial-settings object. That was
// harmless only because Financial Info and System & Support were tabs of the one Settings page
// sharing a single `financialSettings` copy — saving one tab's form re-sent the other tab's
// fields too, but at whatever value they already held in that same shared state. Now that this
// is a separate page with its own independent fetch, a bulk save here would risk silently
// overwriting System & Support's fields (e.g. Booking Buffer Hours) with a stale snapshot from
// whenever this page happened to load. So this page's save is scoped to just the 3 fields its
// own form edits — same visible behavior ("Save Changes" saves what's shown on this form), no
// invisible side-channel to the fields System & Support owns.
const FinancialInfo = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayConfigure = canDo('financial_info', 'configure');

  const [financialSettings, setFinancialSettings] = useState({
    serviceGstPercentage: 18,
    vendorCashLimit: 10000,
    walletCreditValue: 10,
    // How much of one booking a CUSTOMER may pay from their wallet balance (refunds, referral
    // rewards, gift cards). Not to be confused with walletCreditValue above, which is the vendor
    // wallet's ₹-per-Credit rate.
    maxWalletUsagePercentage: 30,
    vendorTaxRatesByType: { unregistered: 5, registered: 5, composite: 5 }
    // TDS Deduction (%) for vendor withdrawals lives at Admin → Commission, not here — one field,
    // one place, so it can't drift out of sync with itself.
  });
  const [loading, setLoading] = useState(false);

  const [billingSettings, setBillingSettings] = useState({
    companyName: 'TodayMyDream',
    companyGSTIN: '',
    companyPAN: '',
    companyAddress: '',
    companyCity: '',
    companyState: '',
    companyPincode: '',
    companyPhone: '',
    companyEmail: '',
    companyCIN: '',
    companyWebsite: '',
    invoicePrefix: 'INV',
    partnerInvoicePrefix: 'PART',
    sacCode: '998599',
    platformSacCode: '999799',
    invoiceTitle: 'Convenience and Platform Fee',
    partnerInvoiceTitle: 'Service Charges',
    companyLogo: '',
    companySignature: ''
  });
  const [billingLoading, setBillingLoading] = useState(false);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const res = await getSettings();
        if (res.success && res.settings) {
          setFinancialSettings({
            serviceGstPercentage: res.settings.serviceGstPercentage ?? 18,
            vendorCashLimit: res.settings.vendorCashLimit || 10000,
            walletCreditValue: res.settings.walletCreditValue || 10,
            maxWalletUsagePercentage: res.settings.maxWalletUsagePercentage ?? 30,
            vendorTaxRatesByType: {
              unregistered: res.settings.vendorTaxRatesByType?.unregistered ?? 5,
              registered: res.settings.vendorTaxRatesByType?.registered ?? 5,
              composite: res.settings.vendorTaxRatesByType?.composite ?? 5
            }
          });
          setBillingSettings({
            companyName: res.settings.companyName || 'TodayMyDream',
            companyGSTIN: res.settings.companyGSTIN || '',
            companyPAN: res.settings.companyPAN || '',
            companyAddress: res.settings.companyAddress || '',
            companyCity: res.settings.companyCity || '',
            companyState: res.settings.companyState || '',
            companyPincode: res.settings.companyPincode || '',
            companyPhone: res.settings.companyPhone || '',
            companyEmail: res.settings.companyEmail || '',
            companyCIN: res.settings.companyCIN || '',
            companyWebsite: res.settings.companyWebsite || '',
            invoicePrefix: res.settings.invoicePrefix || 'INV',
            partnerInvoicePrefix: res.settings.partnerInvoicePrefix || 'PART',
            sacCode: res.settings.sacCode !== undefined && res.settings.sacCode !== null ? res.settings.sacCode : '998599',
            platformSacCode: res.settings.platformSacCode || '999799',
            invoiceTitle: res.settings.invoiceTitle || 'Convenience and Platform Fee',
            partnerInvoiceTitle: res.settings.partnerInvoiceTitle || 'Service Charges',
            companyLogo: res.settings.companyLogo || '',
            companySignature: res.settings.companySignature || ''
          });
        }
      } catch (error) {
        console.error('Error loading financial settings:', error);
      }
    };
    loadSettings();
  }, []);

  const handleFinancialChange = (e) => {
    const { name, value } = e.target;
    setFinancialSettings(prev => ({
      ...prev,
      [name]: Number(value)
    }));
  };

  const handleVendorTaxTypeChange = (type, value) => {
    setFinancialSettings(prev => ({
      ...prev,
      vendorTaxRatesByType: { ...prev.vendorTaxRatesByType, [type]: Number(value) }
    }));
  };

  const handleFinancialSave = async (e) => {
    e.preventDefault();
    if (financialSettings.maxWalletUsagePercentage < 0 || financialSettings.maxWalletUsagePercentage > 100) {
      toast.error('User wallet usage must be between 0 and 100');
      return;
    }
    setLoading(true);
    try {
      await updateSettings({
        serviceGstPercentage: financialSettings.serviceGstPercentage,
        vendorCashLimit: financialSettings.vendorCashLimit,
        walletCreditValue: financialSettings.walletCreditValue,
        maxWalletUsagePercentage: financialSettings.maxWalletUsagePercentage,
        vendorTaxRatesByType: financialSettings.vendorTaxRatesByType
      });
      toast.success('Financial settings updated');
    } catch (error) {
      toast.error('Failed to update settings');
    } finally {
      setLoading(false);
    }
  };

  const handleBillingChange = (e) => {
    const { name, value } = e.target;
    // Auto-uppercase for specific fields
    const upperFields = ['companyGSTIN', 'companyPAN', 'invoicePrefix', 'partnerInvoicePrefix'];
    const newValue = upperFields.includes(name) ? value.toUpperCase() : value;
    setBillingSettings(prev => ({ ...prev, [name]: newValue }));
  };

  const validateBilling = () => {
    const {
      companyName, companyGSTIN, companyPAN, companyAddress,
      companyCity, companyState, companyPincode,
      companyPhone, companyEmail, invoicePrefix
    } = billingSettings;

    if (!companyName?.trim()) return "Company Name is required";

    if (companyGSTIN?.trim()) {
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstRegex.test(companyGSTIN.trim())) return "Invalid GSTIN format (e.g., 27ABCDE1234F1Z5)";
    }

    if (companyPAN?.trim()) {
      const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
      if (!panRegex.test(companyPAN.trim())) return "Invalid PAN format (e.g., ABCDE1234F)";
    }

    if (!companyAddress?.trim()) return "Address is required";

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!companyEmail || !emailRegex.test(companyEmail)) return "Invalid Email Address";

    const phoneRegex = /^[6-9]\d{9}$/;
    if (!companyPhone || !phoneRegex.test(companyPhone)) return "Invalid Phone Number (must be 10 digits)";

    if (!companyCity?.trim()) return "City is required";
    if (!companyState?.trim()) return "State is required";

    const pincodeRegex = /^[1-9][0-9]{5}$/;
    if (!companyPincode || !pincodeRegex.test(companyPincode)) return "Invalid Pincode (must be 6 digits)";

    if (!invoicePrefix?.trim()) return "Invoice Prefix is required";

    return null;
  };

  const handleBillingSave = async (e) => {
    e.preventDefault();

    const error = validateBilling();
    if (error) return toast.error(error);

    setBillingLoading(true);
    try {
      await updateSettings(billingSettings);
      toast.success('Billing settings updated');
    } catch (error) {
      toast.error('Failed to update billing settings');
    } finally {
      setBillingLoading(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      className="grid grid-cols-1 lg:grid-cols-2 gap-8">

      {/* General Financial Settings */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 h-fit">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-green-100 rounded-lg">
            <FaRupeeSign className="w-5 h-5 text-green-600" />
          </div>
          <h2 className="text-lg font-bold text-gray-800">Financial Configuration</h2>
        </div>

        <form onSubmit={handleFinancialSave} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Platform GST (%)</label>
              <input type="number" name="serviceGstPercentage" value={financialSettings.serviceGstPercentage} onChange={handleFinancialChange}
                min="0" max="100"
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-bold text-gray-800" />
              <p className="text-[10px] text-gray-400 mt-1">GST applied to Platform Commission</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Vendor Cash Collection Limit (₹)</label>
              <input type="number" name="vendorCashLimit" value={financialSettings.vendorCashLimit} onChange={handleFinancialChange}
                min="0"
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-bold text-gray-800" />
              <p className="text-[10px] text-gray-400 mt-1">Applies to every vendor on Save — a vendor is auto-suspended from new bookings once their uncollected cash exceeds this. Override per-vendor from Settlements.</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Wallet Credit Value (₹ per Credit)</label>
              <input type="number" name="walletCreditValue" value={financialSettings.walletCreditValue} onChange={handleFinancialChange}
                min="0.01" step="0.01"
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-bold text-gray-800" />
              <p className="text-[10px] text-gray-400 mt-1">1 Credit = this many ₹ everywhere a vendor's wallet is shown, earned, or spent (job commission, incentives, booking-acceptance fees).</p>
            </div>

            {/* User wallet — how much of a booking a customer can pay from their wallet balance */}
            <div className="md:col-span-2 pt-2 border-t border-gray-100">
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">User Wallet Usage</label>
              <p className="text-[10px] text-gray-400 mb-3">
                The customer&apos;s own wallet (refunds, referral rewards, gift cards) — how much of ONE booking they may pay from it. The rest they pay online or in cash.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                <div>
                  <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Max wallet usage per booking (%)</label>
                  <div className="relative">
                    <input type="number" name="maxWalletUsagePercentage" value={financialSettings.maxWalletUsagePercentage} onChange={handleFinancialChange}
                      min="0" max="100" step="1"
                      className="w-full pl-4 pr-10 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-bold text-gray-800" />
                    <span className="absolute inset-y-0 right-3 flex items-center text-sm font-bold text-gray-400">%</span>
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1">0 = customers cannot use their wallet on bookings. 100 = they can pay a whole booking from it.</p>
                </div>
                <div className="rounded-lg bg-green-50/60 border border-green-100 p-3 text-xs text-gray-600 leading-relaxed">
                  <p className="font-semibold text-green-800 mb-0.5">Example</p>
                  On a ₹1,000 booking a customer can use up to{' '}
                  <b className="text-green-800">₹{Math.round(1000 * (Math.min(100, Math.max(0, Number(financialSettings.maxWalletUsagePercentage) || 0)) / 100)).toLocaleString('en-IN')}</b>{' '}
                  from their wallet (or their full balance, if that is lower).
                </div>
              </div>
            </div>

            <div className="md:col-span-2 pt-2 border-t border-gray-100">
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Vendor Tax by Registration Type</label>
              <p className="text-[10px] text-gray-400 mb-3">Total GST % deducted from a vendor's own payout (split 50/50 into CGST+SGST) — every vendor is one of these 3 types (set per-vendor in All Vendors), so this replaces the old flat rate above for all vendors.</p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Unregistered (%)</label>
                  <input type="number" value={financialSettings.vendorTaxRatesByType.unregistered}
                    onChange={(e) => handleVendorTaxTypeChange('unregistered', e.target.value)}
                    min="0" max="100" step="0.1"
                    className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-bold text-gray-800" />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Registered (%)</label>
                  <input type="number" value={financialSettings.vendorTaxRatesByType.registered}
                    onChange={(e) => handleVendorTaxTypeChange('registered', e.target.value)}
                    min="0" max="100" step="0.1"
                    className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-bold text-gray-800" />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Composite (%)</label>
                  <input type="number" value={financialSettings.vendorTaxRatesByType.composite}
                    onChange={(e) => handleVendorTaxTypeChange('composite', e.target.value)}
                    min="0" max="100" step="0.1"
                    className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-bold text-gray-800" />
                </div>
              </div>
            </div>


          </div>
          <div className="flex justify-end pt-2">
            <button data-perm-locked={!(mayConfigure) || undefined} type="submit" disabled={!(mayConfigure) || (loading)}
              className="px-6 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-green-200">
              {loading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-4 h-4" />}
              Save Changes
            </button>
          </div>
        </form>
      </div>

      {/* Billing Information */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 h-fit">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-indigo-100 rounded-lg">
            <FiFileText className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-800">Billing & Company Details</h2>
            <p className="text-xs text-gray-500">For invoices and tax documents</p>
          </div>
        </div>

        <form onSubmit={handleBillingSave} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Company Name</label>
            <input type="text" name="companyName" value={billingSettings.companyName} onChange={handleBillingChange}
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">GSTIN</label>
              <input type="text" name="companyGSTIN" value={billingSettings.companyGSTIN} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 uppercase" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">PAN</label>
              <input type="text" name="companyPAN" value={billingSettings.companyPAN} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 uppercase" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Full Address</label>
            <textarea name="companyAddress" value={billingSettings.companyAddress} onChange={handleBillingChange} rows="2"
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 resize-none" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Company Email</label>
              <input type="email" name="companyEmail" value={billingSettings.companyEmail} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Company Phone</label>
              <input type="text" name="companyPhone" value={billingSettings.companyPhone} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Company CIN</label>
              <input type="text" name="companyCIN" value={billingSettings.companyCIN} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 uppercase" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Company Website</label>
              <input type="text" name="companyWebsite" value={billingSettings.companyWebsite} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">City</label>
              <input type="text" name="companyCity" value={billingSettings.companyCity} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">State</label>
              <input type="text" name="companyState" value={billingSettings.companyState} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Pincode</label>
              <input type="text" name="companyPincode" value={billingSettings.companyPincode} onChange={handleBillingChange}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100 space-y-4">
            <h4 className="text-xs font-bold text-gray-700">Invoice Settings</h4>
            <p className="text-[10px] text-gray-400 -mt-2">
              A completed booking produces two tax invoices — your platform fee, and the partner&apos;s
              service charge issued on their behalf. Each needs its own SAC code and item title.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Company Logo</label>
                <ImageUploader
                  value={billingSettings.companyLogo}
                  onChange={(url) => setBillingSettings(prev => ({ ...prev, companyLogo: url }))}
                  accent="indigo"
                  objectFit="contain"
                  previewHeight="h-28"
                  hint="Drag & drop or click • PNG with transparent background works best • max 2MB"
                  maxSizeMb={2}
                />
                <p className="text-[10px] text-gray-400 mt-1">
                  Printed at the top of both invoice pages. Leave empty to use the built-in app logo.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Company Signature</label>
                <ImageUploader
                  value={billingSettings.companySignature}
                  onChange={(url) => setBillingSettings(prev => ({ ...prev, companySignature: url }))}
                  accent="indigo"
                  objectFit="contain"
                  previewHeight="h-28"
                  hint="Drag & drop or click • Digital signature / stamp image (PNG/JPG) • max 2MB"
                  maxSizeMb={2}
                />
                <p className="text-[10px] text-gray-400 mt-1">
                  Authorized digital signature & stamp printed at the bottom of company invoices.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Platform Invoice Prefix</label>
                <input type="text" name="invoicePrefix" value={billingSettings.invoicePrefix} onChange={handleBillingChange}
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 uppercase" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Partner Invoice Prefix</label>
                <input type="text" name="partnerInvoicePrefix" value={billingSettings.partnerInvoicePrefix} onChange={handleBillingChange}
                  placeholder="e.g. PIM"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 uppercase" />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Platform Fee SAC Code</label>
                <input type="text" name="platformSacCode" value={billingSettings.platformSacCode} onChange={handleBillingChange}
                  placeholder="e.g. 999799"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
                <p className="text-[10px] text-gray-400 mt-1">Printed on your platform fee invoice</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Service SAC Code</label>
                <input type="text" name="sacCode" value={billingSettings.sacCode} onChange={handleBillingChange}
                  placeholder="e.g. 998539"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
                <p className="text-[10px] text-gray-400 mt-1">Printed on the partner&apos;s service invoice</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Platform Item Title</label>
                <input type="text" name="invoiceTitle" value={billingSettings.invoiceTitle} onChange={handleBillingChange}
                  placeholder="e.g. Convenience and Platform Fee"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Partner Item Title</label>
                <input type="text" name="partnerInvoiceTitle" value={billingSettings.partnerInvoiceTitle} onChange={handleBillingChange}
                  placeholder="e.g. Service Charges"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500" />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button data-perm-locked={!(mayConfigure) || undefined} type="submit" disabled={!(mayConfigure) || (billingLoading)}
              className="px-6 py-2 bg-indigo-600 text-white rounded-lg text-sm hover:bg-indigo-700 flex items-center gap-2 disabled:opacity-60">
              {billingLoading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-4 h-4" />}
              Update Billing
            </button>
          </div>
        </form>
      </div>
    </motion.div>
  );
};

export default FinancialInfo;
