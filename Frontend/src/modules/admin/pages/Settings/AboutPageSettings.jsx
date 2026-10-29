import React, { useState, useEffect } from 'react';
import useAdminRole from '../../hooks/useAdminRole';
import { motion } from 'framer-motion';
import { FiFileText, FiSave } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { getSettings, updateSettings } from '../../services/settingsService';

// Relocated out of the Settings page's card-grid (was activeView === 'about') into its own
// sidebar entry — see adminMenu.json ("About Page Content", SITE CONTENT). Same state, same
// fetch/save calls, same JSX as before; only now fetches its own copy of Settings on mount
// instead of sharing the parent Settings page's.
const AboutPageSettings = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayConfigure = canDo('about_page', 'configure');

  const [aboutSettings, setAboutSettings] = useState({
    title: 'Welcome to Doormeets',
    subtitle: 'Your trusted partner for premium home and personal care services.',
    happyCustomers: '10K+',
    servicePartners: '500+',
    appRating: '4.8',
    mission: 'Doormeets is dedicated to revolutionizing how you experience home services. We connect you with top-tier professionals to deliver safe, reliable, and high-quality services right at your doorstep. We believe in making life simpler, one service at a time.',
    logoUrl: '',
    features: [
      { title: 'Expert Providers', description: 'Verified professionals for all your needs', iconName: 'FiUsers' },
      { title: 'Safe & Secure', description: 'Your safety is our top priority', iconName: 'FiShield' },
      { title: 'On-Time Service', description: 'Punctual delivery at your convenience', iconName: 'FiClock' },
      { title: 'Quality Assured', description: 'Service with 100% satisfaction guarantee', iconName: 'FiAward' }
    ],
    steps: [
      { title: 'Book Details', desc: 'Select service & schedule time', iconName: 'FiSmartphone' },
      { title: 'Get Matched', desc: 'We assign a top-rated pro', iconName: 'FiUsers' },
      { title: 'Relax', desc: 'Enjoy high-quality service', iconName: 'FiSmile' }
    ]
  });
  const [aboutLoading, setAboutLoading] = useState(false);

  useEffect(() => {
    const loadAboutSettings = async () => {
      try {
        const res = await getSettings();
        if (res.success && res.settings?.aboutPageConfig) {
          const cfg = res.settings.aboutPageConfig;
          setAboutSettings({
            title: cfg.title || 'Welcome to Doormeets',
            subtitle: cfg.subtitle || 'Your trusted partner for premium home and personal care services.',
            happyCustomers: cfg.happyCustomers || '10K+',
            servicePartners: cfg.servicePartners || '500+',
            appRating: cfg.appRating || '4.8',
            mission: cfg.mission || 'Doormeets is dedicated to revolutionizing how you experience home services. We connect you with top-tier professionals to deliver safe, reliable, and high-quality services right at your doorstep. We believe in making life simpler, one service at a time.',
            logoUrl: cfg.logoUrl || '',
            features: cfg.features || [
              { title: 'Expert Providers', description: 'Verified professionals for all your needs', iconName: 'FiUsers' },
              { title: 'Safe & Secure', description: 'Your safety is our top priority', iconName: 'FiShield' },
              { title: 'On-Time Service', description: 'Punctual delivery at your convenience', iconName: 'FiClock' },
              { title: 'Quality Assured', description: 'Service with 100% satisfaction guarantee', iconName: 'FiAward' }
            ],
            steps: cfg.steps || [
              { title: 'Book Details', desc: 'Select service & schedule time', iconName: 'FiSmartphone' },
              { title: 'Get Matched', desc: 'We assign a top-rated pro', iconName: 'FiUsers' },
              { title: 'Relax', desc: 'Enjoy high-quality service', iconName: 'FiSmile' }
            ]
          });
        }
      } catch (error) {
        console.error('Error loading about page settings:', error);
      }
    };
    loadAboutSettings();
  }, []);

  const handleAboutChange = (e) => {
    const { name, value } = e.target;
    setAboutSettings(prev => ({ ...prev, [name]: value }));
  };

  const handleAboutSave = async (e) => {
    e.preventDefault();
    setAboutLoading(true);
    try {
      await updateSettings({ aboutPageConfig: aboutSettings });
      toast.success('About page settings updated');
    } catch (error) {
      toast.error('Failed to update about page settings');
    } finally {
      setAboutLoading(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      className="max-w-3xl mx-auto bg-white rounded-xl p-8 shadow-sm border border-gray-100">
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2 bg-pink-100 rounded-lg">
          <FiFileText className="w-5 h-5 text-pink-600" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-gray-800">About Page Config</h2>
          <p className="text-xs text-gray-500">Customize the 'Welcome to Doormeets' screen contents</p>
        </div>
      </div>

      <form onSubmit={handleAboutSave} className="space-y-6">
        <div>
          <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Hero Title</label>
          <input type="text" name="title" value={aboutSettings.title} onChange={handleAboutChange} required
            className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-pink-500 outline-none transition-all font-bold text-gray-800" />
          <p className="text-[10px] text-gray-400 mt-1">Hint: Use the word "Doormeets" inside to apply the signature red gradient styling</p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Hero Subtitle</label>
          <input type="text" name="subtitle" value={aboutSettings.subtitle} onChange={handleAboutChange} required
            className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-pink-500 outline-none transition-all text-gray-700" />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Custom Logo Image URL (Optional)</label>
          <input type="text" name="logoUrl" value={aboutSettings.logoUrl || ''} onChange={handleAboutChange}
            placeholder="e.g. https://domain.com/logo.png (leave blank for default app logo)"
            className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-pink-500 outline-none transition-all text-sm text-gray-800" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Happy Customers Stat</label>
            <input type="text" name="happyCustomers" value={aboutSettings.happyCustomers} onChange={handleAboutChange} required
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-pink-500 outline-none transition-all font-mono font-bold text-center" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Service Partners Stat</label>
            <input type="text" name="servicePartners" value={aboutSettings.servicePartners} onChange={handleAboutChange} required
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-pink-500 outline-none transition-all font-mono font-bold text-center" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">App Rating Stat</label>
            <input type="text" name="appRating" value={aboutSettings.appRating} onChange={handleAboutChange} required
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-pink-500 outline-none transition-all font-mono font-bold text-center" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Our Mission Statement</label>
          <textarea name="mission" value={aboutSettings.mission} onChange={handleAboutChange} required rows="4"
            className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-pink-500 outline-none transition-all text-sm text-gray-600 leading-relaxed resize-none" />
        </div>

        {/* Dynamic Features Configuration */}
        <div className="space-y-4 pt-4 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Why Choose Us Features (4 items)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {aboutSettings.features?.map((feat, idx) => (
              <div key={idx} className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                <span className="text-xs font-bold text-pink-600 uppercase">Feature #{idx + 1}</span>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase mb-1">Title</label>
                  <input type="text"
                    value={feat.title}
                    onChange={(e) => {
                      const newFeats = [...aboutSettings.features];
                      newFeats[idx].title = e.target.value;
                      setAboutSettings(prev => ({ ...prev, features: newFeats }));
                    }}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none focus:border-pink-500 text-gray-800 font-medium" />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase mb-1">Description</label>
                  <input type="text"
                    value={feat.description}
                    onChange={(e) => {
                      const newFeats = [...aboutSettings.features];
                      newFeats[idx].description = e.target.value;
                      setAboutSettings(prev => ({ ...prev, features: newFeats }));
                    }}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none focus:border-pink-500 text-gray-700" />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase mb-1">Feather Icon Name</label>
                  <input type="text"
                    value={feat.iconName}
                    placeholder="e.g. FiUsers, FiShield, FiClock, FiAward"
                    onChange={(e) => {
                      const newFeats = [...aboutSettings.features];
                      newFeats[idx].iconName = e.target.value;
                      setAboutSettings(prev => ({ ...prev, features: newFeats }));
                    }}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none focus:border-pink-500 font-mono text-pink-600 font-bold" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Dynamic How We Work Steps Configuration */}
        <div className="space-y-4 pt-4 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">How We Work Steps (3 items)</h3>
          <div className="space-y-3">
            {aboutSettings.steps?.map((step, idx) => (
              <div key={idx} className="p-4 bg-gray-50 border border-gray-200 rounded-xl grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="col-span-3 -mb-1 flex justify-between">
                  <span className="text-xs font-bold text-pink-600 uppercase">Step #{idx + 1}</span>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase mb-1">Step Title</label>
                  <input type="text"
                    value={step.title}
                    onChange={(e) => {
                      const newSteps = [...aboutSettings.steps];
                      newSteps[idx].title = e.target.value;
                      setAboutSettings(prev => ({ ...prev, steps: newSteps }));
                    }}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none focus:border-pink-500 text-gray-800 font-medium" />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase mb-1">Description</label>
                  <input type="text"
                    value={step.desc}
                    onChange={(e) => {
                      const newSteps = [...aboutSettings.steps];
                      newSteps[idx].desc = e.target.value;
                      setAboutSettings(prev => ({ ...prev, steps: newSteps }));
                    }}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none focus:border-pink-500 text-gray-700" />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase mb-1">Feather Icon Name</label>
                  <input type="text"
                    value={step.iconName}
                    placeholder="e.g. FiSmartphone, FiUsers, FiSmile"
                    onChange={(e) => {
                      const newSteps = [...aboutSettings.steps];
                      newSteps[idx].iconName = e.target.value;
                      setAboutSettings(prev => ({ ...prev, steps: newSteps }));
                    }}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-gray-200 rounded outline-none focus:border-pink-500 font-mono text-pink-600 font-bold" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end pt-4 border-t border-gray-50">
          <button data-perm-locked={!(mayConfigure) || undefined} type="submit" disabled={!(mayConfigure) || (aboutLoading)}
            className="px-8 py-3 bg-pink-600 text-white rounded-xl font-semibold hover:bg-pink-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-pink-100 transition-all">
            {aboutLoading ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-5 h-5" />}
            Save Config
          </button>
        </div>
      </form>
    </motion.div>
  );
};

export default AboutPageSettings;
