import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FiPlay, FiCheckCircle, FiClock, FiLock, FiArrowRight,
  FiYoutube, FiBookOpen, FiAward, FiAlertCircle
} from 'react-icons/fi';
import { getTrainingVideos, markVideoWatched, getTrainingStatus } from '../../../../services/trainingService';
import CheckpointQuiz from '../../components/training/CheckpointQuiz';

const TrainingPage = () => {
  const navigate = useNavigate();
  const [videos, setVideos] = useState([]);
  const [status, setStatus] = useState(null);
  const [canTakeTest, setCanTakeTest] = useState(false);
  const [zoneNotAssigned, setZoneNotAssigned] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeVideo, setActiveVideo] = useState(null);
  // Video whose checkpoint quiz is currently being shown (set right after that video is
  // fully watched, if it has one) — sequential: the next video stays locked until this closes.
  const [checkpointVideoId, setCheckpointVideoId] = useState(null);
  const [watchTimers, setWatchTimers] = useState({});
  const timerRef = useRef({});

  useEffect(() => {
    loadData();
    return () => {
      // Clear all timers on unmount
      Object.values(timerRef.current).forEach(clearInterval);
    };
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [videosRes, statusRes] = await Promise.all([
        getTrainingVideos(),
        getTrainingStatus()
      ]);
      setVideos(videosRes.data || []);
      setCanTakeTest(!!videosRes.canTakeTest);
      setZoneNotAssigned(!!videosRes.zoneNotAssigned);
      setStatus(statusRes.data);
    } catch (err) {
      toast.error('Failed to load training content');
    } finally {
      setLoading(false);
    }
  };

  const handleVideoPlay = (video) => {
    setActiveVideo(video._id);
    // Start watch timer
    if (!timerRef.current[video._id]) {
      let seconds = 0;
      timerRef.current[video._id] = setInterval(() => {
        seconds++;
        setWatchTimers(prev => ({ ...prev, [video._id]: seconds }));
        // Auto-mark as watched at 80% of duration
        const threshold = Math.floor(video.durationSeconds * 0.8);
        if (seconds >= threshold) {
          clearInterval(timerRef.current[video._id]);
          delete timerRef.current[video._id];
          handleMarkWatched(video._id, seconds, true);
        }
      }, 1000);
    }
  };

  const handleMarkWatched = async (videoId, watchedSeconds, fullyWatched) => {
    try {
      const res = await markVideoWatched(videoId, watchedSeconds, fullyWatched);
      if (res.success) {
        setVideos(prev => prev.map(v =>
          v._id === videoId ? { ...v, isWatched: fullyWatched } : v
        ));
        setCanTakeTest(!!res.data.canTakeTest);
        if (fullyWatched) {
          toast.success('✅ Video completed!');
          if (res.data.hasCheckpoint && !res.data.checkpointDone) {
            setCheckpointVideoId(videoId);
          } else {
            // No checkpoint on this video — refresh so the next video's lock state clears.
            loadData();
          }
        }
      }
    } catch (err) {
      if (err.response?.status === 403) {
        toast.error(err.response.data?.message || 'Complete the previous video first.');
      } else {
        console.error('Failed to record video progress:', err);
      }
    }
  };

  const handleCheckpointComplete = () => {
    setCheckpointVideoId(null);
    setActiveVideo(null);
    loadData();
  };

  const watchedRequired = videos.filter(v => v.isRequired && v.isWatched).length;
  const totalRequired = videos.filter(v => v.isRequired).length;
  const progress = totalRequired > 0 ? Math.round((watchedRequired / totalRequired) * 100) : 0;

  const getYouTubeEmbedUrl = (videoUrl) => {
    // Handle both full URLs and video IDs
    const youtubeId = videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be')
      ? videoUrl.split(/[?&=/]/).filter(s => s.length === 11)[0]
      : videoUrl;
    return `https://www.youtube.com/embed/${youtubeId}?autoplay=1&rel=0`;
  };

  const formatDuration = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const formatWatchTime = (videoId) => {
    const secs = watchTimers[videoId] || 0;
    return formatDuration(secs);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #0f0c29, #302b63, #24243e)' }}>
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-purple-400 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white text-lg font-medium">Loading training content...</p>
        </div>
      </div>
    );
  }

  // Admin assigns each vendor a zone from All Vendors — training videos are scoped per-zone, so
  // there's nothing to show until that assignment happens.
  if (zoneNotAssigned) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6" style={{ background: 'linear-gradient(135deg, #0f0c29, #302b63, #24243e)' }}>
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center mx-auto mb-4">
            <FiAlertCircle className="text-amber-400" size={28} />
          </div>
          <h2 className="text-white text-lg font-bold mb-2">Zone Not Assigned Yet</h2>
          <p className="text-purple-200 text-sm leading-relaxed">
            Your training videos are chosen based on your service zone, and that hasn't been assigned to your account yet. Please wait for the Doormeets admin team to assign your zone, or contact support if this takes too long.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-8" style={{ background: 'linear-gradient(135deg, #0f0c29, #302b63, #24243e)' }}>
      {/* Header */}
      <div className="relative px-6 pt-12 pb-6">
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute -top-10 -left-10 w-64 h-64 bg-purple-600 rounded-full opacity-10 blur-3xl" />
          <div className="absolute top-0 right-0 w-48 h-48 bg-blue-500 rounded-full opacity-10 blur-3xl" />
        </div>
        <div className="relative z-10 max-w-2xl mx-auto">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center">
              <FiBookOpen className="text-white" size={20} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">Vendor Training</h1>
              <p className="text-purple-200 text-sm">Complete training to unlock your dashboard</p>
            </div>
          </div>

          {/* Progress bar */}
          <div className="mt-6 bg-white/10 rounded-2xl p-4 backdrop-blur-sm border border-white/20">
            <div className="flex justify-between items-center mb-2">
              <span className="text-white font-semibold text-sm">Progress</span>
              <span className="text-purple-200 text-sm">{watchedRequired}/{totalRequired} required videos</span>
            </div>
            <div className="w-full bg-white/20 rounded-full h-3">
              <div
                className="h-3 rounded-full transition-all duration-700"
                style={{
                  width: `${progress}%`,
                  background: 'linear-gradient(90deg, #a855f7, #3b82f6)'
                }}
              />
            </div>
            <p className="text-purple-200 text-xs mt-2">{progress}% Complete</p>
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4">
        {/* Status Banner */}
        {status?.training?.status === 'failed' && (
          <div className="mb-4 p-4 bg-red-500/20 border border-red-400/30 rounded-2xl flex items-start gap-3">
            <FiAlertCircle className="text-red-400 flex-shrink-0 mt-0.5" size={20} />
            <div>
              <p className="text-red-200 font-semibold text-sm">Previous attempt failed</p>
              {status.nextAttemptAt && (
                <p className="text-red-300 text-xs mt-1">
                  Next retake allowed: {new Date(status.nextAttemptAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Videos — vendors go through these in strict sequence; a video stays locked until the
            one before it is fully watched and its checkpoint quiz (if any) submitted. */}
        <div className="space-y-4">
          {videos.map((video, idx) => (
            <React.Fragment key={video._id}>
              <div
                className={`bg-white/10 backdrop-blur-sm border rounded-2xl overflow-hidden transition-all duration-300 ${video.locked ? 'border-white/10 opacity-60' : 'border-white/20'}`}
              >
                {/* Video Header */}
                <div className="p-4">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                      video.isWatched
                        ? 'bg-green-500/30 border border-green-400/50'
                        : video.locked
                          ? 'bg-white/10 border border-white/20'
                          : 'bg-purple-500/30 border border-purple-400/50'
                    }`}>
                      {video.isWatched
                        ? <FiCheckCircle className="text-green-400" size={20} />
                        : video.locked
                          ? <FiLock className="text-purple-300" size={16} />
                          : <span className="text-purple-200 font-bold text-sm">{idx + 1}</span>
                      }
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-white font-semibold text-sm leading-tight">{video.title}</h3>
                        <div className="flex gap-1.5 shrink-0">
                          {video.hasCheckpoint && (
                            <span className="text-xs bg-purple-500/30 text-purple-200 border border-purple-400/30 rounded-full px-2 py-0.5">
                              Quiz
                            </span>
                          )}
                          {video.isRequired && (
                            <span className="text-xs bg-orange-500/30 text-orange-300 border border-orange-400/30 rounded-full px-2 py-0.5">
                              Required
                            </span>
                          )}
                        </div>
                      </div>
                      {video.description && (
                        <p className="text-purple-300 text-xs mt-1 line-clamp-2">{video.description}</p>
                      )}
                      <div className="flex items-center gap-3 mt-2">
                        <span className="flex items-center gap-1 text-purple-300 text-xs">
                          <FiClock size={10} />
                          {formatDuration(video.durationSeconds)}
                        </span>
                        <span className="flex items-center gap-1 text-purple-300 text-xs">
                          <FiYoutube size={10} />
                          YouTube
                        </span>
                        {watchTimers[video._id] && !video.isWatched && (
                          <span className="text-yellow-300 text-xs">
                            Watched: {formatWatchTime(video._id)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Watch Button */}
                  {video.locked ? (
                    <div className="mt-3 w-full py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold bg-white/5 border border-white/10 text-purple-300">
                      <FiLock size={14} /> Complete the previous video first
                    </div>
                  ) : (
                    <button
                      onClick={() => setActiveVideo(activeVideo === video._id ? null : video._id)}
                      className={`mt-3 w-full py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold transition-all duration-300 ${video.isWatched
                          ? 'bg-green-500/20 border border-green-400/30 text-green-300 hover:bg-green-500/30'
                          : 'bg-gradient-to-r from-purple-600 to-blue-600 text-white hover:opacity-90 shadow-lg shadow-purple-900/50'
                        }`}
                    >
                      {video.isWatched ? (
                        <><FiCheckCircle size={16} /> Watched — Rewatch</>
                      ) : (
                        <><FiPlay size={16} /> Watch Video</>
                      )}
                    </button>
                  )}
                </div>

                {/* Embedded Video Player */}
                {!video.locked && activeVideo === video._id && (
                  <div className="border-t border-white/20">
                    <div className="relative" style={{ paddingBottom: '56.25%' }}>
                      {video.videoUrl?.includes('youtube.com') || video.videoUrl?.includes('youtu.be') ? (
                        <iframe
                          src={getYouTubeEmbedUrl(video.videoUrl)}
                          className="absolute inset-0 w-full h-full"
                          frameBorder="0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                          title={video.title}
                          onLoad={() => handleVideoPlay(video)}
                        />
                      ) : (
                        <video
                          src={video.videoUrl}
                          controls
                          className="absolute inset-0 w-full h-full object-cover"
                          onPlay={() => handleVideoPlay(video)}
                          onEnded={() => handleMarkWatched(video._id, video.durationSeconds || 300, true)}
                        />
                      )}
                    </div>
                    {!video.isWatched && (
                      <div className="p-3 flex gap-2">
                        <button
                          onClick={() => handleMarkWatched(video._id, watchTimers[video._id] || video.durationSeconds || 300, true)}
                          className="flex-1 py-2 bg-green-500/20 border border-green-400/30 text-green-300 rounded-xl text-sm font-semibold hover:bg-green-500/30 transition-colors"
                        >
                          ✅ Mark as Watched
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Checkpoint quiz — shown right after this video, before the next one unlocks */}
              {checkpointVideoId === video._id && (
                <CheckpointQuiz videoId={video._id} onComplete={handleCheckpointComplete} />
              )}
            </React.Fragment>
          ))}
        </div>

        {/* Take Test CTA */}
        <div className="mt-6">
          {canTakeTest ? (
            <button
              onClick={() => navigate('/vendor/training/test')}
              className="w-full py-4 rounded-2xl font-bold text-white text-lg flex items-center justify-center gap-3 transition-all duration-300 hover:opacity-90 hover:-translate-y-1 shadow-2xl"
              style={{ background: 'linear-gradient(135deg, #a855f7, #3b82f6)' }}
            >
              <FiAward size={22} />
              Start Certification Test
              <FiArrowRight size={22} />
            </button>
          ) : (
            <div className="w-full py-4 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center gap-3">
              <FiLock className="text-purple-300" size={20} />
              <div className="text-left">
                <p className="text-white font-semibold">Test Locked</p>
                <p className="text-purple-300 text-xs">Watch all required videos (and any checkpoint quizzes) to unlock the test</p>
              </div>
            </div>
          )}
        </div>

        {/* Already completed */}
        {status?.training?.status === 'completed' && (
          <div className="mt-4 p-4 bg-green-500/20 border border-green-400/30 rounded-2xl text-center">
            <FiCheckCircle className="text-green-400 mx-auto mb-2" size={28} />
            <p className="text-green-200 font-semibold">Training Completed!</p>
            <p className="text-green-300 text-sm mt-1">
              Score: {status.trainingScore}% — Level {status.currentLevel}
            </p>
            <p className="text-green-300 text-xs mt-1">Awaiting admin approval to go live.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default TrainingPage;
