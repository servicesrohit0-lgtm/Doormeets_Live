import api from '../../../services/api';
import { registerFCMToken } from '../../../services/pushNotificationService';

/**
 * Notify Flutter WebView about successful login
 * This directly calls Flutter's captureLoginResponse handler
 * @param {object} responseData - The login response data containing accessToken and vendor info
 */
function notifyFlutterLogin(responseData) {
  try {
    if (window.flutter_inappwebview && window.flutter_inappwebview.callHandler) {
      console.log('[VENDOR AUTH] Notifying Flutter about login with verify-login response');
      window.flutter_inappwebview.callHandler('captureLoginResponse', JSON.stringify({
        url: '/auth/verify-login',
        body: responseData
      }));
    }
  } catch (e) {
    console.error('[VENDOR AUTH] Error notifying Flutter:', e);
  }
}

/**
 * Check Vendor Status & Passcode Existence
 * @param {string} phone - Phone number
 * @returns {Promise<Object>} status response with hasPasscode
 */
export const checkStatus = async (phone) => {
  try {
    const response = await api.post('/vendors/auth/check-status', { phone });
    return response.data;
  } catch (error) {
    console.error('Error checking vendor status:', error);
    throw error;
  }
};

/**
 * Login Vendor with Passcode
 * @param {Object} data - { phone, passcode, lat, lng }
 * @returns {Promise<Object>} Auth response with tokens and vendor data
 */
export const loginWithPasscode = async (data) => {
  try {
    const response = await api.post('/vendors/auth/login-with-passcode', data);
    if (response.data.success && response.data.accessToken) {
      if (response.data.isWorker) {
        localStorage.setItem('workerAccessToken', response.data.accessToken);
        localStorage.setItem('workerRefreshToken', response.data.refreshToken);
        localStorage.setItem('workerData', JSON.stringify(response.data.worker));
        localStorage.setItem('role', 'worker');

        // Clear any leftover vendor session
        localStorage.removeItem('vendorAccessToken');
        localStorage.removeItem('vendorRefreshToken');
        localStorage.removeItem('vendorData');

        notifyFlutterLogin(response.data);
        registerFCMToken('worker', true).catch(err => {
          console.error('[WORKER AUTH] FCM token registration failed:', err);
        });
      } else {
        localStorage.setItem('vendorAccessToken', response.data.accessToken);
        localStorage.setItem('vendorRefreshToken', response.data.refreshToken);
        localStorage.setItem('vendorData', JSON.stringify(response.data.vendor));
        localStorage.setItem('role', 'vendor');

        // Clear any leftover worker session
        localStorage.removeItem('workerAccessToken');
        localStorage.removeItem('workerRefreshToken');
        localStorage.removeItem('workerData');

        notifyFlutterLogin(response.data);
        registerFCMToken('vendor', true).catch(err => {
          console.error('[VENDOR AUTH] FCM token registration failed:', err);
        });
      }
    }
    return response.data;
  } catch (error) {
    console.error('Error logging in with passcode:', error);
    throw error;
  }
};

/**
 * Set or Update Passcode for Vendor
 * @param {Object} data - { passcode, phone, vendorId }
 * @returns {Promise<Object>} response
 */
export const setPasscode = async (data) => {
  try {
    const response = await api.post('/vendors/auth/set-passcode', data);
    if (response.data.vendor) {
      // Shared by both vendor and worker Profile pages — patch whichever localStorage key the
      // current session actually uses, not always 'vendorData' (a worker's own passcode update
      // used to silently vanish from their cached profile since it only ever wrote vendorData).
      const isWorker = localStorage.getItem('role') === 'worker';
      const storageKey = isWorker ? 'workerData' : 'vendorData';
      const existing = localStorage.getItem(storageKey);
      if (existing) {
        try {
          const parsed = JSON.parse(existing);
          localStorage.setItem(storageKey, JSON.stringify({ ...parsed, ...response.data.vendor, hasPasscode: true }));
        } catch (e) {}
      }
    }
    return response.data;
  } catch (error) {
    console.error('Error setting passcode:', error);
    throw error;
  }
};

/**
 * Send OTP for vendor authentication
 * @param {string} phone - Phone number
 * @returns {Promise<Object>} OTP response with token
 */
export const sendOTP = async (phone) => {
  try {
    const response = await api.post('/vendors/auth/send-otp', { phone });
    return response.data;
  } catch (error) {
    console.error('Error sending OTP:', error);
    throw error;
  }
};

/**
 * Verify Login (Unified Flow)
 */
export const verifyLogin = async (data) => {
  try {
    const response = await api.post('/vendors/auth/verify-login', data);

    // Check if vendor is pending approval
    const isPending = response.data.vendor?.adminApproval?.toLowerCase() === 'pending';

    // Only store vendor-specific data for actual vendor logins (not worker logins)
    // For workers, response.data.vendor is undefined — storing it would corrupt localStorage
    if (response.data.success && !response.data.isNewUser && response.data.accessToken && !isPending && !response.data.isWorker) {
      localStorage.setItem('vendorAccessToken', response.data.accessToken);
      localStorage.setItem('vendorRefreshToken', response.data.refreshToken);
      localStorage.setItem('vendorData', JSON.stringify(response.data.vendor));

      // Notify Flutter about the login for mobile app FCM token handling
      notifyFlutterLogin(response.data);

      // Register FCM token after successful login
      console.log('[VENDOR AUTH] Vendor login successful via verify-login, registering FCM token...');
      registerFCMToken('vendor', true).catch(err => {
        console.error('[VENDOR AUTH] FCM token registration failed:', err);
      });
    }
    return response.data;
  } catch (error) {
    console.error('Error verifying login:', error);
    throw error;
  }
};

/**
 * Login vendor with OTP
 * @param {Object} credentials - Login credentials (phone, otp, token)
 * @returns {Promise<Object>} Auth response with token and vendor data
 */
export const login = async (credentials) => {
  try {
    const response = await api.post('/vendors/auth/login', credentials);

    // Store tokens in localStorage
    if (response.data.success && response.data.accessToken) {
      localStorage.setItem('vendorAccessToken', response.data.accessToken);
      localStorage.setItem('vendorRefreshToken', response.data.refreshToken);
      localStorage.setItem('vendorData', JSON.stringify(response.data.vendor));
    }

    return response.data;
  } catch (error) {
    console.error('Error logging in:', error);
    throw error;
  }
};

/**
 * Logout vendor
 * @returns {Promise<boolean>} Success status
 */
export const logout = async () => {
  const clearVendorTokens = () => {
    localStorage.removeItem('vendorAccessToken');
    localStorage.removeItem('vendorRefreshToken');
    localStorage.removeItem('vendorData');
    localStorage.removeItem('workerAccessToken');
    localStorage.removeItem('workerRefreshToken');
    localStorage.removeItem('workerData');
    localStorage.removeItem('role');

    sessionStorage.removeItem('vendorAccessToken');
    sessionStorage.removeItem('vendorRefreshToken');
    sessionStorage.removeItem('vendorData');
    sessionStorage.removeItem('workerAccessToken');
    sessionStorage.removeItem('workerRefreshToken');
    sessionStorage.removeItem('workerData');
    sessionStorage.removeItem('pendingVendorId');
  };

  try {
    const response = await api.post('/vendors/auth/logout');
    clearVendorTokens();
    return response.data;
  } catch (error) {
    console.error('Error logging out:', error);
    clearVendorTokens();
    throw error;
  }
};

/**
 * Send OTP for a brand-new vendor registration (phone not registered yet)
 * @param {string} phone - 10-digit phone number
 * @returns {Promise<Object>}
 */
export const sendRegisterOTP = async (phone) => {
  try {
    const response = await api.post('/vendors/auth/register/send-otp', { phone });
    return response.data;
  } catch (error) {
    console.error('Error sending registration OTP:', error);
    throw error;
  }
};

/**
 * Verify the OTP sent by sendRegisterOTP — returns a short-lived verificationToken to submit
 * along with the registration form.
 * @param {string} phone - 10-digit phone number
 * @param {string} otp - 6-digit OTP
 * @returns {Promise<Object>}
 */
export const verifyRegisterOTP = async (phone, otp) => {
  try {
    const response = await api.post('/vendors/auth/register/verify-otp', { phone, otp });
    return response.data;
  } catch (error) {
    console.error('Error verifying registration OTP:', error);
    throw error;
  }
};

/**
 * Register new vendor
 * @param {Object} vendorData - Vendor registration data
 * @returns {Promise<Object>} Auth response with token and user data
 */
export const register = async (vendorData) => {
  try {
    console.log('Calling vendor register API with data:', vendorData);
    const response = await api.post('/vendors/auth/register', vendorData);
    console.log('Vendor register API response:', response.data);
    return response.data;
  } catch (error) {
    console.error('Error registering vendor:', error);
    throw error;
  }
};

/**
 * Get current vendor profile
 * @returns {Promise<Object>} Vendor profile
 */
export const getCurrentVendor = async () => {
  try {
    // TODO: Replace with actual API call
    // const response = await fetch(`${API_BASE_URL}/auth/me`, {
    //   headers: {
    //     'Authorization': `Bearer ${localStorage.getItem('vendorToken')}`,
    //   },
    // });
    // return await response.json();

    // Mock implementation
    const profile = JSON.parse(localStorage.getItem('vendorProfile') || '{}');
    return profile;
  } catch (error) {
    console.error('Error fetching current vendor:', error);
    throw error;
  }
};

/**
 * Update vendor profile
 * @param {Object} profileData - Updated profile data
 * @returns {Promise<Object>} Updated vendor profile
 */
export const updateProfile = async (profileData) => {
  try {
    // TODO: Replace with actual API call
    // const response = await fetch(`${API_BASE_URL}/auth/profile`, {
    //   method: 'PUT',
    //   headers: {
    //     'Content-Type': 'application/json',
    //     'Authorization': `Bearer ${localStorage.getItem('vendorToken')}`,
    //   },
    //   body: JSON.stringify(profileData),
    // });
    // return await response.json();

    // Mock implementation
    const existing = JSON.parse(localStorage.getItem('vendorProfile') || '{}');
    const updated = { ...existing, ...profileData, updatedAt: new Date().toISOString() };
    localStorage.setItem('vendorProfile', JSON.stringify(updated));
    return updated;
  } catch (error) {
    console.error('Error updating profile:', error);
    throw error;
  }
};

/**
 * Toggle vendor online/offline status
 * @param {boolean} isOnline - Whether the vendor is online
 * @returns {Promise<Object>} Updated status
 */
export const updateOnlineStatus = async (isOnline) => {
  try {
    const response = await api.put('/vendors/status', { isOnline });
    
    // Update local storage so the toggle stays persistent on refresh
    if (response.data.success) {
      const profile = JSON.parse(localStorage.getItem('vendorData') || '{}');
      profile.isOnline = isOnline;
      profile.availability = isOnline ? 'AVAILABLE' : 'OFFLINE';
      localStorage.setItem('vendorData', JSON.stringify(profile));
    }
    
    return response.data;
  } catch (error) {
    console.error('Error updating online status:', error);
    throw error;
  }
};

/**
 * Get vendor registration status by ID
 */
export const getRegistrationStatus = async (vendorId) => {
  try {
    const response = await api.get(`/vendors/auth/registration-status/${vendorId}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching registration status:', error);
    throw error;
  }
};

export default {
  sendOTP,
  verifyLogin,
  login,
  logout,
  register,
  getCurrentVendor,
  updateProfile,
  updateOnlineStatus,
  getRegistrationStatus
};

// changePassword, requestPasswordReset and verifyToken were removed: all three were
// unused mock stubs that returned a hardcoded success without calling the API.
