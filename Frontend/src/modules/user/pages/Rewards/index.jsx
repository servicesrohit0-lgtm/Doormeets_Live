import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';

import { FiCopy, FiCheck, FiArrowLeft, FiGift } from 'react-icons/fi';
import { FaWhatsapp, FaFacebookMessenger } from 'react-icons/fa';
import { themeColors } from '../../../../theme';
import { userAuthService } from '../../../../services/authService';
import NotificationBell from '../../components/common/NotificationBell';

const Rewards = () => {
  const navigate = useNavigate();
  const [referralData, setReferralData] = useState({
    referralCode: '',
    referrerReward: 100,
    refereeReward: 100,
    successfulReferrals: 0,
    totalEarnings: 0
  });
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const fetchReferralDetails = async () => {
      try {
        const response = await userAuthService.getReferralDetails();
        if (response.success) {
          setReferralData({
            referralCode: response.referralCode,
            referrerReward: response.referrerReward,
            refereeReward: response.refereeReward,
            successfulReferrals: response.successfulReferrals,
            totalEarnings: response.totalEarnings
          });
        }
      } catch (error) {
        console.error('Error fetching referral details:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchReferralDetails();
  }, []);

  const handleCopyCode = () => {
    const code = referralData.referralCode;
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => {
      setCopiedCode(true);
      toast.success('Referral code copied!');
      setTimeout(() => setCopiedCode(false), 2500);
    }).catch(() => {
      toast.error('Failed to copy');
    });
  };

  const handleCopyLink = () => {
    const referralLink = `${window.location.origin}/user/signup?referral=${referralData.referralCode}`;
    navigator.clipboard.writeText(referralLink).then(() => {
      setCopiedLink(true);
      toast.success('Link copied to clipboard!');
      setTimeout(() => setCopiedLink(false), 2500);
    }).catch(() => {
      toast.error('Failed to copy');
    });
  };

  const handleShareWhatsApp = () => {
    const text = `Join Door Meets using my referral code ${referralData.referralCode} and get ₹${referralData.refereeReward} welcome reward in your wallet!`;
    const url = `https://doormeets.com/user/signup?referral=${referralData.referralCode}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text + ' ' + url)}`, '_blank');
  };

  const handleShareMessenger = () => {
    const url = `https://doormeets.com/user/signup?referral=${referralData.referralCode}`;
    window.open(`https://www.facebook.com/dialog/send?link=${encodeURIComponent(url)}&app_id=your-app-id`, '_blank');
  };

  return (
    <div
      className="min-h-screen transition-colors duration-200"
      style={{ backgroundColor: 'var(--background)' }}
    >
      {/* Header */}
      <div 
        className="sticky top-0 z-50 border-b px-4 py-4 shadow-xs transition-colors w-full"
        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
      >
        <div className="max-w-[1360px] mx-auto px-0 md:px-4 lg:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-9 h-9 md:w-10 md:h-10 rounded-md flex items-center justify-center shadow-sm border cursor-pointer transition-colors"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
            >
              <FiArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <FiGift className="w-5 h-5 text-[#B33A35]" />
              <h1 className="text-lg md:text-xl font-black" style={{ color: 'var(--text-primary)', fontFamily: "'Outfit', sans-serif" }}>Refer & Earn</h1>
            </div>
          </div>
          <NotificationBell />
        </div>
      </div>

      <main className="max-w-[1360px] mx-auto w-full px-3 md:px-8 lg:px-12 py-3 md:py-5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 lg:gap-5 items-start">
          {/* Left Column: Main Referral Card */}
          <div className="md:col-span-7 lg:col-span-7">
            <div 
              className="relative overflow-hidden border rounded-xl p-4 shadow-xs transition-colors"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
            >
              {/* Dotted Pattern Background */}
              <div className="absolute inset-0 opacity-5 dark:opacity-10 pointer-events-none">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,_var(--text-primary)_1px,_transparent_1px)] bg-[length:20px_20px]"></div>
              </div>

              <div className="relative space-y-3.5">
                <div className="flex items-start gap-3">
                  <div className="flex-1">
                    <h2 className="text-base md:text-lg font-extrabold mb-0.5" style={{ color: 'var(--text-primary)', fontFamily: "'Outfit', sans-serif" }}>
                      Refer and get FREE services
                    </h2>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      Invite friends. They get ₹{referralData.refereeReward} on signup. You get ₹{referralData.referrerReward} on first booking completion.
                    </p>
                  </div>
                  {/* Gift Box Illustration */}
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 bg-yellow-400 rounded-xl flex items-center justify-center transform rotate-12 shadow-sm">
                      <span className="text-xl">🎁</span>
                    </div>
                  </div>
                </div>

                {/* Referral Code Display Box */}
                <div 
                  className="border rounded-xl py-2 px-3 flex items-center justify-between shadow-xs transition-colors"
                  style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
                >
                  <div>
                    <p className="text-[9px] uppercase tracking-widest font-extrabold mb-0.5" style={{ color: 'var(--text-muted)' }}>Referral Code</p>
                    <p className="text-base font-bold tracking-wide font-mono" style={{ color: 'var(--text-primary)' }}>{referralData.referralCode || 'DM-XXXXXX'}</p>
                  </div>
                  <button
                    onClick={handleCopyCode}
                    className={`flex items-center gap-1.5 px-3 py-1 text-[10px] font-extrabold rounded-lg transition-all duration-200 cursor-pointer uppercase tracking-wider ${
                      copiedCode
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {copiedCode ? (
                      <>
                        <FiCheck className="w-3 h-3 stroke-[3]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <FiCopy className="w-3 h-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>

                {/* Stats Box */}
                <div className="grid grid-cols-2 gap-3.5">
                  <div 
                    className="border rounded-xl p-2.5 shadow-xs text-center transition-colors"
                    style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
                  >
                    <p className="text-[9px] font-extrabold uppercase tracking-wider mb-0.5" style={{ color: 'var(--text-muted)' }}>Total Referrals</p>
                    <p className="text-lg font-black text-emerald-600 dark:text-emerald-400" style={{ fontFamily: "'Outfit', sans-serif" }}>{referralData.successfulReferrals}</p>
                  </div>
                  <div 
                    className="border rounded-xl p-2.5 shadow-xs text-center transition-colors"
                    style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
                  >
                    <p className="text-[9px] font-extrabold uppercase tracking-wider mb-0.5" style={{ color: 'var(--text-muted)' }}>Total Earnings</p>
                    <p className="text-lg font-black text-teal-600 dark:text-teal-400" style={{ fontFamily: "'Outfit', sans-serif" }}>₹{referralData.totalEarnings}</p>
                  </div>
                </div>

                {/* Refer Via Section */}
                <div className="pt-0.5">
                  <p className="text-[9px] font-extrabold uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-muted)' }}>Refer via</p>
                  <div className="flex gap-4">
                    {/* WhatsApp */}
                    <button
                      onClick={handleShareWhatsApp}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                    >
                      <div className="w-9 h-9 bg-[#25D366] rounded-full flex items-center justify-center shadow-xs transition-transform group-hover:scale-105 active:scale-95">
                        <FaWhatsapp className="w-4.5 h-4.5 text-white" />
                      </div>
                      <span className="text-[9px] font-bold" style={{ color: 'var(--text-secondary)' }}>Whatsapp</span>
                    </button>

                    {/* Messenger */}
                    <button
                      onClick={handleShareMessenger}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                    >
                      <div className="w-9 h-9 bg-[#0084FF] rounded-full flex items-center justify-center shadow-xs transition-transform group-hover:scale-105 active:scale-95">
                        <FaFacebookMessenger className="w-4 h-4 text-white" />
                      </div>
                      <span className="text-[9px] font-bold" style={{ color: 'var(--text-secondary)' }}>Messenger</span>
                    </button>

                    {/* Copy Link */}
                    <button
                      onClick={handleCopyLink}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                    >
                      <div className={`w-9 h-9 rounded-full flex items-center justify-center shadow-xs transition-transform group-hover:scale-105 active:scale-95 ${
                        copiedLink ? 'bg-emerald-700' : 'bg-emerald-600'
                      }`}>
                        {copiedLink ? (
                          <FiCheck className="w-4 h-4 text-white stroke-[3]" />
                        ) : (
                          <FiCopy className="w-4 h-4 text-white" />
                        )}
                      </div>
                      <span className="text-[9px] font-bold" style={{ color: copiedLink ? '#10b981' : 'var(--text-secondary)' }}>
                        {copiedLink ? 'Copied!' : 'Copy Link'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: How It Works & Scratch Cards */}
          <div className="md:col-span-5 lg:col-span-5 space-y-4">
            {/* How it works Section */}
            <div 
              className="p-4 border rounded-xl shadow-xs transition-colors"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
            >
              <h3 className="text-xs md:text-sm font-extrabold mb-3" style={{ color: 'var(--text-primary)', fontFamily: "'Outfit', sans-serif" }}>How it works?</h3>

              <div className="relative pl-6 space-y-3">
                {/* Vertical Line */}
                <div 
                  className="absolute left-3 top-1.5 bottom-1.5 w-0.5"
                  style={{ backgroundColor: 'var(--border)' }}
                ></div>

                {/* Step 1 */}
                <div className="relative">
                  <div 
                    className="absolute -left-6 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-colors border border-border-color"
                    style={{ backgroundColor: 'var(--background)', color: 'var(--text-primary)' }}
                  >
                    1
                  </div>
                  <p className="text-[11px] pt-0.5 font-bold" style={{ color: 'var(--text-secondary)' }}>Invite friends & get rewarded</p>
                </div>

                {/* Step 2 */}
                <div className="relative">
                  <div 
                    className="absolute -left-6 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-colors border border-border-color"
                    style={{ backgroundColor: 'var(--background)', color: 'var(--text-primary)' }}
                  >
                    2
                  </div>
                  <p className="text-[11px] pt-0.5 font-bold" style={{ color: 'var(--text-secondary)' }}>They get ₹{referralData.refereeReward} wallet bonus instantly upon signup</p>
                </div>

                {/* Step 3 */}
                <div className="relative">
                  <div 
                    className="absolute -left-6 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-colors border border-border-color"
                    style={{ backgroundColor: 'var(--background)', color: 'var(--text-primary)' }}
                  >
                    3
                  </div>
                  <p className="text-[11px] pt-0.5 font-bold" style={{ color: 'var(--text-secondary)' }}>You get ₹{referralData.referrerReward} once their first booking is completed</p>
                </div>
              </div>
            </div>


          </div>
        </div>
      </main>
    </div>
  );
};

export default Rewards;
