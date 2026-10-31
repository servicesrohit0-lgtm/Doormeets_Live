import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { 
  FiArrowLeft, 
  FiCheck, 
  FiCalendar, 
  FiClock, 
  FiCreditCard, 
  FiInfo, 
  FiShield, 
  FiStar, 
  FiZap, 
  FiCheckCircle, 
  FiGift 
} from 'react-icons/fi';
import { getPlans } from '../../services/planService';
import { userAuthService } from '../../../../services/authService';
import { toast } from 'react-hot-toast';
import LogoLoader from '../../../../components/common/LogoLoader';
import { themeColors } from '../../../../theme';

const PlanDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();
  }, [id]);

  const fetchData = async () => {
    try {
      const [plansRes, userRes] = await Promise.all([
        getPlans(),
        userAuthService.getProfile()
      ]);

      if (plansRes.success) {
        const found = plansRes.data.find(p => p._id === id);
        if (found) {
          setPlan(found);
        } else {
          toast.error('Plan not found');
          navigate('/user/my-plan');
        }
      }
      if (userRes.success) setUser(userRes.user);

    } catch (error) {
      console.error(error);
      toast.error('Could not load plan details');
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <LogoLoader />;
  if (!plan) return null;

  const currentPlan = user?.plans;
  const isCurrent = currentPlan?.isActive && currentPlan?.name === plan.name;
  const isUpgrade = currentPlan?.isActive && plan.price > (currentPlan?.price || 0);
  const isDowngradeOrSame = currentPlan?.isActive && plan.price <= (currentPlan?.price || 0) && !isCurrent;

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  // Helper for tier badge color styling
  const getTierTheme = (name = '') => {
    const lower = name.toLowerCase();
    if (lower.includes('diamond')) {
      return {
        badgeClass: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20',
        starClass: 'fill-indigo-500 text-indigo-500'
      };
    }
    if (lower.includes('platinum')) {
      return {
        badgeClass: 'bg-slate-500/10 text-slate-800 dark:text-slate-200 border-slate-500/20',
        starClass: 'fill-slate-600 text-slate-600'
      };
    }
    if (lower.includes('gold')) {
      return {
        badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
        starClass: 'fill-amber-500 text-amber-500'
      };
    }
    if (lower.includes('silver')) {
      return {
        badgeClass: 'bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 border-zinc-500/20',
        starClass: 'fill-zinc-500 text-zinc-500'
      };
    }
    return {
      badgeClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
      starClass: 'fill-rose-500 text-rose-500'
    };
  };

  const tierTheme = getTierTheme(plan.name);

  // Previous plan inheritance logic
  const planOrder = ['Silver', 'Gold', 'Platinum', 'Diamond'];
  const currentPlanName = plan.name || '';
  const currentBaseName = planOrder.find(p => currentPlanName.toLowerCase().includes(p.toLowerCase()));
  const currentIndex = currentBaseName ? planOrder.indexOf(currentBaseName) : -1;
  const previousPlan = currentIndex > 0 ? planOrder[currentIndex - 1] : null;

  // Deduplicated Free Services
  const freeGroups = new Map();
  (plan.freeServices || []).forEach(svc => {
    const cid = String(svc.categoryId?._id || svc.categoryId || 'unknown');
    const tkey = (svc.title || '').trim().toLowerCase();
    const key = `${cid}_${tkey}`;
    if (!freeGroups.has(key)) freeGroups.set(key, svc);
  });
  const freeServicesList = Array.from(freeGroups.values());

  // Deduplicated Bonus / Complimentary Services
  const bonusGroups = new Map();
  (plan.bonusServices || []).forEach(bs => {
    const svc = bs.serviceId;
    if (!svc) return;
    const cid = String(bs.categoryId?._id || bs.categoryId || svc.categoryId?._id || svc.categoryId || 'unknown');
    const tkey = (svc.title || '').trim().toLowerCase();
    const key = `${cid}_${tkey}`;
    if (!bonusGroups.has(key)) {
      bonusGroups.set(key, {
        title: svc.title,
        categoryTitle: bs.categoryId?.title || svc?.categoryId?.title || 'Service'
      });
    }
  });
  const bonusServicesList = Array.from(bonusGroups.values());

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-slate-100 pb-36 relative" style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* Top Glassmorphic Navigation Header */}
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-white/90 dark:bg-zinc-900/90 border-b border-slate-200/80 dark:border-zinc-800 px-4 py-3">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-10 h-10 rounded-xl flex items-center justify-center border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-zinc-700 transition-colors shadow-xs cursor-pointer"
              title="Back"
            >
              <FiArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-base md:text-lg font-black text-slate-900 dark:text-white leading-tight" style={{ fontFamily: "'Outfit', sans-serif" }}>
                Plan Details
              </h1>
              <p className="text-[11px] font-semibold text-slate-500">
                {plan.name} Membership
              </p>
            </div>
          </div>
          {isCurrent && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5 shadow-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              Active Plan
            </span>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {/* 1. Hero Plan Card */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5 md:p-6 shadow-xs relative overflow-hidden">
          <div className="absolute top-0 right-0 w-36 h-36 bg-gradient-to-bl from-amber-500/10 via-[#B33A35]/5 to-transparent rounded-bl-full pointer-events-none" />

          {/* Top Badges */}
          <div className="flex items-center justify-between gap-2 mb-3 relative z-10 flex-wrap">
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border flex items-center gap-1.5 ${tierTheme.badgeClass}`}>
                <FiStar className={`w-3 h-3 ${tierTheme.starClass}`} />
                {plan.name} Tier
              </span>
              {plan.tagline && (
                <span className="px-2 py-0.5 rounded-md text-[9px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-zinc-800 uppercase tracking-wide">
                  {plan.tagline}
                </span>
              )}
            </div>
          </div>

          {/* Plan Name & Pricing */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-100 dark:border-zinc-800 pb-4 mb-4 relative z-10">
            <div>
              <h2 className="text-2xl md:text-3xl font-black text-slate-950 dark:text-white leading-tight" style={{ fontFamily: "'Outfit', sans-serif" }}>
                {plan.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Unlock exclusive savings & priority doorstep service benefits
              </p>
            </div>

            <div className="text-left sm:text-right shrink-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Pricing</p>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-3xl font-black text-[#B33A35]" style={{ fontFamily: "'Outfit', sans-serif" }}>
                  ₹{plan.price}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  / {plan.duration || '1'} Months
                </span>
              </div>
            </div>
          </div>

          {/* Description Quote */}
          {plan.description && (
            <div className="p-3.5 bg-slate-50 dark:bg-zinc-800/60 rounded-xl border border-slate-100 dark:border-zinc-800 text-xs font-medium text-slate-600 dark:text-slate-300 italic relative z-10 leading-relaxed">
              "{plan.description}"
            </div>
          )}
        </div>

        {/* 2. Complimentary Benefits from Previous Plan Section */}
        {previousPlan && (
          <div className="bg-gradient-to-br from-amber-500/10 via-orange-500/5 to-transparent dark:from-amber-950/20 dark:to-zinc-900 rounded-2xl border border-amber-300/50 dark:border-amber-700/30 p-5 shadow-xs relative overflow-hidden">
            <div className="flex items-start gap-3.5 mb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
                <FiGift className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <h3 className="text-sm md:text-base font-black text-slate-900 dark:text-white uppercase tracking-wide" style={{ fontFamily: "'Outfit', sans-serif" }}>
                    Extra Perks from Previous Tier
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Tier Booster Active
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  As a <strong className="text-slate-900 dark:text-white font-bold">{plan.name} Member</strong>, you automatically enjoy extra benefits from the <strong className="text-amber-800 dark:text-amber-300 font-bold bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 rounded">{previousPlan}</strong> tier in addition to your premium services.
                </p>
              </div>
            </div>
            <div className="pt-3 border-t border-amber-500/15 flex items-center justify-between text-[11px] font-bold text-amber-800 dark:text-amber-300">
              <span className="uppercase tracking-wider text-[10px]">Legacy Support Included</span>
              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                <FiCheckCircle className="w-4 h-4" />
                <span>All Previous Benefits Free</span>
              </div>
            </div>
          </div>
        )}

        {/* 3. Unlimited Service Categories Section */}
        {plan.freeCategories && plan.freeCategories.length > 0 && (
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5 shadow-xs">
            <div className="flex items-center gap-2.5 mb-3.5">
              <div className="w-8 h-8 rounded-lg bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center shrink-0">
                <FiZap className="w-4 h-4 fill-current" />
              </div>
              <div>
                <h3 className="text-sm md:text-base font-bold text-slate-900 dark:text-white leading-tight">
                  Unlimited Service Categories
                </h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                  Full free coverage on all service types in these categories
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {plan.freeCategories.map((cat, idx) => (
                <span
                  key={idx}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-zinc-700 flex items-center gap-1.5"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#B33A35]"></span>
                  {cat.title}
                </span>
              ))}
            </div>

            <p className="mt-3.5 text-[10px] text-slate-400 italic">
              * Installation, repair, and regular visits are 100% free for the categories listed above.
            </p>
          </div>
        )}

        {/* 4. Plan Inclusive Benefits Section */}
        {freeServicesList.length > 0 && (
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5 shadow-xs">
            <div className="flex items-center gap-2.5 mb-3.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                <FiCheckCircle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm md:text-base font-bold text-slate-900 dark:text-white leading-tight">
                  {plan.name} Inclusive Benefits
                </h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                  Special benefits included with your tier
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {freeServicesList.map((svc, idx) => (
                <div
                  key={`free-${idx}`}
                  className="flex items-center justify-between p-3 rounded-xl border border-slate-100 dark:border-zinc-800/80 bg-slate-50/60 dark:bg-zinc-800/40 hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 flex items-center justify-center shrink-0">
                      <FiCheck className="w-4 h-4 stroke-[3]" />
                    </div>
                    <div>
                      <p className="text-xs md:text-sm font-bold text-slate-900 dark:text-slate-100">
                        {svc.title} (All Brands)
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                          {svc.categoryId?.title || 'Service'}
                        </span>
                        <span className="text-[9px] font-medium text-slate-400">• Membership Exclusive</span>
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                    Free Benefit
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. Complimentary Membership Perks Section */}
        {bonusServicesList.length > 0 && (
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 p-5 shadow-xs">
            <div className="flex items-center gap-2.5 mb-3.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0">
                <FiStar className="w-4 h-4 fill-amber-500 text-amber-500" />
              </div>
              <div>
                <h3 className="text-sm md:text-base font-bold text-slate-900 dark:text-white leading-tight">
                  Complimentary Membership Perks
                </h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                  Automatic benefits inherited from previous tiers
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {bonusServicesList.map((svc, idx) => (
                <div
                  key={`bonus-${idx}`}
                  className="flex items-center justify-between p-3 rounded-xl border border-slate-100 dark:border-zinc-800/80 bg-slate-50/60 dark:bg-zinc-800/40 hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-600 flex items-center justify-center shrink-0">
                      <FiStar className="w-4 h-4 fill-current" />
                    </div>
                    <div>
                      <p className="text-xs md:text-sm font-bold text-slate-900 dark:text-slate-100">
                        {svc.title} (All Brands)
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                          {svc.categoryTitle || 'Service'}
                        </span>
                        <span className="text-[9px] font-medium text-slate-400">• Special Benefit</span>
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                    Free Access
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 6. Active Subscription Details (if current plan) */}
        {isCurrent && (
          <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-sm relative overflow-hidden">
            <div className="flex items-center gap-2 mb-4">
              <FiShield className="text-emerald-400 w-5 h-5" />
              <h3 className="text-sm font-bold">Active Subscription Details</h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <p className="text-[10px] text-white/50 font-bold uppercase tracking-wider">Expires On</p>
                <p className="text-xs font-black mt-0.5">{formatDate(currentPlan.expiry)}</p>
              </div>
              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <p className="text-[10px] text-white/50 font-bold uppercase tracking-wider">Amount Paid</p>
                <p className="text-xs font-black mt-0.5">₹{currentPlan.price}</p>
              </div>
              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <p className="text-[10px] text-white/50 font-bold uppercase tracking-wider">Auto-Renew</p>
                <p className="text-xs font-black mt-0.5">Disabled</p>
              </div>
              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <p className="text-[10px] text-white/50 font-bold uppercase tracking-wider">Status</p>
                <p className="text-xs font-black text-emerald-400 mt-0.5">Active</p>
              </div>
            </div>
          </div>
        )}

        {/* 7. Trust & Security Banner */}
        <div className="p-3.5 bg-slate-100/80 dark:bg-zinc-900/60 rounded-xl border border-slate-200/60 dark:border-zinc-800 flex items-center justify-center gap-2 text-slate-500 text-xs font-medium">
          <FiShield className="w-4 h-4 text-[#B33A35] shrink-0" />
          <span>100% Secure Checkout • Instant Benefits Activation • Cancel Anytime</span>
        </div>
      </main>

      {/* Fixed Bottom Checkout Action Bar */}
      <footer className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border-t border-slate-200 dark:border-zinc-800 px-4 pt-3 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]" style={{ paddingBottom: 'var(--bottom-bar-pb)' }}>
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Payable</p>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-black text-slate-900 dark:text-white" style={{ fontFamily: "'Outfit', sans-serif" }}>
                ₹{plan.price}
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                /{plan.duration || '1'} mo
              </span>
            </div>
          </div>

          <div className="flex-1 max-w-xs">
            {!isCurrent && !isDowngradeOrSame ? (
              <button
                onClick={() => {
                  navigate('/user/cart', {
                    state: {
                      plan: {
                        id: plan._id,
                        name: plan.name,
                        price: plan.price,
                        description: plan.description || `${plan.duration || 'Monthly'} Plan`
                      },
                      isUpgrade
                    }
                  });
                }}
                className="w-full py-3.5 rounded-xl font-black text-white text-xs uppercase tracking-widest transition-all active:scale-[0.98] shadow-md flex items-center justify-center gap-2 cursor-pointer hover:opacity-90"
                style={{ backgroundColor: themeColors.button || '#B33A35' }}
              >
                <FiZap className="w-4 h-4 fill-white" />
                {isUpgrade ? 'Upgrade Membership' : 'Subscribe Now'}
              </button>
            ) : isCurrent ? (
              <div className="w-full py-3 rounded-xl font-bold text-emerald-700 dark:text-emerald-300 text-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center gap-2 shadow-xs">
                <FiCheckCircle className="w-4 h-4" />
                Currently Active
              </div>
            ) : (
              <div className="w-full py-3 rounded-xl font-bold text-slate-500 text-xs bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center gap-1.5 shadow-xs">
                <FiInfo className="w-4 h-4" />
                Active Higher Plan
              </div>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};

export default PlanDetails;
