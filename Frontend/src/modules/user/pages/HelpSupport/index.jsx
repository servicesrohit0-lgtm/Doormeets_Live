import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiArrowLeft, FiSearch, FiMessageCircle, FiMail, FiPhone,
  FiChevronRight, FiHelpCircle, FiBook, FiAlertCircle,
  FiCheckCircle, FiClock, FiSend
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import { configService } from '../../../../services/configService';

import { getCleanSupportPhone } from '../../../../utils/phoneUtils';

const HelpSupport = () => {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [showContactForm, setShowContactForm] = useState(false);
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

  // FAQ Categories
  const categories = [
    {
      id: 'booking',
      title: 'Booking & Services',
      icon: FiBook,
      color: '#3B82F6',
      questions: [
        {
          q: 'How do I book a service?',
          a: 'Navigate to the home page, select your desired service category, choose a service provider, select time slot, and confirm booking.'
        },
        {
          q: 'Can I cancel or reschedule my booking?',
          a: 'Yes, you can cancel or reschedule your booking from the My Bookings page up to 2 hours before the scheduled time.'
        },
        {
          q: 'What payment methods are accepted?',
          a: 'We accept all major payment methods including UPI, Credit/Debit cards, Net Banking, and Wallets.'
        },
      ]
    },
    {
      id: 'payment',
      title: 'Payments & Wallet',
      icon: FiClock,
      color: '#10B981',
      questions: [
        {
          q: 'How do I add money to my wallet?',
          a: 'Go to Wallet page, click on "Add Money", enter amount, and complete the payment using your preferred method.'
        },
        {
          q: 'Is my payment information secure?',
          a: 'Yes, we use industry-standard encryption and never store your complete card details on our servers.'
        },
        {
          q: 'How long does refund take?',
          a: 'Refunds are processed within 5-7 business days and will be credited to your original payment method or wallet.'
        },
      ]
    },
    {
      id: 'account',
      title: 'Account & Profile',
      icon: FiAlertCircle,
      color: '#F59E0B',
      questions: [
        {
          q: 'How do I update my profile?',
          a: 'Go to Account page, tap on the edit icon next to your name, update your details, and save changes.'
        },
        {
          q: 'How do I change my phone number?',
          a: 'Phone number can be changed from Settings > Update Phone Number. OTP verification will be required.'
        },
        {
          q: 'Can I delete my account?',
          a: 'Yes, you can request account deletion from Settings > Account Management > Delete Account.'
        },
      ]
    },
  ];

  // Quick actions
  const quickActions = [
    {
      id: 'chat',
      title: 'WhatsApp Chat',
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
      title: 'Email Us',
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

  const filteredQuestions = categories.flatMap(cat =>
    cat.questions.filter(q =>
      searchQuery === '' ||
      q.q.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.a.toLowerCase().includes(searchQuery.toLowerCase())
    ).map(q => ({ ...q, category: cat.title, color: cat.color }))
  );

  return (
    <div className="min-h-screen bg-light-bg pb-6">
      {/* Header */}
      <div className="sticky top-0 z-30 bg-transparent backdrop-blur-xl border-b border-border-color">
        <div className="px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="p-2 hover:bg-orange-50/10 rounded-full transition-colors"
            >
              <FiArrowLeft className="w-5 h-5 text-dark-text" />
            </button>
            <h1 className="text-xl font-bold text-dark-text tracking-tight">Help & Support</h1>
          </div>
        </div>

        {/* Search Bar */}
        <div className="px-4 pb-4">
          <div className="relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-secondary-text" />
            <input
              type="text"
              placeholder="Search for help..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-3 rounded-md border border-border-color bg-card-bg text-dark-text focus:border-orange-500 focus:ring-2 focus:ring-orange-950/20 outline-none transition-all"
            />
          </div>
        </div>
      </div>

      <main className="px-4 pt-4">
        {/* Quick Actions */}
        <div className="mb-4">
          <h2 className="text-base font-bold text-dark-text tracking-tight mb-2.5">Contact Us</h2>
          <div className="grid grid-cols-1 gap-2">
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
                  className="bg-card-bg rounded-xl p-2.5 shadow-xs hover:shadow-sm transition-all active:scale-98 border border-border-color flex items-center gap-3 w-full cursor-pointer"
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${action.color}15` }}
                  >
                    <action.icon className="w-4.5 h-4.5" style={{ color: action.color }} />
                  </div>
                  <div className="flex-1 text-left min-w-0 pr-1">
                    <h3 className="font-bold text-xs text-dark-text leading-tight">{action.title}</h3>
                    <p className="text-[11px] text-secondary-text truncate mt-0.5">{action.subtitle}</p>
                  </div>
                  <FiChevronRight className="w-4 h-4 text-secondary-text shrink-0" />
                </Component>
              );
            })}
          </div>
        </div>

        {/* Submit a Request Button */}
        <button
          onClick={() => setShowContactForm(true)}
          className="w-full bg-gradient-to-r from-[#B33A35] to-[#9E2E2A] text-white rounded-xl p-2.5 text-xs font-bold shadow-sm hover:shadow-md transition-all active:scale-98 mb-4 flex items-center justify-center gap-2 cursor-pointer"
        >
          <FiSend className="w-4 h-4" />
          Submit a Request
        </button>

        {/* FAQ Categories */}
        {searchQuery === '' && (
          <div className="mb-6">
            <h2 className="text-base font-bold text-dark-text tracking-tight mb-2.5">Browse by Category</h2>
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
        )}

        {/* Search Results */}
        {searchQuery !== '' && (
          <div>
            <h2 className="text-lg font-bold text-dark-text tracking-tight mb-3">
              Search Results ({filteredQuestions.length})
            </h2>
            {filteredQuestions.length === 0 ? (
              <div className="bg-card-bg border border-border-color rounded-md p-8 text-center">
                <FiAlertCircle className="w-12 h-12 text-secondary-text mx-auto mb-3" />
                <p className="text-secondary-text">No results found for "{searchQuery}"</p>
                <p className="text-sm text-secondary-text opacity-70 mt-2">Try different keywords or contact support</p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredQuestions.map((item, idx) => (
                  <div key={idx} className="bg-card-bg rounded-md p-4 shadow-sm border border-border-color">
                    <div className="flex items-start gap-2 mb-2">
                      <span
                        className="text-xs font-semibold px-2 py-1 rounded-full"
                        style={{
                          backgroundColor: `${item.color}15`,
                          color: item.color
                        }}
                      >
                        {item.category}
                      </span>
                    </div>
                    <div className="flex items-start gap-2 mb-2">
                      <FiHelpCircle className="w-4 h-4 text-[#B33A35] mt-0.5 shrink-0" />
                      <p className="font-medium text-dark-text text-sm">{item.q}</p>
                    </div>
                    <p className="text-sm text-secondary-text ml-6">{item.a}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Contact Form Modal */}
      {showContactForm && (
        <div 
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-4 touch-none"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
            }
          }}
        >
          <div className="bg-card-bg border border-border-color rounded-2xl sm:rounded-2xl w-full max-w-sm sm:max-w-lg max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-150 shadow-2xl">
            <div className="sticky top-0 bg-card-bg border-b border-border-color px-4 sm:px-6 py-3 sm:py-4 rounded-t-2xl z-10">
              <div className="flex items-center justify-between">
                <h2 className="text-base sm:text-xl font-bold text-dark-text">Submit a Request</h2>
                <button
                  onClick={() => setShowContactForm(false)}
                  className="p-1.5 sm:p-2 hover:bg-gray-800/10 rounded-full transition-colors cursor-pointer text-dark-text"
                >
                  <FiArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleContactSubmit} className="p-4 sm:p-6 space-y-2.5 sm:space-y-4">
              <div>
                <label className="block text-xs sm:text-sm font-semibold text-dark-text mb-1 sm:mb-2">Name</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl border border-border-color bg-card-bg text-dark-text text-xs sm:text-sm focus:border-[#B33A35] focus:ring-2 focus:ring-[#B33A35]/15 outline-none transition-all"
                  placeholder="Your name"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-semibold text-dark-text mb-1 sm:mb-2">Email</label>
                <input
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl border border-border-color bg-card-bg text-dark-text text-xs sm:text-sm focus:border-[#B33A35] focus:ring-2 focus:ring-[#B33A35]/15 outline-none transition-all"
                  placeholder="your.email@example.com"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-semibold text-dark-text mb-1 sm:mb-2">Subject</label>
                <input
                  type="text"
                  required
                  value={formData.subject}
                  onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                  className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl border border-border-color bg-card-bg text-dark-text text-xs sm:text-sm focus:border-[#B33A35] focus:ring-2 focus:ring-[#B33A35]/15 outline-none transition-all"
                  placeholder="Brief description of your issue"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-semibold text-dark-text mb-1 sm:mb-2">Message</label>
                <textarea
                  required
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  rows={3}
                  className="w-full px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl border border-border-color bg-card-bg text-dark-text text-xs sm:text-sm focus:border-[#B33A35] focus:ring-2 focus:ring-[#B33A35]/15 outline-none resize-none sm:rows-6 transition-all"
                  placeholder="Describe your issue in detail..."
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitLoading}
                className="w-full bg-gradient-to-r from-[#B33A35] to-[#9E2E2A] text-white rounded-xl py-2.5 sm:py-3.5 px-4 text-xs sm:text-sm font-bold shadow-md hover:shadow-lg transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 mt-2"
              >
                {isSubmitLoading ? <div className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div> : <><FiSend className="w-4 h-4 sm:w-5 sm:h-5" />Submit Request</>}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default HelpSupport;
