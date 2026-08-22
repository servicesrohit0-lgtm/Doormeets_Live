import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiCheckCircle, FiHelpCircle, FiArrowRight } from 'react-icons/fi';
import { getCheckpointQuestions, submitCheckpoint } from '../../../../services/trainingService';

/**
 * A short, untimed, pass-less comprehension check shown right after one training video.
 * Submitting — regardless of correctness — is what unlocks the next video; correctness is only
 * shown back to the vendor as light feedback and recorded for admin visibility
 * (TrainingAttempt.checkpointsCompleted), it is never a gate. Shared between TrainingPage and
 * VerificationPage so the checkpoint UI isn't implemented twice.
 */
const CheckpointQuiz = ({ videoId, onComplete }) => {
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        setLoading(true);
        const res = await getCheckpointQuestions(videoId);
        if (cancelled) return;
        if (!res.success) throw new Error(res.message);

        if (res.alreadyCompleted || !res.data || res.data.length === 0) {
          onComplete();
          return;
        }
        setQuestions(res.data);
      } catch (err) {
        toast.error(err.response?.data?.message || err.message || 'Failed to load checkpoint quiz');
        onComplete();
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [videoId]);

  const handleAnswer = (questionId, optionIndex) => {
    setAnswers(prev => ({ ...prev, [questionId]: optionIndex }));
  };

  const allAnswered = questions.length > 0 && questions.every(q => answers[q._id] !== undefined);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const payload = questions.map(q => ({
        questionId: q._id,
        selectedOptionIndex: answers[q._id]
      }));
      const res = await submitCheckpoint(videoId, payload);
      if (res.success) {
        toast.success(
          res.data.totalQuestions > 0
            ? `Checkpoint complete — ${res.data.correctAnswers}/${res.data.totalQuestions} correct`
            : 'Checkpoint complete'
        );
        onComplete(res.data);
      } else {
        toast.error(res.message || 'Failed to submit checkpoint');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit checkpoint');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <div className="w-8 h-8 border-4 border-[#B33A35] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (questions.length === 0) return null;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-md p-5 sm:p-6 animate-fade-in">
      <div className="flex items-center gap-2.5 mb-4">
        <div className="w-9 h-9 rounded-xl bg-[#B33A35]/10 flex items-center justify-center shrink-0">
          <FiHelpCircle className="text-[#B33A35]" size={18} />
        </div>
        <div>
          <h3 className="text-base font-bold text-gray-900">Quick Checkpoint</h3>
          <p className="text-xs text-gray-500">Answer to continue to the next video</p>
        </div>
      </div>

      <div className="space-y-5">
        {questions.map((q, qIdx) => (
          <div key={q._id}>
            <p className="text-sm font-semibold text-gray-800 mb-2.5">{qIdx + 1}. {q.question}</p>
            <div className="space-y-2">
              {q.options.map(opt => {
                const selected = answers[q._id] === opt.index;
                return (
                  <button
                    key={opt.index}
                    type="button"
                    onClick={() => handleAnswer(q._id, opt.index)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-all flex items-center gap-2.5 ${
                      selected
                        ? 'border-[#B33A35] bg-[#B33A35]/5 text-[#B33A35]'
                        : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${selected ? 'border-[#B33A35] bg-[#B33A35]' : 'border-gray-300'}`}>
                      {selected && <FiCheckCircle className="text-white" size={10} />}
                    </span>
                    {opt.text}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={handleSubmit}
        disabled={!allAnswered || submitting}
        className="w-full mt-6 py-3 rounded-xl bg-[#B33A35] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40 transition-all active:scale-95"
      >
        {submitting ? 'Submitting...' : 'Continue'}
        {!submitting && <FiArrowRight size={16} />}
      </button>
    </div>
  );
};

export default CheckpointQuiz;
