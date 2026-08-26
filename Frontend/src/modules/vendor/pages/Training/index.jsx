import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FiPlay, FiPause, FiCheckCircle, FiClock, FiLock, FiArrowRight,
  FiYoutube, FiBookOpen, FiAward, FiAlertCircle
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

const TrainingPage = () => {
  const navigate = useNavigate();
  const [videos, setVideos] = useState([]);
  const [status, setStatus] = useState(null);
  const [canTakeTest, setCanTakeTest] = useState(false);
  const [zoneNotAssigned, setZoneNotAssigned] = useState(false);
  const [hasNewVideo, setHasNewVideo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeVideo, setActiveVideo] = useState(null);
  const [isYtPlaying, setIsYtPlaying] = useState(false);
  // Video whose checkpoint quiz is currently being shown (set right after that video is
  // fully watched, if it has one) — sequential: the next video stays locked until this closes.
  const [checkpointVideoId, setCheckpointVideoId] = useState(null);
  const [watchTimers, setWatchTimers] = useState({});

  // Furthest position each video has legitimately reached via real playback — the only thing
  // that ever counts as "watched" progress. Seeking/fast-forwarding past this gets snapped back,
  // so this can only advance at real-time pace while the video is actually playing.
  const maxWatchedRef = useRef({});
  const markedRef = useRef({}); // guards against re-firing handleMarkWatched for the same video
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

  // Polls the real YouTube playhead once a second. Any forward jump bigger than normal playback
  // drift (buffering etc.) is treated as a seek attempt and snapped straight back — this is what
  // actually makes fast-forwarding impossible, not just hiding the seek bar.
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
    if (watched >= required && !markedRef.current[video._id]) {
      markedRef.current[video._id] = true;
      handleMarkWatched(video._id, watched, true);
    }
  };

  const startYouTubePlayer = async (video) => {
    await loadYouTubeApi();
    if (!maxWatchedRef.current[video._id]) maxWatchedRef.current[video._id] = 0;
    const containerId = `yt-player-${video._id}`;
    if (!document.getElementById(containerId)) return; // switched away before API resolved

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
      // Container div renders on this tick; player attaches on the next.
      setTimeout(() => startYouTubePlayer(video), 0);
    }
  };

  const toggleYtPlayback = (videoId) => {
    const player = ytPlayersRef.current[videoId];
    if (!player) return;
    if (isYtPlaying) player.pauseVideo();
    else player.playVideo();
  };

  // Native <video> tag path (non-YouTube uploads). Controls are hidden so there's no scrubber to
  // drag; onSeeking snaps any programmatic/keyboard seek attempt straight back to the furthest
  // point actually reached.
  const handleNativeTimeUpdate = (video, el) => {
    const prevMax = maxWatchedRef.current[video._id] || 0;
    if (el.currentTime > prevMax) {
      maxWatchedRef.current[video._id] = el.currentTime;
    }
    const watched = Math.floor(maxWatchedRef.current[video._id] || 0);
    setWatchTimers(prev => (prev[video._id] === watched ? prev : { ...prev, [video._id]: watched }));

    const required = getRequiredSeconds(video);
    if (watched >= required && !markedRef.current[video._id]) {
      markedRef.current[video._id] = true;
      handleMarkWatched(video._id, watched, true);
    }
  };

  const handleNativeSeeking = (video, el) => {
    const prevMax = maxWatchedRef.current[video._id] || 0;
    if (el.currentTime > prevMax + 1) {
      el.currentTime = prevMax;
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

          {hasNewVideo && (
            <div className="mt-4 flex items-center gap-3 bg-amber-500/15 border border-amber-400/30 rounded-xl px-4 py-3">
              <FiAlertCircle className="text-amber-400 flex-shrink-0" size={20} />
              <p className="text-amber-100 text-sm">
                A training video has been added or updated since you last completed training. Please watch it to stay eligible for bookings.
              </p>
            </div>
          )}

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
          {videos.map((video, idx) => {
            const required = getRequiredSeconds(video);
            const watchedSoFar = watchTimers[video._id] || 0;
            const remaining = Math.max(0, required - watchedSoFar);
            return (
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
                        {!video.isWatched && watchTimers[video._id] != null && (
                          <span className="text-yellow-300 text-xs">
                            Watched: {formatWatchTime(video._id)} / {formatDuration(required)}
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
                      onClick={() => handleVideoToggle(video)}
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

                  {/* Video watched but its checkpoint quiz was never submitted (e.g. closed the
                      popup instead of answering it) — the test stays locked until it's done, and
                      this is otherwise the only way back to it since the quiz only auto-opens
                      once, right after the video first finishes. */}
                  {!video.locked && video.isWatched && video.hasCheckpoint && !video.checkpointDone && (
                    <button
                      onClick={() => setCheckpointVideoId(video._id)}
                      className="mt-2 w-full py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold bg-purple-500/20 border border-purple-400/30 text-purple-200 hover:bg-purple-500/30 transition-colors"
                    >
                      Complete Checkpoint Quiz
                    </button>
                  )}
                </div>

                {/* Embedded Video Player — no seek bar, no skip. Watching is tracked from the
                    real playhead only; seeking forward gets snapped straight back. */}
                {!video.locked && activeVideo === video._id && (
                  <div className="border-t border-white/20">
                    <div className="relative" style={{ paddingBottom: '56.25%' }}>
                      {isYouTubeVideo(video) ? (
                        <>
                          <div id={`yt-player-${video._id}`} className="absolute inset-0 w-full h-full" />
                          {!video.isWatched && (
                            <button
                              onClick={() => toggleYtPlayback(video._id)}
                              className="absolute bottom-3 right-3 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 border border-white/30 flex items-center justify-center text-white transition-colors"
                              aria-label={isYtPlaying ? 'Pause' : 'Play'}
                            >
                              {isYtPlaying ? <FiPause size={18} /> : <FiPlay size={18} />}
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
                        />
                      )}
                    </div>
                    {!video.isWatched && (
                      <div className="px-4 py-3 text-center">
                        <p className="text-purple-200 text-xs font-medium">
                          {remaining > 0
                            ? `Keep watching — ${formatDuration(remaining)} more required`
                            : 'Finishing up…'}
                        </p>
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
            );
          })}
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
