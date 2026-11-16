import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiArrowLeft, FiChevronRight, FiChevronDown, FiSend, FiX, FiPlus,
  FiMessageSquare, FiClock, FiCheckCircle, FiAlertCircle, FiRefreshCw, FiLifeBuoy
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';

// Keep in sync with Backend/models/Ticket.js's category enum — this list is what actually
// routes a ticket to the right team, so a value here that isn't in that enum would fail to save.
const TICKET_CATEGORIES = [
  { value: 'service_issue', label: 'Service Issue' },
  { value: 'booking_issue', label: 'Booking Issue' },
  { value: 'refund_issue', label: 'Refund Issue' },
  { value: 'payment_issue', label: 'Payment Issue' },
  { value: 'complaint', label: 'Complaint' },
  { value: 'worker_vendor_issue', label: 'Worker/Partner Issue' },
  { value: 'cancellation_issue', label: 'Cancellation Issue' },
  { value: 'technical_issue', label: 'Technical Issue' },
  { value: 'account_profile_issue', label: 'Account & Profile Issue' },
  { value: 'wallet_issue', label: 'Wallet Issue' },
  { value: 'pricing_charges', label: 'Pricing & Charges' },
  { value: 'feedback_suggestion', label: 'Feedback & Suggestion' },
  { value: 'other', label: 'Other' }
];

const LEGACY_CATEGORY_LABELS = {
  general: 'General',
  payout: 'Payout',
  booking: 'Booking',
  account: 'Account',
  technical: 'Technical'
};

const STATUS_META = {
  open: { label: 'Open', cls: 'bg-blue-50 text-blue-700 border-blue-100', dot: 'bg-blue-500' },
  in_progress: { label: 'In Progress', cls: 'bg-amber-50 text-amber-700 border-amber-100', dot: 'bg-amber-500' },
  waiting_on_user: { label: 'Awaiting Your Reply', cls: 'bg-purple-50 text-purple-700 border-purple-100', dot: 'bg-purple-500' },
  resolved: { label: 'Resolved', cls: 'bg-green-50 text-green-700 border-green-100', dot: 'bg-green-500' },
  closed: { label: 'Closed', cls: 'bg-gray-100 text-gray-600 border-gray-200', dot: 'bg-gray-400' }
};

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'resolved', label: 'Resolved' }
];

const MAX_SUBJECT = 150;
const MAX_MESSAGE = 3000;

const categoryLabel = (value) =>
  TICKET_CATEGORIES.find((c) => c.value === value)?.label || LEGACY_CATEGORY_LABELS[value] || 'General';

const statusMeta = (status) => STATUS_META[status] || STATUS_META.open;
const isDone = (status) => status === 'resolved' || status === 'closed';

const formatDate = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const formatTime = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
};

const dayKey = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toDateString();
};

const dayLabel = (value) => {
  const d = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return formatDate(value);
};

const StatusBadge = ({ status }) => {
  const meta = statusMeta(status);
  return (
    <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${meta.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
};

const TicketSkeleton = () => (
  <div className="bg-card-bg border border-border-color rounded-xl p-4 animate-pulse">
    <div className="flex gap-2 mb-3">
      <div className="h-3 w-24 bg-gray-200/70 rounded" />
      <div className="h-3 w-16 bg-gray-200/70 rounded-full" />
    </div>
    <div className="h-4 w-3/4 bg-gray-200/70 rounded mb-2" />
    <div className="h-3 w-1/2 bg-gray-200/70 rounded" />
  </div>
);

const SupportTickets = () => {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [isReplying, setIsReplying] = useState(false);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState('all');

  const [showContactForm, setShowContactForm] = useState(false);
  const [isSubmitLoading, setIsSubmitLoading] = useState(false);
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [formData, setFormData] = useState({ category: '', subject: '', message: '' });

  const chatEndRef = useRef(null);

  const fetchMyTickets = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoadingTickets(true);
      setLoadError(false);
      const res = await api.get('/user/support/tickets');
      if (res.data?.success) {
        setTickets(res.data.data || []);
      }
    } catch (err) {
      console.error('Error fetching tickets:', err);
      setLoadError(true);
    } finally {
      setLoadingTickets(false);
    }
  }, []);

  useEffect(() => {
    fetchMyTickets();
  }, [fetchMyTickets]);

  // Close the category dropdown on an outside click.
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest('#ticket-category-dropdown')) {
        setIsCategoryOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Esc closes whichever modal is open.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (showContactForm) setShowContactForm(false);
      else if (selectedTicket) setSelectedTicket(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showContactForm, selectedTicket]);

  // Lock page scroll while a modal is open.
  useEffect(() => {
    const locked = Boolean(selectedTicket || showContactForm);
    document.body.style.overflow = locked ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [selectedTicket, showContactForm]);

  // Keep the newest message in view.
  useEffect(() => {
    if (selectedTicket) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [selectedTicket?._id, selectedTicket?.messages?.length]);

  const counts = useMemo(() => ({
    all: tickets.length,
    active: tickets.filter((t) => !isDone(t.status)).length,
    resolved: tickets.filter((t) => isDone(t.status)).length
  }), [tickets]);

  const visibleTickets = useMemo(() => {
    if (filter === 'active') return tickets.filter((t) => !isDone(t.status));
    if (filter === 'resolved') return tickets.filter((t) => isDone(t.status));
    return tickets;
  }, [tickets, filter]);

  const openForm = () => {
    setFormData({ category: '', subject: '', message: '' });
    setIsCategoryOpen(false);
    setShowContactForm(true);
  };

  const handleReplySubmit = async (e) => {
    e.preventDefault();
    const text = replyText.trim();
    if (!text || !selectedTicket || isReplying) return;

    try {
      setIsReplying(true);
      const res = await api.post(`/user/support/tickets/${selectedTicket._id}/reply`, { message: text });
      if (res.data?.success) {
        setSelectedTicket(res.data.ticket);
        setReplyText('');
        fetchMyTickets({ silent: true });
      }
    } catch (err) {
      console.error('Error replying to ticket:', err);
      toast.error(err.response?.data?.message || 'Failed to send reply');
    } finally {
      setIsReplying(false);
    }
  };

  const handleContactSubmit = async (e) => {
    e.preventDefault();
    const subject = formData.subject.trim();
    const message = formData.message.trim();

    if (!formData.category || !subject || !message) {
      toast.error('Please select a category and fill in subject and message');
      return;
    }

    try {
      setIsSubmitLoading(true);
      const res = await api.post('/user/support/tickets', {
        subject,
        message,
        category: formData.category,
        priority: 'medium'
      });

      if (res.data?.success) {
        toast.success('Your support ticket has been raised successfully!');
        setShowContactForm(false);
        setFilter('all');
        fetchMyTickets({ silent: true });
      }
    } catch (err) {
      console.error('Error creating ticket:', err);
      toast.error(err.response?.data?.message || 'Failed to raise support ticket');
    } finally {
      setIsSubmitLoading(false);
    }
  };

  const renderMessages = () => {
    let lastDay = '';
    return selectedTicket.messages.map((msg, idx) => {
      const isSupport = msg.sender === 'admin';
      const key = dayKey(msg.createdAt);
      const showDay = key !== lastDay;
      lastDay = key;
      return (
        <React.Fragment key={msg._id || idx}>
          {showDay && (
            <div className="flex justify-center my-1">
              <span className="text-[10px] font-semibold text-secondary-text bg-card-bg border border-border-color px-3 py-0.5 rounded-full">
                {dayLabel(msg.createdAt)}
              </span>
            </div>
          )}
          <div className={`flex ${isSupport ? 'justify-start' : 'justify-end'}`}>
            <div className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
              isSupport
                ? 'bg-card-bg text-dark-text border border-border-color rounded-tl-sm'
                : 'bg-[#B33A35] text-white rounded-tr-sm'
            }`}>
              <p className={`font-semibold text-[10px] mb-0.5 ${isSupport ? 'text-[#B33A35]' : 'text-white/70'}`}>
                {isSupport ? 'Doormeets Support' : 'You'}
              </p>
              <p className="break-words whitespace-pre-wrap leading-relaxed">{msg.message}</p>
              {msg.attachment && (
                <a
                  href={msg.attachment}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-block mt-1.5 text-[11px] underline ${isSupport ? 'text-[#B33A35]' : 'text-white'}`}
                >
                  View attachment
                </a>
              )}
              <span className="text-[9px] block text-right mt-1 opacity-60">{formatTime(msg.createdAt)}</span>
            </div>
          </div>
        </React.Fragment>
      );
    });
  };

  const inputCls = 'w-full px-4 py-3 rounded-xl border border-border-color bg-card-bg text-dark-text text-sm focus:border-[#B33A35] focus:ring-2 focus:ring-[#B33A35]/15 outline-none transition-all placeholder:text-gray-400';

  return (
    <div className="min-h-screen bg-light-bg pb-28" style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* Header */}
      <div className="sticky top-0 z-30 bg-transparent backdrop-blur-xl border-b border-border-color">
        <div className="max-w-[1360px] mx-auto px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              aria-label="Go back"
              className="w-9 h-9 rounded-md flex items-center justify-center shadow-sm border border-border-color cursor-pointer transition-colors"
              style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
            >
              <FiArrowLeft className="w-5 h-5 text-dark-text" />
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-bold text-dark-text tracking-tight leading-tight" style={{ fontFamily: "'Outfit', sans-serif" }}>
                Support Tickets
              </h1>
              <p className="text-[11px] text-secondary-text">Track your requests and chat with our team</p>
            </div>
            <button
              onClick={() => fetchMyTickets()}
              aria-label="Refresh tickets"
              disabled={loadingTickets}
              className="w-9 h-9 rounded-md flex items-center justify-center border border-border-color bg-card-bg text-dark-text cursor-pointer disabled:opacity-50"
            >
              <FiRefreshCw className={`w-4 h-4 ${loadingTickets ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-[1360px] mx-auto px-4 pt-4">
        {/* Summary + filters */}
        {!loadingTickets && !loadError && tickets.length > 0 && (
          <>
            <div className="grid grid-cols-3 gap-2.5 mb-4">
              {[
                { label: 'Total', value: counts.all, icon: FiMessageSquare, color: '#B33A35' },
                { label: 'Active', value: counts.active, icon: FiClock, color: '#D97706' },
                { label: 'Resolved', value: counts.resolved, icon: FiCheckCircle, color: '#16A34A' }
              ].map((s) => (
                <div key={s.label} className="bg-card-bg border border-border-color rounded-xl p-3 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${s.color}1A`, color: s.color }}>
                    <s.icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-bold text-dark-text leading-none">{s.value}</p>
                    <p className="text-[10px] text-secondary-text mt-1">{s.label}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    filter === f.key
                      ? 'bg-[#B33A35] text-white border-[#B33A35]'
                      : 'bg-card-bg text-secondary-text border-border-color hover:text-dark-text'
                  }`}
                >
                  {f.label} ({counts[f.key]})
                </button>
              ))}
            </div>
          </>
        )}

        {loadingTickets ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => <TicketSkeleton key={i} />)}
          </div>
        ) : loadError ? (
          <div className="bg-card-bg border border-border-color rounded-2xl p-8 text-center">
            <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-red-50 text-red-500 flex items-center justify-center">
              <FiAlertCircle className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-dark-text text-sm mb-1">Couldn't load your tickets</h3>
            <p className="text-xs text-secondary-text mb-4">Please check your connection and try again.</p>
            <button
              onClick={() => fetchMyTickets()}
              className="px-5 py-2 rounded-lg bg-[#B33A35] text-white text-xs font-semibold cursor-pointer hover:bg-[#9E2E2A] transition-colors"
            >
              Try again
            </button>
          </div>
        ) : tickets.length === 0 ? (
          <div className="bg-card-bg border border-border-color rounded-2xl p-8 text-center">
            <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center">
              <FiLifeBuoy className="w-7 h-7" />
            </div>
            <h3 className="font-bold text-dark-text text-base mb-1" style={{ fontFamily: "'Outfit', sans-serif" }}>No tickets yet</h3>
            <p className="text-xs text-secondary-text max-w-xs mx-auto">
              Facing an issue with a booking, payment or service? Raise a ticket and our team will get back to you.
            </p>
          </div>
        ) : visibleTickets.length === 0 ? (
          <div className="bg-card-bg border border-border-color rounded-xl p-6 text-center text-xs text-secondary-text font-medium">
            No {filter} tickets.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleTickets.map((ticket) => {
              const last = ticket.messages?.[ticket.messages.length - 1];
              const awaitingYou = ticket.status === 'waiting_on_user';
              return (
                <button
                  type="button"
                  key={ticket._id}
                  onClick={() => setSelectedTicket(ticket)}
                  className={`text-left bg-card-bg rounded-xl p-4 shadow-sm hover:shadow-md transition-all border cursor-pointer flex justify-between items-center gap-3 ${
                    awaitingYou ? 'border-purple-200' : 'border-border-color'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-2 mb-1.5">
                      <span className="text-[10px] font-bold text-gray-400">#{ticket.ticketNumber}</span>
                      <StatusBadge status={ticket.status} />
                    </div>
                    <h3 className="font-bold text-dark-text text-sm truncate">{ticket.subject}</h3>
                    {last && (
                      <p className="text-[11px] text-secondary-text mt-0.5 truncate">
                        {last.sender === 'admin' ? 'Support: ' : 'You: '}{last.message}
                      </p>
                    )}
                    <p className="text-[10px] text-secondary-text mt-1.5">
                      {categoryLabel(ticket.category)} • Updated {formatDate(ticket.updatedAt)}
                    </p>
                  </div>
                  <FiChevronRight className="w-4 h-4 text-secondary-text shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Fixed bottom action button */}
      <div className="fixed bottom-0 left-0 right-0 bg-transparent px-4 pointer-events-none z-30" style={{ paddingBottom: 'var(--bottom-bar-pb)' }}>
        <div className="max-w-[1360px] mx-auto pointer-events-auto">
          <button
            onClick={openForm}
            className="w-full bg-gradient-to-r from-[#B33A35] to-[#9E2E2A] text-white rounded-xl py-3 text-sm font-bold shadow-lg hover:shadow-xl transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
            style={{ fontFamily: "'Outfit', sans-serif" }}
          >
            <FiPlus className="w-4 h-4" />
            Raise a Ticket
          </button>
        </div>
      </div>

      {/* Ticket chat */}
      {selectedTicket && (
        <div
          className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center sm:p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setSelectedTicket(null); }}
        >
          <div className="bg-card-bg border border-border-color rounded-t-2xl sm:rounded-2xl w-full max-w-lg h-[88vh] sm:h-[80vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="border-b border-border-color px-5 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center flex-wrap gap-2 mb-1">
                  <span className="text-[11px] font-bold text-gray-400">#{selectedTicket.ticketNumber}</span>
                  <StatusBadge status={selectedTicket.status} />
                </div>
                <h2 className="text-base font-bold text-dark-text break-words" style={{ fontFamily: "'Outfit', sans-serif" }}>
                  {selectedTicket.subject}
                </h2>
                <p className="text-[11px] text-secondary-text mt-0.5">
                  {categoryLabel(selectedTicket.category)} • Raised {formatDate(selectedTicket.createdAt)}
                </p>
              </div>
              <button
                onClick={() => setSelectedTicket(null)}
                aria-label="Close"
                className="p-2 hover:bg-gray-500/10 rounded-full transition-colors cursor-pointer text-dark-text shrink-0"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-light-bg">
              {renderMessages()}
              <div ref={chatEndRef} />
            </div>

            {selectedTicket.status !== 'closed' ? (
              <>
                {selectedTicket.status === 'resolved' && (
                  <p className="px-4 pt-2 text-[11px] text-secondary-text text-center bg-card-bg">
                    This ticket is marked resolved. Replying will reopen it.
                  </p>
                )}
                <form onSubmit={handleReplySubmit} className="p-3 sm:p-4 border-t border-border-color bg-card-bg flex gap-2 items-end">
                  <textarea
                    rows={1}
                    required
                    maxLength={MAX_MESSAGE}
                    placeholder="Type your message..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleReplySubmit(e);
                      }
                    }}
                    className="flex-1 px-4 py-2.5 border border-border-color rounded-xl outline-none text-sm bg-light-bg text-dark-text focus:border-[#B33A35] resize-none max-h-28"
                  />
                  <button
                    type="submit"
                    disabled={isReplying || !replyText.trim()}
                    aria-label="Send reply"
                    className="bg-[#B33A35] text-white w-10 h-10 rounded-xl hover:bg-[#9E2E2A] transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {isReplying
                      ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      : <FiSend className="w-4 h-4" />}
                  </button>
                </form>
              </>
            ) : (
              <div className="p-4 text-center text-sm text-secondary-text bg-card-bg border-t border-border-color font-medium">
                This ticket has been closed. Raise a new ticket if you need more help.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Raise ticket form */}
      {showContactForm && (
        <div
          className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center sm:p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setShowContactForm(false); }}
        >
          <div className="bg-card-bg border border-border-color rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="sticky top-0 bg-card-bg border-b border-border-color px-5 py-4 z-10 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-dark-text" style={{ fontFamily: "'Outfit', sans-serif" }}>Raise a Ticket</h2>
                <p className="text-[11px] text-secondary-text">We usually respond within 24 hours</p>
              </div>
              <button
                onClick={() => setShowContactForm(false)}
                aria-label="Close"
                className="p-2 hover:bg-gray-500/10 rounded-full transition-colors cursor-pointer text-dark-text"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleContactSubmit} className="p-5 space-y-4">
              <div id="ticket-category-dropdown" className="relative">
                <label className="block text-sm font-semibold text-dark-text mb-1.5">Category</label>
                <button
                  type="button"
                  onClick={() => setIsCategoryOpen((prev) => !prev)}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border bg-card-bg text-sm text-left transition-all cursor-pointer ${
                    isCategoryOpen ? 'border-[#B33A35] ring-2 ring-[#B33A35]/15' : 'border-border-color'
                  }`}
                >
                  <span className={formData.category ? 'text-dark-text font-medium' : 'text-gray-400'}>
                    {formData.category ? categoryLabel(formData.category) : 'Select a category'}
                  </span>
                  <FiChevronDown className={`w-4 h-4 text-secondary-text shrink-0 transition-transform ${isCategoryOpen ? 'rotate-180' : ''}`} />
                </button>

                {isCategoryOpen && (
                  <div className="absolute z-20 left-0 right-0 mt-1.5 bg-card-bg border border-border-color rounded-xl shadow-xl max-h-52 overflow-y-auto">
                    {TICKET_CATEGORIES.map((cat) => (
                      <button
                        key={cat.value}
                        type="button"
                        onClick={() => {
                          setFormData((prev) => ({ ...prev, category: cat.value }));
                          setIsCategoryOpen(false);
                        }}
                        className={`w-full text-left px-4 py-2.5 text-sm font-medium border-b border-border-color last:border-0 transition-colors cursor-pointer ${
                          formData.category === cat.value
                            ? 'bg-[#B33A35]/10 text-[#B33A35]'
                            : 'text-dark-text hover:bg-gray-500/5'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-secondary-text mt-1.5">Choosing the right category helps us route and resolve your issue faster.</p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-dark-text mb-1.5">Subject</label>
                <input
                  type="text"
                  required
                  maxLength={MAX_SUBJECT}
                  value={formData.subject}
                  onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                  className={inputCls}
                  placeholder="Brief description of your issue"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-semibold text-dark-text">Message</label>
                  <span className="text-[10px] text-secondary-text">{formData.message.length}/{MAX_MESSAGE}</span>
                </div>
                <textarea
                  required
                  maxLength={MAX_MESSAGE}
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  rows={5}
                  className={`${inputCls} resize-none`}
                  placeholder="Describe your issue in detail..."
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitLoading}
                className="w-full bg-gradient-to-r from-[#B33A35] to-[#9E2E2A] text-white rounded-xl py-3 px-4 text-sm font-bold shadow-md hover:shadow-lg transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                style={{ fontFamily: "'Outfit', sans-serif" }}
              >
                {isSubmitLoading
                  ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : <><FiSend className="w-4 h-4" />Submit Ticket</>}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SupportTickets;
