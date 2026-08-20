/**
 * trainingService.js — Vendor-facing training API calls
 */

import api from './api';

const BASE = '/vendors/training';

/**
 * Get vendor's current training status, level, cooldown info
 */
export const getTrainingStatus = async () => {
  const { data } = await api.get(`${BASE}/status`);
  return data;
};

/**
 * Get all active training videos with vendor's watch progress
 */
export const getTrainingVideos = async () => {
  const { data } = await api.get(`${BASE}/videos`);
  return data;
};

/**
 * Mark a video as watched (or update watch progress)
 * @param {string} videoId
 * @param {number} watchedSeconds
 * @param {boolean} fullyWatched
 */
export const markVideoWatched = async (videoId, watchedSeconds = 0, fullyWatched = false) => {
  const { data } = await api.post(`${BASE}/watch`, { videoId, watchedSeconds, fullyWatched });
  return data;
};

/**
 * Get the checkpoint quiz questions for one video (shuffled, correct answers hidden)
 */
export const getCheckpointQuestions = async (videoId) => {
  const { data } = await api.get(`${BASE}/videos/${videoId}/checkpoint`);
  return data;
};

/**
 * Submit a video's checkpoint quiz answers. Submitting unlocks the next video regardless of
 * score — correctness is recorded for admin visibility only.
 * @param {string} videoId
 * @param {Array} answers — [{ questionId, selectedOptionIndex }]
 */
export const submitCheckpoint = async (videoId, answers) => {
  const { data } = await api.post(`${BASE}/videos/${videoId}/checkpoint`, { answers });
  return data;
};

/**
 * Get MCQ test questions (shuffled, correct answers hidden)
 */
export const getTestQuestions = async () => {
  const { data } = await api.get(`${BASE}/test`);
  return data;
};

/**
 * Submit MCQ answers
 * @param {Array} answers — [{ questionId, selectedOptionIndex }]
 */
export const submitTest = async (answers) => {
  const { data } = await api.post(`${BASE}/submit`, { answers });
  return data;
};
