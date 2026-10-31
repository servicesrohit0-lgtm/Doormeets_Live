import axios from 'axios';
import api from '../services/api';

/**
 * Cloudinary Direct Upload Utility
 * Uploads files directly to Cloudinary using a secure signature from our backend.
 * This prevents the backend from handling heavy file bytes.
 */

/**
 * Upload a file directly to Cloudinary
 * @param {File} file - The file object to upload
 * @param {string} folder - Target folder in Cloudinary
 * @param {Function} onProgress - Progress callback (percent) => {}
 * @returns {Promise<string>} - The secure URL of the uploaded image
 */
export const uploadToCloudinary = async (file, folder = 'Doormeets', onProgress) => {
  const result = await uploadToCloudinaryFull(file, folder, onProgress);
  return result.secure_url;
};

/**
 * Same upload as uploadToCloudinary, but returns Cloudinary's full response instead of just the
 * URL — needed by callers that also want `duration` (video uploads only, seconds, reported by
 * Cloudinary itself from the real file) or other metadata, without changing what every existing
 * uploadToCloudinary() caller receives.
 */
export const uploadToCloudinaryFull = async (file, folder = 'Doormeets', onProgress) => {
  try {
    // 1. Get signature from our backend
    // Use the generic /upload/sign-signature instead of /admin prefix to ensure User access
    const signResponse = await api.get(`/upload/sign-signature?folder=${folder}`);

    if (!signResponse.data.success) {
      throw new Error('Failed to get upload signature');
    }

    // Admin chose "Local uploads": send the file to our own server (it converts images to WebP and keeps
    // them in the uploads folder). The response has the same shape Cloudinary's had (secure_url, ...).
    if (signResponse.data.provider === 'local') {
      const localForm = new FormData();
      localForm.append('file', file);
      localForm.append('folder', folder);
      const localRes = await api.post('/upload/file', localForm, {
        onUploadProgress: (progressEvent) => {
          if (onProgress && progressEvent.total) {
            onProgress(Math.round((progressEvent.loaded * 100) / progressEvent.total));
          }
        }
      });
      return localRes.data;
    }

    const { signature, timestamp, apiKey, cloudName } = signResponse.data;

    // 2. Prepare Form Data
    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', apiKey);
    formData.append('timestamp', timestamp);
    formData.append('signature', signature);
    formData.append('folder', folder);

    // 3. Upload directly to Cloudinary
    const cloudinaryUrl = `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`;

    const response = await axios.post(cloudinaryUrl, formData, {
      onUploadProgress: (progressEvent) => {
        if (onProgress) {
          const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percentCompleted);
        }
      }
    });

    // 4. Return Cloudinary's full response (secure_url, and for video uploads: duration, format, etc.)
    return response.data;
  } catch (error) {
    console.error('Cloudinary Direct Upload Error:', error);
    throw error;
  }
};

export default uploadToCloudinary;
