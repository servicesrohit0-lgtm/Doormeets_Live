import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiArrowLeft, FiSearch, FiMessageCircle, FiMail, FiPhone,
  FiChevronRight, FiHelpCircle, FiBook, FiAlertCircle,
  FiCheckCircle, FiClock, FiSend,
  FiCreditCard, FiUser, FiShield, FiTool, FiPackage, FiSettings
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import { configService } from '../../../../services/configService';

import { getCleanSupportPhone } from '../../../../utils/phoneUtils';

// Maps the icon name an admin picks in the Help Category manager back to the actual
// react-icons/fi component — the backend only ever stores the string.
const HELP_CATEGORY_ICONS = {
  FiBook, FiClock, FiAlertCircle, FiHelpCircle, FiCreditCard,
  FiUser, FiShield, FiTool, FiPackage, FiSettings
};

const HelpSupport = () => {
  const navigate = useNavigate();
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [showContactForm, setShowContactForm] = useState(false);
  const [categories, setCategories] = useState([]);
  const [supportInfo, setSupportInfo] = useState({
    email: 'support@doormeets.com',
    phone: '',
    whatsapp: ''
  });

  const [isSubmitLoading, setIsSubmitLoading] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: ''
  });

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const result = await configService.getSettings();
        const settings = result?.settings;
        if (settings) {
          const { supportEmail, supportPhone, supportWhatsapp } = settings;
          setSupportInfo({
            email: supportEmail || 'support@doormeets.com',
            phone: supportPhone || '',
            whatsapp: supportWhatsapp || ''
          });
        }
      } catch (error) {
        console.error('Failed to fetch support settings:', error);
      }
    };
    fetchSettings();
  }, []);

  useEffect(() => {
    const fetchHelpCategories = async () => {
      try {
        const res = await api.get('/public/help-categories');
        const list = res.data?.categories || [];
        setCategories(list.map(cat => ({
          id: cat._id,
          title: cat.title,
          icon: HELP_CATEGORY_ICONS[cat.icon] || FiHelpCircle,
          color: cat.color || '#3B82F6',
          questions: cat.questions || []
        })));
      } catch (error) {
        console.error('Failed to fetch help categories:', error);
      }
    };
    fetchHelpCategories();
  }, []);

  // Lock body & root scroll when modal is active
  useEffect(() => {
    if (showContactForm) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      document.body.style.height = '100vh';
      document.documentElement.style.height = '100vh';
    } else {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.height = '';
      document.documentElement.style.height = '';
    }
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.height = '';
      document.documentElement.style.height = '';
    };
  }, [showContactForm]);

  // Quick actions
  const quickActions = [
    {
      id: 'chat',
      title: 'WhatsApp',
      subtitle: supportInfo.whatsapp || 'Chat with our support team',
      icon: FiMessageCircle,
      color: '#25D366',
      action: () => {
        if (supportInfo.whatsapp) {
          const cleanNumber = supportInfo.whatsapp.replace(/\D/g, '');
          window.open(`https://wa.me/${cleanNumber}`, '_blank');
        } else {
          toast('WhatsApp support is currently unavailable');
        }
      }
    },
    {
      id: 'email',
      title: 'Email',
      subtitle: supportInfo.email,
      icon: FiMail,
      color: '#10B981',
      action: () => {
        window.location.href = `mailto:${supportInfo.email}`;
      }
    },
    {
      id: 'call',
      title: 'Call Us',
      subtitle: supportInfo.phone ? supportInfo.phone.split(',')[0].trim() : 'Not Available',
      icon: FiPhone,
      color: '#F59E0B',
      action: () => {
        if (supportInfo.phone) {
          window.location.href = `tel:${getCleanSupportPhone(supportInfo.phone)}`;
        } else {
          toast('Phone support is currently unavailable');
        }
      }
    },
  ];

  const handleContactSubmit = async (e) => {
    e.preventDefault();

    if (!formData.name || !formData.email || !formData.subject || !formData.message) {
      toast.error('Please fill all fields');
      return;
    }

    try {
      setIsSubmitLoading(true);
      const res = await api.post('/user/support/tickets', {
        subject: formData.subject,
        message: formData.message,
        category: 'general',
        priority: 'medium'
      });

      if (res.data?.success) {
        toast.success('Your support request has been submitted successfully!');
        setShowContactForm(false);
        setFormData({ name: '', email: '', subject: '', message: '' });
      }
    } catch (err) {
      console.error('Error creating ticket:', err);
      toast.error(err.response?.data?.message || 'Failed to submit support request');
    } finally {
      setIsSubmitLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-light-bg pb-6" style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* Header */}
      <div className="sticky top-0 z-30 bg-transparent backdrop-blur-xl border-b border-border-color">
        <div className="px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-9 h-9 rounded-md flex items-center justify-center shadow-sm border border-border-color cursor-pointer transition-colors"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
            >
              <FiArrowLeft className="w-5 h-5 text-dark-text" />
            </button>
            <h1 className="text-xl font-bold text-dark-text tracking-tight" style={{ fontFamily: "'Outfit', sans-serif" }}>Help Center</h1>
          </div>
        </div>
      </div>

      <main className="px-4 pt-4 space-y-5">
        {/* 1. FAQ Categories / Browse by Category (Shifted to TOP) */}
        <div>
          <div className="space-y-2">
            {categories.map(category => (
              <button
                key={category.id}
                onClick={() => setSelectedCategory(category.id === selectedCategory ? null : category.id)}
                className="w-full bg-card-bg rounded-xl p-2.5 shadow-xs hover:shadow-sm transition-all border border-border-color cursor-pointer text-left"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${category.color}15` }}
                    >
                      <category.icon className="w-4 h-4" style={{ color: category.color }} />
                    </div>
                    <h3 className="font-bold text-xs text-dark-text">{category.title}</h3>
                  </div>
                  <FiChevronRight
                    className={`w-4 h-4 text-secondary-text transition-transform ${selectedCategory === category.id ? 'rotate-90' : ''}`}
                  />
                </div>

                {/* Expanded Questions */}
                {selectedCategory === category.id && (
                  <div className="mt-3 space-y-2.5 border-t border-border-color pt-3">
                    {category.questions.map((item, idx) => (
                      <div key={idx} className="text-left">
                        <div className="flex items-start gap-1.5 mb-1">
                          <FiHelpCircle className="w-3.5 h-3.5 text-[#B33A35] mt-0.5 shrink-0" />
                          <p className="font-semibold text-dark-text text-xs">{item.q}</p>
                        </div>
                        <p className="text-xs text-secondary-text ml-5 leading-relaxed">{item.a}</p>
                      </div>
                    ))}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Contact Us Section (Shifted to BOTTOM & styled horizontally in one line) */}
        <div className="border-t border-border-color/60 pt-4">
          <h2 className="text-base font-bold text-dark-text tracking-tight mb-3 text-center" style={{ fontFamily: "'Outfit', sans-serif" }}>Contact Us</h2>

          <div className="flex justify-center gap-8 py-2">
            {quickActions.map(action => {
              let href = null;
              if (action.id === 'chat' && supportInfo.whatsapp) {
                href = `https://wa.me/${supportInfo.whatsapp.replace(/\D/g, '')}`;
              } else if (action.id === 'email' && supportInfo.email) {
                href = `mailto:${supportInfo.email}`;
              } else if (action.id === 'call' && supportInfo.phone) {
                href = `tel:${getCleanSupportPhone(supportInfo.phone)}`;
              }

              const Component = href ? 'a' : 'button';

              return (
                <Component
                  key={action.id}
                  href={href}
                  target={href && !href.startsWith('mailto:') && !href.startsWith('tel:') ? '_blank' : undefined}
                  rel={href && !href.startsWith('mailto:') && !href.startsWith('tel:') ? 'noopener noreferrer' : undefined}
                  onClick={!href ? action.action : undefined}
                  className="flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div
                    className="w-11 h-11 rounded-full flex items-center justify-center shadow-sm border border-border-color bg-card-bg transition-transform group-hover:scale-105 active:scale-95"
                  >
                    <action.icon className="w-4.5 h-4.5" style={{ color: action.color }} />
                  </div>
                  <span className="text-[9px] font-extrabold uppercase tracking-wider text-secondary-text">{action.title.split(' ')[0]}</span>
                </Component>
              );
            })}
          </div>
        </div>

      </main>
    </div>
  );
};

export default HelpSupport;
