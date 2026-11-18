import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiChevronRight } from 'react-icons/fi';
import { listPaintingJobs } from '../../services/paintingJobService';

// Shortcut to Painting Jobs, shown only when the vendor has a painting offer or a running painting job.
const PaintingJobsBanner = ({ className = '' }) => {
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);

  useEffect(() => {
    let alive = true;
    listPaintingJobs()
      .then((res) => {
        if (!alive || !res?.success) return;
        const list = res.data || [];
        const offers = list.filter((j) => j.status === 'OFFERED').length;
        const active = list.filter((j) => ['SCHEDULED', 'IN_PROGRESS', 'COMPLETION_PENDING'].includes(j.status));
        const today = active.filter((j) => (j.visits || []).some((v) => v.dayKey === res.today && v.status !== 'done')).length;
        if (offers || active.length) setInfo({ offers, active: active.length, today });
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!info) return null;
  const line = [info.offers ? `${info.offers} new offer${info.offers === 1 ? '' : 's'}` : '', info.today ? `${info.today} to report today` : '', info.active ? `${info.active} running` : '']
    .filter(Boolean).join(' · ');

  return (
    <button type="button" onClick={() => navigate('/vendor/painting-jobs')}
      className={`pj-ui w-full flex items-center gap-3 rounded-2xl px-4 py-3 text-left text-white shadow-sm active:scale-[0.99] transition ${className}`}
      style={{ background: 'linear-gradient(135deg, #B33A35, #8E2B27)' }}>
      <span className="text-xl">🎨</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">Painting Jobs</span>
        <span className="block text-[11px] opacity-90 truncate">{line}</span>
      </span>
      <FiChevronRight />
    </button>
  );
};

export default PaintingJobsBanner;
