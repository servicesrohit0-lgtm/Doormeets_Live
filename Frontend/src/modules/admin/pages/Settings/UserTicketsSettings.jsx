import React, { useState, useEffect } from 'react';
import useAdminRole from '../../hooks/useAdminRole';
import { motion } from 'framer-motion';
import { FiMessageCircle, FiPlus } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { supportService } from '../../services/supportService';
import CreateUserTicketModal from '../../components/support/CreateUserTicketModal';

// Relocated out of the Settings page's card-grid (was activeView === 'user-tickets') into its
// own sidebar entry — see adminMenu.json ("User Tickets", SUPPORT & REVIEWS). Same state, same
// service calls, same JSX as before — this view was always fully self-contained (its own ticket
// fetch, not tied to the global Settings document at all).
const UserTicketsSettings = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayCreate = canDo('user_tickets', 'create');
  const mayEdit = canDo('user_tickets', 'edit');

  const [userTickets, setUserTickets] = useState([]);
  const [selectedUserTicket, setSelectedUserTicket] = useState(null);
  const [userTicketReply, setUserTicketReply] = useState('');
  const [userTicketsLoading, setUserTicketsLoading] = useState(false);
  const [userTicketsFilter, setUserTicketsFilter] = useState('all');
  const [userTicketSending, setUserTicketSending] = useState(false);
  const [showCreateTicket, setShowCreateTicket] = useState(false);

  const fetchUserTickets = async () => {
    try {
      setUserTicketsLoading(true);
      const params = { role: 'user' };
      if (userTicketsFilter !== 'all') {
        params.status = userTicketsFilter;
      }
      const res = await supportService.getAllTickets(params);
      if (res.success) {
        setUserTickets(res.data || []);
      }
    } catch (err) {
      console.error('Failed to load user tickets:', err);
    } finally {
      setUserTicketsLoading(false);
    }
  };

  useEffect(() => {
    fetchUserTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userTicketsFilter]);

  const handleUserTicketSelect = async (id) => {
    try {
      const res = await supportService.getTicketDetails(id);
      if (res.success) {
        setSelectedUserTicket(res.ticket);
      }
    } catch (err) {
      console.error('Failed to fetch user ticket details:', err);
      toast.error('Failed to load ticket details');
    }
  };

  const handleUserReply = async (e) => {
    e.preventDefault();
    if (!userTicketReply.trim() || !selectedUserTicket) return;

    try {
      setUserTicketSending(true);
      const res = await supportService.replyToTicket(selectedUserTicket._id, { message: userTicketReply });
      if (res.success) {
        toast.success('Reply sent successfully');
        setSelectedUserTicket(res.ticket);
        setUserTicketReply('');
        fetchUserTickets();
      }
    } catch (err) {
      console.error('Failed to reply to user ticket:', err);
      toast.error('Failed to send reply');
    } finally {
      setUserTicketSending(false);
    }
  };

  const handleUserTicketStatusChange = async (newStatus) => {
    if (!selectedUserTicket) return;
    try {
      const res = await supportService.updateTicketStatus(selectedUserTicket._id, newStatus);
      if (res.success) {
        toast.success(`Ticket marked as ${newStatus}`);
        setSelectedUserTicket(res.ticket);
        fetchUserTickets();
      }
    } catch (err) {
      console.error('Failed to update status:', err);
      toast.error('Failed to update status');
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden flex flex-col h-[calc(100vh-140px)]">
      <div className="p-6 border-b border-gray-100 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-100 rounded-lg">
            <FiMessageCircle className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">User Support Tickets</h2>
            <p className="text-sm text-gray-500">Total {userTickets.length} user tickets found</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button disabled={!(mayCreate)} data-perm-locked={!(mayCreate) || undefined}
            onClick={() => setShowCreateTicket(true)}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FiPlus className="w-3.5 h-3.5" /> New Ticket
          </button>
          <select
            value={userTicketsFilter}
            onChange={(e) => setUserTicketsFilter(e.target.value)}
            className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs bg-gray-50 outline-none animate-none"
          >
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="waiting_on_user">Waiting on User</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Left side list */}
        <div className="w-1/3 border-r border-gray-100 overflow-y-auto">
          {userTicketsLoading ? (
            <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-6 w-6 border-b-2 border-indigo-600"></div></div>
          ) : userTickets.length === 0 ? (
            <div className="text-center py-10 text-gray-400 text-sm">No tickets found</div>
          ) : (
            <div className="divide-y divide-gray-50">
              {userTickets.map(ticket => (
                <div
                  key={ticket._id}
                  onClick={() => handleUserTicketSelect(ticket._id)}
                  className={`p-4 cursor-pointer hover:bg-gray-50/50 transition-colors ${selectedUserTicket?._id === ticket._id ? 'bg-indigo-50/30 border-l-4 border-indigo-500' : ''}`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-gray-400">#{ticket.ticketNumber}</span>
                    <span className={`text-[8px] font-bold px-2 py-0.5 rounded-full uppercase ${
                      ticket.status === 'resolved' || ticket.status === 'closed'
                        ? 'bg-green-100 text-green-800'
                        : 'bg-blue-100 text-blue-800'
                    }`}>
                      {ticket.status.replace('_', ' ')}
                    </span>
                  </div>
                  <h4 className="font-semibold text-gray-800 text-sm truncate">{ticket.subject}</h4>
                  <p className="text-xs text-gray-500 mt-1 truncate">By: {ticket.creator?.name || 'Unknown User'}</p>
                  <span className="text-[9px] text-gray-400 block mt-1">{new Date(ticket.updatedAt).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right side chat */}
        <div className="flex-1 flex flex-col bg-gray-50/30 overflow-hidden">
          {selectedUserTicket ? (
            <>
              {/* Ticket Detail Info Header */}
              <div className="p-4 bg-white border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-gray-800 text-sm">{selectedUserTicket.subject}</h3>
                  <p className="text-xs text-gray-500">User: {selectedUserTicket.creator?.name} ({selectedUserTicket.creator?.email || 'No email'})</p>
                </div>
                <div className="flex gap-2">
                  <button disabled={!(mayEdit)} data-perm-locked={!(mayEdit) || undefined}
                    onClick={() => handleUserTicketStatusChange('resolved')}
                    className="px-3 py-1 bg-green-600 text-white rounded text-xs font-semibold hover:bg-green-700 cursor-pointer"
                  >
                    Mark Resolved
                  </button>
                  <button
                    onClick={() => handleUserTicketStatusChange('closed')}
                    className="px-3 py-1 bg-gray-600 text-white rounded text-xs font-semibold hover:bg-gray-700 cursor-pointer"
                  >
                    Close Ticket
                  </button>
                </div>
              </div>

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {selectedUserTicket.messages.map((msg, idx) => {
                  const isAdmin = msg.sender === 'admin';
                  return (
                    <div key={idx} className={`flex ${isAdmin ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[70%] rounded-xl px-4 py-2 text-sm shadow-sm ${
                        isAdmin
                          ? 'bg-indigo-600 text-white rounded-tr-none'
                          : 'bg-white text-gray-800 border border-gray-100 rounded-tl-none'
                      }`}>
                        <span className="text-[9px] font-semibold block mb-0.5 opacity-85">
                          {isAdmin ? 'You (Admin)' : selectedUserTicket.creator?.name || 'User'}
                        </span>
                        <p className="break-words">{msg.message}</p>
                        <span className="text-[8px] block text-right mt-1 opacity-60">
                          {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Message Input form */}
              {selectedUserTicket.status !== 'closed' ? (
                <form onSubmit={handleUserReply} className="p-4 bg-white border-t border-gray-100 flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Type a reply..."
                    value={userTicketReply}
                    onChange={(e) => setUserTicketReply(e.target.value)}
                    className="flex-1 px-4 py-2 border border-gray-200 rounded-lg text-sm outline-none focus:border-indigo-500"
                  />
                  <button data-perm-locked={!(mayEdit) || undefined}
                    type="submit"
                    disabled={!(mayEdit) || (userTicketSending)}
                    className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                  >
                    {userTicketSending ? 'Sending...' : 'Send'}
                  </button>
                </form>
              ) : (
                <div className="p-4 bg-gray-100 text-center text-xs text-gray-500 font-semibold">
                  This ticket is closed.
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-gray-400 text-sm">
              Select a ticket from the left panel to start chat support.
            </div>
          )}
        </div>
      </div>

      <CreateUserTicketModal
        open={showCreateTicket}
        onClose={() => setShowCreateTicket(false)}
        onCreated={fetchUserTickets}
      />
    </motion.div>
  );
};

export default UserTicketsSettings;
