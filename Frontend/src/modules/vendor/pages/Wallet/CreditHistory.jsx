import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiPlus, FiBriefcase, FiRotateCw, FiShoppingCart, FiLock, FiUnlock, FiInfo, FiChevronRight } from 'react-icons/fi';
import { FaWallet } from 'react-icons/fa';
import { vendorTheme as themeColors } from '../../../../theme';
import api from '../../../../services/api';
import { toast } from 'react-hot-toast';
import LogoLoader from '../../../../components/common/LogoLoader';

const CreditHistory = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [history, setHistory] = useState([]);
  const [balance, setBalance] = useState(0);
  const [activeTab, setActiveTab] = useState('All'); // All, Added, Deducted

  useEffect(() => {
    fetchHistory();
  }, [activeTab]);

  const fetchHistory = async () => {
    try {
      if (isInitialLoad) {
        setLoading(true);
      }
      const walletRes = await api.get('/vendors/wallet');
      if (walletRes.data.success) {
        setBalance(walletRes.data.data.vendor?.wallet?.credits || 0);
      }

      // Fetch history based on tab
      let typeQuery = '';
      if (activeTab === 'Added') typeQuery = '?type=recharge';
      if (activeTab === 'Deducted') typeQuery = '?type=expenses';

      const historyRes = await api.get(`/vendors/credits/history${typeQuery}`);
      if (historyRes.data.success) {
        setHistory(historyRes.data.data);
      }
      setIsInitialLoad(false);
    } catch (error) {
      toast.error('Failed to load credit history');
    } finally {
      setLoading(false);
    }
  };

  const groupedTransactions = useMemo(() => {
    const groups = {};
    history.forEach(item => {
      const date = new Date(item.createdAt);
      const monthYear = date.toLocaleString('en-US', { month: 'long', year: 'numeric' });
      if (!groups[monthYear]) {
        groups[monthYear] = [];
      }
      groups[monthYear].push(item);
    });
    return groups;
  }, [history]);

  const getTransactionDetails = (item) => {
    // lead_deduct / penalty rows are stored with a POSITIVE amount (the size of the deduction), so the
    // sign of `amount` can't tell a deduction from a purchase — the transaction type decides.
    const isDeduction = ['lead_deduct', 'lead_freeze', 'penalty'].includes(item.type);
    const isAdded = !isDeduction && (item.amount > 0 || (item.type || '').includes('recharge') || (item.type || '').includes('refund'));
    const isRefund = (item.type || '').includes('refund') || (item.description || '').toLowerCase().includes('refund');
    
    if (item.type === 'lead_freeze' || item.type === 'lead_unfreeze') {
      const frozen = item.type === 'lead_freeze';
      return {
        title: frozen ? 'Lead Fee Frozen' : 'Lead Fee Returned',
        badge: frozen ? 'Frozen' : 'Returned',
        badgeColor: frozen ? 'text-sky-700 bg-sky-50 border-sky-100' : 'text-emerald-700 bg-emerald-50 border-emerald-100',
        icon: frozen ? FiLock : FiUnlock,
        iconColor: frozen ? '#0284C7' : '#10B981',
        amountColor: frozen ? 'text-red-600' : 'text-green-600',
        sign: frozen ? '-' : '+'
      };
    }

    if (isRefund) {
      return {
        title: 'Credits Refunded',
        badge: 'Refunded',
        badgeColor: 'text-emerald-700 bg-emerald-50 border-emerald-100',
        icon: FiRotateCw,
        iconColor: '#10B981',
        amountColor: 'text-green-600',
        sign: '+'
      };
    } else if (isAdded) {
      return {
        title: 'Credits Purchased',
        badge: 'Completed',
        badgeColor: 'text-emerald-700 bg-emerald-50 border-emerald-100',
        icon: FiShoppingCart,
        iconColor: '#B33A35',
        amountColor: 'text-green-600',
        sign: '+'
      };
    } else {
      return {
        title: 'Booking Accepted',
        badge: 'Job fee',
        badgeColor: 'text-gray-600 bg-gray-50 border-gray-100',
        icon: FiBriefcase,
        iconColor: '#3B82F6',
        amountColor: 'text-red-600',
        sign: '-'
      };
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      {/* Header */}
      <div className="bg-white px-4 py-3 flex items-center justify-between sticky top-0 z-20 shadow-sm border-b border-gray-100">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/vendor/wallet')} className="p-1 hover:bg-gray-50 rounded-lg transition-colors">
            <FiArrowLeft className="w-5 h-5 text-gray-800" />
          </button>
          <h1 className="text-base font-bold text-gray-900">Credit History</h1>
        </div>
        <button 
          onClick={() => navigate('/vendor/wallet/credit-purchase')}
          className="text-white text-xs px-3.5 py-1.5 rounded-lg font-bold flex items-center gap-1 shadow-sm transition-transform active:scale-95 cursor-pointer"
          style={{ backgroundColor: '#B33A35' }}
        >
          <FiPlus className="w-3.5 h-3.5" /> Buy Credits
        </button>
      </div>

      <div className="px-4 py-4 space-y-4 max-w-lg mx-auto">
        {/* Balance Card */}
        <div className="bg-[#01245d] rounded-lg p-5 shadow-sm text-white relative overflow-hidden">
          <div className="flex justify-between items-center relative z-10 gap-3">
            <div>
              <p className="text-gray-300 font-medium text-xs">Current Balance</p>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <h2 className="text-3xl font-black">{balance.toLocaleString()}</h2>
                <span className="text-gray-300 font-medium text-xs">Credits</span>
              </div>
              <p className="text-[10px] text-gray-400 mt-2">Available for accepting jobs</p>
            </div>
            <img src="/assets/wallet_3d_icon.jpg" alt="Wallet" className="w-20 h-20 object-contain shrink-0" />
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="bg-white rounded-xl p-1 shadow-2xs border border-gray-100 flex items-center relative">
          {['All', 'Added', 'Deducted'].map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 py-2 text-xs font-bold transition-all relative rounded-lg cursor-pointer ${
                  isActive ? 'text-white' : 'text-gray-500 hover:text-gray-700'
                }`}
                style={isActive ? { backgroundColor: '#01245d' } : {}}
              >
                {tab}
              </button>
            );
          })}
        </div>

        {/* History List */}
        {loading ? (
          <div className="p-12 flex justify-center"><LogoLoader fullScreen={false} size="w-8 h-8" /></div>
        ) : history.length === 0 ? (
          <div className="bg-white rounded-lg p-8 text-center border border-gray-100 shadow-2xs">
            <FiInfo className="w-10 h-10 mx-auto mb-2 text-gray-300" />
            <p className="text-gray-800 font-bold text-sm mb-1">No transactions</p>
            <p className="text-xs text-gray-500 font-medium">No credit transactions recorded yet.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {Object.keys(groupedTransactions).map((monthYear) => (
              <div key={monthYear} className="space-y-2.5">
                <h3 className="text-xs font-bold text-gray-900 mb-2 px-0.5 uppercase tracking-wider text-[10px] text-gray-400">
                  {monthYear}
                </h3>
                <div className="space-y-2.5">
                  {groupedTransactions[monthYear].map((item) => {
                    const details = getTransactionDetails(item);
                    const Icon = details.icon;
                    return (
                      <div 
                        key={item._id} 
                        className="bg-white rounded-lg p-3.5 shadow-2xs border border-gray-100 flex items-center justify-between hover:shadow-xs active:scale-[0.99] transition-all cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <div 
                            className="w-9 h-9 rounded-lg flex items-center justify-center border shrink-0"
                            style={{ 
                              backgroundColor: `${details.iconColor}14`,
                              borderColor: `${details.iconColor}30`,
                              color: details.iconColor
                            }}
                          >
                            <Icon className="w-4.5 h-4.5" />
                          </div>
                          <div>
                            <p className="font-bold text-xs text-gray-900">{details.title}</p>
                            <p className="text-[11px] text-gray-500 mt-0.5 leading-snug font-medium">{item.description}</p>
                            <p className="text-[9px] text-gray-400 mt-1 font-bold">
                              {new Date(item.createdAt).toLocaleDateString('en-IN', {
                                day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true
                              })}
                            </p>
                          </div>
                        </div>
                        
                        <div className="flex items-center shrink-0">
                          <div className="text-right">
                            <p className={`font-black text-xs md:text-sm ${details.amountColor}`}>
                              {details.sign}{Math.abs(item.amount)} Credits
                            </p>
                            <span className={`inline-block text-[9px] font-bold border px-2 py-0.5 rounded-full mt-1.5 ${details.badgeColor}`}>
                              {details.badge}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            
            <p className="text-center text-[10px] text-gray-400 mt-5 font-medium flex items-center justify-center gap-1">
              <FiInfo className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              <span>Credit activity is updated instantly</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default CreditHistory;
