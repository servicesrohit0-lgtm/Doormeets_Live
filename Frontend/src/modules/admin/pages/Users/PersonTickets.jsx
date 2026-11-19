import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiMessageSquare, FiChevronDown, FiChevronUp, FiEyeOff, FiShield, FiUser, FiLoader, FiExternalLink, FiStar, FiClock } from 'react-icons/fi';
import { supportService } from '../../services/supportService';

/**
 * Search Details: every support ticket about this user / vendor that the admin may see — how many,
 * their status, and (click a ticket) the whole conversation, timeline, notes and rating. Internal
 * tickets are marked; the admin sees them only when assigned to them (or as Super Admin).
 */

const STATUS = {
  open: { label: 'Open', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  in_progress: { label: 'In progress', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  waiting_on_user: { label: 'Waiting on user', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  resolved: { label: 'Resolved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  closed: { label: 'Closed', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
};
const PRIORITY = { urgent: 'text-rose-600', high: 'text-orange-600', medium: 'text-blue-600', low: 'text-emerald-600' };
const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const words = (v) => String(v || '').replace(/_/g, ' ');

const Chip = ({ children, cls }) => <span className={`inline-flex h-5 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold ${cls}`}>{children}</span>;

const TicketDetail = ({ id, who }) => {
  const [ticket, setTicket] = useState(undefined); // undefined = loading, null = could not load
  React.useEffect(() => {
    let alive = true;
    supportService.getTicketDetails(id).then((r) => { if (alive) setTicket(r.success ? r.ticket : null); }).catch(() => { if (alive) setTicket(null); });
    return () => { alive = false; };
  }, [id]);

  if (ticket === undefined) return <p className="flex items-center gap-2 px-3 py-4 text-xs text-gray-400"><FiLoader className="animate-spin" /> Loading ticket…</p>;
  if (ticket === null) return <p className="px-3 py-4 text-xs text-red-500">Could not load this ticket.</p>;

  return (
    <div className="space-y-3 border-t border-gray-100 bg-gray-50/60 p-3">
      <div className="grid gap-x-6 gap-y-1 text-xs text-gray-600 sm:grid-cols-2">
        <p><b className="text-gray-700">Category:</b> <span className="capitalize">{words(ticket.category)}</span></p>
        <p><b className="text-gray-700">Origin:</b> <span className="capitalize">{ticket.origin || 'app'}</span></p>
        <p><b className="text-gray-700">Assigned to:</b> {ticket.assignedTo?.name || 'Unassigned'}</p>
        <p><b className="text-gray-700">Opened by:</b> {ticket.createdByAdmin ? `${ticket.createdByAdmin.name || 'Admin'} (admin)` : who}</p>
        {ticket.relatedBooking && <p><b className="text-gray-700">Booking:</b> {ticket.relatedBooking.bookingNumber || ticket.relatedBooking.shortReference}</p>}
        {ticket.rating?.score && <p className="flex items-center gap-1"><b className="text-gray-700">Rating:</b> <FiStar className="h-3 w-3 text-amber-500" /> {ticket.rating.score}/5{ticket.rating.feedback ? ` — ${ticket.rating.feedback}` : ''}</p>}
      </div>

      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-400">Conversation ({(ticket.messages || []).length})</p>
        <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {(ticket.messages || []).map((m, i) => {
            const admin = m.sender === 'admin';
            return (
              <li key={i} className={`flex ${admin ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-xl px-3 py-2 text-xs ${admin ? 'bg-blue-600 text-white' : 'border border-gray-200 bg-white text-gray-800'}`}>
                  <p className={`mb-0.5 flex items-center gap-1 text-[10px] font-semibold ${admin ? 'text-blue-100' : 'text-gray-500'}`}>
                    {admin ? <FiShield className="h-3 w-3" /> : <FiUser className="h-3 w-3" />} {admin ? 'Support' : who} · {when(m.createdAt)}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{m.message}</p>
                  {m.attachment && <a href={m.attachment} target="_blank" rel="noreferrer" className={`mt-1 inline-block underline ${admin ? 'text-blue-100' : 'text-blue-600'}`}>View attachment</a>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {(ticket.internalNotes || []).length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-400">Internal notes ({ticket.internalNotes.length})</p>
          <ul className="space-y-1.5">
            {ticket.internalNotes.map((n, i) => (
              <li key={i} className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <p className="text-[10px] font-semibold text-amber-700">{n.adminName || 'Admin'} · {when(n.createdAt)}</p>
                <p className="whitespace-pre-wrap">{n.note}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(ticket.timeline || []).length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-400">Timeline</p>
          <ol className="space-y-1 border-l border-gray-200 pl-3">
            {[...ticket.timeline].reverse().map((t, i) => (
              <li key={i} className="text-[11px] text-gray-600">
                <span className="font-semibold capitalize text-gray-700">{words(t.action)}</span> — {t.details}
                <span className="block text-[10px] text-gray-400">{t.performedBy} · {when(t.createdAt)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
};

const PersonTickets = ({ tickets, type }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(null);
  const who = type === 'vendor' ? 'Vendor' : 'Customer';
  const t = tickets || { total: 0, byStatus: {}, items: [] };

  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 font-bold text-gray-800"><FiMessageSquare /> Support tickets ({t.total})</h3>

      {t.total === 0 ? (
        <p className="text-sm text-gray-500">No support tickets about this {type === 'vendor' ? 'vendor' : 'user'}.</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            {Object.entries(STATUS).map(([key, s]) => (t.byStatus?.[key] ? <Chip key={key} cls={s.cls}>{s.label}: {t.byStatus[key]}</Chip> : null))}
          </div>

          <ul className="space-y-2">
            {t.items.map((it) => {
              const st = STATUS[it.status] || STATUS.open;
              const isOpen = open === it._id;
              return (
                <li key={it._id} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                  <button type="button" onClick={() => setOpen(isOpen ? null : it._id)} className="flex w-full items-start justify-between gap-3 p-3 text-left hover:bg-gray-50">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-bold text-gray-500">#{it.ticketNumber}</span>
                        <Chip cls={st.cls}>{st.label}</Chip>
                        {it.visibility === 'internal' && <Chip cls="border-amber-300 bg-amber-50 text-amber-800"><FiEyeOff className="h-3 w-3" /> Internal</Chip>}
                        <span className={`text-[11px] font-bold capitalize ${PRIORITY[it.priority] || 'text-gray-500'}`}>{it.priority}</span>
                      </span>
                      <span className="mt-1 block text-sm font-semibold text-gray-900">{it.subject}</span>
                      <span className="mt-0.5 block text-[11px] text-gray-500">
                        {it.byAdmin ? `Opened by ${it.raisedBy} (admin)` : `Raised by ${it.raisedBy}`} · <span className="capitalize">{words(it.category)}</span>
                        {it.assignedTo ? ` · Assigned to ${it.assignedTo}` : ' · Unassigned'}{it.booking ? ` · Booking ${it.booking}` : ''}
                      </span>
                      {it.lastMessage && <span className="mt-1 block truncate text-[11px] text-gray-400">{it.lastMessage.by === 'admin' ? 'Support' : who}: {it.lastMessage.text}</span>}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1 text-[11px] text-gray-400">
                      <span className="flex items-center gap-1"><FiClock className="h-3 w-3" /> {when(it.createdAt)}</span>
                      <span>{it.messageCount} message{it.messageCount === 1 ? '' : 's'}</span>
                      {isOpen ? <FiChevronUp className="h-4 w-4" /> : <FiChevronDown className="h-4 w-4" />}
                    </span>
                  </button>
                  {isOpen && (
                    <>
                      <TicketDetail id={it._id} who={who} />
                      <div className="flex justify-end border-t border-gray-100 bg-white px-3 py-2">
                        <button type="button" onClick={() => navigate('/admin/support', { state: { openTicket: it._id } })} className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:underline">
                          <FiExternalLink className="h-3.5 w-3.5" /> Open in Support to reply or change status
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
};

export default PersonTickets;
