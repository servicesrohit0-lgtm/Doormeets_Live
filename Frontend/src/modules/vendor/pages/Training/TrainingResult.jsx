import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  FiCheckCircle, FiXCircle, FiAward, FiRefreshCw,
  FiArrowRight, FiBookOpen, FiHome
} from 'react-icons/fi';
import { configService } from '../../../../services/configService';

const BRAND = '#B33A35';
const BRAND_LIGHT = '#B33A3512';
const BRAND_BORDER = '#B33A3530';
const NAVY_BLUE = '#01245d';

const levelConfig = {
  L1: {
    label: 'Level 1 — Premium',
    color: '#f59e0b',
    glow: '#f59e0b20',
    bg: 'from-amber-50 to-orange-50/50',
    border: 'border-amber-200',
    text: 'text-amber-800',
    emoji: '🏆',
    message: 'Outstanding! You\'re a Level 1 certified vendor. You\'ll receive priority job allocation.',
    badge: 'bg-gradient-to-r from-yellow-500 to-amber-600'
  },
  L2: {
    label: 'Level 2 — Standard',
    color: '#01245d',
    glow: '#01245d15',
    bg: 'from-blue-50 to-indigo-50/50',
    border: 'border-blue-200',
    text: 'text-[#01245d]',
    emoji: '🥈',
    message: 'Well done! You\'re a Level 2 certified vendor with standard job access.',
    badge: 'bg-gradient-to-r from-blue-700 to-indigo-800'
  },
  L3: {
    label: 'Level 3 — Basic',
    color: BRAND,
    glow: '#B33A3515',
    bg: 'from-red-50 to-orange-50/30',
    border: 'border-red-200',
    text: 'text-[#B33A35]',
    emoji: '📚',
    message: 'Keep learning! Score 50% or above to unlock full vendor access.',
    badge: 'bg-gradient-to-r from-red-600 to-red-800'
  }
};

const ScoreRing = ({ score, color }) => {
  const r = 50;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference - (score / 100) * circumference;
  const ringRef = useRef(null);

  useEffect(() => {
    if (ringRef.current) {
      ringRef.current.style.strokeDashoffset = circumference;
      setTimeout(() => {
        if (ringRef.current) {
          ringRef.current.style.transition = 'stroke-dashoffset 1.5s ease-in-out';
          ringRef.current.style.strokeDashoffset = dashOffset;
        }
      }, 300);
    }
  }, [score]);

  return (
    <div className="relative w-32 h-32 mx-auto">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(0,0,0,0.05)" strokeWidth="10" />
        <circle
          ref={ringRef}
          cx="60" cy="60" r={r}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-black text-gray-800">{score}%</span>
        <span className="text-gray-400 text-[10px] font-semibold">Score</span>
      </div>
    </div>
  );
};

const TrainingResult = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const result = location.state?.result;

  const [adminLevelConfig, setAdminLevelConfig] = useState(null);
  const [showReview, setShowReview] = useState(false);

  useEffect(() => {
    configService.getSettings().then(res => {
      if (res?.success && res?.settings?.levelConfig) {
        setAdminLevelConfig(res.settings.levelConfig);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!result) {
      navigate('/vendor/training', { replace: true });
    }
  }, [result, navigate]);

  if (!result) {
    return null;
  }

  const { score, correctAnswers, totalQuestions, levelAssigned, passed, attemptNumber, nextAttemptAt, answerReview } = result;

  const staticLevel = levelConfig[levelAssigned] || levelConfig.L3;
  const adminInfo = adminLevelConfig?.[levelAssigned];
  const level = {
    ...staticLevel,
    label: adminInfo?.badge || adminInfo?.name || staticLevel.label,
    message: adminInfo?.desc || staticLevel.message,
    color: adminInfo?.color || staticLevel.color,
    badgeImage: adminInfo?.badgeImage || '',
  };

  return (
    <div className="min-h-screen pb-8 bg-gray-50">
      <div className="max-w-2xl mx-auto px-4 pt-4">

        {/* Main Result Card */}
        <div className={`bg-gradient-to-br ${level.bg} border ${level.border} rounded-lg p-4 text-center mb-3 relative overflow-hidden shadow-sm`}>
          {/* Background glow */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-64 h-64 rounded-full blur-3xl opacity-10" style={{ backgroundColor: level.color }} />
          </div>

          <div className="relative z-10">
            <div className="text-4xl mb-3">{level.emoji}</div>

            {/* Score Ring */}
            <ScoreRing score={score} color={level.color} />

            {/* Level Badge */}
            <div className={`inline-flex items-center gap-2 mt-3 px-3 py-1 rounded-full text-white font-bold text-[10px] shadow-sm ${level.badge}`}>
              {level.badgeImage ? (
                <img src={level.badgeImage} alt={level.label} className="w-3.5 h-3.5 object-contain rounded-full" />
              ) : (
                <FiAward size={12} />
              )}
              {level.label}
            </div>

            <p className="text-gray-600 text-[11px] font-medium mt-2 max-w-xs mx-auto leading-relaxed">
              {level.message}
            </p>

             {/* Stats Row */}
            <div className="flex justify-center gap-6 mt-4 pt-3 border-t border-black/5 max-w-xs mx-auto">
              <div className="text-center">
                <p className="text-lg font-bold text-gray-800">{correctAnswers != null && !isNaN(correctAnswers) ? correctAnswers : 0}</p>
                <p className="text-[9px] text-gray-400 font-semibold uppercase tracking-wider">Correct</p>
              </div>
              <div className="w-px bg-black/5" />
              <div className="text-center">
                <p className="text-lg font-bold text-gray-800">
                  {totalQuestions != null && correctAnswers != null && !isNaN(totalQuestions) && !isNaN(correctAnswers)
                    ? totalQuestions - correctAnswers
                    : 0}
                </p>
                <p className="text-[9px] text-gray-400 font-semibold uppercase tracking-wider">Incorrect</p>
              </div>
              <div className="w-px bg-black/5" />
              <div className="text-center">
                <p className="text-lg font-bold text-gray-800">
                  {attemptNumber != null && !isNaN(attemptNumber) ? `#${attemptNumber}` : '1'}
                </p>
                <p className="text-[9px] text-gray-400 font-semibold uppercase tracking-wider">Attempt</p>
              </div>
            </div>
          </div>
        </div>

        {/* Passing / Failing info */}
        {passed ? (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-2.5 flex items-start gap-2.5 shadow-sm">
            <FiCheckCircle className="text-[#01245d] flex-shrink-0 mt-0.5" size={18} />
            <div>
              <p className="text-[#01245d] font-bold text-xs">Training Passed! 🎉</p>
              <p className="text-[#01245d] text-[10px] mt-0.5 leading-tight">Your account is now pending admin review. You'll be notified once approved.</p>
            </div>
          </div>
        ) : (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-2.5 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <FiXCircle className="text-red-500 flex-shrink-0" size={18} />
              <p className="text-red-700 font-bold text-xs">Score Below Passing (50%)</p>
            </div>
            <p className="text-red-600 text-[10px] leading-tight">
              You need at least 50% to pass. Review the training videos and retake the test.
            </p>
            {nextAttemptAt && (
              <p className="text-red-500 text-[9px] font-semibold mt-1">
                ⏰ Next attempt allowed: {new Date(nextAttemptAt).toLocaleString()}
              </p>
            )}
          </div>
        )}

        {/* Score Breakdown Bar */}
        <div className="bg-white border border-gray-200 rounded-lg p-3 mb-2.5 shadow-sm">
          <div className="flex justify-between mb-1.5">
            <span className="text-gray-600 text-[10px] font-bold">Score Breakdown</span>
            <span className="text-gray-800 font-black text-[10px]">{score}% / 100%</span>
          </div>
          <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
            <div
              className="h-2 rounded-full transition-all duration-1000"
              style={{
                width: `${score}%`,
                backgroundColor: passed ? NAVY_BLUE : BRAND
              }}
            />
          </div>
          <div className="flex justify-between text-[8px] text-gray-400 mt-0.5 font-semibold">
            <span>0%</span>
            <span className="text-red-500">50% (Min)</span>
            <span className="text-[#01245d]">80% (L1)</span>
            <span>100%</span>
          </div>
        </div>

        {/* Answer Review Toggle */}
        {answerReview && answerReview.length > 0 && (
          <button
            onClick={() => setShowReview(!showReview)}
            className="w-full py-2.5 bg-white border border-gray-200 rounded-lg text-gray-700 font-semibold flex items-center justify-center gap-2 mb-3.5 hover:bg-gray-50 transition-colors shadow-sm text-xs"
          >
            <FiBookOpen size={14} />
            {showReview ? 'Hide' : 'Review'} Answers & Explanations
          </button>
        )}

        {showReview && answerReview && (
          <div className="space-y-2 mb-4">
            {answerReview.map((item, idx) => (
              <div
                key={item.questionId}
                className={`rounded-lg p-3 border shadow-sm ${
                  item.isCorrect
                    ? 'bg-blue-50/50 border-blue-200'
                    : 'bg-red-50/50 border-red-200'
                }`}
              >
                <div className="flex items-start gap-2 mb-1">
                  {item.isCorrect
                    ? <FiCheckCircle className="text-[#01245d] flex-shrink-0 mt-0.5" size={14} />
                    : <FiXCircle className="text-red-500 flex-shrink-0 mt-0.5" size={14} />
                  }
                  <p className="text-gray-850 text-xs font-semibold">
                    Q{idx + 1}. {item.question}
                  </p>
                </div>
                {!item.isCorrect && item.explanation && (
                  <p className="text-gray-500 text-[10px] ml-5 italic">
                    💡 {item.explanation}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-2.5">
          {passed ? (
            <button
              onClick={() => navigate('/vendor/verification')}
              className="w-full py-2.5 rounded-lg font-bold text-white text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-98 shadow-md"
              style={{ backgroundColor: BRAND }}
            >
              Proceed to Next Step <FiArrowRight size={16} />
            </button>
          ) : (
            <button
              onClick={() => navigate('/vendor/training')}
              disabled={nextAttemptAt && new Date() < new Date(nextAttemptAt)}
              className="w-full py-2.5 rounded-lg font-bold text-white text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-98 shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: BRAND }}
            >
              <FiRefreshCw size={16} /> Review Training & Retake
            </button>
          )}

          <button
            onClick={() => navigate('/vendor/training')}
            className="w-full py-2.5 bg-white border border-gray-200 rounded-lg text-gray-700 font-semibold hover:bg-gray-50 transition-colors flex items-center justify-center gap-2 shadow-sm text-xs"
          >
            Back to Training
          </button>
        </div>
      </div>
    </div>
  );
};

export default TrainingResult;
