import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import SurveyQuoteForm from './SurveyQuoteForm';
import { getAvailableConsultations } from '../../services/paintingConsultationService';

// The painting survey has no screens of its own any more: the vendor runs the visit from the normal
// booking page (Start Journey -> Reached -> ...) and its "Measure & Make Quotation" button opens
// this one-page form for that booking's consultation.
const PaintingConsultations = () => {
  const navigate = useNavigate();
  const { search } = useLocation();
  const consultationId = new URLSearchParams(search).get('consultationId');
  const [consultation, setConsultation] = useState(null);
  const [loading, setLoading] = useState(!!consultationId);

  useEffect(() => {
    if (!consultationId) { navigate('/vendor/active-jobs', { replace: true }); return undefined; }
    let cancelled = false;
    (async () => {
      try {
        const res = await getAvailableConsultations();
        const found = (res?.data || []).find((c) => String(c._id) === String(consultationId) || String(c.bookingId) === String(consultationId));
        if (cancelled) return;
        if (found) setConsultation(found);
        else { toast.error('This survey is not assigned to you.'); navigate(-1); }
      } catch {
        if (!cancelled) { toast.error('Could not load the survey.'); navigate(-1); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [consultationId, navigate]);

  if (loading || !consultation) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="w-8 h-8 border-2 border-[#B33A35] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return <SurveyQuoteForm consultation={consultation} onBack={() => navigate(-1)} onComplete={() => navigate(-1)} />;
};

export default PaintingConsultations;
