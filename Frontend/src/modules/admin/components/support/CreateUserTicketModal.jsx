import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiX, FiSearch, FiUsers, FiUser, FiAlertTriangle, FiSend, FiCheck, FiBriefcase, FiEyeOff, FiGlobe, FiMapPin } from 'react-icons/fi';
import toast from 'react-hot-toast';
import { supportService } from '../../services/supportService';

/**
 * Opens a support ticket about a user or a vendor.
 *
 *   PUBLIC   the ticket belongs to the recipient: it appears in their Help & Support and they reply
 *            to it like any ticket they raised themselves. It also reaches the admins of its zone
 *            and the admin it is assigned to.
 *   INTERNAL staff-only: the user / vendor never sees it and is never told. Only the zone admin it
 *            is assigned to (and the Super Admin) sees it.
 *
 * A broadcast creates one real ticket per user, which is a lot of tickets, so the destructive-ish
 * step is behind an explicit confirm that states the actual reach first.
 */

const CATEGORIES = [
  { value: 'general', label: 'General' },
  { value: 'booking', label: 'Booking' },
  { value: 'payout', label: 'Payments' },
  { value: 'account', label: 'Account' },
  { value: 'technical', label: 'Technical' },
  { value: 'other', label: 'Other' }
];

const PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' }
];

const INITIAL_STATUSES = [
  { value: 'waiting_on_user', label: 'Waiting on user', hint: 'You asked something and need a reply' },
  { value: 'open', label: 'Open', hint: 'Treat it as a fresh queue item' },
  { value: 'in_progress', label: 'In progress', hint: 'You are already working on it' }
];

const emptyForm = {
  recipientType: 'user', // 'user' | 'vendor'
  visibility: 'public',  // 'public' | 'internal'
  assignedTo: '',
  target: 'user',
  subject: '',
  message: '',
  category: 'general',
  priority: 'medium',
  status: 'waiting_on_user'
};

const CreateUserTicketModal = ({ open, onClose, onCreated, prefill = null }) => {
  const [form, setForm] = useState(emptyForm);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [totalReachable, setTotalReachable] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingBroadcast, setConfirmingBroadcast] = useState(false);
  const [agents, setAgents] = useState([]);
  const [agentQuery, setAgentQuery] = useState('');

  const reset = useCallback(() => {
    setForm(emptyForm);
    setSelected([]);
    setSearch('');
    setResults([]);
    setConfirmingBroadcast(false);
    setAgentQuery('');
  }, []);

  useEffect(() => {
    if (!open) return;
    reset();
    // opened for one particular user / vendor (from Search Details): who it is about is already chosen
    if (prefill?.recipient?._id) {
      setForm((f) => ({ ...f, recipientType: prefill.recipientType === 'vendor' ? 'vendor' : 'user', target: 'user' }));
      setSelected([prefill.recipient]);
    }
  }, [open, reset, prefill]);

  // the admins a ticket can be assigned to (zone admins, with the zones they work in)
  useEffect(() => {
    if (!open) return;
    supportService.getAgents().then((r) => setAgents(r.agents || [])).catch(() => setAgents([]));
  }, [open]);

  // Debounced recipient lookup. Runs once with an empty term on open so the broadcast reach is
  // known before the admin picks that option.
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        setSearching(true);
        const res = await supportService.searchTicketRecipients(search, form.recipientType);
        if (cancelled || !res.success) return;
        setResults(res.data || []);
        setTotalReachable(res.totalReachable ?? null);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, search ? 300 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, open, form.recipientType]);

  const toggleUser = (user) => {
    setSelected((prev) =>
      prev.some((u) => u._id === user._id)
        ? prev.filter((u) => u._id !== user._id)
        : [...prev, user]
    );
  };

  const submit = async () => {
    if (!form.subject.trim()) return toast.error('Subject is required');
    if (!form.message.trim()) return toast.error('Message is required');
    const noun = form.recipientType === 'vendor' ? 'vendor' : 'user';
    if (form.target === 'user' && selected.length === 0) return toast.error(`Select at least one ${noun}`);
    if (form.visibility === 'internal' && !form.assignedTo) return toast.error('Pick the zone admin this internal ticket is assigned to');

    if (form.target === 'all' && !confirmingBroadcast) {
      setConfirmingBroadcast(true);
      return;
    }

    try {
      setSubmitting(true);
      const res = await supportService.createTicket({
        target: form.target,
        recipientType: form.recipientType,
        visibility: form.visibility,
        assignedTo: form.assignedTo || undefined,
        userIds: form.recipientType === 'user' && form.target === 'user' ? selected.map((u) => u._id) : undefined,
        vendorIds: form.recipientType === 'vendor' ? selected.map((u) => u._id) : undefined,
        subject: form.subject.trim(),
        message: form.message.trim(),
        category: form.category,
        priority: form.priority,
        status: form.status
      });

      if (res.success) {
        toast.success(res.message || 'Ticket created');
        if (res.skipped > 0) {
          toast(`${res.skipped} recipient${res.skipped === 1 ? '' : 's'} skipped`, { icon: '⚠️' });
        }
        onCreated?.(res);
        onClose();
      } else {
        toast.error(res.message || 'Failed to create ticket');
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to create ticket');
    } finally {
      setSubmitting(false);
      setConfirmingBroadcast(false);
    }
  };

  if (!open) return null;

  const recipientCount = form.target === 'all' ? (totalReachable ?? 0) : selected.length;
  const isVendor = form.recipientType === 'vendor';
  const internal = form.visibility === 'internal';
  const noun = isVendor ? 'vendor' : 'user';
  const switchRecipient = (type) => {
    setForm((f) => ({ ...f, recipientType: type, target: 'user' }));
    setSelected([]); setSearch(''); setResults([]); setConfirmingBroadcast(false);
  };
  const shownAgents = agents.filter((a) => {
    const t = agentQuery.trim().toLowerCase();
    return !t || `${a.name} ${a.email} ${(a.assignedZones || []).map((z) => z.name).join(' ')}`.toLowerCase().includes(t);
  });

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]"
          onClick={submitting ? undefined : onClose}
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 12 }}
          className="relative bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-slate-800">Open a ticket for a {noun}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {internal ? 'Staff-only: the ' + noun + ' is not told and cannot see it.' : 'It lands in their Help & Support so they can reply to you there.'}
              </p>
            </div>
            <button
              onClick={onClose}
              disabled={submitting}
              className="p-2 hover:bg-slate-100 rounded-lg text-slate-500 cursor-pointer disabled:opacity-50"
            >
              <FiX className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {/* Who is it about */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Ticket is about</label>
              <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-50">
                {[['user', 'User', FiUser], ['vendor', 'Vendor', FiBriefcase]].map(([v, l, Icon]) => (
                  <button key={v} type="button" onClick={() => switchRecipient(v)}
                    className={`px-4 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1.5 cursor-pointer ${form.recipientType === v ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}`}>
                    <Icon className="w-3.5 h-3.5" /> {l}
                  </button>
                ))}
              </div>
            </div>

            {/* Public / internal */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Ticket type</label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { value: 'public', label: 'Public ticket', icon: FiGlobe, hint: `The ${noun} sees it and can reply. The assigned zone admin sees it too.` },
                  { value: 'internal', label: 'Internal ticket', icon: FiEyeOff, hint: `Staff only. The ${noun} never sees it. Only the zone admin you assign sees it.` }
                ].map((o) => {
                  const Icon = o.icon; const active = form.visibility === o.value;
                  return (
                    <button key={o.value} type="button" onClick={() => setForm((f) => ({ ...f, visibility: o.value, target: o.value === 'internal' ? 'user' : f.target, status: o.value === 'internal' ? 'open' : 'waiting_on_user' }))}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${active ? (o.value === 'internal' ? 'border-amber-500 bg-amber-50' : 'border-indigo-500 bg-indigo-50') : 'border-slate-200 hover:border-slate-300'}`}>
                      <div className="flex items-center gap-2">
                        <Icon className={`w-4 h-4 ${active ? (o.value === 'internal' ? 'text-amber-600' : 'text-indigo-600') : 'text-slate-400'}`} />
                        <span className={`text-sm font-bold ${active ? (o.value === 'internal' ? 'text-amber-800' : 'text-indigo-700') : 'text-slate-700'}`}>{o.label}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">{o.hint}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Assign to a zone admin */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">
                Assign to zone admin {internal ? <span className="text-red-500">*</span> : <span className="normal-case font-medium text-slate-400">(optional)</span>}
              </label>
              <div className="relative mb-2">
                <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input type="text" value={agentQuery} onChange={(e) => setAgentQuery(e.target.value)} placeholder="Search admin or zone…" className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500" />
              </div>
              <div className="border border-slate-100 rounded-xl max-h-40 overflow-y-auto divide-y divide-slate-50">
                {!internal && (
                  <button type="button" onClick={() => setForm((f) => ({ ...f, assignedTo: '' }))} className={`w-full px-3 py-2 text-left text-xs font-semibold cursor-pointer hover:bg-slate-50 ${!form.assignedTo ? 'bg-indigo-50/50 text-indigo-700' : 'text-slate-500'}`}>Leave unassigned</button>
                )}
                {shownAgents.map((a) => {
                  const on = String(form.assignedTo) === String(a._id);
                  const zones = a.zoneScopeMode === 'all' || /super/i.test(a.role || '') ? 'All zones' : (a.assignedZones || []).map((z) => z.name).join(', ');
                  return (
                    <button key={a._id} type="button" onClick={() => setForm((f) => ({ ...f, assignedTo: a._id }))} className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 cursor-pointer ${on ? 'bg-indigo-50/60' : ''}`}>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-slate-800 truncate">{a.name}</span>
                        <span className="block text-[11px] text-slate-400 truncate flex items-center gap-1"><FiMapPin className="w-3 h-3 shrink-0" />{zones || 'No zone assigned'}</span>
                      </span>
                      {on && <FiCheck className="w-4 h-4 text-indigo-600 shrink-0" />}
                    </button>
                  );
                })}
                {shownAgents.length === 0 && <p className="px-3 py-4 text-center text-xs text-slate-400">No admin found</p>}
              </div>
            </div>

            {/* Target */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Send to</label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { value: 'user', label: isVendor ? 'Specific vendors' : 'Specific users', icon: isVendor ? FiBriefcase : FiUser, hint: 'Pick one or more' },
                  ...(internal ? [] : [{ value: 'all', label: isVendor ? 'All vendors' : 'All users', icon: FiUsers, hint: totalReachable !== null ? `${totalReachable.toLocaleString('en-IN')} active ${noun}s` : `Every ${noun} in your scope` }])
                ].map((option) => {
                  const Icon = option.icon;
                  const active = form.target === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => { setForm((f) => ({ ...f, target: option.value })); setConfirmingBroadcast(false); }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        active ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon className={`w-4 h-4 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                        <span className={`text-sm font-bold ${active ? 'text-indigo-700' : 'text-slate-700'}`}>{option.label}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">{option.hint}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Recipient picker */}
            {form.target === 'user' && (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">
                  {isVendor ? 'Vendors' : 'Users'} {selected.length > 0 && <span className="text-indigo-600">· {selected.length} selected</span>}
                </label>

                {selected.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {selected.map((user) => (
                      <span key={user._id} className="inline-flex items-center gap-1 px-2 py-1 bg-indigo-100 text-indigo-700 rounded-lg text-[11px] font-bold">
                        {user.businessName || user.name || user.phone}
                        <button type="button" onClick={() => toggleUser(user)} className="hover:text-indigo-900 cursor-pointer">
                          <FiX className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="relative">
                  <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name, phone or email…"
                    className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="mt-2 border border-slate-100 rounded-xl max-h-44 overflow-y-auto divide-y divide-slate-50">
                  {searching && <p className="px-3 py-4 text-center text-xs text-slate-400">Searching…</p>}
                  {!searching && results.length === 0 && (
                    <p className="px-3 py-4 text-center text-xs text-slate-400">No {noun}s found</p>
                  )}
                  {!searching && results.map((user) => {
                    const isSelected = selected.some((u) => u._id === user._id);
                    return (
                      <button
                        key={user._id}
                        type="button"
                        onClick={() => toggleUser(user)}
                        className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer ${isSelected ? 'bg-indigo-50/50' : ''}`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">{user.businessName || user.name || `Unnamed ${noun}`}{user.businessName && user.name ? ` · ${user.name}` : ''}</p>
                          <p className="text-[11px] text-slate-400 truncate">{user.phone}{user.email ? ` · ${user.email}` : ''}</p>
                        </div>
                        {isSelected && <FiCheck className="w-4 h-4 text-indigo-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Content */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Subject</label>
              <input
                type="text"
                value={form.subject}
                onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                placeholder="e.g. About your recent booking"
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Message</label>
              <textarea
                rows={4}
                value={form.message}
                onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                placeholder={internal ? 'Write the note for the assigned admin…' : `Write the first message the ${noun} will see…`}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500 bg-white cursor-pointer"
                >
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Priority</label>
                <select
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500 bg-white cursor-pointer"
                >
                  {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Start as</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500 bg-white cursor-pointer"
                >
                  {INITIAL_STATUSES.filter((s) => !internal || s.value !== 'waiting_on_user').map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>
            </div>

            {confirmingBroadcast && (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 flex items-start gap-2">
                <FiAlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <div className="text-[11px] text-amber-800">
                  <p className="font-bold">
                    This creates {recipientCount.toLocaleString('en-IN')} separate tickets — one per {noun} — and
                    notifies every one of them.
                  </p>
                  <p className="mt-0.5">
                    They will all appear in your ticket list and each can be replied to individually.
                    Press “Create tickets” again to confirm.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500">
              {form.target === 'all'
                ? `Reaching ${recipientCount.toLocaleString('en-IN')} active ${noun}s`
                : `${selected.length} ${noun}${selected.length === 1 ? '' : 's'} selected`}{internal ? ' · internal' : ''}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={submit}
                disabled={submitting}
                className={`px-4 py-2 rounded-xl text-sm font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-60 ${
                  confirmingBroadcast ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                <FiSend className="w-4 h-4" />
                {submitting ? 'Creating…' : confirmingBroadcast ? 'Yes, create tickets' : 'Create ticket'}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default CreateUserTicketModal;
