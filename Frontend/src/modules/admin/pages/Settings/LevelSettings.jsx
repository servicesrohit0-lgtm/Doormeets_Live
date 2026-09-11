import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FiAward, FiSave, FiInfo } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { getSettings, updateSettings } from '../../services/settingsService';
import ImageUploader from '../../components/ImageUploader';
import useAdminRole from '../../hooks/useAdminRole';

// Relocated out of the Settings page's card-grid (was activeView === 'levels') into its own
// sidebar entry — see adminMenu.json ("Level Settings", VENDOR MANAGEMENT). Same state, same
// fetch/save calls, same JSX as before; only now fetches its own copy of Settings on mount
// instead of sharing the parent Settings page's.
const LevelSettings = () => {
  const { canEdit } = useAdminRole();
  const [activeLevelTab, setActiveLevelTab] = useState('L3');
  const [levelConfigSettings, setLevelConfigSettings] = useState({
    L3: {
      badge: 'Bronze Partner',
      badgeImage: '',
      name: 'Level 3 (Beginner)',
      color: '#D97706',
      desc: 'You are currently on Level 3. Complete more jobs and maintain high ratings to upgrade your level.',
      customSteps: [
        'Complete at least 15 customer bookings',
        'Maintain minimum 4.2 customer rating',
        'Achieve 85%+ booking completion rate'
      ],
      targetJobs: 15,
      targetRating: 4.2,
      targetCompletionRate: 85
    },
    L2: {
      badge: 'Silver Partner',
      badgeImage: '',
      name: 'Level 2 (Professional)',
      color: '#0D9488',
      desc: 'Great job! You are a Level 2 partner. Keep providing excellent service to climb to the top Level 1.',
      customSteps: [
        'Complete at least 50 customer bookings',
        'Maintain minimum 4.7 customer rating',
        'Achieve 92%+ booking completion rate'
      ],
      targetJobs: 50,
      targetRating: 4.7,
      targetCompletionRate: 92
    },
    L1: {
      badge: 'Gold Elite Partner',
      badgeImage: '',
      name: 'Level 1 (Expert)',
      color: '#EAB308',
      desc: 'Congratulations! You are a Level 1 Elite partner. You receive the highest preference in matching and premium job bookings.',
      customSteps: [
        'Complete at least 10 bookings every month',
        'Maintain 4.7+ customer rating',
        'Zero safety violations or major complaints'
      ],
      targetJobs: 10,
      targetRating: 4.7,
      maintenanceDesc: 'Complete at least 10 bookings every month',
      violationDesc: 'Zero safety violations or major complaints'
    }
  });
  const [levelsLoading, setLevelsLoading] = useState(false);

  useEffect(() => {
    const loadLevelSettings = async () => {
      try {
        const res = await getSettings();
        if (res.success && res.settings?.levelConfig) {
          setLevelConfigSettings(res.settings.levelConfig);
        }
      } catch (error) {
        console.error('Error loading level settings:', error);
      }
    };
    loadLevelSettings();
  }, []);

  const handleLevelsSave = async (e) => {
    e.preventDefault();
    if (!canEdit) {
      toast.error('You do not have permission to edit level settings (View Only mode)');
      return;
    }
    setLevelsLoading(true);
    try {
      await updateSettings({ levelConfig: levelConfigSettings });
      toast.success('Level configuration settings updated');
    } catch (error) {
      toast.error('Failed to update level configuration settings');
    } finally {
      setLevelsLoading(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
      <div className="max-w-3xl mx-auto bg-white rounded-xl p-8 shadow-sm border border-gray-100">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-amber-100 rounded-lg">
            <FiAward className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-800 uppercase tracking-wide">Vendor Levels Config</h2>
            <p className="text-xs text-gray-500">Configure target requirements and upgrade steps dynamically</p>
          </div>
        </div>

        {!canEdit && (
          <div className="mb-6 p-3.5 bg-amber-50/80 border border-amber-200 text-amber-900 rounded-xl text-xs font-semibold flex items-center gap-2.5 shadow-xs">
            <FiInfo className="w-4 h-4 text-amber-600 shrink-0" />
            <span>View Only Mode: You can review level settings and upgrade steps, but editing is disabled.</span>
          </div>
        )}

        {/* Tabs for Levels */}
        <div className="flex gap-2 mb-6 border-b border-gray-100 pb-3">
          {['L3', 'L2', 'L1'].map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setActiveLevelTab(lvl)}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                activeLevelTab === lvl
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {lvl === 'L3' ? 'Level 3 (Beginner)' : lvl === 'L2' ? 'Level 2 (Professional)' : 'Level 1 (Expert)'}
            </button>
          ))}
        </div>

        <form onSubmit={handleLevelsSave} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Badge Title</label>
              <input
                type="text"
                disabled={!canEdit}
                value={levelConfigSettings[activeLevelTab].badge}
                onChange={(e) => {
                  const val = e.target.value;
                  setLevelConfigSettings((prev) => ({
                    ...prev,
                    [activeLevelTab]: { ...prev[activeLevelTab], badge: val }
                  }));
                }}
                required
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Level Name</label>
              <input
                type="text"
                disabled={!canEdit}
                value={levelConfigSettings[activeLevelTab].name}
                onChange={(e) => {
                  const val = e.target.value;
                  setLevelConfigSettings((prev) => ({
                    ...prev,
                    [activeLevelTab]: { ...prev[activeLevelTab], name: val }
                  }));
                }}
                required
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          {/* Badge Image */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Badge Image</label>
            <div className="max-w-xs">
              {canEdit ? (
                <ImageUploader
                  value={levelConfigSettings[activeLevelTab].badgeImage || ''}
                  onChange={(url) => {
                    setLevelConfigSettings((prev) => ({
                      ...prev,
                      [activeLevelTab]: { ...prev[activeLevelTab], badgeImage: url }
                    }));
                  }}
                  accent="indigo"
                  objectFit="contain"
                  previewHeight="h-28"
                  hint="Drag & drop or click • PNG with transparent background works best • max 2MB"
                  maxSizeMb={2}
                />
              ) : levelConfigSettings[activeLevelTab].badgeImage ? (
                <div className="w-28 h-28 rounded-xl border border-gray-200 p-2 bg-gray-50 flex items-center justify-center">
                  <img src={levelConfigSettings[activeLevelTab].badgeImage} alt="Badge" className="max-h-full object-contain" />
                </div>
              ) : (
                <p className="text-xs text-gray-400 italic">No custom badge image set (default badge will be used).</p>
              )}
            </div>
            <p className="text-[10px] text-gray-400 mt-1">Shown on the vendor's level badge for {levelConfigSettings[activeLevelTab].name}. Leave blank to keep the default text-only badge.</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Level Description</label>
            <textarea
              disabled={!canEdit}
              value={levelConfigSettings[activeLevelTab].desc}
              onChange={(e) => {
                const val = e.target.value;
                setLevelConfigSettings((prev) => ({
                  ...prev,
                  [activeLevelTab]: { ...prev[activeLevelTab], desc: val }
                }));
              }}
              required
              rows="2"
              className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs mb-4 disabled:opacity-75 disabled:cursor-not-allowed"
            />

            <div className="bg-amber-50/50 p-4 rounded-xl border border-amber-100/80">
              <div className="flex items-center justify-between mb-3">
                <label className="block text-xs font-black text-amber-900 uppercase tracking-wider">
                  Level Upgrade Steps (Shown in Ticket Card)
                </label>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setLevelConfigSettings(prev => {
                        const current = prev[activeLevelTab].customSteps || [];
                        return {
                          ...prev,
                          [activeLevelTab]: {
                            ...prev[activeLevelTab],
                            customSteps: [...current, '']
                          }
                        };
                      });
                    }}
                    className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-extrabold transition-all shadow-xs"
                  >
                    + Add Step
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {(levelConfigSettings[activeLevelTab].customSteps || []).map((stepText, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-amber-200 text-amber-900 font-extrabold text-[10px] flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={stepText}
                      placeholder={`Step ${idx + 1} description...`}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLevelConfigSettings(prev => {
                          const list = [...(prev[activeLevelTab].customSteps || [])];
                          list[idx] = val;
                          return {
                            ...prev,
                            [activeLevelTab]: {
                              ...prev[activeLevelTab],
                              customSteps: list
                            }
                          };
                        });
                      }}
                      className="flex-1 px-3 py-2 bg-white border border-gray-200 rounded-lg outline-none focus:border-amber-500 text-xs font-semibold text-gray-800 disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setLevelConfigSettings(prev => {
                            const list = (prev[activeLevelTab].customSteps || []).filter((_, i) => i !== idx);
                            return {
                              ...prev,
                              [activeLevelTab]: {
                                ...prev[activeLevelTab],
                                customSteps: list
                              }
                            };
                          });
                        }}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg text-xs font-bold transition-all"
                        title="Delete Step"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100">
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wide mb-4">Requirements & Targets</h3>

            {activeLevelTab !== 'L1' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Target Completed Bookings</label>
                  <input
                    type="number"
                    disabled={!canEdit}
                    value={levelConfigSettings[activeLevelTab].targetJobs}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setLevelConfigSettings((prev) => ({
                        ...prev,
                        [activeLevelTab]: { ...prev[activeLevelTab], targetJobs: val }
                      }));
                    }}
                    required
                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Min Customer Rating (0 - 5)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="5"
                    disabled={!canEdit}
                    value={levelConfigSettings[activeLevelTab].targetRating}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setLevelConfigSettings((prev) => ({
                        ...prev,
                        [activeLevelTab]: { ...prev[activeLevelTab], targetRating: val }
                      }));
                    }}
                    required
                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Min Completion Rate (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    disabled={!canEdit}
                    value={levelConfigSettings[activeLevelTab].targetCompletionRate}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setLevelConfigSettings((prev) => ({
                        ...prev,
                        [activeLevelTab]: { ...prev[activeLevelTab], targetCompletionRate: val }
                      }));
                    }}
                    required
                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Min Customer Rating (0 - 5)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      disabled={!canEdit}
                      value={levelConfigSettings.L1.targetRating}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setLevelConfigSettings((prev) => ({
                          ...prev,
                          L1: { ...prev.L1, targetRating: val }
                        }));
                      }}
                      required
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Monthly Jobs Target (Volume Info)</label>
                    <input
                      type="number"
                      disabled={!canEdit}
                      value={levelConfigSettings.L1.targetJobs}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setLevelConfigSettings((prev) => ({
                          ...prev,
                          L1: { ...prev.L1, targetJobs: val }
                        }));
                      }}
                      required
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Maintenance Description Text</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={levelConfigSettings.L1.maintenanceDesc}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLevelConfigSettings((prev) => ({
                          ...prev,
                          L1: { ...prev.L1, maintenanceDesc: val }
                        }));
                      }}
                      required
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-1.5">Violations / Safety Rules Text</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={levelConfigSettings.L1.violationDesc}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLevelConfigSettings((prev) => ({
                          ...prev,
                          L1: { ...prev.L1, violationDesc: val }
                        }));
                      }}
                      required
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-amber-500 transition-all font-bold text-gray-800 text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {canEdit && (
            <div className="flex justify-end pt-4 border-t border-gray-100 font-bold text-xs uppercase tracking-wider">
              <button
                type="submit"
                disabled={levelsLoading}
                className="px-6 py-2.5 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-amber-200 text-xs font-bold"
              >
                {levelsLoading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-4 h-4" />}
                Save Level Config
              </button>
            </div>
          )}
        </form>
      </div>
    </motion.div>
  );
};

export default LevelSettings;
