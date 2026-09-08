import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiGlobe } from 'react-icons/fi';
import * as FiIcons from 'react-icons/fi';
import { motion } from 'framer-motion';
import Logo from '../../../../components/common/Logo';
import { configService } from '../../../../services/configService';

const AboutDoormeets = () => {
  const navigate = useNavigate();

  const [aboutConfig, setAboutConfig] = useState({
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

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await configService.getSettings(true);
        const cfg = res?.settings?.aboutPageConfig || res?.aboutPageConfig;
        if (cfg) {
          setAboutConfig(cfg);
        }
      } catch (err) {
        console.error('Failed to load dynamic about page config', err);
      }
    };
    fetchSettings();
  }, []);

  // Container animation variants
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1
      }
    }
  };

  const itemVariants = {
    hidden: { y: 20, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: {
        duration: 0.6,
        ease: [0.25, 0.1, 0.25, 1]
      }
    }
  };

  // Gradient Definition for re-use in inline styles
  const doormeetsGradient = 'linear-gradient(135deg, #FF9F45 0%, #FFB86C 100%)';
  const doormeetsTextGradient = {
    background: doormeetsGradient,
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  };

  const stats = [
    { number: aboutConfig.happyCustomers, label: 'Happy Customers' },
    { number: aboutConfig.servicePartners, label: 'Service Partners' },
    { number: aboutConfig.appRating, label: 'App Rating' },
  ].filter(stat => stat.number);

  const renderDynamicIcon = (iconName, className, styleProps = {}) => {
    const IconComponent = FiIcons[iconName];
    if (IconComponent) {
      return <IconComponent className={className} style={styleProps} />;
    }
    return <FiIcons.FiCheckCircle className={className} style={styleProps} />;
  };

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={containerVariants}
      className="min-h-screen bg-gray-50 pb-10"
    >
      {/* SVG Gradient Definition */}
      <svg width="0" height="0" className="absolute">
        <linearGradient id="doormeets-about-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FF9F45" />
          <stop offset="50%" stopColor="#FFB86C" />
          <stop offset="100%" stopColor="#FFD8A8" />
        </linearGradient>
      </svg>

      {/* Header */}
      <header className="bg-white/80 backdrop-blur-md shadow-sm fixed top-0 left-0 right-0 z-50 border-b border-gray-100">
        <div className="px-4 py-4 flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors active:scale-95 cursor-pointer"
          >
            <FiArrowLeft className="w-5 h-5 text-gray-700" />
          </button>
          <span className="text-xl font-semibold" style={doormeetsTextGradient}>About Doormeets</span>
        </div>
      </header>
      <div className="h-[74px]" />

      <main className="px-5 py-6 space-y-8 max-w-4xl mx-auto">
        {/* Hero Section */}
        <motion.div variants={itemVariants} className="text-center">
          <div className="relative w-28 h-28 mx-auto mb-6">
            {/* Spinning Border */}
            <div
              className="absolute inset-[-3px] rounded-full opacity-70"
              style={{
                background: 'conic-gradient(from 0deg, #FF9F45, #FFB86C, #FFD8A8, #FF9F45)',
                animation: 'spin 4s linear infinite',
              }}
            />
            {/* Logo Wrapper */}
            <div className="absolute inset-0 bg-white rounded-full shadow-lg flex items-center justify-center overflow-hidden border p-0.5 border-gray-100">
              {aboutConfig.logoUrl ? (
                <img src={aboutConfig.logoUrl} alt="Logo" className="w-full h-full object-cover rounded-full" />
              ) : (
                <Logo className="w-16 h-16 object-contain" />
              )}
            </div>
          </div>

          <h1 className="text-3xl font-semibold text-gray-900 mb-2">
            {aboutConfig.title?.includes('Doormeets') ? (
              <>
                {aboutConfig.title.split('Doormeets')[0]}
                <span style={doormeetsTextGradient}>Doormeets</span>
                {aboutConfig.title.split('Doormeets')[1]}
              </>
            ) : (
              aboutConfig.title || 'Welcome to Doormeets'
            )}
          </h1>
          <p className="text-gray-500 max-w-xs mx-auto leading-relaxed text-sm">
            {aboutConfig.subtitle}
          </p>
        </motion.div>

        {/* Stats Row */}
        {stats.length > 0 && (
          <motion.div variants={itemVariants} className="flex justify-between bg-white rounded-2xl p-6 shadow-sm border border-gray-100 divide-x divide-gray-100">
            {stats.map((stat, idx) => (
              <div key={idx} className="flex-1 text-center px-2">
                <div className="text-xl font-semibold bg-clip-text text-transparent bg-gradient-to-r from-[#FF9F45] to-[#FFB86C]">
                  {stat.number}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-gray-400 font-medium mt-1">
                  {stat.label}
                </div>
              </div>
            ))}
          </motion.div>
        )}

        {/* Mission Statement */}
        <motion.div variants={itemVariants}>
          <div className="bg-gradient-to-br from-[#FF9F45]/5 to-[#FFB86C]/5 rounded-2xl p-6 border border-[#FF9F45]/10 relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-5">
              <FiGlobe className="w-24 h-24" />
            </div>
            <h3 className="text-lg font-semibold text-gray-800 mb-3">Our Mission</h3>
            <p className="text-sm text-gray-600 leading-relaxed relative z-10 font-medium">
              {aboutConfig.mission}
            </p>
          </div>
        </motion.div>

        {/* Why Choose Us Grid */}
        <motion.div variants={itemVariants}>
          <h3 className="text-lg font-semibold text-gray-800 mb-4 px-1">Why Choose Doormeets?</h3>
          <div className="grid grid-cols-2 gap-3">
            {(aboutConfig.features || []).map((feature, index) => (
              <div
                key={index}
                className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 hover:shadow-md transition-shadow group"
              >
                <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3 group-hover:scale-110 transition-transform duration-300"
                  style={{ background: 'linear-gradient(135deg, rgba(255, 159, 69, 0.1), rgba(255, 184, 108, 0.1))' }}>
                  {renderDynamicIcon(feature.iconName, "w-5 h-5", { stroke: 'url(#doormeets-about-gradient)' })}
                </div>
                <h4 className="text-sm font-semibold text-gray-800 mb-1">{feature.title}</h4>
                <p className="text-xs text-gray-500 leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </motion.div>

        {/* How It Works */}
        <motion.div variants={itemVariants}>
          <h3 className="text-lg font-semibold text-gray-800 mb-4 px-1">How We Work</h3>
          <div className="bg-white rounded-2xl p-1 shadow-sm border border-gray-100">
            {(aboutConfig.steps || []).map((step, i) => (
              <div key={i} className="flex items-center p-4 border-b last:border-0 border-gray-50 relative">
                <div className="w-12 h-12 rounded-full flex items-center justify-center shrink-0 mr-4 shadow-sm text-white font-semibold text-lg relative overflow-hidden">
                  <div className="absolute inset-0 bg-gradient-to-br from-[#FF9F45] to-[#FFB86C]" />
                  <span className="relative z-10">{i + 1}</span>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-gray-800 flex items-center gap-2">
                    {step.title}
                    {renderDynamicIcon(step.iconName, "w-3.5 h-3.5 opacity-60")}
                  </h4>
                  <p className="text-xs text-gray-500">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Footer Info */}
        <motion.div variants={itemVariants} className="text-center pt-4 border-t border-gray-200">
          <p className="text-xs text-gray-400 mb-1 font-medium">Designed & Developed by</p>
          <span className="text-sm font-semibold tracking-wide" style={doormeetsTextGradient}>Doormeets Team</span>
          <p className="text-[10px] text-gray-300 mt-4">v7.6.27 • Made with ❤️ in India</p>
        </motion.div>
      </main>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </motion.div>
  );
};

export default AboutDoormeets;
