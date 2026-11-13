import React, { useState, useEffect } from 'react';
import useAdminRole from '../../hooks/useAdminRole';
import { motion } from 'framer-motion';
import { FiSave, FiSettings, FiClock, FiAlertTriangle } from 'react-icons/fi';
import { getSettings, updateSettings } from '../../services/settingsService';
import { zoneService } from '../../../../services/catalogService';
import { toast } from 'react-hot-toast';

const InstantBookingSettings = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayConfigure = canDo('bookings_instant', 'configure');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState({});
  const [zones, setZones] = useState([]);
  const [zoneEnabled, setZoneEnabled] = useState({});
  const [zoneSaving, setZoneSaving] = useState({});
  const [config, setConfig] = useState({
    isInstantBookingEnabled: true,
    instantBookingMarkup: 99,
    instantBookingVendorShare: 50,
    showArrivalTime: true
  });

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const [res, zoneRes] = await Promise.all([getSettings(), zoneService.getAll()]);
        const zoneList = Array.isArray(zoneRes?.zones) ? zoneRes.zones : [];
        setZones(zoneList);
        if (res.success && res.settings) {
          const overrides = res.settings.instantBookingZoneSettings || [];
          const legacyAllowList = (res.settings.instantBookingZoneIds || []).map(String);
          const perZone = {};
          zoneList.forEach((zone) => {
            const override = overrides.find((row) => String(row.zoneId?._id || row.zoneId) === String(zone._id));
            perZone[String(zone._id)] = override ? override.isEnabled === true
              : legacyAllowList.length === 0 || legacyAllowList.includes(String(zone._id));
          });
          setZoneEnabled(perZone);
          setConfig({
            isInstantBookingEnabled: res.settings.isInstantBookingEnabled !== undefined ? res.settings.isInstantBookingEnabled : true,
            instantBookingMarkup: res.settings.instantBookingMarkup !== undefined ? res.settings.instantBookingMarkup : 99,
            instantBookingVendorShare: res.settings.instantBookingVendorShare !== undefined ? res.settings.instantBookingVendorShare : 50,
            showArrivalTime: res.settings.showArrivalTime !== undefined ? res.settings.showArrivalTime : true
          });
        }
      } catch (error) {
        console.error('Error loading settings:', error);
        toast.error('Failed to load settings');
      } finally {
        setLoading(false);
      }
    };
    loadSettings();
  }, []);

  const handleSave = async (field, value) => {
    setSaving(prev => ({ ...prev, [field]: true }));
    try {
      const payload = { [field]: value };
      const res = await updateSettings(payload);
      if (res.success) {
        toast.success('Setting updated successfully');
      } else {
        toast.error('Failed to update setting');
      }
    } catch (error) {
      console.error(error);
      toast.error('Error updating setting');
    } finally {
      setSaving(prev => ({ ...prev, [field]: false }));
    }
  };

  const handleToggle = async (field) => {
    const newVal = !config[field];
    setConfig(prev => ({ ...prev, [field]: newVal }));
    await handleSave(field, newVal);
  };

  const handleZoneToggle = async (zoneId) => {
    const next = !zoneEnabled[zoneId];
    setZoneSaving((prev) => ({ ...prev, [zoneId]: true }));
    try {
      const zoneSettings = zones.map((zone) => ({ zoneId: String(zone._id), isEnabled: String(zone._id) === zoneId ? next : Boolean(zoneEnabled[String(zone._id)]) }));
      const res = await updateSettings({ instantBookingZoneSettings: zoneSettings });
      if (!res.success) throw new Error(res.message || 'Could not save zone settings.');
      setZoneEnabled((prev) => ({ ...prev, [zoneId]: next }));
      toast.success(`${zones.find((zone) => String(zone._id) === zoneId)?.name || 'Zone'} instant booking turned ${next ? 'ON' : 'OFF'}.`);
    } catch (error) {
      toast.error(error?.response?.data?.message || error.message || 'Could not save zone setting.');
    } finally {
      setZoneSaving((prev) => ({ ...prev, [zoneId]: false }));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 border-4 border-yellow-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6 max-w-3xl">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-yellow-100 rounded-lg">
          <FiSettings className="w-6 h-6 text-yellow-600 animate-spin-slow" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-gray-800">Instant Booking Settings</h2>
          <p className="text-sm text-gray-500">Configure priority booking options and customer ETA visibility</p>
        </div>
      </div>

      {/* Main Settings Card */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 space-y-6">
        
        {/* Toggle Mode */}
        <div className="flex items-center justify-between p-4 bg-yellow-50/30 rounded-xl border border-yellow-100">
          <div>
            <p className="font-semibold text-gray-800 flex items-center gap-1">⚡ Instant Booking Mode</p>
            <p className="text-xs text-gray-500 mt-1">Enable customers to book priority service instantly from checkout</p>
          </div>
          <button data-perm-locked={!(mayConfigure) || undefined}
            onClick={() => handleToggle('isInstantBookingEnabled')}
            disabled={!(mayConfigure) || (saving['isInstantBookingEnabled'])}
            className={`relative w-12 h-7 rounded-full transition-all duration-300 ${config.isInstantBookingEnabled ? 'bg-yellow-500' : 'bg-gray-200'}`}
          >
            <div className={`absolute top-1 left-1 w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-300 ${config.isInstantBookingEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="font-semibold text-gray-800">Instant Booking by Zone</h3>
            <p className="mt-1 text-xs text-gray-500">Choose which zones can accept instant bookings. The global switch above remains the master switch.</p>
          </div>
          {zones.length === 0 ? <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-500">No zones found.</p> : (
            <div className="divide-y divide-gray-100 rounded-xl border border-gray-200">
              {zones.map((zone) => {
                const id = String(zone._id);
                const effective = config.isInstantBookingEnabled && zoneEnabled[id];
                return <div key={id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div>
                    <p className="font-medium text-gray-800">{zone.name}</p>
                    <p className={`mt-0.5 text-xs font-semibold ${effective ? 'text-green-700' : 'text-gray-500'}`}>{effective ? 'ON' : config.isInstantBookingEnabled ? 'OFF' : 'OFF — global switch is off'}</p>
                  </div>
                  <button type="button" role="switch" aria-checked={Boolean(zoneEnabled[id])} aria-label={`Instant booking for ${zone.name}`}
                    data-perm-locked={!(mayConfigure) || undefined} onClick={() => handleZoneToggle(id)}
                    disabled={!(mayConfigure) || zoneSaving[id]}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${zoneEnabled[id] ? 'bg-green-600' : 'bg-gray-200'} disabled:cursor-not-allowed disabled:opacity-60`}>
                    <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${zoneEnabled[id] ? 'translate-x-5' : ''}`} />
                  </button>
                </div>;
              })}
            </div>
          )}
        </div>

        {config.isInstantBookingEnabled && (
          <div className="space-y-5 pt-2">
            
            {/* Markup Fee & Split Payout */}
            <div className="p-4 bg-gray-50 rounded-xl border border-gray-200/50 space-y-4">
              <div>
                <p className="font-semibold text-gray-800">Instant Booking Markup Fee (₹)</p>
                <p className="text-xs text-gray-500 mt-1">Extra priority fee added to the customer's total at checkout</p>
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  value={config.instantBookingMarkup}
                  onChange={(e) => setConfig(prev => ({ ...prev, instantBookingMarkup: Number(e.target.value) }))}
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-yellow-500 bg-white"
                  min="0"
                />
                <button data-perm-locked={!(mayConfigure) || undefined}
                  onClick={() => handleSave('instantBookingMarkup', config.instantBookingMarkup)}
                  disabled={!(mayConfigure) || (saving['instantBookingMarkup'])}
                  className="px-4 py-2 bg-yellow-500 hover:bg-yellow-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap flex items-center gap-1.5"
                >
                  {saving['instantBookingMarkup'] ? 'Saving...' : 'Save'}
                </button>
              </div>

              {/* Vendor Share Split Input */}
              <div className="pt-3 border-t border-gray-200/50 space-y-2">
                <div>
                  <p className="text-xs font-semibold text-gray-700">Vendor Share (₹)</p>
                  <p className="text-[10px] text-gray-400">Out of ₹{config.instantBookingMarkup}, how much is paid directly to the vendor (Remaining ₹{Math.max(0, config.instantBookingMarkup - config.instantBookingVendorShare)} goes to Admin)</p>
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={config.instantBookingVendorShare}
                    onChange={(e) => setConfig(prev => ({ ...prev, instantBookingVendorShare: Number(e.target.value) }))}
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-yellow-500 bg-white"
                    min="0"
                    max={config.instantBookingMarkup}
                  />
                  <button data-perm-locked={!(mayConfigure) || undefined}
                    onClick={() => handleSave('instantBookingVendorShare', config.instantBookingVendorShare)}
                    disabled={!(mayConfigure) || (saving['instantBookingVendorShare'])}
                    className="px-4 py-2 bg-yellow-500 hover:bg-yellow-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap flex items-center gap-1.5"
                  >
                    {saving['instantBookingVendorShare'] ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            </div>

            {/* Show Arrival Time Toggle — the actual hours value now lives in
                Settings → System Preferences → Booking Buffer (Hours), which drives both this
                estimate and the Instant slot window; it's edited only there to avoid two admin
                screens disagreeing on the same setting. */}
            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-200/50">
              <div>
                <p className="text-sm font-semibold text-gray-700">Show Arrival Time to Customer</p>
                <p className="text-[10px] text-gray-400 mt-1">
                  Displays "Arrives within X hours" on checkout and booking screens. The number of
                  hours is set in Settings → System Preferences → Booking Buffer (Hours).
                </p>
              </div>
              <button data-perm-locked={!(mayConfigure) || undefined}
                onClick={() => handleToggle('showArrivalTime')}
                disabled={!(mayConfigure) || (saving['showArrivalTime'])}
                className={`relative w-10 h-6 rounded-full shrink-0 ml-4 transition-all duration-300 ${config.showArrivalTime ? 'bg-yellow-500' : 'bg-gray-200'}`}
              >
                <div className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-300 ${config.showArrivalTime ? 'translate-x-4' : 'translate-x-0'}`} />
              </button>
            </div>

          </div>
        )}
      </div>
    </motion.div>
  );
};

export default InstantBookingSettings;
