import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiChevronRight, FiSend } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';

const SupportTickets = () => {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [loadingTickets, setLoadingTickets] = useState(false);

  // Form modal states
  const [showContactForm, setShowContactForm] = useState(false);
  const [isSubmitLoading, setIsSubmitLoading] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: ''
  });

  const fetchMyTickets = async () => {
    try {
      setLoadingTickets(true);
      const res = await api.get('/user/support/tickets');
      if (res.data?.success) {
        setTickets(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching tickets:', err);
    } finally {
      setLoadingTickets(false);
    }
  };

  useEffect(() => {
    fetchMyTickets();
  }, []);

  // Lock body & root scroll when modal is active
  useEffect(() => {
    if (selectedTicket || showContactForm) {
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
  }, [selectedTicket, showContactForm]);

  const handleReplySubmit = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedTicket) return;

    try {
      const res = await api.post(`/user/support/tickets/${selectedTicket._id}/reply`, {
        message: replyText
      });
      if (res.data?.success) {
        setSelectedTicket(res.data.ticket);
        setReplyText('');
        fetchMyTickets();
      }
    } catch (err) {
      console.error('Error replying to ticket:', err);
      toast.error('Failed to send reply');
    }
  };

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
        toast.success('Your support ticket has been raised successfully!');
        setShowContactForm(false);
        setFormData({ name: '', email: '', subject: '', message: '' });
        fetchMyTickets(); // Refresh tickets list
      }
    } catch (err) {
      console.error('Error creating ticket:', err);
      toast.error(err.response?.data?.message || 'Failed to raise support ticket');
    } finally {
      setIsSubmitLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-light-bg pb-24" style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* Header */}
      <div className="sticky top-0 z-30 bg-transparent backdrop-blur-xl border-b border-border-color">
        <div className="max-w-[1360px] mx-auto px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-9 h-9 rounded-md flex items-center justify-center shadow-sm border border-border-color cursor-pointer transition-colors"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
            >
              <FiArrowLeft className="w-5 h-5 text-dark-text" />
            </button>
            <h1 className="text-xl font-bold text-dark-text tracking-tight" style={{ fontFamily: "'Outfit', sans-serif" }}>Support Tickets</h1>
          </div>
        </div>
      </div>

      <main className="max-w-[1360px] mx-auto px-4 pt-4">
        {loadingTickets ? (
          <div className="flex justify-center py-6">
            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-[#B33A35]"></div>
          </div>
        ) : tickets.length === 0 ? (
          <div className="bg-card-bg border border-border-color rounded-xl p-4 text-center text-xs text-secondary-text font-semibold">
            You haven't submitted any support requests yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {tickets.map(ticket => (
              <div
                key={ticket._id}
                onClick={() => setSelectedTicket(ticket)}
                className="bg-card-bg rounded-xl p-4 shadow-sm hover:shadow-md transition-all border border-border-color cursor-pointer flex justify-between items-center"
              >
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-[10px] font-bold text-gray-400">#{ticket.ticketNumber}</span>
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase ${
                      ticket.status === 'resolved' || ticket.status === 'closed'
                        ? 'bg-green-100 text-green-800'
                        : 'bg-blue-100 text-blue-800'
                    }`}>
                      {ticket.status.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="font-bold text-dark-text text-sm">{ticket.subject}</h3>
                  <p className="text-[10px] text-secondary-text mt-1">Updated: {new Date(ticket.updatedAt).toLocaleDateString()}</p>
                </div>
                <FiChevronRight className="w-4 h-4 text-secondary-text shrink-0" />
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Fixed bottom action button */}
      <div className="fixed bottom-0 left-0 right-0 bg-transparent px-4 pb-4 pointer-events-none z-30">
        <div className="max-w-[1360px] mx-auto pointer-events-auto">
          <button
            onClick={() => setShowContactForm(true)}
            className="w-full bg-gradient-to-r from-[#B33A35] to-[#9E2E2A] text-white rounded-xl py-3 text-xs font-bold shadow-md hover:shadow-lg transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
            style={{ fontFamily: "'Outfit', sans-serif" }}
          >
            <FiSend className="w-4 h-4" />
            Raise a Ticket
          </button>
        </div>
      </div>

      {/* Ticket Chat Modal/Drawer */}
      {selectedTicket && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-card-bg border border-border-color rounded-md w-full max-w-lg h-[80vh] flex flex-col animate-in fade-in slide-in-from-bottom duration-200">
            {/* Header */}
            <div className="bg-card-bg border-b border-border-color px-6 py-4 rounded-t-md flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-gray-400">#{selectedTicket.ticketNumber}</span>
                <h2 className="text-lg font-bold text-dark-text truncate max-w-[280px]">{selectedTicket.subject}</h2>
              </div>
              <button
                onClick={() => setSelectedTicket(null)}
                className="p-2 hover:bg-gray-800/10 rounded-full transition-colors cursor-pointer text-dark-text"
              >
                <FiArrowLeft className="w-5 h-5" />
              </button>
            </div>

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-gray-50/50">
              {selectedTicket.messages.map((msg, idx) => {
                const isAdmin = msg.sender === 'admin';
                return (
                  <div key={idx} className={`flex ${isAdmin ? 'justify-start' : 'justify-end'}`}>
                    <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm shadow-sm ${
                      isAdmin
                        ? 'bg-white text-dark-text border border-border-color rounded-tl-none'
                        : 'bg-[#B33A35] text-white rounded-tr-none'
                    }`}>
                      <p className="font-semibold text-[9px] mb-0.5 opacity-70">
                        {isAdmin ? 'Doormeets Support' : 'You'}
                      </p>
                      <p className="break-words">{msg.message}</p>
                      <span className="text-[8px] block text-right mt-1 opacity-60">
                        {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Reply Input Form */}
            {selectedTicket.status !== 'closed' ? (
              <form onSubmit={handleReplySubmit} className="p-4 border-t border-border-color bg-card-bg flex gap-2 rounded-b-md">
                <input
                  type="text"
                  required
                  placeholder="Type your message..."
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  className="flex-1 px-4 py-2 border border-border-color rounded-lg outline-none text-sm bg-light-bg text-dark-text focus:border-[#B33A35]"
                />
                <button
                  type="submit"
                  className="bg-[#B33A35] text-white p-2.5 rounded-lg hover:bg-[#9E2E2A] transition-colors flex items-center justify-center cursor-pointer"
                >
                  <FiSend className="w-5 h-5" />
                </button>
              </form>
            ) : (
              <div className="p-4 text-center text-sm text-secondary-text bg-gray-100 rounded-b-md font-medium">
                This ticket has been resolved and closed.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Raise Ticket Contact Form Modal */}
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
                <h2 className="text-base sm:text-xl font-bold text-dark-text" style={{ fontFamily: "'Outfit', sans-serif" }}>Raise a Ticket</h2>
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
                style={{ fontFamily: "'Outfit', sans-serif" }}
              >
                {isSubmitLoading ? <div className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div> : <><FiSend className="w-4 h-4 sm:w-5 sm:h-5" />Raise Ticket</>}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SupportTickets;
