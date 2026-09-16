import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FiPlay, FiPause, FiCheckCircle, FiClock, FiLock, FiArrowRight,
  FiYoutube, FiBookOpen, FiAward, FiAlertCircle, FiVideo, FiHelpCircle
} from 'react-icons/fi';
import { getTrainingVideos, markVideoWatched, getTrainingStatus } from '../../../../services/trainingService';
import CheckpointQuiz from '../../components/training/CheckpointQuiz';

// Loaded once and shared across every video on the page — the YouTube IFrame API attaches a
// single global `window.YT` object regardless of how many players use it.
let youTubeApiPromise = null;
const loadYouTubeApi = () => {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (youTubeApiPromise) return youTubeApiPromise;
  youTubeApiPromise = new Promise((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      resolve(window.YT);
    };
    if (!document.getElementById('youtube-iframe-api')) {
      const tag = document.createElement('script');
      tag.id = 'youtube-iframe-api';
      tag.src = 'https://www.youtube.com/iframe_api';
      document.body.appendChild(tag);
    }
  });
  return youTubeApiPromise;
};

const extractYouTubeId = (videoUrl) => {
  if (!videoUrl) return '';
  return videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be')
    ? videoUrl.split(/[?&=/]/).filter((s) => s.length === 11)[0]
    : videoUrl;
};

const isYouTubeVideo = (video) => video.videoUrl?.includes('youtube.com') || video.videoUrl?.includes('youtu.be');

const BRAND = '#B33A35';
const BRAND_LIGHT = '#B33A3512';
const BRAND_BORDER = '#B33A3530';

const TrainingPage = () => {
  const navigate = useNavigate();
  const [videos, setVideos] = useState([]);
  const [status, setStatus] = useState(null);
  const [canTakeTest, setCanTakeTest] = useState(false);
  const [hasStandaloneTest, setHasStandaloneTest] = useState(false);
  const [zoneNotAssigned, setZoneNotAssigned] = useState(false);
  const [hasNewVideo, setHasNewVideo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeVideo, setActiveVideo] = useState(null);
  const [isYtPlaying, setIsYtPlaying] = useState(false);
  const [checkpointVideoId, setCheckpointVideoId] = useState(null);
  const [watchTimers, setWatchTimers] = useState({});

  const maxWatchedRef = useRef({});
  const markedRef = useRef({});
  const ytPlayersRef = useRef({});
  const pollIntervalRef = useRef(null);
  const nativeVideoRef = useRef(null);

  useEffect(() => {
    loadData();
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      Object.values(ytPlayersRef.current).forEach((p) => { try { p.destroy(); } catch (e) { /* already gone */ } });
    };
  }, []);

  useEffect(() => {
    if (checkpointVideoId) {
      setTimeout(() => {
        const el = document.getElementById(`checkpoint-${checkpointVideoId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
    }
  }, [checkpointVideoId]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [videosRes, statusRes] = await Promise.all([
        getTrainingVideos(),
        getTrainingStatus()
      ]);
      setVideos(videosRes.data || []);
      setCanTakeTest(!!videosRes.canTakeTest);
      setHasStandaloneTest(!!videosRes.hasStandaloneTest);
      setZoneNotAssigned(!!videosRes.zoneNotAssigned);
      setHasNewVideo(!!videosRes.hasNewVideo);
      setStatus(statusRes.data);
    } catch (err) {
      toast.error('Failed to load training content');
    } finally {
      setLoading(false);
    }
  };

  const getRequiredSeconds = (video) => (video.minWatchSeconds != null ? video.minWatchSeconds : video.durationSeconds) || 0;

  const stopTracking = (videoId) => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    const player = ytPlayersRef.current[videoId];
    if (player) {
      try { player.destroy(); } catch (e) { /* already gone */ }
      delete ytPlayersRef.current[videoId];
    }
  };

  const handleMarkWatched = async (videoId, watchedSeconds, fullyWatched) => {
    try {
      const res = await markVideoWatched(videoId, watchedSeconds, fullyWatched);
      if (res.success) {
        setVideos(prev => prev.map(v =>
          v._id === videoId ? { ...v, isWatched: !!res.data.fullyWatched } : v
        ));
        setCanTakeTest(!!res.data.canTakeTest);
        if (res.data.fullyWatched) {
          toast.success('✅ Video completed!');
          stopTracking(videoId);
          setActiveVideo(null);
          if (res.data.hasCheckpoint && !res.data.checkpointDone) {
            setCheckpointVideoId(videoId);
          } else {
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

  const pollYouTubeProgress = (video) => {
    const player = ytPlayersRef.current[video._id];
    if (!player || typeof player.getCurrentTime !== 'function') return;
    let current;
    try { current = player.getCurrentTime(); } catch (e) { return; }
    const prevMax = maxWatchedRef.current[video._id] || 0;

    if (current > prevMax + 2.5) {
      player.seekTo(prevMax, true);
    } else if (current > prevMax) {
      maxWatchedRef.current[video._id] = current;
    }

    const watched = Math.floor(maxWatchedRef.current[video._id] || 0);
    setWatchTimers(prev => (prev[video._id] === watched ? prev : { ...prev, [video._id]: watched }));

    const required = getRequiredSeconds(video);
    if ((watched >= required || (required > 1 && watched >= required - 1.5)) && !markedRef.current[video._id]) {
      markedRef.current[video._id] = true;
      handleMarkWatched(video._id, Math.max(watched, required), true);
    }
  };

  const startYouTubePlayer = async (video) => {
    await loadYouTubeApi();
    if (!maxWatchedRef.current[video._id]) maxWatchedRef.current[video._id] = 0;
    const containerId = `yt-player-${video._id}`;
    if (!document.getElementById(containerId)) return;

    const player = new window.YT.Player(containerId, {
      videoId: extractYouTubeId(video.videoUrl),
      playerVars: {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        rel: 0,
        modestbranding: 1,
        fs: 0,
        iv_load_policy: 3,
        playsinline: 1
      },
      events: {
        onReady: (e) => { try { e.target.playVideo(); } catch (err) { /* ignore */ } },
        onStateChange: (e) => {
          setIsYtPlaying(e.data === window.YT.PlayerState.PLAYING);
          if (e.data === (window.YT?.PlayerState?.ENDED ?? 0)) {
            const required = getRequiredSeconds(video);
            const watched = Math.floor(maxWatchedRef.current[video._id] || 0);
            if (!markedRef.current[video._id]) {
              markedRef.current[video._id] = true;
              handleMarkWatched(video._id, Math.max(watched, required), true);
            }
          }
        }
      }
    });
    ytPlayersRef.current[video._id] = player;
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    pollIntervalRef.current = setInterval(() => pollYouTubeProgress(video), 1000);
  };

  const handleVideoToggle = (video) => {
    if (activeVideo === video._id) {
      stopTracking(video._id);
      setActiveVideo(null);
      return;
    }
    if (activeVideo) stopTracking(activeVideo);
    setActiveVideo(video._id);
    setIsYtPlaying(false);
    if (isYouTubeVideo(video)) {
      setTimeout(() => startYouTubePlayer(video), 0);
    }
  };

  const toggleYtPlayback = (videoId) => {
    const player = ytPlayersRef.current[videoId];
    if (!player) return;
    if (isYtPlaying) player.pauseVideo();
    else player.playVideo();
  };

  const handleNativeTimeUpdate = (video, el) => {
    const prevMax = maxWatchedRef.current[video._id] || 0;
    if (el.currentTime > prevMax) {
      maxWatchedRef.current[video._id] = el.currentTime;
    }
    const watched = Math.floor(maxWatchedRef.current[video._id] || 0);
    setWatchTimers(prev => (prev[video._id] === watched ? prev : { ...prev, [video._id]: watched }));

    const required = getRequiredSeconds(video);
    const isAtEnd = el.ended || (el.duration > 0 && el.currentTime >= el.duration - 1);
    if ((watched >= required || isAtEnd || (required > 1 && watched >= required - 1.5)) && !markedRef.current[video._id]) {
      markedRef.current[video._id] = true;
      handleMarkWatched(video._id, Math.max(watched, required), true);
    }
  };

  const handleNativeSeeking = (video, el) => {
    const prevMax = maxWatchedRef.current[video._id] || 0;
    if (el.currentTime > prevMax + 1) {
      el.currentTime = prevMax;
    }
  };

  const handleCheckpointComplete = (data) => {
    setCheckpointVideoId(null);
    setActiveVideo(null);
    if (data?.trainingCompleted) {
      toast.success('🎉 All training completed! Your dashboard is now unlocked.');
    }
    loadData();
  };

  const watchedRequired = videos.filter(v => v.isRequired && v.isWatched).length;
  const totalRequired = videos.filter(v => v.isRequired).length;
  const progress = totalRequired > 0 ? Math.round((watchedRequired / totalRequired) * 100) : 0;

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
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="text-center">
          <div className="w-14 h-14 border-4 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: `${BRAND} transparent ${BRAND} ${BRAND}` }} />
          <p className="text-gray-500 text-sm font-medium">Loading training content...</p>
        </div>
      </div>
    );
  }

  if (zoneNotAssigned) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6 bg-white">
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ backgroundColor: '#FEF3C7', border: '1px solid #FCD34D' }}>
            <FiAlertCircle className="text-amber-500" size={28} />
          </div>
          <h2 className="text-gray-800 text-lg font-bold mb-2">Zone Not Assigned Yet</h2>
          <p className="text-gray-500 text-sm leading-relaxed">
            Your training videos are chosen based on your service zone, and that hasn't been assigned to your account yet. Please wait for the Doormeets admin team to assign your zone, or contact support if this takes too long.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-8 bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-100 px-4 pt-4 pb-5 shadow-sm">
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: BRAND_LIGHT }}>
              <FiBookOpen style={{ color: BRAND }} size={20} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-gray-900">Vendor Training</h1>
              <p className="text-xs text-gray-500">Complete training to unlock your dashboard</p>
            </div>
          </div>

          {hasNewVideo && (
            <div className="mb-4 flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">
              <FiAlertCircle className="text-amber-500 flex-shrink-0 mt-0.5" size={16} />
              <p className="text-amber-700 text-xs leading-relaxed">
                A new training video has been added since you last completed training. Please watch it to stay eligible for bookings.
              </p>
            </div>
          )}

          {/* Progress bar */}
          <div className="bg-white rounded-lg border border-gray-100 p-3 shadow-sm">
            <div className="flex justify-between items-center mb-2">
              <span className="text-gray-700 font-semibold text-xs">Progress</span>
              <span className="text-gray-400 text-xs">{watchedRequired}/{totalRequired} required videos</span>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-2">
              <div
                className="h-2 rounded-full transition-all duration-700"
                style={{ width: `${progress}%`, backgroundColor: BRAND }}
              />
            </div>
            <p className="text-gray-400 text-[10px] mt-1.5">{progress}% Complete</p>
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 pt-4">
        {/* Status Banner - Failed */}
        {status?.training?.status === 'failed' && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3">
            <FiAlertCircle className="text-red-500 flex-shrink-0 mt-0.5" size={18} />
            <div>
              <p className="text-red-700 font-semibold text-sm">Previous attempt failed</p>
              {status.nextAttemptAt && (
                <p className="text-red-500 text-xs mt-0.5">
                  Next retake allowed: {new Date(status.nextAttemptAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Video Cards */}
        <div className="space-y-3">
          {videos.map((video, idx) => {
            const required = getRequiredSeconds(video);
            const watchedSoFar = watchTimers[video._id] || 0;
            const remaining = Math.max(0, required - watchedSoFar);
            return (
              <React.Fragment key={video._id}>
                <div
                  className={`bg-white border rounded-lg overflow-hidden transition-all duration-300 shadow-sm ${
                    video.locked ? 'border-gray-100 opacity-60' : 'border-gray-200'
                  }`}
                >
                  {/* Video Header */}
                  <div className="p-4">
                    <div className="flex items-start gap-3">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                        video.isWatched
                          ? 'bg-blue-50 border border-blue-200'
                          : video.locked
                            ? 'bg-gray-50 border border-gray-200'
                            : 'border'
                      }`}
                        style={!video.isWatched && !video.locked ? { backgroundColor: BRAND_LIGHT, borderColor: BRAND_BORDER } : {}}
                      >
                        {video.isWatched
                          ? <FiCheckCircle className="text-[#01245d]" size={18} />
                          : video.locked
                            ? <FiLock className="text-gray-400" size={15} />
                            : <span className="font-bold text-sm" style={{ color: BRAND }}>{idx + 1}</span>
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-gray-800 font-semibold text-sm leading-tight">{video.title}</h3>
                          <div className="flex gap-1.5 shrink-0">
                            {video.hasCheckpoint && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border" style={{ backgroundColor: BRAND_LIGHT, color: BRAND, borderColor: BRAND_BORDER }}>
                                Quiz
                              </span>
                            )}
                            {video.isRequired && (
                              <span className="text-[10px] font-semibold bg-orange-50 text-orange-600 border border-orange-200 rounded-full px-2 py-0.5">
                                Required
                              </span>
                            )}
                          </div>
                        </div>
                        {video.description && (
                          <p className="text-gray-400 text-xs mt-1 line-clamp-2">{video.description}</p>
                        )}
                        <div className="flex items-center gap-3 mt-2">
                          <span className="flex items-center gap-1 text-gray-400 text-xs">
                            <FiClock size={10} />
                            {formatDuration(video.durationSeconds)}
                          </span>
                          {isYouTubeVideo(video) ? (
                            <span className="flex items-center gap-1 text-gray-400 text-xs">
                              <FiYoutube size={10} />
                              YouTube
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-gray-400 text-xs">
                              <FiVideo size={10} />
                              Video
                            </span>
                          )}
                          {!video.isWatched && watchTimers[video._id] != null && (
                            <span className="text-xs font-medium" style={{ color: BRAND }}>
                              Watched: {formatWatchTime(video._id)} / {formatDuration(required)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Watch Button */}
                    {video.locked ? (
                      <div className="mt-3 w-full py-2.5 rounded-lg flex items-center justify-center gap-2 text-xs font-semibold bg-gray-50 border border-gray-200 text-gray-400">
                        <FiLock size={13} /> Complete the previous video first
                      </div>
                    ) : (
                      <button
                        onClick={() => handleVideoToggle(video)}
                        className="mt-3 w-full py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm font-semibold transition-all duration-200"
                        style={video.isWatched
                          ? { backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', color: '#01245d' }
                          : { backgroundColor: BRAND, color: '#fff' }
                        }
                      >
                        {video.isWatched ? (
                          <><FiCheckCircle size={15} className="text-[#01245d]" /> Watched — Rewatch</>
                        ) : (
                          <><FiPlay size={15} /> Watch Video</>
                        )}
                      </button>
                    )}

                    {/* Checkpoint quiz trigger */}
                    {!video.locked && (video.isWatched || (watchTimers[video._id] != null && watchTimers[video._id] >= required - 1.5)) && video.hasCheckpoint && !video.checkpointDone && (
                      <button
                        onClick={() => {
                          setActiveVideo(null);
                          setCheckpointVideoId(video._id);
                        }}
                        className="mt-2 w-full py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm font-semibold border transition-colors cursor-pointer shadow-xs"
                        style={{ backgroundColor: BRAND_LIGHT, borderColor: BRAND_BORDER, color: BRAND }}
                      >
                        <FiHelpCircle size={15} /> Complete Checkpoint Quiz
                      </button>
                    )}
                  </div>

                  {/* Embedded Video Player */}
                  {!video.locked && activeVideo === video._id && (
                    <div className="border-t border-gray-100">
                      <div className="relative" style={{ paddingBottom: '56.25%' }}>
                        {isYouTubeVideo(video) ? (
                          <>
                            <div id={`yt-player-${video._id}`} className="absolute inset-0 w-full h-full" />
                            {!video.isWatched && (
                              <button
                                onClick={() => toggleYtPlayback(video._id)}
                                className="absolute bottom-3 right-3 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 border border-white/30 flex items-center justify-center text-white transition-colors"
                                aria-label={isYtPlaying ? 'Pause' : 'Play'}
                              >
                                {isYtPlaying ? <FiPause size={16} /> : <FiPlay size={16} />}
                              </button>
                            )}
                          </>
                        ) : (
                          <video
                            ref={nativeVideoRef}
                            src={video.videoUrl}
                            autoPlay
                            playsInline
                            controlsList="nodownload noplaybackrate"
                            className="absolute inset-0 w-full h-full object-cover"
                            onTimeUpdate={(e) => handleNativeTimeUpdate(video, e.currentTarget)}
                            onSeeking={(e) => handleNativeSeeking(video, e.currentTarget)}
                            onEnded={() => {
                              const required = getRequiredSeconds(video);
                              if (!markedRef.current[video._id]) {
                                markedRef.current[video._id] = true;
                                handleMarkWatched(video._id, Math.max(Math.floor(maxWatchedRef.current[video._id] || 0), required), true);
                              }
                            }}
                          />
                        )}
                      </div>
                      {!video.isWatched && (
                        <div className="px-4 py-2.5 text-center bg-gray-50 border-t border-gray-100">
                          <p className="text-gray-500 text-xs font-medium">
                            {remaining > 0
                              ? `Keep watching — ${formatDuration(remaining)} more required`
                              : 'Finishing up…'}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Checkpoint quiz */}
                {checkpointVideoId === video._id && (
                  <div id={`checkpoint-${video._id}`} className="mt-3">
                    <CheckpointQuiz videoId={video._id} onComplete={handleCheckpointComplete} />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Dynamic Training Status / CTA Area */}
        {status?.training?.status === 'completed' ? (
          <div className="mt-6 p-5 bg-blue-50 border border-blue-200 rounded-xl text-center shadow-xs">
            <FiCheckCircle className="text-[#01245d] mx-auto mb-2" size={32} />
            <p className="font-bold text-base" style={{ color: '#01245d' }}>Training Completed! 🎉</p>
            <p className="text-sm mt-1" style={{ color: '#01245d' }}>
              Score: {status.trainingScore ?? 100}% — Level {status.currentLevel || 'L1'}
            </p>
            <p className="text-xs mt-1 text-gray-500">Your training is completed and your dashboard is fully active.</p>
            <button
              onClick={() => navigate('/vendor/dashboard')}
              className="mt-4 w-full py-3 rounded-lg font-bold text-white text-sm flex items-center justify-center gap-2 transition-all duration-200 hover:opacity-90 active:scale-98 shadow-md"
              style={{ backgroundColor: BRAND }}
            >
              Go to Dashboard <FiArrowRight size={16} />
            </button>
          </div>
        ) : canTakeTest ? (
          <div className="mt-6">
            {hasStandaloneTest ? (
              <button
                onClick={() => navigate('/vendor/training/test')}
                className="w-full py-3 rounded-lg font-bold text-white text-sm flex items-center justify-center gap-2 transition-all duration-200 hover:opacity-90 active:scale-98 shadow-md"
                style={{ backgroundColor: BRAND }}
              >
                <FiAward size={20} />
                Start Final Certification Test
                <FiArrowRight size={20} />
              </button>
            ) : (
              <div className="p-5 bg-blue-50 border border-blue-200 rounded-xl text-center shadow-xs">
                <FiCheckCircle className="text-[#01245d] mx-auto mb-2" size={32} />
                <p className="font-bold text-base" style={{ color: '#01245d' }}>All Training Videos & Quizzes Completed! 🎉</p>
                <p className="text-xs mt-1 text-gray-500">You have successfully watched all required videos and completed their checkpoint quizzes.</p>
                <button
                  onClick={() => navigate('/vendor/dashboard')}
                  className="mt-4 w-full py-3 rounded-lg font-bold text-white text-sm flex items-center justify-center gap-2 transition-all duration-200 hover:opacity-90 active:scale-98 shadow-md"
                  style={{ backgroundColor: BRAND }}
                >
                  Go to Dashboard <FiArrowRight size={16} />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6 w-full py-4 rounded-lg bg-white border border-gray-200 flex items-center justify-center gap-3 shadow-sm">
            <FiLock className="text-gray-400" size={18} />
            <div className="text-left">
              <p className="text-gray-700 font-semibold text-sm">Training In Progress</p>
              <p className="text-gray-400 text-xs">Watch all required videos (and complete video quizzes) to unlock your dashboard</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TrainingPage;
