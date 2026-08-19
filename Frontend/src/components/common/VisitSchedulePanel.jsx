import React from 'react';
import { FiCalendar, FiCheckCircle, FiClock, FiMapPin } from 'react-icons/fi';

const STATUS_META = {
  pending: { label: 'Pending', className: 'bg-gray-100 text-gray-600' },
  assigned: { label: 'Scheduled', className: 'bg-blue-50 text-blue-700' },
  on_the_way: { label: 'On the way', className: 'bg-amber-50 text-amber-700' },
  in_progress: { label: 'In progress', className: 'bg-indigo-50 text-indigo-700' },
  completed: { label: 'Completed', className: 'bg-green-50 text-green-700' },
  cancelled: { label: 'Cancelled', className: 'bg-red-50 text-red-600' }
};

const formatVisitDate = (value) => {
  if (!value) return 'Date TBD';
  try {
    return new Date(value).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return 'Date TBD';
  }
};

export default function VisitSchedulePanel({ visitSummary, variant = 'vendor' }) {
  if (!visitSummary?.isMultiVisit || !visitSummary.visits?.length) return null;

  const {
    totalVisits,
    completedVisitCount,
    currentVisitNumber,
    visits,
    totalVendorShare,
    releasedAmount,
    pendingReleaseAmount
  } = visitSummary;

  const isVendor = variant === 'vendor';

  return (
    <div className="bg-white border border-indigo-100 rounded-2xl p-4 mb-4 shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-bold text-gray-900">
            {isVendor ? 'Multi-Visit Schedule' : 'Your Visit Plan'}
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Visit {Math.min(currentVisitNumber, totalVisits)} of {totalVisits}
            {completedVisitCount > 0 ? ` · ${completedVisitCount} completed` : ''}
          </p>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-wide bg-indigo-50 text-indigo-700 px-2 py-1 rounded-full shrink-0">
          {totalVisits} visits
        </span>
      </div>

      {isVendor && totalVendorShare > 0 && (
        <div className="grid grid-cols-3 gap-2 mb-3 text-center">
          <div className="rounded-xl bg-gray-50 px-2 py-2">
            <div className="text-[10px] text-gray-500 uppercase font-bold">Total</div>
            <div className="text-sm font-bold text-gray-900">₹{totalVendorShare.toFixed(0)}</div>
          </div>
          <div className="rounded-xl bg-green-50 px-2 py-2">
            <div className="text-[10px] text-green-700 uppercase font-bold">Released</div>
            <div className="text-sm font-bold text-green-700">₹{(releasedAmount || 0).toFixed(0)}</div>
          </div>
          <div className="rounded-xl bg-amber-50 px-2 py-2">
            <div className="text-[10px] text-amber-700 uppercase font-bold">Pending</div>
            <div className="text-sm font-bold text-amber-700">₹{(pendingReleaseAmount || 0).toFixed(0)}</div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {visits.map((visit) => {
          const meta = STATUS_META[visit.status] || STATUS_META.pending;
          const isCurrent = visit.visitNumber === currentVisitNumber && visit.status !== 'completed';

          return (
            <div
              key={visit._id || visit.visitNumber}
              className={`rounded-xl border px-3 py-2.5 flex items-start gap-3 ${
                isCurrent ? 'border-indigo-300 bg-indigo-50/60' : 'border-gray-100 bg-gray-50/40'
              }`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                visit.status === 'completed'
                  ? 'bg-green-100 text-green-700'
                  : isCurrent
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-gray-500 border border-gray-200'
              }`}>
                {visit.status === 'completed' ? <FiCheckCircle className="w-4 h-4" /> : visit.visitNumber}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-900 truncate">{visit.title}</p>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${meta.className}`}>
                    {meta.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-gray-500">
                  <span className="inline-flex items-center gap-1">
                    <FiCalendar className="w-3 h-3" />
                    {formatVisitDate(visit.scheduledDate)}
                  </span>
                  {visit.earningsReleasedAmount > 0 && isVendor && (
                    <span className="inline-flex items-center gap-1 text-green-700 font-semibold">
                      +₹{visit.earningsReleasedAmount.toFixed(0)} released
                    </span>
                  )}
                  {isCurrent && (
                    <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold">
                      <FiMapPin className="w-3 h-3" />
                      Current visit
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {isVendor && visitSummary.isMultiVisit && (
        <p className="text-[11px] text-gray-500 mt-3 flex items-start gap-1.5">
          <FiClock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          Complete each visit separately. Earnings release after every visit; booking closes on the final visit.
        </p>
      )}
    </div>
  );
}
