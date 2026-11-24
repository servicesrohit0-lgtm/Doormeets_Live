import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import api from '../../../services/api';
import LogoLoader from '../../../components/common/LogoLoader';
import VerificationPage from './VerificationPage';

/**
 * Where a signed-in partner who is not approved yet belongs (/vendor/verification):
 *  - approved                         -> dashboard
 *  - registration submitted           -> "under review" (or back to the documents page if it was rejected)
 *  - older signup with documents sent -> the older verification page, which handles those partners
 *  - anything unfinished              -> the step-by-step registration, which opens where they left off
 */
const VerificationGate = () => {
  const [target, setTarget] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.get('/vendors/registration/progress')
      .then((res) => {
        if (cancelled) return;
        const { steps, approvalStatus, documentsSubmitted } = res.data;
        if (approvalStatus === 'approved') setTarget('dashboard');
        else if (steps?.submitted) setTarget(approvalStatus === 'rejected' ? 'register' : 'pending');
        else if (documentsSubmitted) setTarget('legacy');
        else setTarget('register');
      })
      // never fall back to the older form: it asks for an Aadhaar card, which a partner who gave a Voter ID does not have
      .catch((err) => { if (!cancelled) setTarget(err?.response?.status === 401 ? 'login' : 'error'); });
    return () => { cancelled = true; };
  }, [attempt]);

  if (target === 'error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50 px-6 text-center">
        <p className="text-sm font-semibold text-gray-800">We could not load your registration.</p>
        <p className="text-xs text-gray-500">Please check your internet and try again.</p>
        <button type="button" onClick={() => { setTarget(null); setAttempt((n) => n + 1); }} className="rounded-xl bg-[#B33A35] px-5 py-2.5 text-xs font-bold text-white">Try again</button>
      </div>
    );
  }
  if (target === 'login') return <Navigate to="/vendor/login" replace />;
  if (!target) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><LogoLoader /></div>;
  if (target === 'dashboard') return <Navigate to="/vendor/dashboard" replace />;
  if (target === 'register') return <Navigate to="/vendor/register" replace />;
  if (target === 'pending') return <Navigate to="/vendor/pending-approval" replace />;
  return <VerificationPage />;
};

export default VerificationGate;
