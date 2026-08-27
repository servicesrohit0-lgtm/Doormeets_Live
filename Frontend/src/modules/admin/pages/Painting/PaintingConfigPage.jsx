import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiTag, FiSliders, FiLayout, FiMonitor, FiFileText, FiTrendingUp, FiActivity, FiSettings } from 'react-icons/fi';
import PaintBrandsPage from './PaintBrandsPage';
import PaintProductsPage from './PaintProductsPage';
import PropertyLayoutsPage from './PropertyLayoutsPage';
import PaintingPageWizard from './PaintingPageWizard';
import PaintingQuotationsPage from './PaintingQuotationsPage';
import ConsultationDashboard from './ConsultationDashboard';
import PaintingPricingConfig from './PaintingPricingConfig';
import PaintingSettingsPage from './PaintingSettingsPage';
import { FaRupeeSign } from 'react-icons/fa';

const PaintingConfigPage = ({ defaultTab = 'brands' }) => {
  const [activeTab, setActiveTab] = useState(defaultTab);
  const navigate = useNavigate();

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const handleTabClick = (tabId) => {
    setActiveTab(tabId);
    navigate(`/admin/painting/${tabId}`);
  };

  const tabItems = [
    { id: 'brands', label: 'Paint Brands', icon: FiTag },
    { id: 'products', label: 'Paint Products', icon: FiSliders },
    { id: 'layouts', label: 'Property Templates', icon: FiLayout },
    { id: 'pricing', label: 'Pricing Config', icon: FaRupeeSign },
    { id: 'settings', label: 'Settings Dashboard', icon: FiSettings },
    { id: 'page-builder', label: 'Page Builder', icon: FiMonitor },
    { id: 'quotations', label: 'Painting Quotations', icon: FiFileText },
    { id: 'consultations', label: 'Live Consultations', icon: FiActivity }
  ];

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header Panel */}
      <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-3 bg-blue-50 border border-blue-100 text-blue-600 rounded-2xl">
            <FiSliders className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900 font-sans">Painting Configuration</h2>
            <p className="text-xs text-gray-400 mt-0.5">Manage master catalog layouts, pricing matrices, settings profiles, and brands.</p>
          </div>
        </div>
      </div>

      {/* Tabs Menu */}
      <div className="bg-white p-2 rounded-2xl border border-gray-100 shadow-sm flex flex-wrap gap-1.5">
        {tabItems.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
               onClick={() => handleTabClick(tab.id)}
              className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-sm transition-all cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/10 scale-[1.02]'
                  : 'bg-transparent text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Workspace Panel */}
      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15 }}
      >
        {activeTab === 'brands' && <PaintBrandsPage isNested={true} />}
        {activeTab === 'products' && <PaintProductsPage isNested={true} />}
        {activeTab === 'layouts' && <PropertyLayoutsPage />}
        {activeTab === 'settings' && <PaintingSettingsPage />}
        {activeTab === 'page-builder' && <PaintingPageWizard />}
        {activeTab === 'quotations' && <PaintingQuotationsPage />}
        {activeTab === 'pricing' && <PaintingPricingConfig />}
        {activeTab === 'consultations' && <ConsultationDashboard />}
      </motion.div>
    </div>
  );
};

export default PaintingConfigPage;
