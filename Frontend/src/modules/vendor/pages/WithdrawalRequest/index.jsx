import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowRight, FiCreditCard, FiAlertCircle, FiCheckCircle, FiEdit2, FiClock, FiPlusCircle, FiActivity } from 'react-icons/fi';
import { FaUniversity, FaRupeeSign } from 'react-icons/fa';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import { requestWithdrawal, getWalletBalance, getWithdrawalHistory } from '../../services/walletService';
import { vendorDashboardService } from '../../services/dashboardService';
import { toast } from 'react-hot-toast';
import LogoLoader from '../../../../components/common/LogoLoader';
import { configService } from '../../../../services/configService';

const WithdrawalRequest = () => {
  const navigate = useNavigate();
  const [wallet, setWallet] = useState({ available: 0, credits: 0, creditRate: 10 });
  const [amount, setAmount] = useState('');
  const [showBankForm, setShowBankForm] = useState(false);
  const [history, setHistory] = useState([]);
  const [bankAccount, setBankAccount] = useState({
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifscCode: '',
    upiId: ''
  });
  const [isBankSaved, setIsBankSaved] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [vendorStats, setVendorStats] = useState({
    commissionRate: 15,
    level: 3,
    platformFeeRate: 2
  });
  // The ONLY deduction on a withdrawal (see settlementController.approveWithdrawal) — Admin →
  // Commission's TDS Deduction (%), read fresh so it's never out of sync with what actually
  // gets deducted at approval. Platform Commission is already taken out at booking settlement,
  // not deducted again here.
  const [tdsRate, setTdsRate] = useState(0);

  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const bgStyle = themeColors.backgroundGradient;

    if (html) html.style.background = bgStyle;
    if (body) body.style.background = bgStyle;
    if (root) root.style.background = bgStyle;

    return () => {
      if (html) html.style.background = '';
      if (body) body.style.background = '';
      if (root) root.style.background = '';
    };
  }, []);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [walletRes, historyRes, statsRes, configRes] = await Promise.all([
        getWalletBalance(),
        getWithdrawalHistory(),
        vendorDashboardService.getDashboardStats(),
        configService.getSettings()
      ]);
      if (configRes?.success && configRes.settings?.tdsWithdrawalPercentage !== undefined) {
        setTdsRate(Number(configRes.settings.tdsWithdrawalPercentage) || 0);
      }
      // Withdrawable balance is the vendor's real ₹ earnings (what requestWithdrawal itself
      // validates against server-side — see vendorWalletController.js#requestWithdrawal), not
      // wallet.credits (a separate, smaller lead-unlock currency at earnings÷10). Reading credits
      // here used to show the vendor a much smaller "available" figure than they could actually
      // withdraw, and block them in this UI from ever requesting their real earned amount.
      setWallet({ available: walletRes.earnings || 0, credits: walletRes.credits || 0, creditRate: walletRes.creditRate || 10 });
      setHistory(historyRes || []);
      
      if (statsRes.success) {
        const stats = statsRes.data.stats;
        const level = stats.level || 3;
        const levelKey = `level${level}`;
        
        // Use dynamic rates from backend
        const commRate = stats.commissionRates?.[levelKey] || stats.commissionRate || 15;
        const pfRate = stats.platformFeeRates?.[levelKey] || 2;

        setVendorStats({
          commissionRate: commRate,
          level: level,
          platformFeeRate: pfRate
        });
      }

      const savedBank = JSON.parse(localStorage.getItem('vendorBankAccount') || 'null');
      if (savedBank) {
        setBankAccount({ ...savedBank, confirmAccountNumber: savedBank.accountNumber });
        setIsBankSaved(true);
      }
    } catch (error) {
      console.error('Error loading data:', error);
    }
  };

  const handleAmountChange = (value) => {
    const numValue = value.replace(/[^0-9]/g, '');
    setAmount(numValue);
    setError('');

    const numAmount = parseInt(numValue) || 0;
    if (numAmount > wallet.available) {
      setError('Amount cannot exceed available balance');
    } else if (numAmount < 100 && numValue !== '') {
      setError('Minimum withdrawal amount is ₹100');
    }
  };

  const handleMaxAmount = () => {
    setAmount(wallet.available.toString());
    setError('');
  };

  const handleBankInputChange = (e) => {
    const { name, value } = e.target;

    // Account number: digits only, max 18 digits
    if (name === 'accountNumber' || name === 'confirmAccountNumber') {
      const numValue = value.replace(/[^0-9]/g, '').slice(0, 18);
      setBankAccount(prev => ({ ...prev, [name]: numValue }));
      return;
    }

    // Account holder name: only letters & spaces, auto Title Case
    if (name === 'accountHolderName') {
      const lettersOnly = value.replace(/[^a-zA-Z\s]/g, '');
      const titleCase = lettersOnly.replace(/\b\w/g, ch => ch.toUpperCase());
      setBankAccount(prev => ({ ...prev, [name]: titleCase }));
      return;
    }

    // Bank name: only letters & spaces, auto Title Case
    if (name === 'bankName') {
      const lettersOnly = value.replace(/[^a-zA-Z\s]/g, '');
      const titleCase = lettersOnly.replace(/\b\w/g, ch => ch.toUpperCase());
      setBankAccount(prev => ({ ...prev, [name]: titleCase }));
      return;
    }

    // IFSC code: alphanumeric only, auto UPPERCASE, max 11 chars
    if (name === 'ifscCode') {
      const alphaNum = value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 11);
      setBankAccount(prev => ({ ...prev, [name]: alphaNum }));
      return;
    }

    // UPI ID: allowed chars = alphanumeric + . _ - @, only one @, lowercase, max 50 chars
    if (name === 'upiId') {
      const cleaned = value.toLowerCase().replace(/[^a-z0-9.\-_@]/g, '');
      // Allow only one '@'
      const atCount = (cleaned.match(/@/g) || []).length;
      if (atCount > 1) return; // block second @
      const limited = cleaned.slice(0, 50);
      setBankAccount(prev => ({ ...prev, [name]: limited }));
      return;
    }

    setBankAccount(prev => ({ ...prev, [name]: value }));
  };

  const saveBankDetails = () => {
    if (!bankAccount.accountHolderName || !bankAccount.accountNumber || !bankAccount.bankName || !bankAccount.ifscCode) {
      toast.error('Please fill all mandatory bank details');
      return;
    }

    if (bankAccount.accountNumber !== bankAccount.confirmAccountNumber) {
      toast.error('Account numbers do not match');
      return;
    }

    localStorage.setItem('vendorBankAccount', JSON.stringify(bankAccount));
    setIsBankSaved(true);
    setShowBankForm(false);
    toast.success('Bank details updated');
  };

  const handleSubmit = async () => {
    const numAmount = parseInt(amount) || 0;
    if (!amount || numAmount === 0 || error) return;
    if (!isBankSaved) {
      toast.error('Please add bank details');
      return;
    }

    try {
      setLoading(true);
      await requestWithdrawal({
        // amount is already real ₹ (wallet.available above is now vendor.wallet.earnings, not
        // credits) — no ×10 conversion needed; requestWithdrawal itself validates this directly
        // against wallet.earnings server-side.
        amount: numAmount,
        bankDetails: bankAccount
      });
      toast.success('Request sent successfully!');
      window.dispatchEvent(new Event('vendorWalletUpdated'));
      navigate('/vendor/wallet');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Submission failed.');
    } finally {
      setLoading(false);
    }
  };

  const commissionRate = vendorStats.commissionRate;
  const platformFeeRate = vendorStats.platformFeeRate;

  const requestedAmount = parseInt(amount) || 0;
  const tdsAmount = Math.round(requestedAmount * (tdsRate / 100));
  const netAmount = requestedAmount - tdsAmount;

  return (
    <div className="min-h-screen pb-24" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Request Withdrawal" />

      <main className="px-4 py-3 max-w-lg mx-auto">
        {/* Available to withdraw Card */}
        <div className="bg-[#01245d] rounded-lg p-5 shadow-sm text-white relative overflow-hidden mb-3">
          <div className="flex justify-between items-center relative z-10 gap-3">
            <div>
              <p className="text-gray-300 font-medium text-xs">Available to withdraw</p>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <span className="text-gray-300 font-medium text-lg">₹</span>
                <h2 className="text-3xl font-black">{wallet.available.toLocaleString()}</h2>
              </div>

              <div className="mt-3 flex items-center gap-1.5 text-emerald-400 text-xs font-semibold">
                <FiCheckCircle className="w-3.5 h-3.5" /> Verified balance
              </div>
              <p className="text-[10px] text-gray-400 mt-2">Only withdrawable earnings are shown</p>
              {/* Total credits are worth more than the earnings: the difference is credits the vendor
                  bought themselves (prepaid for accepting jobs), which are not earnings and can't be
                  withdrawn — say so instead of leaving two different numbers unexplained. */}
              {(() => {
                const creditsValue = wallet.credits * wallet.creditRate;
                const notWithdrawable = Math.round((creditsValue - wallet.available) * 100) / 100;
                return notWithdrawable > 0.5 ? (
                  <p className="text-[10px] text-amber-300 mt-1.5 leading-snug">
                    Wallet total: {wallet.credits.toLocaleString()} credits (₹{creditsValue.toLocaleString()}). ₹{notWithdrawable.toLocaleString()} of it is credits you bought for accepting jobs — these can’t be withdrawn.
                  </p>
                ) : null;
              })()}
            </div>
            <img src="/assets/wallet_3d_icon.jpg" alt="Wallet" className="w-20 h-20 object-contain shrink-0" />
          </div>
        </div>

        {/* Withdrawal Amount Card */}
        <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-100 mb-3">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-xs font-bold text-gray-800">Withdrawal Amount</h3>
            <button
              onClick={handleMaxAmount}
              className="text-[10px] font-bold px-3 py-1 rounded-md border transition-all active:scale-95"
              style={{
                borderColor: themeColors.button,
                color: themeColors.button,
                backgroundColor: 'transparent'
              }}
            >
              Use Max
            </button>
          </div>

          <div className="flex items-baseline justify-center gap-2 my-5">
            <span className={`text-2xl font-bold ${error ? 'text-red-500' : 'text-gray-500'}`}>₹</span>
            <input
              type="text"
              value={amount}
              onChange={(e) => handleAmountChange(e.target.value)}
              placeholder="0"
              className={`w-32 bg-transparent text-center text-4xl font-bold focus:outline-none border-b border-transparent focus:border-gray-200 py-1 ${
                error ? 'text-red-500' : 'text-gray-900'
              }`}
            />
          </div>

          {error && (
            <p className="text-red-500 text-[10px] font-bold text-center mb-3 flex justify-center items-center gap-1">
              <FiAlertCircle className="w-3 h-3" /> {error}
            </p>
          )}

          <div className="grid grid-cols-4 gap-2 mb-3">
            {[25, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                onClick={() => {
                  const val = Math.round(wallet.available * (pct / 100));
                  handleAmountChange(val.toString());
                }}
                className="py-1.5 rounded-lg border text-xs font-semibold transition-all active:scale-95"
                style={{
                  borderColor: `${themeColors.button}40`,
                  color: themeColors.button,
                  backgroundColor: 'transparent'
                }}
              >
                {pct === 100 ? 'Max' : `${pct}%`}
              </button>
            ))}
          </div>

          <p className="text-[10px] text-gray-400 text-center mt-2 font-medium">
            Minimum withdrawal: ₹100
          </p>
        </div>

        {/* Payout Account */}
        <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-100 mb-3">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-xs font-bold text-gray-800">Payout Account</h3>
            {isBankSaved && !showBankForm && (
              <button
                onClick={() => setShowBankForm(true)}
                className="text-xs font-bold"
                style={{ color: themeColors.button }}
              >
                Change
              </button>
            )}
          </div>

          {!isBankSaved || showBankForm ? (
            <div className="space-y-4">
              {/* Account Holder Name */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-0.5">Account Holder</label>
                <input
                  type="text"
                  name="accountHolderName"
                  value={bankAccount.accountHolderName}
                  onChange={handleBankInputChange}
                  className="w-full px-3 py-2 bg-gray-50 rounded-lg border border-gray-200 outline-none text-xs font-medium text-gray-800"
                  placeholder="e.g. John Doe"
                />
              </div>

              {/* Bank Name */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-0.5">Bank Name</label>
                <input
                  type="text"
                  name="bankName"
                  value={bankAccount.bankName}
                  onChange={handleBankInputChange}
                  className="w-full px-3 py-2 bg-gray-50 rounded-lg border border-gray-200 outline-none text-xs font-medium text-gray-800"
                  placeholder="e.g. HDFC Bank"
                />
              </div>

              {/* Account Number */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-0.5">Account Number</label>
                <input
                  type="tel"
                  name="accountNumber"
                  value={bankAccount.accountNumber}
                  onChange={handleBankInputChange}
                  className="w-full px-3 py-2 bg-gray-50 rounded-lg border border-gray-200 outline-none text-xs font-medium text-gray-800 tracking-wider"
                  placeholder="0000000000"
                  inputMode="numeric"
                />
              </div>

              {/* Confirm Account Number */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-0.5">Confirm Account Number</label>
                <input
                  type="tel"
                  name="confirmAccountNumber"
                  value={bankAccount.confirmAccountNumber || ''}
                  onChange={handleBankInputChange}
                  className={`w-full px-3 py-2 bg-gray-50 rounded-lg border outline-none text-xs font-medium text-gray-800 tracking-wider ${
                    bankAccount.confirmAccountNumber && bankAccount.accountNumber !== bankAccount.confirmAccountNumber
                      ? 'border-red-200'
                      : 'border-gray-200'
                  }`}
                  placeholder="0000000000"
                  inputMode="numeric"
                  onPaste={(e) => e.preventDefault()}
                />
                {bankAccount.confirmAccountNumber && bankAccount.accountNumber !== bankAccount.confirmAccountNumber && (
                  <p className="text-[9px] text-red-500 font-bold pl-0.5 flex items-center gap-1">
                    <FiAlertCircle className="w-2.5 h-2.5" /> Account numbers do not match
                  </p>
                )}
              </div>

              {/* IFSC Code */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-0.5">IFSC Code</label>
                <input
                  type="text"
                  name="ifscCode"
                  value={bankAccount.ifscCode}
                  onChange={handleBankInputChange}
                  className="w-full px-3 py-2 bg-gray-50 rounded-lg border border-gray-200 outline-none text-xs font-medium text-gray-800 tracking-widest"
                  placeholder="HDFC0000123"
                  maxLength={11}
                />
              </div>

              <div className="pt-2">
                <button
                  onClick={saveBankDetails}
                  disabled={!bankAccount.accountNumber || bankAccount.accountNumber !== bankAccount.confirmAccountNumber}
                  className="w-full py-2.5 bg-gray-900 text-white rounded-lg font-bold text-xs transition-all disabled:opacity-50"
                >
                  Save & Confirm Account
                </button>
              </div>
            </div>
          ) : (
            <div className="border border-gray-100 rounded-lg p-3 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-slate-50 border border-gray-100 flex items-center justify-center text-gray-700 shrink-0">
                  <FaUniversity className="w-5 h-5 text-[#01245d]" />
                </div>
                <div>
                  <p className="font-bold text-xs text-gray-800">{bankAccount.bankName}</p>
                  <p className="text-[10px] text-gray-500 font-medium">
                    •••• •••• {bankAccount.accountNumber?.slice(-4)}
                  </p>
                  <p className="text-[10px] text-gray-400 mt-0.5">{bankAccount.accountHolderName}</p>
                </div>
              </div>
              
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                  Verified
                </span>
                <span 
                  className="w-5 h-5 rounded-full flex items-center justify-center text-white text-[10px] font-bold" 
                  style={{ backgroundColor: themeColors.button }}
                >
                  ✓
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Withdrawal Summary Card */}
        <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-100 mb-3">
          <h3 className="text-xs font-bold text-gray-800 mb-3">Withdrawal Summary</h3>
          <div className="space-y-2.5 text-xs text-gray-600">
            <div className="flex justify-between">
              <span>Requested amount</span>
              <span>₹{(requestedAmount || 0).toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span>TDS ({tdsRate}%)</span>
              <span>-₹{tdsAmount.toLocaleString()}</span>
            </div>
            <div className="pt-2 border-t border-gray-100 flex justify-between font-bold text-gray-900 text-sm">
              <span>You'll receive</span>
              <span>₹{Math.max(0, netAmount).toLocaleString()}</span>
            </div>
            
            <div className="bg-gray-50 rounded-lg p-2.5 flex items-center gap-2 text-[10px] text-gray-500 mt-3">
              <FiClock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              <span>Usually processed within 1-2 business days</span>
            </div>
          </div>
        </div>

        {/* Submit Action */}
        <button
          onClick={handleSubmit}
          disabled={!amount || !!error || !isBankSaved || loading}
          className="w-full py-3 rounded-lg font-bold text-white text-xs transition-all active:scale-95 disabled:opacity-40 disabled:scale-100 flex items-center justify-center gap-2 shadow-sm"
          style={{ backgroundColor: themeColors.button }}
        >
          {loading ? 'Processing...' : 'Request Withdrawal'}
        </button>
        
        <p className="text-center text-[10px] text-gray-400 mt-2.5 font-medium flex items-center justify-center gap-1">
          <svg className="w-3.5 h-3.5 text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          Secure payout to your verified account
        </p>
        <p className="text-center text-[10px] text-gray-400 mt-8 font-black uppercase tracking-wider leading-relaxed opacity-50 px-6">
          Payouts hit your bank in 24-48 business hours.<br />
          TDS is mandated by govt. regulations.
        </p>
      </main>

      <BottomNav />
    </div>
  );
};

export default WithdrawalRequest;
