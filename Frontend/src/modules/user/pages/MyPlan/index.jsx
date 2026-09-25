import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiX, FiCheck } from 'react-icons/fi';
import { getPlans } from '../../services/planService';
import { userAuthService } from '../../../../services/authService';
import { configService } from '../../../../services/configService';
import { toast } from 'react-hot-toast';

const MyPlan = () => {
  const navigate = useNavigate();

  const [plans, setPlans] = useState([]);
  const [user, setUser] = useState(null);
  const [selectedPlanId, setSelectedPlanId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [imageLoaded, setImageLoaded] = useState(false);

  const [config, setConfig] = useState({
    bgImageUrl: '/assets/subscription-hero.jpg',
    brandName: 'Doormeets',
    title: 'Premium Membership Plans',
    subtitle: 'Unlock exclusive savings and free doorstep services.',
    bulletPoints: [
      'Access to all premium categories and services',
      'Priority booking with top-rated professionals',
      'Zero visiting charges or platform fees',
      'Exclusive promotions and discounts'
    ],
    buttonText: 'Subscribe Now',
    termsText: 'By continuing, you agree to our Terms of Service and Privacy Policy.',
    restoreText: 'Restore'
  });

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const [plansRes, userRes, settingsRes] = await Promise.all([
        getPlans(),
        userAuthService.getProfile(),
        configService.getSettings()
      ]);

      if (plansRes.success) {
        setPlans(plansRes.data);
        if (plansRes.data.length > 0) {
          // Pre-select active or first plan
          const activePlan = plansRes.data.find(p => userRes.user?.plans?.isActive && p.name === userRes.user.plans.name);
          setSelectedPlanId(activePlan ? activePlan._id : plansRes.data[0]._id);
        }
      }
      if (userRes.success) setUser(userRes.user);
      if (settingsRes.success && settingsRes.settings?.userPlanPageConfig) {
        setConfig(settingsRes.settings.userPlanPageConfig);
      }

    } catch (error) {
      console.error(error);
      toast.error('Could not load plan data');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white" style={{ fontFamily: "'Inter', sans-serif" }}>
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#B33A35]"></div>
      </div>
    );
  }

  const selectedPlan = plans.find(p => p._id === selectedPlanId);
  const currentPlan = user?.plans;
  const isCurrentActive = currentPlan?.isActive && currentPlan?.name === selectedPlan?.name;

  return (
    <div className="min-h-screen bg-slate-50 flex justify-center items-center md:py-10" style={{ fontFamily: "'Inter', sans-serif" }}>
      <div className="w-full max-w-md md:max-w-4xl bg-white min-h-screen md:min-h-0 md:rounded-2xl relative flex flex-col md:flex-row justify-start gap-2 md:gap-0 shadow-lg md:shadow-xl overflow-hidden pb-6 md:pb-0">
        
        {/* Left Column (Banner Image & Benefits) */}
        <div className="w-full md:w-1/2 flex flex-col border-r border-gray-100">
          {/* Top Banner Image */}
          <div className="relative w-full h-[320px] md:h-[380px] overflow-hidden bg-gray-100 dark:bg-zinc-800">
            {/* Loading Skeleton */}
            {!imageLoaded && (
              <div className="absolute inset-0 bg-gradient-to-r from-gray-200 via-gray-300 to-gray-200 dark:from-zinc-700 dark:via-zinc-800 dark:to-zinc-700 animate-pulse flex items-center justify-center">
                <div className="w-6 h-6 border-2 border-red-500/20 border-t-red-500 rounded-full animate-spin"></div>
              </div>
            )}
            
            <img 
              src={config.bgImageUrl || '/assets/subscription-hero.jpg'} 
              alt="Premium membership banner" 
              onLoad={() => setImageLoaded(true)}
              onError={(e) => {
                e.target.src = '/assets/subscription-hero.jpg';
                setImageLoaded(true);
              }}
              className={`w-full h-full object-cover transition-opacity duration-300 ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
            />
            {/* Soft gradient fading to white bottom */}
            <div className="absolute inset-0 bg-gradient-to-t from-white via-white/35 to-transparent"></div>
            
            {/* Close Button */}
            <button 
              onClick={() => navigate(-1)}
              className="absolute top-6 left-4 w-9 h-9 rounded-full bg-black/15 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer hover:bg-black/30 transition-all border border-white/20"
            >
              <FiX className="w-5 h-5" />
            </button>

            {/* Logo and Titles overlay */}
            <div className="absolute bottom-3 left-6 right-6 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1.5">
                <span className="text-xl font-black tracking-wider text-[#B33A35] uppercase" style={{ fontFamily: "'Outfit', sans-serif" }}>{config.brandName || 'Doormeets'}</span>
              </div>
              <h2 className="text-lg font-black text-gray-950 leading-tight" style={{ fontFamily: "'Outfit', sans-serif" }}>{config.title || 'Premium Membership Plans'}</h2>
              <p className="text-[11px] font-semibold text-gray-600 mt-1 max-w-xs mx-auto leading-normal">{config.subtitle || 'Unlock exclusive savings and free doorstep services.'}</p>
            </div>
          </div>

          {/* Benefits Checkmarks List */}
          <div className="px-6 py-4 space-y-2 md:p-8 md:space-y-3.5">
            {(config.bulletPoints || []).map((point, idx) => (
              <div key={idx} className="flex items-start gap-2.5 text-xs text-gray-700">
                <div className="w-4 h-4 bg-[#B33A35]/10 text-[#B33A35] rounded-full flex items-center justify-center shrink-0 mt-0.5">
                  <FiCheck className="w-3 h-3 stroke-[3]" />
                </div>
                <span className="font-bold">{point}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column (Plans & Subscribe action button) */}
        <div className="w-full md:w-1/2 flex flex-col justify-between p-0 md:p-8">
          <div>
            <h3 className="hidden md:block text-base font-black text-gray-800 mb-6 uppercase tracking-wider" style={{ fontFamily: "'Outfit', sans-serif" }}>Choose Your Plan</h3>
            
            {/* Plan Options Horizontally Scrollable on Mobile, Grid on Desktop */}
            <div className="px-6 mt-1 pt-4 flex gap-4 overflow-x-auto pb-4 scrollbar-hide scroll-smooth snap-x snap-mandatory md:px-0 md:mt-0 md:pt-4 md:pb-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-x-visible">
              {plans.map((plan) => {
                const isSelected = selectedPlanId === plan._id;
                const isCurrent = currentPlan?.isActive && currentPlan?.name === plan.name;
                
                // Automatically tag higher plans
                const isPremiumTier = plan.name.toLowerCase().includes('gold') || plan.name.toLowerCase().includes('platinum') || plan.name.toLowerCase().includes('diamond');

                return (
                  <div 
                    key={plan._id}
                    onClick={() => setSelectedPlanId(plan._id)}
                    className={`relative cursor-pointer p-4 rounded-xl border-2 transition-all flex flex-col justify-between h-[120px] min-w-[155px] max-w-[155px] md:min-w-0 md:max-w-none shrink-0 snap-center ${
                      isSelected 
                        ? 'border-[#B33A35] bg-[#B33A35]/5 shadow-md ring-1 ring-[#B33A35]/20' 
                        : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}
                  >
                    {isPremiumTier && (
                      <span className="absolute -top-2.5 right-4 z-10 bg-[#B33A35] text-white text-[8px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest shadow-sm whitespace-nowrap" style={{ fontFamily: "'Outfit', sans-serif" }}>
                        Best Value
                      </span>
                    )}
                    {isCurrent && (
                      <span className="absolute -top-2.5 left-4 z-10 bg-emerald-500 text-white text-[8px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest shadow-sm whitespace-nowrap" style={{ fontFamily: "'Outfit', sans-serif" }}>
                        Active
                      </span>
                    )}
                    <div>
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest" style={{ fontFamily: "'Outfit', sans-serif" }}>{plan.name}</p>
                      <p className="text-2xl font-black text-gray-900 mt-1" style={{ fontFamily: "'Outfit', sans-serif" }}>₹{plan.price}</p>
                      <p className="text-[9px] font-semibold text-gray-500 uppercase tracking-wider">per {plan.duration || '1'} Months</p>
                    </div>
                    {plan.tagline && (
                      <p className="text-[9px] font-black text-[#B33A35] uppercase tracking-wider truncate mt-1" style={{ fontFamily: "'Outfit', sans-serif" }}>{plan.tagline}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dynamic Action Button */}
          <div className="px-6 mt-6 pb-6 md:px-0 md:pb-0 md:mt-8">
            <button 
              onClick={() => {
                if (!selectedPlan) return;
                if (isCurrentActive) {
                  toast.success("You are currently enjoying this plan");
                  return;
                }
                navigate(`/user/my-plan/${selectedPlan._id}`);
              }}
              className={`w-full py-3.5 text-white font-extrabold text-xs uppercase tracking-widest rounded-xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1.5 ${
                isCurrentActive
                  ? 'bg-emerald-500 shadow-emerald-100 cursor-not-allowed'
                  : 'bg-[#B33A35] hover:bg-[#9E2E2A] shadow-[#B33A35]/20'
              }`}
              style={{ fontFamily: "'Outfit', sans-serif" }}
            >
              {isCurrentActive ? 'Active Plan' : (config.buttonText || 'Subscribe Now')}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

export default MyPlan;
