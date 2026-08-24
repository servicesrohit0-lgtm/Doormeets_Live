import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FiArrowRight, FiArrowLeft, FiClock, FiCheckCircle,
  FiAlertCircle, FiBookOpen, FiTarget, FiSend
} from 'react-icons/fi';
import { getTestQuestions, submitTest } from '../../../../services/trainingService';

const BRAND = '#B33A35';
const BRAND_LIGHT = '#B33A3512';
const BRAND_BORDER = '#B33A3530';
const NAVY_BLUE = '#01245d';

const MCQTest = ({ onComplete = null }) => {
  const navigate = useNavigate();
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [currentQ, setCurrentQ] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [timeLeft, setTimeLeft] = useState(null); // seconds
  const [testStarted, setTestStarted] = useState(!!onComplete);

  useEffect(() => {
    loadQuestions();
  }, []);

  useEffect(() => {
    if (!testStarted || timeLeft === null) return;
    if (timeLeft === 0) {
      handleSubmit();
      return;
    }
    const timer = setTimeout(() => setTimeLeft(t => t - 1), 1000);
    return () => clearTimeout(timer);
  }, [timeLeft, testStarted]);

  const loadQuestions = async () => {
    try {
      setLoading(true);
      const res = await getTestQuestions();
      if (!res.success) throw new Error(res.message);

      if (res.autoCompleted) {
        const result = { passed: true, levelAssigned: 'L2', score: 100 };
        if (onComplete) {
          onComplete(result);
        } else {
          navigate('/vendor/training/result', { state: { result }, replace: true });
        }
        return;
      }

      const loadedQuestions = res.data || [];
      setQuestions(loadedQuestions);
      if (loadedQuestions.length > 0) {
        const timeLimitSecs = (res.timeLimitMinutes || 30) * 60;
        setTimeLeft(timeLimitSecs);
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load test';
      toast.error(msg);
      if (!onComplete) navigate('/vendor/training');
    } finally {
      setLoading(false);
    }
  };

  const handleAnswer = (questionId, optionIndex) => {
    setAnswers(prev => ({ ...prev, [questionId]: optionIndex }));
  };

  const handleSubmit = useCallback(async () => {
    if (questions.length === 0) return;
    const answeredCount = Object.keys(answers).length;
    if (answeredCount < questions.length) {
      const unanswered = questions.length - answeredCount;
      if (!window.confirm(`You have ${unanswered} unanswered question(s). Submit anyway?`)) return;
    }

    setSubmitting(true);
    try {
      const payload = questions.map(q => ({
        questionId: q._id,
        selectedOptionIndex: answers[q._id] !== undefined ? answers[q._id] : -1
      })).filter(a => a.selectedOptionIndex >= 0);

      const res = await submitTest(payload);
      if (res.success) {
        if (onComplete) {
          onComplete(res.data);
        } else {
          navigate('/vendor/training/result', { state: { result: res.data }, replace: true });
        }
      } else {
        toast.error(res.message || 'Submission failed');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }, [answers, questions, navigate, onComplete]);

  const formatTime = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const answeredCount = Object.keys(answers).length;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const isEmbedded = !!onComplete;
  const timeUrgent = timeLeft !== null && timeLeft < 60;
  const timeWarning = timeLeft !== null && timeLeft < 180 && !timeUrgent;

  // ─── Loading Screen ───
  if (loading) {
    return (
      <div className={`flex items-center justify-center py-20 ${isEmbedded ? 'bg-transparent' : 'min-h-screen bg-white'}`}>
        <div className="text-center">
          <div className="w-14 h-14 border-4 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: `${BRAND} transparent ${BRAND} ${BRAND}` }} />
          <p className="text-sm font-medium text-gray-500">Preparing your test...</p>
        </div>
      </div>
    );
  }

  // ─── No Questions Available ───
  if (questions.length === 0) {
    const message = 'No certification test questions are available yet. Please contact admin.';
    return isEmbedded ? (
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 text-center">
        <FiAlertCircle className="text-amber-500 mx-auto mb-3" size={28} />
        <p className="text-gray-700 font-semibold text-sm">{message}</p>
      </div>
    ) : (
      <div className="min-h-screen flex items-center justify-center px-4 bg-white">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-lg p-6 text-center shadow-sm">
          <FiAlertCircle className="text-amber-500 mx-auto mb-4" size={32} />
          <p className="text-gray-800 font-semibold mb-6 text-sm">{message}</p>
          <button
            onClick={() => navigate('/vendor/training')}
            className="w-full py-2.5 rounded-lg font-bold text-white transition-all text-sm"
            style={{ backgroundColor: BRAND }}
          >
            ← Back to Training
          </button>
        </div>
      </div>
    );
  }

  // ─── Intro Screen ───
  if (!testStarted) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 bg-gray-50">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-lg p-6 text-center shadow-sm">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-5" style={{ backgroundColor: BRAND_LIGHT }}>
            <FiTarget style={{ color: BRAND }} size={30} />
          </div>
          <h1 className="text-lg font-bold text-gray-900 mb-1">Certification Test</h1>
          <p className="text-gray-500 text-xs mb-5">
            {questions.length} questions · {Math.round((timeLeft || 0) / 60)} minutes
          </p>

          <div className="space-y-2 mb-6 text-left">
            {[
              { icon: '📋', text: `${questions.length} multiple choice questions` },
              { icon: '✅', text: 'Each question has exactly 1 correct answer' },
              { icon: '🏆', text: '80%+ = Level L1 · 50-79% = Level L2 · <50% = Level L3' },
              { icon: '⏰', text: `${Math.round((timeLeft || 0) / 60)} minute time limit` },
              { icon: '🔄', text: 'If you score below 50%, you can retake after 24 hours' }
            ].map((item, i) => (
              <div key={i} className="flex items-center gap-3 bg-gray-50 rounded-lg p-2.5 border border-gray-100">
                <span className="text-base">{item.icon}</span>
                <span className="text-gray-600 text-xs font-medium">{item.text}</span>
              </div>
            ))}
          </div>

          <button
            onClick={() => setTestStarted(true)}
            className="w-full py-2.5 rounded-lg font-bold text-white text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-98 transition-all shadow-md"
            style={{ backgroundColor: BRAND }}
          >
            Start Test <FiArrowRight size={16} />
          </button>
          <button
            onClick={() => navigate('/vendor/training')}
            className="mt-3 w-full py-1.5 text-gray-500 text-xs hover:text-gray-800 transition-colors"
          >
            ← Back to Training
          </button>
        </div>
      </div>
    );
  }

  const currentQuestion = questions[currentQ];

  // ─── Test Playback UI (Shared white theme for both embedded & standalone) ───
  return (
    <div className="min-h-screen pb-12 bg-gray-50">
      {/* Header Bar */}
      <div className="sticky top-0 z-10 bg-white border-b border-gray-200 px-4 py-3 shadow-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FiBookOpen style={{ color: NAVY_BLUE }} size={16} />
            <span className="text-gray-700 font-bold text-xs">
              Question {currentQ + 1} of {questions.length}
            </span>
          </div>
          <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold font-mono ${
            timeUrgent
              ? 'bg-red-100 text-red-600 animate-pulse'
              : timeWarning
              ? 'bg-amber-100 text-amber-700'
              : 'bg-blue-50 text-[#01245d]'
          }`}>
            <FiClock size={13} />
            <span>{formatTime(timeLeft)}</span>
          </div>
        </div>
        <div className="max-w-2xl mx-auto mt-2.5">
          <div className="w-full bg-gray-100 rounded-full h-1.5">
            <div
              className="h-1.5 rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%`, backgroundColor: NAVY_BLUE }}
            />
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 pt-4">
        {currentQuestion && (
          <div className="bg-white border border-gray-200 rounded-lg p-5 mb-4 shadow-sm">
            <div className="flex items-start gap-2.5 mb-4">
              <div className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-white font-bold text-xs" style={{ backgroundColor: NAVY_BLUE }}>
                {currentQ + 1}
              </div>
              <h3 className="text-gray-900 text-sm sm:text-base font-bold leading-snug">
                {currentQuestion.question}
              </h3>
            </div>

            {/* Options */}
            <div className="space-y-2.5">
              {currentQuestion.options.map((option, optIdx) => {
                const isSelected = answers[currentQuestion._id] === optIdx;
                return (
                  <button
                    key={optIdx}
                    onClick={() => handleAnswer(currentQuestion._id, optIdx)}
                    className={`w-full text-left p-3.5 rounded-lg border-2 transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/50 border-[#01245d] shadow-sm'
                        : 'border-gray-200 bg-white hover:border-[#01245d]/40 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-4.5 h-4.5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                        isSelected ? 'border-[#01245d] bg-[#01245d]' : 'border-gray-300'
                      }`}>
                        {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                      <span className={`text-xs sm:text-sm font-semibold ${isSelected ? 'text-[#01245d]' : 'text-gray-700'}`}>
                        {option.text}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Question bubble navigator */}
        <div className="flex flex-wrap gap-1.5 justify-center mb-5 max-w-sm mx-auto">
          {questions.map((q, idx) => (
            <button
              key={q._id}
              onClick={() => {
                if (idx > currentQ && answers[currentQuestion._id] === undefined) {
                  toast.error('Please answer the current question first!');
                  return;
                }
                setCurrentQ(idx);
              }}
              className={`w-7 h-7 rounded-full text-xs font-bold transition-all ${
                idx === currentQ
                  ? 'text-white scale-110 shadow-sm'
                  : answers[q._id] !== undefined
                  ? 'bg-blue-50 border border-blue-200 text-[#01245d]'
                  : 'bg-white border border-gray-200 text-gray-400'
              }`}
              style={idx === currentQ ? { backgroundColor: NAVY_BLUE } : {}}
            >
              {idx + 1}
            </button>
          ))}
        </div>

        {/* Navigation buttons */}
        <div className="flex gap-3">
          <button
            onClick={() => setCurrentQ(q => Math.max(0, q - 1))}
            disabled={currentQ === 0}
            className="flex-1 py-2.5 rounded-lg bg-white border border-gray-200 text-gray-700 font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 hover:bg-gray-150 transition-all text-xs cursor-pointer shadow-sm"
          >
            <FiArrowLeft size={14} /> Previous
          </button>

          {currentQ < questions.length - 1 ? (
            <button
              onClick={() => {
                if (answers[currentQuestion._id] === undefined) {
                  toast.error('Please answer the current question first!');
                  return;
                }
                setCurrentQ(q => q + 1);
              }}
              className="flex-1 py-2.5 rounded-lg text-white font-bold flex items-center justify-center gap-1.5 transition-all shadow-md text-xs cursor-pointer active:scale-95"
              style={{ backgroundColor: NAVY_BLUE }}
            >
              Next <FiArrowRight size={14} />
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="flex-1 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white font-bold flex items-center justify-center gap-1.5 transition-all shadow-md disabled:opacity-50 text-xs cursor-pointer active:scale-95"
            >
              {submitting ? (
                <><div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" /> Submitting...</>
              ) : (
                <><FiSend size={14} /> Submit Test</>
              )}
            </button>
          )}
        </div>

        {/* Unanswered warning */}
        {answeredCount < questions.length && currentQ === questions.length - 1 && (
          <div className="mt-4 flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
            <FiAlertCircle className="text-amber-500 flex-shrink-0" size={15} />
            <p className="text-amber-700 text-[11px] font-semibold">
              {questions.length - answeredCount} question(s) unanswered. You can still submit.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default MCQTest;
