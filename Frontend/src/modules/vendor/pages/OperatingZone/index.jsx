import React, { useState, useEffect } from 'react';
import { FiMapPin, FiInfo } from 'react-icons/fi';
import { vendorTheme as themeColors } from '../../../../theme';
import { vendorAuthService } from '../../../../services/authService';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import LogoLoader from '../../../../components/common/LogoLoader';

// Read-only — a worker doesn't manage their own business address/location like a vendor does.
// They just see whichever zone(s) their vendor or an admin assigned them to (Worker.zoneId /
// Worker.zoneIds, set in vendorWorkerController.js / adminWorkerController.js).
const OperatingZone = () => {
  const [loading, setLoading] = useState(true);
  const [zones, setZones] = useState([]);

  useEffect(() => {
    const loadZone = async () => {
      try {
        const res = await vendorAuthService.getProfile();
        if (res.vendor) {
          setZones(res.vendor.operatingZones || []);
        }
      } catch (error) {
        console.error('Failed to load operating zone:', error);
      } finally {
        setLoading(false);
      }
    };
    loadZone();
  }, []);

  return (
    <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Operating Zone" />

      <main className="px-3.5 py-4 max-w-lg mx-auto space-y-3">
        {loading ? (
          <div className="flex justify-center py-10">
            <LogoLoader fullScreen={false} inline={true} size="w-6 h-6" />
          </div>
        ) : zones.length > 0 ? (
          <div className="space-y-2.5">
            {zones.map((zone) => (
              <div
                key={zone.id}
                className="bg-white rounded-md p-3.5 shadow-2xs border border-gray-100 flex items-center gap-2.5"
              >
                <FiMapPin className="w-4 h-4 shrink-0" style={{ color: themeColors.icon }} />
                <p className="font-bold text-gray-900 text-xs md:text-sm">{zone.name}</p>
              </div>
            ))}
            <p className="text-[10px] text-gray-400 font-medium px-1">
              This is the zone your vendor or admin has assigned you to. Contact them if this needs to change.
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-md p-6 text-center shadow-2xs border border-gray-100">
            <div className="w-12 h-12 bg-blue-50 rounded-md flex items-center justify-center mx-auto mb-3 shadow-2xs">
              <FiInfo className="w-6 h-6 text-blue-500" />
            </div>
            <h3 className="text-sm font-bold text-gray-900 mb-1">No Zone Assigned Yet</h3>
            <p className="text-gray-500 text-xs font-medium">
              Your vendor or admin hasn't assigned you to an operating zone yet.
            </p>
          </div>
        )}
      </main>

      <BottomNav />
    </div>
  );
};

export default OperatingZone;
