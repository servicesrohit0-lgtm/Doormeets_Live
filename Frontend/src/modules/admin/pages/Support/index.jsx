import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip as RechartsTooltip,
  Legend
} from 'recharts';
import {
  FiMessageSquare,
  FiSearch,
  FiFilter,
  FiCheckCircle,
  FiPlus,
  FiUser,
  FiUsers,
  FiClock,
  FiCalendar,
  FiPaperclip,
  FiDownload,
  FiPrinter,
  FiTag,
  FiAlertCircle,
  FiAlertTriangle,
  FiStar,
  FiX,
  FiChevronDown,
  FiRefreshCw,
  FiCheck,
  FiCopy,
  FiSend,
  FiFileText,
  FiActivity,
  FiPieChart,
  FiEye,
  FiExternalLink,
  FiShield,
  FiEyeOff,
  FiPhone,
  FiMail,
  FiMapPin,
  FiPackage,
  FiSmartphone,
  FiGlobe,
  FiBriefcase,
  FiTool,
  FiTable,
  FiColumns
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { supportService } from '../../services/supportService';
import CreateUserTicketModal from '../../components/support/CreateUserTicketModal';
import CardShell from '../UserCategories/components/CardShell';
import useAdminRole from '../../hooks/useAdminRole';

// Palette definitions for charts & badges (DoorMeets Platform Standard)
const STATUS_COLORS = {
  open: { label: 'Open', color: '#2563EB', bg: 'bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]' },
  in_progress: { label: 'In Progress', color: '#4F46E5', bg: 'bg-indigo-50 text-indigo-700 border border-indigo-200' },
  waiting_on_user: { label: 'Waiting on User', color: '#EA580C', bg: 'bg-amber-50 text-amber-700 border border-amber-200' },
  resolved: { label: 'Resolved', color: '#16A34A', bg: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  closed: { label: 'Closed', color: '#64748B', bg: 'bg-slate-100 text-slate-700 border border-slate-200' }
};

const PRIORITY_CONFIG = {
  urgent: { label: 'Urgent', color: '#DC2626', bg: 'bg-rose-50 text-rose-700 border border-rose-300 ring-1 ring-rose-400/20' },
  high: { label: 'High', color: '#EA580C', bg: 'bg-orange-50 text-orange-700 border border-orange-200' },
  medium: { label: 'Medium', color: '#2563EB', bg: 'bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]' },
  low: { label: 'Low', color: '#10B981', bg: 'bg-emerald-50 text-emerald-700 border border-emerald-200' }
};

const ORIGIN_ICONS = {
  app: { label: 'Mobile App', icon: FiSmartphone, color: 'text-purple-600 bg-purple-50' },
  web: { label: 'Web Portal', icon: FiGlobe, color: 'text-sky-600 bg-sky-50' },
  admin: { label: 'Admin Outreach', icon: FiShield, color: 'text-indigo-600 bg-indigo-50' },
  phone: { label: 'Phone Call', icon: FiPhone, color: 'text-emerald-600 bg-emerald-50' },
  booking: { label: 'Booking', icon: FiPackage, color: 'text-amber-600 bg-amber-50' },
  email: { label: 'Email', icon: FiMail, color: 'text-[#2563eb] bg-[#eff6ff]' },
  other: { label: 'Other', icon: FiTag, color: 'text-slate-600 bg-slate-50' }
};

const STATUS_PROGRESS_STEPS = [
  { id: 'open', label: '1. Open', step: 1 },
  { id: 'assigned', label: '2. Assigned', step: 2 },
  { id: 'in_progress', label: '3. In Progress', step: 3 },
  { id: 'waiting_on_user', label: '4. Waiting on User', step: 4 },
  { id: 'resolved', label: '5. Resolved', step: 5 }
];

const CANNED_RESPONSES = [
  'Thank you for reaching out. We are currently looking into this and will update you shortly.',
  'Your issue has been escalated to our technical team for immediate resolution.',
  'Could you please share more details or a screenshot to help us assist you better?',
  'We have verified your booking details and our service team is on the way.',
  'Your refund request has been initiated and should reflect in 3-5 business days.',
  'This ticket has been marked as resolved. Please let us know if you need anything else!'
];

// Helper to format currency
const formatCurrency = (amount) => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0
  }).format(amount || 0);
};

// Helper for dates
const formatDate = (dateString) => {
  if (!dateString) return '—';
  return new Date(dateString).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

const formatTime = (dateString) => {
  if (!dateString) return '';
  return new Date(dateString).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit'
  });
};

const initials = (name) => {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0] || '')
    .join('')
    .toUpperCase() || '?';
};

// Internal tickets are staff-only: the user / vendor they are about never sees them.
const InternalBadge = ({ small }) => (
  <span className={`inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 text-amber-800 font-semibold ${small ? 'text-[9px] px-1.5 py-0.5 uppercase font-bold' : 'h-6 px-2.5 text-[11px]'}`} title="Staff-only: the user / vendor cannot see this ticket">
    <FiEyeOff className={small ? 'w-2.5 h-2.5' : 'w-3 h-3'} /> {small ? 'Internal' : 'Internal ticket'}
  </span>
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKSPACE VIEW (SHARED BETWEEN MODAL & SPLIT VIEW)
// ─────────────────────────────────────────────────────────────────────────────
const TicketWorkspaceView = ({
  ticket,
  detailLoading,
  activeTab,
  setActiveTab,
  canEdit,
  handlePriorityChange,
  handleStatusChange,
  handleAgentAssign,
  agents,
  setShowExportModal,
  copyToClipboard,
  getTicketMilestone,
  STATUS_PROGRESS_STEPS,
  STATUS_COLORS,
  PRIORITY_CONFIG,
  CANNED_RESPONSES,
  replyMessage,
  setReplyMessage,
  replyAttachment,
  setReplyAttachment,
  autoStatusOnReply,
  setAutoStatusOnReply,
  handleFileUpload,
  uploadingAttachment,
  sending,
  handleSendReply,
  newNote,
  setNewNote,
  savingNote,
  handleAddInternalNote,
  setShowLinkBookingModal,
  handleUnlinkBooking,
  manualRating,
  setManualRating,
  savingRating,
  handleRateSubmit,
  setZoomImage,
  isModal = false,
  onClose = null
}) => {
  const messagesEndRef = useRef(null);

  useEffect(() => {
    if (activeTab === 'conversation') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [ticket?.messages, activeTab]);

  if (!ticket) return null;

  return (
    <div className="flex flex-col h-full w-full overflow-hidden">
      {/* ───────────────── TOP BAR ───────────────── */}
      <div className="px-5 pt-4 pb-3 border-b border-gray-200 bg-white shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <button
                type="button"
                onClick={() => copyToClipboard(ticket.ticketNumber, 'Ticket #')}
                className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md bg-slate-900 text-white font-mono text-[11px] font-bold tracking-wide hover:bg-slate-700 transition cursor-pointer"
                title="Click to copy ticket number"
              >
                #{ticket.ticketNumber}
                <FiCopy className="w-3 h-3 opacity-70" />
              </button>

              <span className={`inline-flex items-center gap-1 h-6 px-2.5 rounded-md border text-[11px] font-semibold capitalize ${
                ticket.creatorRole === 'vendor'
                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                  : ticket.creatorRole === 'worker'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-sky-50 text-sky-700 border-sky-200'
              }`}>
                {ticket.creatorRole === 'vendor' ? <FiBriefcase className="w-3 h-3" /> : ticket.creatorRole === 'worker' ? <FiTool className="w-3 h-3" /> : <FiUser className="w-3 h-3" />}
                {ticket.creatorRole || 'user'}
              </span>

              {/* Source: user-raised vs admin-outreach */}
              {ticket.createdByAdmin ? (
                <span className="inline-flex items-center gap-1 h-6 px-2.5 rounded-md border text-[11px] font-semibold bg-indigo-50 text-indigo-700 border-indigo-200" title="This ticket was opened by admin on behalf of the user">
                  <FiShield className="w-3 h-3" /> Admin outreach
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 h-6 px-2.5 rounded-md border text-[11px] font-semibold bg-teal-50 text-teal-700 border-teal-200" title="This ticket was raised by the user themselves">
                  <FiAlertCircle className="w-3 h-3" /> User raised
                </span>
              )}

              {ticket.visibility === 'internal' && <InternalBadge />}

              <span className="inline-flex items-center gap-1 h-6 px-2.5 rounded-md border text-[11px] font-semibold capitalize bg-slate-50 text-slate-600 border-slate-200">
                <FiTag className="w-3 h-3" />
                {ticket.category?.replace(/_/g, ' ') || 'General'}
              </span>
            </div>

            <h2 className="text-lg sm:text-xl font-extrabold text-gray-900 leading-snug truncate" title={ticket.subject}>
              {ticket.subject}
            </h2>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600 mt-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#dbeafe] text-[#1d4ed8] flex items-center justify-center text-[10px] font-extrabold">
                  {initials(ticket.creator?.businessName || ticket.creator?.name)}
                </span>
                {ticket.creator?.businessName || ticket.creator?.name || 'User'}
              </span>
              {ticket.creator?.phone && (
                <span className="flex items-center gap-1 text-gray-500">
                  <FiPhone className="w-3 h-3 text-gray-400" /> {ticket.creator.phone}
                </span>
              )}
              {ticket.creator?.email && (
                <span className="flex items-center gap-1 text-gray-500">
                  <FiMail className="w-3 h-3 text-gray-400" /> {ticket.creator.email}
                </span>
              )}
            </div>
          </div>

          {/* Action Selectors + Close */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Priority */}
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full pointer-events-none" style={{ background: PRIORITY_CONFIG[ticket.priority]?.color || '#94a3b8' }} />
              <select
                value={ticket.priority}
                onChange={(e) => handlePriorityChange(e.target.value)}
                disabled={!canEdit}
                aria-label="Priority"
                className="h-8 text-xs font-bold pl-6 pr-7 rounded-lg border border-gray-200 bg-white text-gray-800 appearance-none cursor-pointer hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <FiChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            </div>

            {/* Status */}
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full pointer-events-none" style={{ background: STATUS_COLORS[ticket.status]?.color || '#94a3b8' }} />
              <select
                value={ticket.status}
                onChange={(e) => handleStatusChange(e.target.value)}
                disabled={!canEdit}
                aria-label="Status"
                className="h-8 text-xs font-bold pl-6 pr-7 rounded-lg border border-gray-200 bg-white text-gray-800 appearance-none cursor-pointer hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
              >
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="waiting_on_user">Waiting on User</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
              <FiChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            </div>

            {/* Assignee */}
            <div className="relative">
              <FiUser className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <select
                value={ticket.assignedTo?._id || ''}
                onChange={(e) => handleAgentAssign(e.target.value || 'unassign')}
                disabled={!canEdit}
                aria-label="Assignee"
                className="h-8 text-xs font-semibold pl-7 pr-7 bg-white border border-gray-200 rounded-lg text-gray-800 appearance-none cursor-pointer hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
              >
                <option value="">Unassigned</option>
                {agents.map(ag => (
                  <option key={ag._id} value={ag._id}>{ag.name}</option>
                ))}
              </select>
              <FiChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            </div>

            {/* Export Conversation Button */}
            <button
              onClick={() => setShowExportModal(true)}
              className="h-8 px-3 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg text-gray-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="Export Conversation"
            >
              <FiDownload className="w-3.5 h-3.5 text-[#2563eb]" />
              <span className="hidden sm:inline">Export</span>
            </button>

            {/* Modal Close Button */}
            {isModal && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-200/60 transition-colors cursor-pointer ml-1"
                title="Close ticket workspace"
              >
                <FiX className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Progress tracker */}
        <div className="mt-3 pt-3 border-t border-gray-100">
          <ol className="flex items-start max-w-2xl mx-auto">
            {STATUS_PROGRESS_STEPS.map((st) => {
              const currentMilestone = getTicketMilestone(ticket);
              const isCompleted = st.step < currentMilestone;
              const isCurrent = st.step === currentMilestone;
              const last = st.step === STATUS_PROGRESS_STEPS.length;

              return (
                <li key={st.id} className={`relative flex flex-col items-center ${last ? '' : 'flex-1'}`}>
                  <div className="flex items-center w-full">
                    <span
                      className={`z-10 h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-[11px] font-extrabold border-2 transition-all ${
                        isCompleted
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : isCurrent
                          ? 'bg-white border-[#2563eb] text-[#2563eb] shadow-[0_0_0_4px_rgba(37,99,235,0.12)]'
                          : 'bg-white border-gray-200 text-gray-400'
                      }`}
                    >
                      {isCompleted ? <FiCheck className="w-3.5 h-3.5" /> : st.step}
                    </span>
                    {!last && (
                      <span className={`flex-1 h-1 mx-1 rounded-full transition-all ${isCompleted ? 'bg-emerald-500' : 'bg-gray-200'}`} />
                    )}
                  </div>
                  <span className={`mt-1.5 self-start -ml-1 text-[10px] font-bold whitespace-nowrap ${
                    isCurrent ? 'text-[#2563eb]' : isCompleted ? 'text-emerald-700' : 'text-gray-400'
                  }`}>
                    {st.label.replace(/^\d+\.\s*/, '')}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      {/* ───────────────── WORKSPACE TABS ───────────────── */}
      <div className="px-5 border-b border-gray-200 bg-white flex items-center gap-1 overflow-x-auto shrink-0">
        {[
          { id: 'conversation', label: 'Conversation', icon: FiMessageSquare, badge: ticket.messages?.length || 0 },
          { id: 'notes', label: 'Internal Notes', icon: FiFileText, badge: ticket.internalNotes?.length || 0 },
          { id: 'timeline', label: 'Timeline & Tracking', icon: FiActivity, badge: ticket.timeline?.length || 0 },
          { id: 'booking', label: 'Linked Order', icon: FiPackage, active: !!(ticket.relatedBooking || ticket.relatedBookingId) },
          { id: 'rating', label: 'Ticket Rating', icon: FiStar, active: !!ticket.rating?.score }
        ].map((tab) => {
          const Icon = tab.icon;
          const isCurrent = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`py-3 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                isCurrent
                  ? 'border-[#2563eb] text-[#2563eb]'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
              {tab.badge !== undefined && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  isCurrent ? 'bg-[#eff6ff] text-[#1d4ed8]' : 'bg-gray-100 text-gray-600'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ───────────────── WORKSPACE CONTENT ───────────────── */}
      <div className={`flex-1 min-h-0 bg-slate-50 ${activeTab === 'conversation' && !detailLoading ? 'flex flex-col overflow-hidden' : 'overflow-y-auto p-4'}`}>
        {detailLoading ? (
          <div className="flex items-center justify-center py-20 text-gray-400">
            <FiRefreshCw className="w-8 h-8 animate-spin text-[#2563eb] mr-2" />
            <span className="text-xs font-semibold">Updating ticket workspace...</span>
          </div>
        ) : (
          <>
            {/* TAB 1: CONVERSATION */}
            {activeTab === 'conversation' && (
              <>
                {/* Messages */}
                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
                  {(ticket.messages || []).map((msg, idx) => {
                    const isAdmin = msg.sender === 'admin';
                    const day = formatDate(msg.createdAt);
                    const prevDay = idx > 0 ? formatDate(ticket.messages[idx - 1].createdAt) : null;
                    const name = isAdmin ? 'Support Agent' : (ticket.creator?.businessName || ticket.creator?.name || 'User');
                    return (
                      <React.Fragment key={idx}>
                        {day !== prevDay && (
                          <div className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                            <span className="flex-1 h-px bg-gray-200" />{day}<span className="flex-1 h-px bg-gray-200" />
                          </div>
                        )}
                        <div className={`flex items-end gap-2.5 ${isAdmin ? 'flex-row-reverse' : ''}`}>
                          <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[11px] font-extrabold ${
                            isAdmin ? 'bg-[#1e3a8a] text-white' : 'bg-white text-[#1d4ed8] border border-[#bfdbfe]'
                          }`}>
                            {isAdmin ? <FiShield className="w-4 h-4" /> : initials(name)}
                          </span>
                          <div className={`max-w-[75%] flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                            <span className="text-[11px] text-gray-500 mb-1 px-1">
                              <b className="text-gray-700">{name}</b> · {formatTime(msg.createdAt)}
                            </span>
                            <div className={`px-4 py-2.5 text-[13px] leading-relaxed shadow-sm ${
                              isAdmin
                                ? 'bg-[#2563eb] text-white rounded-2xl rounded-br-md'
                                : 'bg-white text-gray-800 border border-gray-200 rounded-2xl rounded-bl-md'
                            }`}>
                              <p className="whitespace-pre-wrap break-words">{msg.message}</p>
                              {msg.attachment && (
                                <div
                                  onClick={() => setZoomImage(msg.attachment)}
                                  className="group relative mt-2 rounded-lg overflow-hidden border border-black/10 cursor-pointer inline-block max-w-[220px]"
                                >
                                  <img src={msg.attachment} alt="attachment" className="w-full max-h-40 object-cover group-hover:scale-105 transition-transform" />
                                  <span className="absolute bottom-1 right-1 bg-black/60 text-white text-[9px] px-1.5 py-0.5 rounded flex items-center gap-1">
                                    <FiEye className="w-2.5 h-2.5" /> View
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                  {(!ticket.messages || ticket.messages.length === 0) && (
                    <p className="text-center text-xs text-gray-400 py-10">No messages yet.</p>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Composer (always visible below the messages) */}
                {ticket.status !== 'closed' ? (
                  <div className="shrink-0 bg-white border-t border-gray-200 px-5 pt-3 pb-4">
                    <div className="flex items-center gap-2 overflow-x-auto pb-2.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 whitespace-nowrap">Quick replies</span>
                      {CANNED_RESPONSES.map((tmpl, i) => (
                        <button
                          key={i}
                          type="button"
                          title={tmpl}
                          onClick={() => setReplyMessage(prev => prev ? `${prev}\n${tmpl}` : tmpl)}
                          className="px-3 py-1 bg-slate-50 hover:bg-[#eff6ff] hover:text-[#1d4ed8] hover:border-[#bfdbfe] text-gray-600 border border-gray-200 rounded-full text-[11px] whitespace-nowrap cursor-pointer transition font-medium shrink-0"
                        >
                          {tmpl.length > 34 ? `${tmpl.slice(0, 34)}…` : tmpl}
                        </button>
                      ))}
                    </div>

                    {replyAttachment && (
                      <div className="mb-2 flex items-center justify-between bg-[#eff6ff] border border-[#bfdbfe] rounded-lg px-3 py-2 text-xs text-[#1e40af]">
                        <span className="flex items-center gap-1.5 truncate"><FiPaperclip className="w-3.5 h-3.5" /> Attachment ready to send</span>
                        <button type="button" onClick={() => setReplyAttachment('')} className="text-rose-600 hover:text-rose-800 font-bold cursor-pointer">Remove</button>
                      </div>
                    )}

                    <form onSubmit={handleSendReply}>
                      <div className="rounded-xl border border-gray-200 bg-slate-50 focus-within:bg-white focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-[#2563eb]/15 transition">
                        <textarea
                          rows={2}
                          placeholder={ticket.visibility === 'internal' ? 'Staff-only note — the user / vendor will not see this…' : 'Write a reply…'}
                          value={replyMessage}
                          onChange={(e) => setReplyMessage(e.target.value)}
                          className="w-full px-3.5 pt-3 pb-1 text-[13px] bg-transparent focus:outline-none resize-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5">
                          <div className="flex items-center gap-2">
                            <label className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg text-gray-600 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition">
                              <FiPaperclip className="w-3.5 h-3.5 text-[#2563eb]" />
                              {uploadingAttachment ? 'Uploading…' : 'Attach'}
                              <input type="file" accept="image/*,application/pdf" onChange={handleFileUpload} className="hidden" disabled={uploadingAttachment} />
                            </label>
                            <select
                              value={autoStatusOnReply}
                              onChange={(e) => setAutoStatusOnReply(e.target.value)}
                              className="text-xs px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-gray-700 font-semibold cursor-pointer"
                            >
                              <option value="">Status: keep current</option>
                              <option value="in_progress">Set In Progress</option>
                              <option value="waiting_on_user">Set Waiting on User</option>
                              <option value="resolved">Set Resolved</option>
                              <option value="closed">Set Closed</option>
                            </select>
                          </div>
                          <button
                            type="submit"
                            disabled={sending || uploadingAttachment || (!replyMessage.trim() && !replyAttachment)}
                            className="px-5 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                          >
                            <FiSend className="w-3.5 h-3.5" />
                            {sending ? 'Sending…' : 'Send reply'}
                          </button>
                        </div>
                      </div>
                    </form>
                  </div>
                ) : (
                  <div className="shrink-0 bg-gray-100 border-t border-gray-200 px-5 py-3 text-center text-xs text-gray-500 font-semibold">
                    This ticket is closed. Re-open it (change status) to send new replies.
                  </div>
                )}
              </>
            )}

            {/* TAB 2: INTERNAL NOTES */}
            {activeTab === 'notes' && (
              <div className="space-y-4">
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
                  Private Staff Notes: These notes are strictly visible to admins and staff only. Customers and vendors will never see these.
                </div>

                <div className="space-y-2.5">
                  {ticket.internalNotes?.length === 0 ? (
                    <div className="text-center py-8 text-gray-400 text-xs">
                      No internal notes recorded yet for this ticket.
                    </div>
                  ) : (
                    ticket.internalNotes?.map((note, idx) => (
                      <div key={idx} className="bg-white rounded-xl p-3 border border-gray-200 shadow-xs">
                        <div className="flex items-center justify-between text-[11px] text-gray-500 mb-1">
                          <span className="font-bold text-gray-800 flex items-center gap-1">
                            <FiShield className="w-3 h-3 text-amber-600" />
                            {note.adminName || 'Admin Staff'}
                          </span>
                          <span>{formatDate(note.createdAt)} {formatTime(note.createdAt)}</span>
                        </div>
                        <p className="text-xs text-gray-700 whitespace-pre-wrap">{note.note}</p>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleAddInternalNote} className="space-y-2 pt-2 border-t border-gray-200">
                  <textarea
                    rows={3}
                    placeholder="Add a private internal note for the team..."
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    className="w-full p-2.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingNote || !newNote.trim()}
                      className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                    >
                      <FiFileText className="w-3.5 h-3.5" />
                      {savingNote ? 'Saving...' : 'Add Internal Note'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* TAB 3: TIMELINE & TRACKING */}
            {activeTab === 'timeline' && (
              <div className="space-y-4">
                <div className="bg-white rounded-xl p-4 border border-gray-200 shadow-xs">
                  <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wider mb-4 flex items-center gap-1.5">
                    <FiActivity className="w-4 h-4 text-[#2563eb]" /> Complete Audit Trail & Event Timeline
                  </h4>

                  <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-gray-200">
                    {ticket.timeline?.map((ev, idx) => (
                      <div key={idx} className="relative">
                        <span className="absolute -left-6 top-0.5 h-5 w-5 rounded-full bg-[#2563eb] text-white flex items-center justify-center text-[10px] ring-4 ring-white">
                          <FiCheck className="w-3 h-3" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-gray-900 capitalize">
                            {ev.action?.replace(/_/g, ' ')}
                          </p>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            By: <strong className="text-gray-700">{ev.performedBy || 'System'}</strong> · {formatDate(ev.createdAt)} at {formatTime(ev.createdAt)}
                          </p>
                          {ev.details && (
                            <p className="text-[11px] text-gray-600 bg-gray-50 rounded-lg p-2 mt-1 border border-gray-100">
                              {ev.details}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: LINKED ORDER */}
            {activeTab === 'booking' && (() => {
              const booking = ticket.relatedBooking || ticket.relatedBookingId;
              return (
                <div className="space-y-4">
                  {booking && (booking.bookingNumber || booking.shortReference || booking._id) ? (
                    <div className="bg-white rounded-xl p-4 border border-gray-200 shadow-xs space-y-3">
                      <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Linked Booking</span>
                          <h4 className="text-sm font-bold text-gray-900">#{booking.bookingNumber || booking.shortReference}</h4>
                        </div>
                        <button
                          onClick={handleUnlinkBooking}
                          className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold border border-rose-200 transition cursor-pointer"
                        >
                          Unlink Order
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-gray-400 block text-[10px] uppercase font-bold">Service</span>
                          <span className="font-semibold text-gray-800">{booking.serviceName || booking.serviceTitle || booking.serviceDetails || 'Service'}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[10px] uppercase font-bold">Status</span>
                          <span className="font-bold capitalize text-emerald-600">{booking.status}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[10px] uppercase font-bold">Total Price</span>
                          <span className="font-bold text-gray-900">{formatCurrency(booking.totalAmount ?? booking.pricing?.totalPrice ?? 0)}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[10px] uppercase font-bold">Scheduled At</span>
                          <span className="font-semibold text-gray-700">{formatDate(booking.scheduledDate)}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white rounded-xl p-8 border border-gray-200 text-center space-y-3">
                      <FiPackage className="w-10 h-10 mx-auto text-gray-300" />
                      <p className="text-xs text-gray-500 font-semibold">No order or booking linked to this ticket yet.</p>
                      <button
                        onClick={() => setShowLinkBookingModal(true)}
                        className="px-3.5 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg text-xs font-bold shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FiPlus className="w-3.5 h-3.5" /> Link Booking Now
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* TAB 5: RATING & CSAT */}
            {activeTab === 'rating' && (
              <div className="space-y-4">
                {ticket.rating?.score ? (
                  <div className="bg-white rounded-xl p-5 border border-gray-200 text-center space-y-3 shadow-xs">
                    <div className="flex items-center justify-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <FiStar
                          key={star}
                          className={`w-6 h-6 ${
                            star <= ticket.rating.score
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-gray-200'
                          }`}
                        />
                      ))}
                    </div>
                    <h3 className="text-xl font-black text-gray-900">{ticket.rating.score} / 5 Stars</h3>
                    {ticket.rating.feedback && (
                      <p className="text-xs text-gray-600 italic bg-gray-50 p-3 rounded-lg border border-gray-100 max-w-md mx-auto">
                        "{ticket.rating.feedback}"
                      </p>
                    )}
                    <p className="text-[10px] text-gray-400">
                      Rated on {formatDate(ticket.rating.ratedAt)}
                    </p>
                  </div>
                ) : (
                  <div className="bg-white rounded-xl p-5 border border-gray-200 space-y-3">
                    <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wider">
                      Record Customer CSAT Rating
                    </h4>
                    <p className="text-xs text-gray-500">
                      Customer has not rated this ticket yet. If they rated over call or offline, you can log it here.
                    </p>

                    <form onSubmit={handleRateSubmit} className="space-y-3 max-w-md">
                      <div>
                        <label className="text-xs font-bold text-gray-700 block mb-1">Star Score (1 to 5):</label>
                        <div className="flex items-center gap-2">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setManualRating(prev => ({ ...prev, score: s }))}
                              className="cursor-pointer"
                            >
                              <FiStar
                                className={`w-6 h-6 ${
                                  s <= manualRating.score
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-gray-300'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-gray-700 block mb-1">Customer Feedback Note:</label>
                        <textarea
                          rows={2}
                          value={manualRating.feedback}
                          onChange={(e) => setManualRating(prev => ({ ...prev, feedback: e.target.value }))}
                          placeholder="Optional feedback..."
                          className="w-full p-2 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={savingRating}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-sm transition cursor-pointer"
                      >
                        {savingRating ? 'Saving...' : 'Submit CSAT Rating'}
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
const AdminSupport = () => {
  const { canEdit } = useAdminRole();

  // View mode: 'table' (DoorMeets Platform Standard) or 'split' (Inbox Mode)
  const [viewMode, setViewMode] = useState('table');

  // Dashboard & Tickets state
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [timeRange, setTimeRange] = useState('all'); // 'all', 'today', 'week', 'month'
  const [lastSyncTime, setLastSyncTime] = useState(new Date());

  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get('role') || 'all';
  const routeLocation = useLocation();
  const routeNavigate = useNavigate();

  // Ticket listing & filtering
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 1 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterRole, setFilterRole] = useState(initialRole); // 'all', 'user', 'vendor', 'worker'
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [filterOrigin, setFilterOrigin] = useState('all');
  const [filterAgent, setFilterAgent] = useState('all'); // 'all', 'unassigned', 'me', or adminId
  const [filterSource, setFilterSource] = useState('all'); // 'all', 'user_raised', 'admin_outreach'
  const [filterVisibility, setFilterVisibility] = useState('all'); // 'all', 'public', 'internal'

  // Agents list for assignment
  const [agents, setAgents] = useState([]);

  // Selected ticket workspace state
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('conversation');
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false);

  // Reply state
  const [replyMessage, setReplyMessage] = useState('');
  const [replyAttachment, setReplyAttachment] = useState('');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [sending, setSending] = useState(false);
  const [autoStatusOnReply, setAutoStatusOnReply] = useState('');

  // Internal Notes state
  const [newNote, setNewNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Rating modal/form state
  const [manualRating, setManualRating] = useState({ score: 5, feedback: '' });
  const [savingRating, setSavingRating] = useState(false);

  // Link Booking Modal state
  const [showLinkBookingModal, setShowLinkBookingModal] = useState(false);
  const [bookingSearchQuery, setBookingSearchQuery] = useState('');
  const [bookingSearchResults, setBookingSearchResults] = useState([]);
  const [searchingBookings, setSearchingBookings] = useState(false);

  // Create ticket modal state
  const [showCreateTicket, setShowCreateTicket] = useState(false);
  const [ticketPrefill, setTicketPrefill] = useState(null); // a user / vendor picked on Search Details

  // arriving from Search Details with a person picked: open "new ticket" with them already filled in
  useEffect(() => {
    const openId = routeLocation.state?.openTicket;
    if (openId) {
      handleSelectTicket(openId);
      routeNavigate(routeLocation.pathname, { replace: true, state: null });
      return;
    }
    const incoming = routeLocation.state?.newTicket;
    if (!incoming?.recipient?._id) return;
    setTicketPrefill(incoming);
    setShowCreateTicket(true);
    routeNavigate(routeLocation.pathname, { replace: true, state: null }); // a refresh must not reopen it
  }, [routeLocation.state, routeLocation.pathname, routeNavigate]);

  // Export Modal state
  const [showExportModal, setShowExportModal] = useState(false);

  // Image Zoom Modal
  const [zoomImage, setZoomImage] = useState(null);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Fetch Dashboard Stats
  const fetchDashboardStats = useCallback(async () => {
    try {
      setStatsLoading(true);
      const res = await supportService.getDashboardStats({ timeRange });
      if (res.success) {
        setStats(res.stats);
        setLastSyncTime(new Date());
      }
    } catch (err) {
      console.error('Error fetching support stats:', err);
    } finally {
      setStatsLoading(false);
    }
  }, [timeRange]);

  // Fetch Agents
  const fetchAgents = useCallback(async () => {
    try {
      const res = await supportService.getAgents();
      if (res.success) {
        setAgents(res.agents || []);
      }
    } catch (err) {
      console.error('Error fetching agents:', err);
    }
  }, []);

  // Fetch Tickets List
  const fetchTickets = useCallback(async (page = 1) => {
    try {
      setLoading(true);
      const params = {
        page,
        limit: 20,
        search: debouncedSearch.trim() || undefined,
        role: filterRole !== 'all' ? filterRole : undefined,
        status: filterStatus !== 'all' ? filterStatus : undefined,
        priority: filterPriority !== 'all' ? filterPriority : undefined,
        origin: filterOrigin !== 'all' ? filterOrigin : undefined,
        assignedTo: filterAgent !== 'all' ? filterAgent : undefined,
        source: filterSource !== 'all' ? filterSource : undefined,
        visibility: filterVisibility !== 'all' ? filterVisibility : undefined
      };

      const res = await supportService.getAllTickets(params);
      if (res.success) {
        setTickets(res.data || []);
        if (res.pagination) {
          setPagination(res.pagination);
        }
      }
    } catch (err) {
      console.error('Error fetching tickets:', err);
      toast.error('Failed to load tickets');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, filterRole, filterStatus, filterPriority, filterOrigin, filterAgent, filterSource, filterVisibility]);

  // Fetch Ticket Details
  const fetchTicketDetails = async (id, silent = false) => {
    try {
      if (!silent) setDetailLoading(true);
      const res = await supportService.getTicketDetails(id);
      if (res.success && res.ticket) {
        setSelectedTicket(res.ticket);
      }
    } catch (err) {
      console.error('Failed to load ticket details:', err);
      toast.error('Could not load ticket details');
    } finally {
      if (!silent) setDetailLoading(false);
    }
  };

  // Initial load & filter changes
  useEffect(() => {
    fetchDashboardStats();
    fetchAgents();
  }, [fetchDashboardStats, fetchAgents]);

  useEffect(() => {
    fetchTickets(1);
  }, [fetchTickets]);

  // Auto-select first ticket when in Split View
  useEffect(() => {
    if (viewMode === 'split' && !selectedTicket && tickets.length > 0) {
      fetchTicketDetails(tickets[0]._id, true);
    }
  }, [viewMode, tickets, selectedTicket]);

  const handleSelectTicket = (id) => {
    setActiveTab('conversation');
    setReplyMessage('');
    setReplyAttachment('');
    fetchTicketDetails(id);
  };

  // Handle Status Change
  const handleStatusChange = async (newStatus) => {
    if (!selectedTicket || !canEdit) return;
    try {
      const res = await supportService.updateTicketStatus(selectedTicket._id, newStatus);
      if (res.success) {
        toast.success(`Status updated to ${newStatus}`);
        await fetchTicketDetails(selectedTicket._id, true);
        fetchTickets(pagination.page);
        fetchDashboardStats();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update status');
    }
  };

  // Handle Priority Change
  const handlePriorityChange = async (newPriority) => {
    if (!selectedTicket || !canEdit) return;
    try {
      const res = await supportService.updateTicketPriority(selectedTicket._id, newPriority);
      if (res.success) {
        toast.success(`Priority updated to ${newPriority}`);
        await fetchTicketDetails(selectedTicket._id, true);
        fetchTickets(pagination.page);
        fetchDashboardStats();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update priority');
    }
  };

  // Handle Agent Assignment
  const handleAgentAssign = async (agentId) => {
    if (!selectedTicket || !canEdit) return;
    try {
      const targetId = agentId === 'unassign' || !agentId ? null : agentId;
      const res = await supportService.assignTicket(selectedTicket._id, targetId);
      if (res.success) {
        toast.success(!targetId ? 'Ticket unassigned' : 'Agent assigned successfully');
        await fetchTicketDetails(selectedTicket._id, true);
        fetchTickets(pagination.page);
        fetchDashboardStats();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to assign agent');
    }
  };

  // Handle Reply
  const handleSendReply = async (e) => {
    e.preventDefault();
    if ((!replyMessage.trim() && !replyAttachment) || !selectedTicket || !canEdit) return;

    try {
      setSending(true);
      const payload = {
        message: replyMessage.trim() || 'Sent an attachment.',
        attachment: replyAttachment || undefined,
        status: autoStatusOnReply || undefined
      };

      const res = await supportService.replyToTicket(selectedTicket._id, payload);
      if (res.success) {
        toast.success('Reply sent successfully');
        setReplyMessage('');
        setReplyAttachment('');
        setAutoStatusOnReply('');
        await fetchTicketDetails(selectedTicket._id, true);
        fetchTickets(pagination.page);
        fetchDashboardStats();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send reply');
    } finally {
      setSending(false);
    }
  };

  // Handle Internal Note
  const handleAddInternalNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim() || !selectedTicket || !canEdit) return;

    try {
      setSavingNote(true);
      const res = await supportService.addInternalNote(selectedTicket._id, newNote.trim());
      if (res.success) {
        toast.success('Internal note added');
        setNewNote('');
        await fetchTicketDetails(selectedTicket._id, true);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add internal note');
    } finally {
      setSavingNote(false);
    }
  };

  // Handle File Upload
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      toast.error('File size must be under 8MB');
      return;
    }

    try {
      setUploadingAttachment(true);
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const res = await supportService.uploadAttachment(reader.result, 'support/tickets');
          if (res.success) {
            setReplyAttachment(res.url);
            toast.success('Attachment uploaded');
          }
        } catch {
          toast.error('Upload failed');
        } finally {
          setUploadingAttachment(false);
        }
      };
      reader.readAsDataURL(file);
    } catch {
      setUploadingAttachment(false);
      toast.error('Could not process file');
    }
  };

  // Search Bookings
  const handleSearchBookings = async (query) => {
    setBookingSearchQuery(query);
    if (!query.trim()) {
      setBookingSearchResults([]);
      return;
    }
    try {
      setSearchingBookings(true);
      const res = await supportService.searchBookings(query);
      if (res.success) {
        setBookingSearchResults(res.bookings || []);
      }
    } catch (err) {
      console.error('Failed to search bookings:', err);
    } finally {
      setSearchingBookings(false);
    }
  };

  // Link selected booking
  const handleSelectBooking = async (bookingId) => {
    if (!selectedTicket) return;
    try {
      const res = await supportService.linkBooking(selectedTicket._id, { bookingId });
      if (res.success) {
        toast.success('Booking linked to ticket');
        setShowLinkBookingModal(false);
        await fetchTicketDetails(selectedTicket._id, true);
        fetchTickets(pagination.page);
      }
    } catch {
      toast.error('Failed to link booking');
    }
  };

  // Unlink booking
  const handleUnlinkBooking = async () => {
    if (!selectedTicket) return;
    try {
      const res = await supportService.linkBooking(selectedTicket._id, { bookingId: null });
      if (res.success) {
        toast.success('Booking unlinked');
        await fetchTicketDetails(selectedTicket._id, true);
        fetchTickets(pagination.page);
      }
    } catch {
      toast.error('Failed to unlink booking');
    }
  };

  // Submit Rating
  const handleRateSubmit = async (e) => {
    e.preventDefault();
    if (!selectedTicket) return;
    try {
      setSavingRating(true);
      const res = await supportService.rateTicket(selectedTicket._id, manualRating);
      if (res.success) {
        toast.success('Rating recorded');
        await fetchTicketDetails(selectedTicket._id, true);
        fetchTickets(pagination.page);
        fetchDashboardStats();
      }
    } catch {
      toast.error('Failed to save rating');
    } finally {
      setSavingRating(false);
    }
  };

  // Copy to clipboard helper
  const copyToClipboard = (text, label) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied!`);
  };

  // Export Conversation CSV
  const exportConversationCSV = () => {
    if (!selectedTicket || !selectedTicket.messages?.length) {
      toast.error('No messages to export');
      return;
    }

    const headers = ['Message ID', 'Sender', 'Sender Role', 'Timestamp', 'Message', 'Attachment'];
    const rows = selectedTicket.messages.map((m, idx) => [
      `MSG-${idx + 1}`,
      m.sender,
      m.sender === 'admin' ? 'Support Agent' : (selectedTicket.creatorRole || 'User'),
      new Date(m.createdAt).toISOString(),
      `"${(m.message || '').replace(/"/g, '""')}"`,
      m.attachment || ''
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${selectedTicket.ticketNumber}-transcript.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Transcript downloaded');
    setShowExportModal(false);
  };

  // Status Pie Chart Data
  const statusPieData = stats ? [
    { name: 'Open', value: stats.openTickets, color: STATUS_COLORS.open.color },
    { name: 'In Progress', value: stats.inProgressTickets, color: STATUS_COLORS.in_progress.color },
    { name: 'Waiting', value: stats.waitingTickets, color: STATUS_COLORS.waiting_on_user.color },
    { name: 'Resolved', value: stats.resolvedTickets, color: STATUS_COLORS.resolved.color },
    { name: 'Closed', value: stats.closedTickets, color: STATUS_COLORS.closed.color }
  ].filter(d => d.value > 0) : [];

  // Priority Pie Chart Data
  const priorityPieData = stats ? [
    { name: 'Urgent', value: stats.byPriority?.urgent || 0, color: PRIORITY_CONFIG.urgent.color },
    { name: 'High', value: stats.byPriority?.high || 0, color: PRIORITY_CONFIG.high.color },
    { name: 'Medium', value: stats.byPriority?.medium || 0, color: PRIORITY_CONFIG.medium.color },
    { name: 'Low', value: stats.byPriority?.low || 0, color: PRIORITY_CONFIG.low.color }
  ].filter(d => d.value > 0) : [];

  // Calculate milestone step number for the current ticket
  const getTicketMilestone = (ticket) => {
    if (!ticket) return 1;
    if (ticket.status === 'resolved' || ticket.status === 'closed') return 5;
    if (ticket.status === 'waiting_on_user') return 4;
    if (ticket.status === 'in_progress') return 3;
    if (ticket.assignedTo) return 2;
    return 1;
  };

  return (
    <div className="space-y-4">
      {/* ───────────────── PLATFORM CARDSHELL ───────────────── */}
      <CardShell
        icon={FiMessageSquare}
        title="Support & Helpdesk"
        subtitle="Centralized ticket tracking and live helpdesk for users, vendors & workers"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Switcher */}
            <div className="flex bg-gray-100 p-0.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                  viewMode === 'table' ? 'bg-white text-[#2563eb] shadow-xs font-bold' : 'hover:text-gray-900'
                }`}
              >
                <FiTable className="w-3.5 h-3.5" /> Table View
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('split');
                  if (!selectedTicket && tickets.length > 0) handleSelectTicket(tickets[0]._id);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                  viewMode === 'split' ? 'bg-white text-[#2563eb] shadow-xs font-bold' : 'hover:text-gray-900'
                }`}
              >
                <FiColumns className="w-3.5 h-3.5" /> Split View
              </button>
            </div>

            {/* Time Range Selector */}
            <div className="flex bg-gray-100 p-0.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600">
              {[
                { id: 'all', label: 'All' },
                { id: 'today', label: 'Today' },
                { id: 'week', label: '7D' },
                { id: 'month', label: '30D' }
              ].map(range => (
                <button
                  key={range.id}
                  type="button"
                  onClick={() => setTimeRange(range.id)}
                  className={`px-2.5 py-1.5 rounded-md transition-all cursor-pointer ${
                    timeRange === range.id ? 'bg-white text-[#2563eb] shadow-xs font-bold' : 'hover:text-gray-900'
                  }`}
                >
                  {range.label}
                </button>
              ))}
            </div>

            {/* Analytics Toggle */}
            <button
              type="button"
              onClick={() => setShowAnalytics(!showAnalytics)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                showAnalytics ? 'bg-[#eff6ff] text-[#1d4ed8] border-[#bfdbfe]' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              <FiPieChart className="w-3.5 h-3.5" />
              {showAnalytics ? 'Hide Analytics' : 'Analytics'}
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={() => {
                fetchDashboardStats();
                fetchTickets(pagination.page);
                if (selectedTicket) fetchTicketDetails(selectedTicket._id, true);
              }}
              disabled={statsLoading || loading}
              className="p-2 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg text-gray-600 transition cursor-pointer"
              title="Refresh tickets and stats"
            >
              <FiRefreshCw className={`w-3.5 h-3.5 ${statsLoading || loading ? 'animate-spin text-[#2563eb]' : ''}`} />
            </button>

            {/* Open New Ticket */}
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowCreateTicket(true)}
                className="px-3.5 py-2 rounded-lg text-xs font-bold bg-[#2563eb] hover:bg-[#1d4ed8] text-white transition-all shadow-sm flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FiPlus className="w-4 h-4" /> Open New Ticket
              </button>
            )}
          </div>
        }
      >
        {/* ───────────────── STATS CARDS (DOORMEETS PLATFORM STANDARD) ───────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-[#eff6ff] border border-[#bfdbfe] rounded-xl p-3">
            <div className="text-[10px] font-bold text-[#1e40af] uppercase tracking-wider mb-1">Total Tickets</div>
            <div className="text-xl font-bold text-[#1e3a8a]">{stats?.totalTickets ?? tickets.length}</div>
          </div>
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-rose-700 uppercase tracking-wider mb-1">Open Queue</div>
            <div className="text-xl font-bold text-rose-900">{stats?.openTickets ?? 0}</div>
          </div>
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider mb-1">In Progress</div>
            <div className="text-xl font-bold text-indigo-900">{stats?.inProgressTickets ?? 0}</div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-amber-700 uppercase tracking-wider mb-1">Waiting on User</div>
            <div className="text-xl font-bold text-amber-900">{stats?.waitingTickets ?? 0}</div>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider mb-1">Resolved / Closed</div>
            <div className="text-xl font-bold text-emerald-900">{(stats?.resolvedTickets || 0) + (stats?.closedTickets || 0)}</div>
          </div>
          <div className="bg-sky-50 border border-sky-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-sky-700 uppercase tracking-wider mb-1 flex items-center gap-1">
              <FiStar className="w-3 h-3 text-amber-500 fill-amber-500" /> CSAT Rating
            </div>
            <div className="text-xl font-bold text-sky-900">
              {stats?.ratingStats?.totalRated > 0
                ? `${(stats.ratingStats.average ?? stats.ratingStats.avgRating ?? 5).toFixed(1)}/5`
                : '5.0/5'}
            </div>
          </div>
        </div>

        {/* ───────────────── COLLAPSIBLE ANALYTICS SECTION ───────────────── */}
        {showAnalytics && (
          <div className="bg-white rounded-xl p-4 border border-gray-200 shadow-sm">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                <FiPieChart className="w-4 h-4 text-[#2563eb]" /> Resolution & Ticket Analytics
              </h4>
              <span className="text-[11px] text-gray-400">
                Last sync: {lastSyncTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Status Pie */}
              <div className="p-3 bg-gray-50/70 rounded-xl border border-gray-100">
                <p className="text-xs font-bold text-gray-700 mb-2">Status Breakdown</p>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={statusPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={35} outerRadius={55} paddingAngle={3}>
                        {statusPieData.map((entry, index) => <Cell key={index} fill={entry.color} />)}
                      </Pie>
                      <RechartsTooltip />
                      <Legend iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Priority Pie */}
              <div className="p-3 bg-gray-50/70 rounded-xl border border-gray-100">
                <p className="text-xs font-bold text-gray-700 mb-2">Priority Spectrum</p>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={priorityPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={35} outerRadius={55} paddingAngle={3}>
                        {priorityPieData.map((entry, index) => <Cell key={index} fill={entry.color} />)}
                      </Pie>
                      <RechartsTooltip />
                      <Legend iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Origin & Audience */}
              <div className="p-3 bg-gray-50/70 rounded-xl border border-gray-100 flex flex-col justify-between">
                <p className="text-xs font-bold text-gray-700 mb-2">Origin & Audience Breakdown</p>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-gray-600"><FiUser className="w-3.5 h-3.5 text-[#2563eb]" /> Users</span>
                    <span className="font-bold text-gray-900">{stats?.byRole?.user || 0}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-gray-600"><FiUser className="w-3.5 h-3.5 text-emerald-600" /> Customers</span>
                    <span className="font-bold text-gray-900">{stats?.byRole?.customer || 0}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-gray-600"><FiBriefcase className="w-3.5 h-3.5 text-purple-600" /> Vendors / Pros</span>
                    <span className="font-bold text-gray-900">{stats?.byRole?.vendor || 0}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-gray-600"><FiTool className="w-3.5 h-3.5 text-emerald-600" /> Workers</span>
                    <span className="font-bold text-gray-900">{stats?.byRole?.worker || 0}</span>
                  </div>
                  <div className="border-t border-gray-200/60 pt-2 mt-1 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-gray-600"><FiAlertCircle className="w-3.5 h-3.5 text-emerald-600" /> User Raised</span>
                      <span className="font-bold text-emerald-700">{stats?.bySource?.userRaised || 0}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-gray-600"><FiShield className="w-3.5 h-3.5 text-indigo-600" /> Admin Outreach</span>
                      <span className="font-bold text-indigo-700">{stats?.bySource?.adminOutreach || 0}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-gray-600"><FiEyeOff className="w-3.5 h-3.5 text-amber-600" /> Internal (staff only)</span>
                      <span className="font-bold text-amber-700">{stats?.byVisibility?.internal || 0}</span>
                    </div>
                  </div>
                </div>
                <div className="pt-3 mt-2 border-t border-gray-200/60 flex items-center justify-between text-[11px] text-gray-500">
                  <span>Assigned: <strong className="text-emerald-700">{stats?.assignedTickets || 0}</strong></span>
                  <span>Unassigned: <strong className="text-amber-700">{stats?.unassignedTickets || 0}</strong></span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ───────────────── SEARCH & FILTER TOOLBAR ───────────────── */}
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="flex-1 relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="text"
              placeholder="Search by ticket #, subject, customer, vendor, booking #..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-8 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 focus:border-[#2563eb]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <FiX className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Role Filter Tabs (All, Customers, Vendors, Workers) */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {[
              { id: 'all', label: 'All', icon: FiUsers },
              { id: 'user', label: 'Users', icon: FiUser },
              { id: 'customer', label: 'Customers', icon: FiUser },
              { id: 'vendor', label: 'Vendors', icon: FiBriefcase },
              { id: 'worker', label: 'Workers', icon: FiTool }
            ].map(tab => {
              const Icon = tab.icon;
              const active = filterRole === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterRole(tab.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                    active ? 'bg-[#2563eb] text-white shadow-sm' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap gap-2 text-xs">
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-semibold focus:outline-none focus:border-[#2563eb] cursor-pointer"
            >
              <option value="all">All Status</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="waiting_on_user">Waiting on User</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>

            <select
              value={filterPriority}
              onChange={(e) => setFilterPriority(e.target.value)}
              className="px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-semibold focus:outline-none focus:border-[#2563eb] cursor-pointer"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              value={filterOrigin}
              onChange={(e) => setFilterOrigin(e.target.value)}
              className="px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-semibold focus:outline-none focus:border-[#2563eb] cursor-pointer"
            >
              <option value="all">All Origins</option>
              <option value="app">Mobile App</option>
              <option value="web">Web Portal</option>
              <option value="admin">Admin Outreach</option>
              <option value="phone">Phone Call</option>
              <option value="booking">Booking Linked</option>
              <option value="email">Email</option>
            </select>

            <select
              value={filterAgent}
              onChange={(e) => setFilterAgent(e.target.value)}
              className="px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-semibold focus:outline-none focus:border-[#2563eb] cursor-pointer"
            >
              <option value="all">All Agents</option>
              <option value="unassigned">Unassigned</option>
              <option value="me">Assigned to Me</option>
              {agents.map(ag => (
                <option key={ag._id} value={ag._id}>{ag.name}</option>
              ))}
            </select>

            <select
              value={filterSource}
              onChange={(e) => setFilterSource(e.target.value)}
              className="px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-semibold focus:outline-none focus:border-[#2563eb] cursor-pointer"
            >
              <option value="all">All Sources</option>
              <option value="user_raised">User Raised</option>
              <option value="admin_outreach">Admin Outreach</option>
            </select>

            <select
              value={filterVisibility}
              onChange={(e) => setFilterVisibility(e.target.value)}
              className="px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-semibold focus:outline-none focus:border-[#2563eb] cursor-pointer"
            >
              <option value="all">Public + Internal</option>
              <option value="public">Public only</option>
              <option value="internal">Internal only</option>
            </select>
          </div>
        </div>

        {/* ───────────────── VIEW 1: TABLE VIEW (DOORMEETS PLATFORM DEFAULT) ───────────────── */}
        {viewMode === 'table' ? (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="py-3 px-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Ticket #</th>
                    <th className="py-3 px-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Raised By</th>
                    <th className="py-3 px-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Subject & Category</th>
                    <th className="py-3 px-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Priority</th>
                    <th className="py-3 px-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Status</th>
                    <th className="py-3 px-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Assigned Agent</th>
                    <th className="py-3 px-4 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Updated</th>
                    <th className="py-3 px-4 text-right text-xs font-bold text-gray-500 uppercase tracking-wider">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {loading ? (
                    <tr>
                      <td colSpan="8" className="py-12 text-center text-gray-500">
                        <div className="flex flex-col items-center justify-center">
                          <FiRefreshCw className="w-6 h-6 animate-spin text-[#2563eb] mb-2" />
                          <p className="text-xs font-semibold text-gray-500">Loading support tickets...</p>
                        </div>
                      </td>
                    </tr>
                  ) : tickets.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="py-12 text-center text-gray-400">
                        <FiMessageSquare className="w-10 h-10 mx-auto mb-2 opacity-30" />
                        <p className="text-sm font-semibold text-gray-600">No support tickets found</p>
                        <p className="text-xs text-gray-400 mt-1">Try adjusting your filters or search keywords.</p>
                      </td>
                    </tr>
                  ) : (
                    tickets.map((t) => {
                      const OriginIcon = ORIGIN_ICONS[t.origin || 'web']?.icon || FiGlobe;
                      return (
                        <tr
                          key={t._id}
                          onClick={() => {
                            handleSelectTicket(t._id);
                            setIsWorkspaceModalOpen(true);
                          }}
                          className="hover:bg-[#eff6ff]/60 transition-colors cursor-pointer group"
                        >
                          <td className="py-3.5 px-4 font-mono text-xs font-bold text-gray-800">
                            <div className="flex items-center gap-1.5">
                              <span className="p-1 rounded bg-gray-100 text-gray-500 group-hover:bg-[#dbeafe] group-hover:text-[#1d4ed8] transition-colors">
                                <OriginIcon className="w-3.5 h-3.5" />
                              </span>
                              <span>#{t.ticketNumber}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                t.creatorRole === 'vendor' ? 'bg-purple-50 text-purple-700 border border-purple-200' : t.creatorRole === 'worker' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]'
                              }`}>
                                {initials(t.creator?.businessName || t.creator?.name)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-gray-900 truncate max-w-[150px]">
                                  {t.creator?.businessName || t.creator?.name || 'Customer'}
                                </p>
                                <p className="text-[10px] text-gray-400 truncate">
                                  {t.creator?.phone || t.creator?.email || ''}
                                </p>
                                {t.visibility === 'internal' && <span className="mt-0.5 mr-1 inline-block"><InternalBadge small /></span>}
                                {/* Source indicator: user-raised vs admin-outreach */}
                                {t.createdByAdmin ? (
                                  <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600 border border-indigo-200 mt-0.5">
                                    <FiShield className="w-2.5 h-2.5" /> Admin Outreach
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 mt-0.5">
                                    <FiAlertCircle className="w-2.5 h-2.5" /> User Raised
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="max-w-[280px]">
                              <p className="text-xs font-bold text-gray-800 truncate" title={t.subject}>
                                {t.subject}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded uppercase">
                                  {t.category?.replace(/_/g, ' ') || 'General'}
                                </span>
                                {(t.relatedBooking?.bookingNumber || t.relatedBookingId?.bookingNumber) && (
                                  <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                    #{t.relatedBooking?.bookingNumber || t.relatedBookingId?.bookingNumber}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                              PRIORITY_CONFIG[t.priority]?.bg || 'bg-gray-100 text-gray-600'
                            }`}>
                              {PRIORITY_CONFIG[t.priority]?.label || t.priority}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              STATUS_COLORS[t.status]?.bg || 'bg-gray-100 text-gray-600'
                            }`}>
                              {STATUS_COLORS[t.status]?.label || t.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            {t.assignedTo ? (
                              <div className="flex items-center gap-1.5 text-xs text-gray-700 font-semibold">
                                <div className="h-5 w-5 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-[9px] font-bold">
                                  {initials(t.assignedTo.name)}
                                </div>
                                <span className="truncate max-w-[110px]">{t.assignedTo.name}</span>
                              </div>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-600 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                Unassigned
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-gray-500 whitespace-nowrap">
                            {formatDate(t.updatedAt || t.createdAt)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectTicket(t._id);
                                setIsWorkspaceModalOpen(true);
                              }}
                              className="px-3 py-1.5 bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] border border-[#bfdbfe] rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FiEye className="w-3.5 h-3.5" /> Manage
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {!loading && pagination.total > 0 && (
              <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between bg-gray-50 text-xs text-gray-500">
                <div>
                  Showing <span className="font-semibold">{((pagination.page - 1) * pagination.limit) + 1}</span> to <span className="font-semibold">{Math.min(pagination.page * pagination.limit, pagination.total)}</span> of <span className="font-semibold">{pagination.total}</span> tickets
                </div>
                <div className="flex gap-1.5">
                  <button
                    disabled={pagination.page <= 1}
                    onClick={() => fetchTickets(pagination.page - 1)}
                    className="px-3 py-1 bg-white border border-gray-200 rounded-lg font-semibold hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    disabled={pagination.page >= pagination.pages}
                    onClick={() => fetchTickets(pagination.page + 1)}
                    className="px-3 py-1 bg-white border border-gray-200 rounded-lg font-semibold hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* ───────────────── VIEW 2: SPLIT VIEW (INBOX / CHAT MODE) ───────────────── */
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 flex flex-col lg:flex-row h-[calc(100vh-230px)] overflow-hidden">
            {/* Left list pane */}
            <div className="w-full lg:w-96 border-r border-gray-200 flex flex-col bg-gray-50/40 shrink-0">
              <div className="p-3 border-b border-gray-200 bg-white flex items-center justify-between text-xs text-gray-500">
                <span className="font-bold text-gray-700">Tickets Queue ({pagination.total})</span>
                <span>Page {pagination.page} of {pagination.pages}</span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
                {loading ? (
                  <div className="py-12 text-center text-gray-400">
                    <FiRefreshCw className="w-6 h-6 animate-spin text-[#2563eb] mx-auto mb-2" />
                    <p className="text-xs">Loading queue...</p>
                  </div>
                ) : tickets.length === 0 ? (
                  <div className="py-12 text-center text-gray-400 p-4">
                    <FiMessageSquare className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="text-xs font-semibold text-gray-600">No tickets found</p>
                  </div>
                ) : (
                  tickets.map(t => {
                    const isSelected = selectedTicket?._id === t._id;
                    const OriginIcon = ORIGIN_ICONS[t.origin || 'web']?.icon || FiGlobe;

                    return (
                      <div
                        key={t._id}
                        onClick={() => handleSelectTicket(t._id)}
                        className={`p-3.5 transition-all cursor-pointer border-l-4 ${
                          isSelected
                            ? 'bg-[#eff6ff]/80 border-l-[#2563eb]'
                            : 'bg-white hover:bg-gray-50 border-l-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono text-[11px] font-bold text-gray-700 flex items-center gap-1">
                            <OriginIcon className="w-3 h-3 text-gray-400" />
                            #{t.ticketNumber}
                          </span>
                          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded-full ${
                            STATUS_COLORS[t.status]?.bg || 'bg-gray-100 text-gray-600'
                          }`}>
                            {STATUS_COLORS[t.status]?.label || t.status}
                          </span>
                        </div>

                        <h4 className="font-bold text-gray-900 text-xs truncate">{t.subject}</h4>
                        <div className="flex items-center justify-between mt-1 text-[11px] text-gray-500">
                          <span className="truncate max-w-[160px]">{t.creator?.businessName || t.creator?.name || 'Customer'}</span>
                          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded ${
                            PRIORITY_CONFIG[t.priority]?.bg || 'bg-gray-100 text-gray-600'
                          }`}>
                            {t.priority}
                          </span>
                        </div>
                        {/* Source badge in split view */}
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {t.visibility === 'internal' && <InternalBadge small />}
                          {t.createdByAdmin ? (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600 border border-indigo-200">
                              <FiShield className="w-2.5 h-2.5" /> Admin Outreach
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <FiAlertCircle className="w-2.5 h-2.5" /> User Raised
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {pagination.pages > 1 && (
                <div className="p-2.5 border-t border-gray-200 bg-white flex items-center justify-between text-xs text-gray-500">
                  <button
                    disabled={pagination.page <= 1}
                    onClick={() => fetchTickets(pagination.page - 1)}
                    className="px-2.5 py-1 bg-gray-50 border border-gray-200 rounded text-xs font-semibold hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <button
                    disabled={pagination.page >= pagination.pages}
                    onClick={() => fetchTickets(pagination.page + 1)}
                    className="px-2.5 py-1 bg-gray-50 border border-gray-200 rounded text-xs font-semibold hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>

            {/* Right workspace pane */}
            <div className="flex-1 flex flex-col bg-white overflow-hidden min-h-0">
              {selectedTicket ? (
                <TicketWorkspaceView
                  ticket={selectedTicket}
                  detailLoading={detailLoading}
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                  canEdit={canEdit}
                  handlePriorityChange={handlePriorityChange}
                  handleStatusChange={handleStatusChange}
                  handleAgentAssign={handleAgentAssign}
                  agents={agents}
                  setShowExportModal={setShowExportModal}
                  copyToClipboard={copyToClipboard}
                  getTicketMilestone={getTicketMilestone}
                  STATUS_PROGRESS_STEPS={STATUS_PROGRESS_STEPS}
                  STATUS_COLORS={STATUS_COLORS}
                  PRIORITY_CONFIG={PRIORITY_CONFIG}
                  CANNED_RESPONSES={CANNED_RESPONSES}
                  replyMessage={replyMessage}
                  setReplyMessage={setReplyMessage}
                  replyAttachment={replyAttachment}
                  setReplyAttachment={setReplyAttachment}
                  autoStatusOnReply={autoStatusOnReply}
                  setAutoStatusOnReply={setAutoStatusOnReply}
                  handleFileUpload={handleFileUpload}
                  uploadingAttachment={uploadingAttachment}
                  sending={sending}
                  handleSendReply={handleSendReply}
                  newNote={newNote}
                  setNewNote={setNewNote}
                  savingNote={savingNote}
                  handleAddInternalNote={handleAddInternalNote}
                  setShowLinkBookingModal={setShowLinkBookingModal}
                  handleUnlinkBooking={handleUnlinkBooking}
                  manualRating={manualRating}
                  setManualRating={setManualRating}
                  savingRating={savingRating}
                  handleRateSubmit={handleRateSubmit}
                  setZoomImage={setZoomImage}
                  isModal={false}
                />
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-gray-400">
                  <FiMessageSquare className="w-12 h-12 mb-3 text-[#2563eb] opacity-50" />
                  <h4 className="text-sm font-bold text-gray-700">No Ticket Selected</h4>
                  <p className="text-xs text-gray-400 mt-1 max-w-sm">
                    Select a ticket from the left queue to open conversation and management tools.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </CardShell>

      {/* ───────────────── WORKSPACE MODAL (FOR TABLE VIEW) ───────────────── */}
      {isWorkspaceModalOpen && selectedTicket && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-2 sm:p-4 md:p-6 bg-slate-900/60 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsWorkspaceModalOpen(false);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl h-[92vh] max-h-[860px] flex flex-col overflow-hidden border border-gray-200">
            <TicketWorkspaceView
              ticket={selectedTicket}
              detailLoading={detailLoading}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              canEdit={canEdit}
              handlePriorityChange={handlePriorityChange}
              handleStatusChange={handleStatusChange}
              handleAgentAssign={handleAgentAssign}
              agents={agents}
              setShowExportModal={setShowExportModal}
              copyToClipboard={copyToClipboard}
              getTicketMilestone={getTicketMilestone}
              STATUS_PROGRESS_STEPS={STATUS_PROGRESS_STEPS}
              STATUS_COLORS={STATUS_COLORS}
              PRIORITY_CONFIG={PRIORITY_CONFIG}
              CANNED_RESPONSES={CANNED_RESPONSES}
              replyMessage={replyMessage}
              setReplyMessage={setReplyMessage}
              replyAttachment={replyAttachment}
              setReplyAttachment={setReplyAttachment}
              autoStatusOnReply={autoStatusOnReply}
              setAutoStatusOnReply={setAutoStatusOnReply}
              handleFileUpload={handleFileUpload}
              uploadingAttachment={uploadingAttachment}
              sending={sending}
              handleSendReply={handleSendReply}
              newNote={newNote}
              setNewNote={setNewNote}
              savingNote={savingNote}
              handleAddInternalNote={handleAddInternalNote}
              setShowLinkBookingModal={setShowLinkBookingModal}
              handleUnlinkBooking={handleUnlinkBooking}
              manualRating={manualRating}
              setManualRating={setManualRating}
              savingRating={savingRating}
              handleRateSubmit={handleRateSubmit}
              setZoomImage={setZoomImage}
              isModal={true}
              onClose={() => setIsWorkspaceModalOpen(false)}
            />
          </div>
        </div>
      )}

      {/* ───────────────── LINK BOOKING MODAL ───────────────── */}
      {showLinkBookingModal && (
        <div className="fixed inset-0 z-[99999] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-gray-100 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                <FiPackage className="w-4 h-4 text-[#2563eb]" /> Link Ticket to Order / Booking
              </h3>
              <button
                type="button"
                onClick={() => setShowLinkBookingModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              placeholder="Search by Booking #, Customer Name, Phone..."
              value={bookingSearchQuery}
              onChange={(e) => handleSearchBookings(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:border-[#2563eb]"
            />

            <div className="max-h-60 overflow-y-auto divide-y divide-gray-100">
              {searchingBookings ? (
                <div className="py-6 text-center text-xs text-gray-400">Searching orders...</div>
              ) : bookingSearchResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-gray-400">
                  {bookingSearchQuery ? 'No matching bookings found' : 'Type to search platform bookings'}
                </div>
              ) : (
                bookingSearchResults.map(b => (
                  <div
                    key={b._id}
                    onClick={() => handleSelectBooking(b._id)}
                    className="p-2.5 hover:bg-[#eff6ff] cursor-pointer rounded-lg transition-colors flex items-center justify-between"
                  >
                    <div>
                      <span className="font-mono text-xs font-bold text-gray-800">#{b.bookingNumber}</span>
                      <p className="text-[11px] text-gray-500">
                        {b.serviceName || b.serviceTitle || b.serviceDetails || 'Service'} · {b.userId?.name || b.user?.name || 'Customer'}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-emerald-600">
                      {formatCurrency(b.totalAmount ?? b.pricing?.totalPrice ?? 0)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ───────────────── EXPORT CONVERSATION MODAL ───────────────── */}
      {showExportModal && (
        <div className="fixed inset-0 z-[99999] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-gray-100 text-center space-y-4">
            <div className="h-12 w-12 rounded-full bg-[#eff6ff] text-[#2563eb] border border-[#bfdbfe] flex items-center justify-center mx-auto">
              <FiDownload className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">Export Ticket Conversation</h3>
              <p className="text-xs text-gray-500 mt-1">
                Download the complete message transcript with timestamps and attachments as CSV.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={exportConversationCSV}
                className="flex-1 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg text-xs font-bold transition shadow-sm"
              >
                Download CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ───────────────── IMAGE ZOOM MODAL ───────────────── */}
      {zoomImage && (
        <div
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-[999999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out"
        >
          <div className="relative max-w-3xl max-h-[90vh]">
            <img src={zoomImage} alt="attachment" className="max-w-full max-h-[85vh] rounded-xl object-contain shadow-2xl" />
            <button
              onClick={() => setZoomImage(null)}
              className="absolute top-2 right-2 p-1.5 bg-black/60 hover:bg-black/80 text-white rounded-full"
            >
              <FiX className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* ───────────────── CREATE USER TICKET MODAL ───────────────── */}
      <CreateUserTicketModal
        open={showCreateTicket}
        prefill={ticketPrefill}
        onClose={() => { setShowCreateTicket(false); setTicketPrefill(null); }}
        onCreated={() => {
          fetchTickets(1);
          fetchDashboardStats();
        }}
      />
    </div>
  );
};

export default AdminSupport;
