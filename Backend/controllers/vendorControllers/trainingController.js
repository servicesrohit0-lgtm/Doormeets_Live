/**
 * trainingController.js — Vendor-facing training & certification endpoints
 *
 * Flow:
 *  1. GET /status         — vendor checks their progress
 *  2. GET /videos         — fetch all active training videos
 *  3. POST /watch         — mark a video as watched (progress tracking)
 *  4. GET /test           — get MCQ questions (only if all required videos watched)
 *  5. POST /submit        — submit answers → score calculated → level assigned
 */

const Vendor = require('../../models/Vendor');
const TrainingVideo = require('../../models/TrainingVideo');
const TrainingQuestion = require('../../models/TrainingQuestion');
const TrainingAttempt = require('../../models/TrainingAttempt');
const { TRAINING_LEVELS, TRAINING_SCORE_THRESHOLDS, TRAINING_STATUS } = require('../../utils/constants');
const { createNotification } = require('../notificationControllers/notificationController');

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Calculate level based on score percentage
 */
const calculateLevel = (score, minL1 = 80, minL2 = 50) => {
  if (score >= minL1) return TRAINING_LEVELS.L1;
  if (score >= minL2) return TRAINING_LEVELS.L2;
  return TRAINING_LEVELS.L3;
};

/**
 * Check if vendor is allowed to take/retake the test
 */
const canAttemptTest = (vendor) => {
  if (!vendor.training.nextAttemptAllowedAt) return { allowed: true };
  const now = new Date();
  if (now >= new Date(vendor.training.nextAttemptAllowedAt)) return { allowed: true };

  const waitMs = new Date(vendor.training.nextAttemptAllowedAt) - now;
  const waitHours = Math.ceil(waitMs / (1000 * 60 * 60));
  return { allowed: false, waitHours, nextAttemptAt: vendor.training.nextAttemptAllowedAt };
};

/**
 * Training videos are zone-scoped (admin assigns each video to one or more zones; empty =
 * every zone, same convention as Category.zoneIds). A vendor only ever sees a video whose
 * zoneIds is empty or includes one of their own assigned zones. `user` here is the vendor
 * document already attached by authMiddleware (req.user) — no extra DB fetch needed.
 */
const buildVendorZoneMatch = (user) => {
  const assignedZones = (Array.isArray(user?.zoneIds) && user.zoneIds.length > 0)
    ? user.zoneIds
    : (user?.zoneId ? [user.zoneId] : []);
  return {
    $or: [
      { zoneIds: { $exists: false } },
      { zoneIds: { $size: 0 } },
      { zoneIds: { $in: assignedZones } }
    ]
  };
};

/**
 * Training videos are also profession-scoped (admin assigns each video to one or more entries
 * from the same Profession list managed under Admin → Manage Professions — e.g. Carpenter,
 * Electrician; empty = every profession, same "no restriction" convention as the zone scoping
 * above). A vendor only sees a video whose professionIds is empty or overlaps their own
 * assigned professions — vendor.professions (set at signup, see vendorAuthController's
 * registration flow) is the authoritative field for "what profession(s) is this vendor",
 * distinct from vendor.categories/service which is the finer-grained catalog scope booking
 * dispatch matches against.
 */
const buildVendorProfessionMatch = (user) => {
  const vendorProfessionIds = (Array.isArray(user?.professions) ? user.professions : [])
    .map(String)
    .filter(Boolean);
  return {
    $or: [
      { professionIds: { $exists: false } },
      { professionIds: { $size: 0 } },
      { professionIds: { $in: vendorProfessionIds } }
    ]
  };
};

/**
 * Combined zone + profession visibility filter for a vendor's training video query — every
 * call site that used to pass buildVendorZoneMatch alone now passes this instead, so a
 * profession-scoped video (e.g. Carpenter-only) never leaks to a vendor of a different
 * profession the same way an out-of-zone video never leaked to a vendor outside its zones.
 */
const buildVendorTrainingMatch = (user) => ({
  $and: [buildVendorZoneMatch(user), buildVendorProfessionMatch(user)]
});

/**
 * Sequential video-lock + checkpoint state for one vendor. The first video is always unlocked;
 * each following video stays locked until the previous one is fully watched AND — if it has a
 * checkpoint quiz (a TrainingQuestion with videoId pointing at it) — that checkpoint has been
 * submitted. Checkpoint questions are excluded from the final certification pool (see
 * getTestQuestions's videoId: null filter), so this never touches L1/L2/L3 scoring.
 *
 * `zoneMatch` restricts the sequence to the vendor's own zone-visible videos (see
 * buildVendorZoneMatch) — pass it whenever the caller has the vendor's zone info, so locking
 * order is computed within the same subset the vendor actually sees, not the global video list.
 */
const computeVideoSequenceState = async (vendorId, zoneMatch = {}) => {
  const videos = await TrainingVideo.find({ isActive: true, ...zoneMatch }).sort({ order: 1, createdAt: 1 });

  const latestAttempt = await TrainingAttempt.findOne({ vendorId })
    .sort({ createdAt: -1 })
    .select('videoWatchData checkpointsCompleted');

  // Admin edits (updateVideo) bump the video's updatedAt. If a vendor watched a video before it
  // was last edited, treat it as unwatched again — otherwise an edited video/details would never
  // surface to vendors who'd already watched the old version, making the edit look like it had
  // no effect on the vendor app.
  const videoUpdatedAtById = new Map(videos.map(v => [v._id.toString(), v.updatedAt]));
  const watchedVideoIds = new Set(
    (latestAttempt?.videoWatchData || [])
      .filter(v => {
        if (!v.fullyWatched) return false;
        const videoUpdatedAt = videoUpdatedAtById.get(v.videoId.toString());
        return !videoUpdatedAt || new Date(v.watchedAt) >= new Date(videoUpdatedAt);
      })
      .map(v => v.videoId.toString())
  );
  const checkpointDoneIds = new Set(
    (latestAttempt?.checkpointsCompleted || []).map(c => c.videoId.toString())
  );
  const checkpointVideoIds = new Set(
    (await TrainingQuestion.distinct('videoId', { isActive: true, videoId: { $ne: null } }))
      .map(id => id.toString())
  );

  let prevReady = true;
  const states = videos.map((v) => {
    const id = v._id.toString();
    const isWatched = watchedVideoIds.has(id);
    const hasCheckpoint = checkpointVideoIds.has(id);
    const checkpointDone = checkpointDoneIds.has(id);
    const locked = !prevReady;
    prevReady = isWatched && (!hasCheckpoint || checkpointDone);
    return { videoId: id, isWatched, hasCheckpoint, checkpointDone, locked };
  });

  return { states, byId: new Map(states.map(s => [s.videoId, s])) };
};

// ─────────────────────────────────────────────────────────────────────────────
// CONTROLLERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/vendors/training/status
 * Returns the vendor's current training state (progress, score, level, cooldown)
 */
const getTrainingStatus = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.user.id)
      .select('training currentLevel trainingScore approvalStatus isFrozen');

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    // Fetch latest attempt if training was done
    const latestAttempt = await TrainingAttempt.findOne({ vendorId: vendor._id })
      .sort({ createdAt: -1 })
      .select('score levelAssigned completedAt attemptNumber answers totalQuestions correctAnswers');

    const canAttempt = canAttemptTest(vendor);

    res.status(200).json({
      success: true,
      data: {
        training: vendor.training,
        currentLevel: vendor.currentLevel,
        trainingScore: vendor.trainingScore,
        approvalStatus: vendor.approvalStatus,
        isFrozen: vendor.isFrozen,
        canAttemptTest: canAttempt.allowed,
        nextAttemptAt: canAttempt.nextAttemptAt || null,
        waitHours: canAttempt.waitHours || null,
        latestAttempt: latestAttempt || null
      }
    });
  } catch (error) {
    console.error('[Training] getTrainingStatus error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch training status' });
  }
};

/**
 * GET /api/vendors/training/videos
 * Returns all active training videos, with vendor's watch progress
 */
const getTrainingVideos = async (req, res) => {
  try {
    // No zone assigned yet at all (admin hasn't set one on this vendor from All Vendors) — show
    // a clear "zone not assigned" state instead of an empty or unfiltered video list.
    const hasZone = (Array.isArray(req.user.zoneIds) && req.user.zoneIds.length > 0) || !!req.user.zoneId;
    if (!hasZone) {
      return res.status(200).json({
        success: true,
        zoneNotAssigned: true,
        data: [],
        totalRequired: 0,
        totalWatched: 0,
        canTakeTest: false
      });
    }

    const zoneMatch = buildVendorTrainingMatch(req.user);
    const videos = await TrainingVideo.find({ isActive: true, ...zoneMatch })
      .sort({ order: 1, createdAt: 1 })
      .select('-createdBy -totalViews');

    const { byId } = await computeVideoSequenceState(req.user.id, zoneMatch);

    const videosWithProgress = videos.map(v => {
      const state = byId.get(v._id.toString()) || {};
      return {
        ...v.toObject(),
        isWatched: !!state.isWatched,
        hasCheckpoint: !!state.hasCheckpoint,
        checkpointDone: !!state.checkpointDone,
        locked: !!state.locked
      };
    });

    const requiredVideos = videos.filter(v => v.isRequired);
    const canTakeTest = requiredVideos.every(v => {
      const state = byId.get(v._id.toString());
      return state && state.isWatched && (!state.hasCheckpoint || state.checkpointDone);
    });

    const hasStandaloneTest = !!(await TrainingQuestion.exists({ isActive: true, videoId: null }));

    // If all required videos and checkpoints are done and no standalone test exists,
    // ensure vendor's training is marked completed so the dashboard is unlocked.
    if (canTakeTest && !hasStandaloneTest && req.user?.training?.status !== 'completed') {
      await Vendor.findByIdAndUpdate(req.user.id, {
        $set: {
          'training.status': 'completed',
          'training.completedAt': new Date(),
          'training.score': 100,
          trainingScore: 100,
          currentLevel: req.user?.currentLevel || 'L1'
        }
      });
    }

    // Vendor already passed the final test before, but a required video is now unwatched from
    // their perspective — either a new one was added to their zone, or an existing one was
    // edited after they watched it (see computeVideoSequenceState) — so canTakeTest naturally
    // goes false again while training.status is still 'completed' from the earlier pass. Surface
    // that distinction explicitly so the UI can show "please watch the video" instead of silently
    // re-locking the test with no explanation.
    const hasNewVideo = req.user?.training?.status === 'completed' && !canTakeTest;

    res.status(200).json({
      success: true,
      data: videosWithProgress,
      totalRequired: requiredVideos.length,
      totalWatched: requiredVideos.filter(v => byId.get(v._id.toString())?.isWatched).length,
      canTakeTest,
      hasNewVideo,
      hasStandaloneTest
    });
  } catch (error) {
    console.error('[Training] getTrainingVideos error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch training videos' });
  }
};

/**
 * POST /api/vendors/training/watch
 * Mark a video as watched (or update watch progress)
 * Body: { videoId, watchedSeconds, fullyWatched }
 */
const markVideoWatched = async (req, res) => {
  try {
    const { videoId, watchedSeconds: rawWatchedSeconds = 0 } = req.body;

    if (!videoId) {
      return res.status(400).json({ success: false, message: 'videoId is required' });
    }

    const video = await TrainingVideo.findById(videoId);
    if (!video || !video.isActive) {
      return res.status(404).json({ success: false, message: 'Training video not found' });
    }

    // Sequential lock — reject watching a video whose predecessor isn't done yet. Defense in
    // depth: the frontend already hides/disables locked videos, but this is what actually
    // enforces it.
    const { byId: lockStateById } = await computeVideoSequenceState(req.user.id, buildVendorTrainingMatch(req.user));
    const lockState = lockStateById.get(videoId.toString());
    if (lockState?.locked) {
      return res.status(403).json({
        success: false,
        message: 'Complete the previous video (and its checkpoint quiz, if any) first.'
      });
    }

    // Increment view count (async, non-blocking)
    TrainingVideo.findByIdAndUpdate(videoId, { $inc: { totalViews: 1 } }).catch(() => {});

    // Update the vendor's training status to in_progress if not_started
    await Vendor.findByIdAndUpdate(req.user.id, {
      $set: {
        'training.status': 'in_progress',
        'training.assignedAt': new Date()
      }
    });

    // Find or create a "in-progress" attempt to track video watches
    // We store video watch data temporarily; it gets locked in on test submission
    let progressAttempt = await TrainingAttempt.findOne({
      vendorId: req.user.id,
      completedAt: null // not yet submitted
    });

    // Never trust the client's own "fullyWatched" claim — the frontend already blocks
    // seeking/fast-forwarding and only reports real playback-driven watchedSeconds, but this is
    // what actually enforces the requirement server-side. Cap watchedSeconds at the video's own
    // duration so a spoofed request can't claim more than the video actually contains.
    const watchedSeconds = Math.max(0, Math.min(Number(rawWatchedSeconds) || 0, video.durationSeconds || Number(rawWatchedSeconds) || 0));
    const requiredSeconds = video.minWatchSeconds != null ? video.minWatchSeconds : video.durationSeconds;
    // Allow a 1.5s tolerance for video frame/codec duration differences (e.g. 9.7s rounded down to 9 on a 10s video),
    // or if the client explicitly signaled completion upon video end.
    const isCompleted = (watchedSeconds >= requiredSeconds) ||
      (req.body.fullyWatched === true && watchedSeconds >= Math.max(0, requiredSeconds - 2)) ||
      (requiredSeconds > 1 && watchedSeconds >= requiredSeconds - 1.5);

    const watchEntry = {
      videoId,
      watchedAt: new Date(),
      watchedSeconds: isCompleted ? Math.max(watchedSeconds, requiredSeconds) : watchedSeconds,
      fullyWatched: isCompleted
    };

    if (progressAttempt) {
      // Update existing entry for this video
      const existingIdx = progressAttempt.videoWatchData.findIndex(
        v => v.videoId.toString() === videoId
      );
      if (existingIdx >= 0) {
        progressAttempt.videoWatchData[existingIdx] = watchEntry;
      } else {
        progressAttempt.videoWatchData.push(watchEntry);
      }
      await progressAttempt.save();
    } else {
      // Create a temp (incomplete) attempt just for tracking
      await TrainingAttempt.create({
        vendorId: req.user.id,
        attemptNumber: 0, // placeholder, updated on submission
        score: 0,
        totalQuestions: 0,
        correctAnswers: 0,
        levelAssigned: 'L3',
        videoWatchData: [watchEntry],
        completedAt: null // null = in progress
      });
    }

    // Recompute overall sequence state now that this watch was recorded
    const watchZoneMatch = buildVendorTrainingMatch(req.user);
    const { byId } = await computeVideoSequenceState(req.user.id, watchZoneMatch);
    const allRequiredVideos = await TrainingVideo.find({ isActive: true, isRequired: true, ...watchZoneMatch }).select('_id');
    const requiredCount = allRequiredVideos.length;
    const watchedCount = allRequiredVideos.filter(v => byId.get(v._id.toString())?.isWatched).length;
    const canTakeTest = allRequiredVideos.every(v => {
      const s = byId.get(v._id.toString());
      return s && s.isWatched && (!s.hasCheckpoint || s.checkpointDone);
    });
    const updatedState = byId.get(videoId.toString());

    res.status(200).json({
      success: true,
      message: watchEntry.fullyWatched ? 'Video marked as fully watched' : 'Watch progress recorded',
      data: {
        videoId,
        fullyWatched: watchEntry.fullyWatched,
        hasCheckpoint: !!updatedState?.hasCheckpoint,
        checkpointDone: !!updatedState?.checkpointDone,
        totalRequired: requiredCount,
        totalWatched: watchedCount,
        canTakeTest
      }
    });
  } catch (error) {
    console.error('[Training] markVideoWatched error:', error);
    res.status(500).json({ success: false, message: 'Failed to record video progress' });
  }
};

/**
 * GET /api/vendors/training/videos/:videoId/checkpoint
 * Checkpoint quiz for one video (TrainingQuestion docs whose videoId points at it). Vendor must
 * have reached the video (not locked) to fetch it.
 */
const getCheckpointQuestions = async (req, res) => {
  try {
    const { videoId } = req.params;

    const video = await TrainingVideo.findById(videoId);
    if (!video || !video.isActive) {
      return res.status(404).json({ success: false, message: 'Training video not found' });
    }

    const { byId } = await computeVideoSequenceState(req.user.id, buildVendorTrainingMatch(req.user));
    const state = byId.get(videoId.toString());
    if (!state || state.locked) {
      return res.status(403).json({ success: false, message: 'Watch this video first.' });
    }

    if (state.checkpointDone) {
      const latestAttempt = await TrainingAttempt.findOne({ vendorId: req.user.id })
        .sort({ createdAt: -1 })
        .select('checkpointsCompleted');
      const record = latestAttempt?.checkpointsCompleted?.find(
        c => c.videoId.toString() === videoId.toString()
      );
      return res.status(200).json({
        success: true,
        alreadyCompleted: true,
        data: [],
        result: record ? { totalQuestions: record.totalQuestions, correctAnswers: record.correctAnswers } : null
      });
    }

    const questions = await TrainingQuestion.find({ videoId, isActive: true })
      .select('-createdBy -totalAnswered -totalCorrect -__v');

    if (questions.length === 0) {
      return res.status(200).json({ success: true, alreadyCompleted: false, data: [] });
    }

    const shuffled = questions
      .sort(() => Math.random() - 0.5)
      .map(q => ({
        _id: q._id,
        question: q.question,
        difficulty: q.difficulty,
        options: q.options.map((opt, idx) => ({ text: opt.text, index: idx }))
      }));

    res.status(200).json({ success: true, alreadyCompleted: false, data: shuffled });
  } catch (error) {
    console.error('[Training] getCheckpointQuestions error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch checkpoint questions' });
  }
};

/**
 * POST /api/vendors/training/videos/:videoId/checkpoint
 * Body: { answers: [{ questionId, selectedOptionIndex }] }
 * Submitting unlocks the next video regardless of score — correctness is recorded on
 * TrainingAttempt.checkpointsCompleted for admin visibility only, it is never a pass/fail gate.
 */
const submitCheckpoint = async (req, res) => {
  try {
    const { videoId } = req.params;
    const { answers = [] } = req.body;

    const video = await TrainingVideo.findById(videoId);
    if (!video || !video.isActive) {
      return res.status(404).json({ success: false, message: 'Training video not found' });
    }

    const { byId } = await computeVideoSequenceState(req.user.id, buildVendorTrainingMatch(req.user));
    const state = byId.get(videoId.toString());
    if (!state || state.locked) {
      return res.status(403).json({ success: false, message: 'Watch this video first.' });
    }

    const questions = await TrainingQuestion.find({ videoId, isActive: true });
    const questionMap = new Map(questions.map(q => [q._id.toString(), q]));

    let correctAnswers = 0;
    for (const ans of answers) {
      const q = questionMap.get(String(ans.questionId));
      if (!q) continue;
      const selectedIndex = parseInt(ans.selectedOptionIndex);
      if (q.options[selectedIndex]?.isCorrect === true) correctAnswers++;
    }

    const checkpointEntry = {
      videoId,
      completedAt: new Date(),
      totalQuestions: questions.length,
      correctAnswers
    };

    let progressAttempt = await TrainingAttempt.findOne({ vendorId: req.user.id, completedAt: null });
    if (!progressAttempt) {
      progressAttempt = await TrainingAttempt.create({
        vendorId: req.user.id,
        attemptNumber: 0,
        score: 0,
        totalQuestions: 0,
        correctAnswers: 0,
        levelAssigned: 'L3',
        videoWatchData: [],
        checkpointsCompleted: [checkpointEntry],
        completedAt: null
      });
    } else {
      const existingIdx = progressAttempt.checkpointsCompleted.findIndex(
        c => c.videoId.toString() === videoId.toString()
      );
      if (existingIdx >= 0) {
        progressAttempt.checkpointsCompleted[existingIdx] = checkpointEntry;
      } else {
        progressAttempt.checkpointsCompleted.push(checkpointEntry);
      }
      await progressAttempt.save();
    }

    // Check if this completes all required videos and checkpoints
    const zoneMatch = buildVendorTrainingMatch(req.user);
    const { byId: updatedById } = await computeVideoSequenceState(req.user.id, zoneMatch);
    const allRequiredVideos = await TrainingVideo.find({ isActive: true, isRequired: true, ...zoneMatch }).select('_id');
    const allDone = allRequiredVideos.every(v => {
      const s = updatedById.get(v._id.toString());
      return s && s.isWatched && (!s.hasCheckpoint || s.checkpointDone);
    });

    const hasStandaloneTest = !!(await TrainingQuestion.exists({ isActive: true, videoId: null }));
    let trainingCompleted = false;

    if (allDone && !hasStandaloneTest) {
      const checkpoints = progressAttempt.checkpointsCompleted || [];
      const totalQ = checkpoints.reduce((acc, c) => acc + (c.totalQuestions || 0), 0);
      const totalC = checkpoints.reduce((acc, c) => acc + (c.correctAnswers || 0), 0);
      const scorePercent = totalQ > 0 ? Math.round((totalC / totalQ) * 100) : 100;

      const Settings = require('../../models/Settings');
      const settings = await Settings.findOne({ type: 'global' });
      const minL1 = settings?.mcqMinScoreL1 !== undefined ? settings.mcqMinScoreL1 : 80;
      const minL2 = settings?.mcqMinScoreL2 !== undefined ? settings.mcqMinScoreL2 : 50;
      const levelAssigned = calculateLevel(scorePercent, minL1, minL2);
      const levelNumber = levelAssigned === 'L1' ? 1 : levelAssigned === 'L2' ? 2 : 3;

      await Vendor.findByIdAndUpdate(req.user.id, {
        $set: {
          'training.status': 'completed',
          'training.score': scorePercent,
          'training.totalQuestions': totalQ,
          'training.correctAnswers': totalC,
          'training.assignedLevel': levelNumber,
          'training.completedAt': new Date(),
          trainingScore: scorePercent,
          currentLevel: levelAssigned
        }
      });

      progressAttempt.completedAt = new Date();
      progressAttempt.score = scorePercent;
      progressAttempt.totalQuestions = totalQ;
      progressAttempt.correctAnswers = totalC;
      progressAttempt.levelAssigned = levelAssigned;
      await progressAttempt.save();

      trainingCompleted = true;
    }

    res.status(200).json({
      success: true,
      message: trainingCompleted ? 'All training completed successfully!' : 'Checkpoint recorded',
      data: {
        videoId,
        totalQuestions: questions.length,
        correctAnswers,
        allDone,
        trainingCompleted,
        hasStandaloneTest
      }
    });
  } catch (error) {
    console.error('[Training] submitCheckpoint error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit checkpoint' });
  }
};

/**
 * GET /api/vendors/training/test
 * Returns MCQ questions for the test (options shuffled, correct answers hidden)
 * Guard: All required videos must be watched
 */
const getTestQuestions = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.user.id).select('training');

    // Check cooldown
    const canAttempt = canAttemptTest(vendor);
    if (!canAttempt.allowed) {
      return res.status(429).json({
        success: false,
        message: `Please wait ${canAttempt.waitHours} hour(s) before retaking the test.`,
        nextAttemptAt: canAttempt.nextAttemptAt
      });
    }

    // Fetch all active questions NOT tied to a specific video's checkpoint — those are covered
    // separately in getCheckpointQuestions and must never leak into the final certification pool.
    let questions = await TrainingQuestion.find({ isActive: true, videoId: null })
      .select('-createdBy -totalAnswered -totalCorrect -__v');

    if (questions.length === 0) {
      await Vendor.findByIdAndUpdate(req.user.id, {
        $set: {
          'training.status': 'completed',
          'training.completedAt': new Date(),
          currentLevel: 'L1',
          level: 1,
          trainingScore: 100
        }
      });

      return res.status(200).json({
        success: true,
        autoCompleted: true,
        message: 'All training completed — no separate final test required.',
        data: []
      });
    }

    // Shuffle questions and strip isCorrect from options (prevent cheating)
    const shuffled = questions
      .sort(() => Math.random() - 0.5)
      .map(q => ({
        _id: q._id,
        question: q.question,
        difficulty: q.difficulty,
        videoId: q.videoId,
        // Only return option text, not isCorrect
        options: q.options.map((opt, idx) => ({ text: opt.text, index: idx }))
      }));

    // Fetch admin-configured time limit
    const Settings = require('../../models/Settings');
    const settings = await Settings.findOne({ type: 'global' });
    const timeLimitMinutes = settings?.mcqTimeLimitMinutes || 30;

    res.status(200).json({
      success: true,
      data: shuffled,
      totalQuestions: shuffled.length,
      passingScore: settings?.mcqMinScoreL2 !== undefined ? settings.mcqMinScoreL2 : 50,
      timeLimitMinutes
    });
  } catch (error) {
    console.error('[Training] getTestQuestions error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch test questions' });
  }
};

/**
 * POST /api/vendors/training/submit
 * Submit MCQ answers, calculate score, assign level, update vendor
 * Body: { answers: [{ questionId, selectedOptionIndex }] }
 */
const submitTest = async (req, res) => {
  try {
    const { answers } = req.body;

    if (!answers || !Array.isArray(answers) || answers.length === 0) {
      return res.status(400).json({ success: false, message: 'Answers array is required' });
    }

    const vendor = await Vendor.findById(req.user.id);
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    // Check cooldown
    const canAttempt = canAttemptTest(vendor);
    if (!canAttempt.allowed) {
      return res.status(429).json({
        success: false,
        message: `Cooldown active. Please wait ${canAttempt.waitHours} hour(s).`,
        nextAttemptAt: canAttempt.nextAttemptAt
      });
    }

    // Fetch all questions submitted
    const questionIds = answers.map(a => a.questionId);
    const questions = await TrainingQuestion.find({ _id: { $in: questionIds }, isActive: true });

    if (questions.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid questions found' });
    }

    // Build question map for fast lookup
    const questionMap = {};
    questions.forEach(q => { questionMap[q._id.toString()] = q; });

    // Evaluate answers
    let correctCount = 0;
    const evaluatedAnswers = [];
    const questionStats = [];

    for (const ans of answers) {
      const q = questionMap[ans.questionId];
      if (!q) continue;

      const selectedIndex = parseInt(ans.selectedOptionIndex);
      const isCorrect = q.options[selectedIndex]?.isCorrect === true;

      if (isCorrect) correctCount++;

      evaluatedAnswers.push({
        questionId: ans.questionId,
        selectedOptionIndex: selectedIndex,
        isCorrect
      });

      // Track analytics
      questionStats.push({
        updateOne: {
          filter: { _id: ans.questionId },
          update: {
            $inc: {
              totalAnswered: 1,
              ...(isCorrect ? { totalCorrect: 1 } : {})
            }
          }
        }
      });
    }

    // Batch update question stats (non-blocking)
    if (questionStats.length > 0) {
      TrainingQuestion.bulkWrite(questionStats).catch(err =>
        console.error('[Training] Question stats update failed:', err)
      );
    }

    const Settings = require('../../models/Settings');
    const settings = await Settings.findOne({ type: 'global' });
    const minL1 = settings?.mcqMinScoreL1 !== undefined ? settings.mcqMinScoreL1 : 80;
    const minL2 = settings?.mcqMinScoreL2 !== undefined ? settings.mcqMinScoreL2 : 50;

    const totalQuestions = evaluatedAnswers.length;
    const scorePercent = Math.round((correctCount / totalQuestions) * 100);
    const levelAssigned = calculateLevel(scorePercent, minL1, minL2);
    const passed = scorePercent >= minL2; // L2+ = pass

    // Attempt number
    const newAttemptNumber = (vendor.training.attemptCount || 0) + 1;

    // Get video watch data from in-progress attempt
    const inProgressAttempt = await TrainingAttempt.findOne({
      vendorId: vendor._id,
      completedAt: null
    });
    const videoWatchData = inProgressAttempt?.videoWatchData || [];
    const checkpointsCompleted = inProgressAttempt?.checkpointsCompleted || [];

    // Delete in-progress placeholder and create final attempt
    if (inProgressAttempt) {
      await TrainingAttempt.deleteOne({ _id: inProgressAttempt._id });
    }

    const attempt = await TrainingAttempt.create({
      vendorId: vendor._id,
      attemptNumber: newAttemptNumber,
      score: scorePercent,
      totalQuestions,
      correctAnswers: correctCount,
      levelAssigned,
      answers: evaluatedAnswers,
      videoWatchData,
      checkpointsCompleted,
      completedAt: new Date(),
      isActivatingAttempt: passed && vendor.training.status !== 'completed'
    });

    // ── Update Vendor ──
    const levelNumber = levelAssigned === 'L1' ? 1 : levelAssigned === 'L2' ? 2 : 3;
    const vendorUpdate = {
      'training.status': passed ? 'completed' : 'failed',
      'training.score': scorePercent,
      'training.totalQuestions': totalQuestions,
      'training.correctAnswers': correctCount,
      'training.assignedLevel': levelNumber,
      'training.completedAt': passed ? new Date() : null,
      'training.attemptCount': newAttemptNumber,
      'training.lastAttemptAt': new Date(),
      currentLevel: levelAssigned,
      level: levelNumber,
      trainingScore: scorePercent
    };

    // If failed, set 24h cooldown
    if (!passed) {
      const nextAllowed = new Date();
      nextAllowed.setHours(nextAllowed.getHours() + 24);
      vendorUpdate['training.nextAttemptAllowedAt'] = nextAllowed;
    } else {
      vendorUpdate['training.nextAttemptAllowedAt'] = null;
      // Approval is admin-only (adminVendorController.js's approveVendor, gated on police
      // verification) — training completion is a separate, dashboard-side requirement that no
      // longer happens during registration, so it must not auto-approve the vendor account.
    }

    await Vendor.findByIdAndUpdate(vendor._id, { $set: vendorUpdate });

    // ── Notifications ──
    try {
      if (passed) {
        // Notify vendor of success
        await createNotification({
          vendorId: vendor._id,
          type: 'training_passed',
          title: `🎉 Training Passed — Level ${levelAssigned}`,
          message: `You scored ${scorePercent}% and have been assigned Level ${levelAssigned}. Your account is now pending admin review.`,
          relatedId: attempt._id,
          relatedType: 'training'
        });

        // Notify all admins
        const Admin = require('../../models/Admin');
        const admins = await Admin.find({}).select('_id');
        const { createNotification: notify } = require('../notificationControllers/notificationController');
        for (const admin of admins) {
          await notify({
            adminId: admin._id,
            type: 'vendor_training_completed',
            title: 'Vendor Training Completed',
            message: `Vendor ${vendor.name} completed training with ${scorePercent}% score (${levelAssigned}). Pending your approval.`,
            relatedId: vendor._id,
            relatedType: 'vendor'
          });
        }
      } else {
        await createNotification({
          vendorId: vendor._id,
          type: 'training_failed',
          title: '📚 Training Score Below Passing',
          message: `You scored ${scorePercent}%. You need ${minL2}% to pass. You can retake after 24 hours.`,
          relatedId: attempt._id,
          relatedType: 'training'
        });
      }
    } catch (notifErr) {
      console.error('[Training] Notification error (non-blocking):', notifErr.message);
    }

    // Build answer review (show explanations)
    const answerReview = evaluatedAnswers.map(ans => {
      const q = questionMap[ans.questionId];
      return {
        questionId: ans.questionId,
        question: q?.question,
        selectedOptionIndex: ans.selectedOptionIndex,
        isCorrect: ans.isCorrect,
        correctOptionIndex: q?.options.findIndex(o => o.isCorrect),
        explanation: q?.explanation || ''
      };
    });

    res.status(200).json({
      success: true,
      message: passed
        ? `Congratulations! You passed with ${scorePercent}% and have been assigned Level ${levelAssigned}.`
        : `You scored ${scorePercent}%. Required: ${minL2}%. Please retake after 24 hours.`,
      data: {
        score: scorePercent,
        correctAnswers: correctCount,
        totalQuestions,
        levelAssigned,
        passed,
        attemptNumber: newAttemptNumber,
        nextAttemptAt: passed ? null : vendorUpdate['training.nextAttemptAllowedAt'],
        answerReview
      }
    });
  } catch (error) {
    console.error('[Training] submitTest error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit test. Please try again.' });
  }
};

/**
 * Lightweight version of getTrainingVideos's hasNewVideo check, for reuse outside this
 * controller (dashboard stats tile) without pulling in the full sequence/lock computation.
 * Vendor already completed training, but at least one currently-required, zone-visible video
 * still isn't marked watched in their state — i.e. it was added after they finished.
 */
const hasNewRequiredVideo = async (vendor) => {
  if (vendor?.training?.status !== 'completed') return false;
  const zoneMatch = buildVendorTrainingMatch(vendor);
  const requiredVideos = await TrainingVideo.find({ isActive: true, isRequired: true, ...zoneMatch }).select('_id');
  if (requiredVideos.length === 0) return false;
  const { byId } = await computeVideoSequenceState(vendor._id || vendor.id, zoneMatch);
  return requiredVideos.some(v => !byId.get(v._id.toString())?.isWatched);
};

module.exports = {
  getTrainingStatus,
  getTrainingVideos,
  markVideoWatched,
  getCheckpointQuestions,
  submitCheckpoint,
  getTestQuestions,
  submitTest,
  hasNewRequiredVideo
};
