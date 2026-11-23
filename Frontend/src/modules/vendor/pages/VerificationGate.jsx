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
      .catch(() => { if (!cancelled) setTarget('legacy'); }); // if in doubt, the older page still works
    return () => { cancelled = true; };
  }, []);

  if (!target) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><LogoLoader /></div>;
  if (target === 'dashboard') return <Navigate to="/vendor/dashboard" replace />;
  if (target === 'register') return <Navigate to="/vendor/register" replace />;
  if (target === 'pending') return <Navigate to="/vendor/pending-approval" replace />;
  return <VerificationPage />;
};

export default VerificationGate;
