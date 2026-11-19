import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { FiPhoneCall, FiLoader } from 'react-icons/fi';
import adminCrmService from '../../../services/adminCrmService';

/**
 * Call a user through the IVR: the IVR number the Super Admin assigned to them rings first (the admin's
 * own phone), then the user is connected. Shown only when the user has an assigned number.
 */
const IvrCallButton = ({ userId, agent, className = '' }) => {
  const [busy, setBusy] = useState(false);
  if (!userId || !agent) return null;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await adminCrmService.callPerson(userId);
      if (!res?.success) throw new Error(res?.message || 'Could not start the call');
      toast.success(res.message || 'Call started. Answer your phone first.');
    } catch (err) {
      toast.error(err.message || 'Could not start the call');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={start}
      disabled={busy}
      title={`Rings ${agent.name} (${agent.number}) first, then the user`}
      className={`inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 ${className}`}
    >
      {busy ? <FiLoader className="h-3.5 w-3.5 animate-spin" /> : <FiPhoneCall className="h-3.5 w-3.5" />} Call via {agent.name}
    </button>
  );
};

export default IvrCallButton;
