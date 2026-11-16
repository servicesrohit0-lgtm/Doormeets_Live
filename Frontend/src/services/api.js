import axios from 'axios';
import { apiCache } from '../utils/apiCache';

// API Base URL
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

// Create axios instance
const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true // For cookies
});

// Helper to get token keys based on role/path
const getTokenKeys = (url) => {
  // 1. Prioritize current page context for role-based tokens
  if (window.location.pathname.startsWith('/admin')) {
    return { access: 'adminAccessToken', refresh: 'adminRefreshToken', role: 'admin' };
  }
  if (window.location.pathname.startsWith('/vendor')) {
    return { access: 'vendorAccessToken', refresh: 'vendorRefreshToken', role: 'vendor' };
  }
  if (window.location.pathname.startsWith('/worker')) {
    return { access: 'workerAccessToken', refresh: 'workerRefreshToken', role: 'worker' };
  }

  // 2. Explicitly detect auth routes regardless of current page (for cross-role login/actions)
  if (url?.includes('/admin/auth')) return { access: 'adminAccessToken', refresh: 'adminRefreshToken', role: 'admin' };
  if (url?.includes('/vendors/auth')) return { access: 'vendorAccessToken', refresh: 'vendorRefreshToken', role: 'vendor' };
  if (url?.includes('/workers/auth')) return { access: 'workerAccessToken', refresh: 'workerRefreshToken', role: 'worker' };

  // 3. Fallback to user token (most common case for user app)
  return { access: 'accessToken', refresh: 'refreshToken', role: 'user' };
};

// Request interceptor - Add auth token
api.interceptors.request.use(
  (config) => {
    const { access } = getTokenKeys(config.url);
    const token = sessionStorage.getItem(access) || localStorage.getItem(access);

    // For debugging
    // console.log(`Request to ${config.url}, using token key: ${access}, token exists: ${!!token}`);

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Track if we're currently refreshing
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Response interceptor - Handle token refresh
// Roles & Permissions (maker-checker): an admin action that needs approval comes back as
// 202 { pendingApproval, message }. It was NOT done yet, so it is handed to the page as an error
// (no page may show "saved"), one clear "sent for approval" toast is shown, and the page's own
// error toast for that same call is held back for a moment.
let holdErrorToastsUntil = 0;
import('react-hot-toast').then(({ toast }) => {
  const showError = toast.error;
  toast.error = (msg, opts) => (Date.now() < holdErrorToastsUntil ? undefined : showError(msg, opts));
}).catch(() => {});

// Wallet limit reached (409 { limitReached }): ask the admin before sending it for approval.
// Plain DOM so it works on every page that adjusts a wallet without changing those pages.
const rupee = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const askSendForApproval = (d) => new Promise((resolve) => {
  const wrap = document.createElement('div');
  wrap.setAttribute('style', 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit');
  const resets = d.resetsAt ? `<p style="margin:8px 0 0;font-size:13px;color:#6b7280">The limit fills up again on ${new Date(d.resetsAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.</p>` : '';
  wrap.innerHTML = `
    <div role="dialog" aria-modal="true" style="background:#fff;border-radius:16px;max-width:420px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.25);overflow:hidden">
      <div style="padding:18px 20px 6px">
        <p style="margin:0;font-size:17px;font-weight:700;color:#b45309">You reached your wallet limit</p>
        <p style="margin:10px 0 0;font-size:14px;color:#374151">Limit ${rupee(d.limit)} (${d.periodLabel || 'overall'}): <b>${rupee(d.used)}</b> used, <b>${rupee(d.left)}</b> left.</p>
        <p style="margin:6px 0 0;font-size:14px;color:#374151">This change is <b>${rupee(d.amount)}</b>, so it needs approval. The full ${rupee(d.amount)} is done only after it is approved.</p>
        ${resets}
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;padding:16px 20px">
        <button data-a="no" style="padding:8px 16px;border:1px solid #e5e7eb;border-radius:8px;background:#fff;color:#374151;font-size:14px;cursor:pointer">Cancel</button>
        <button data-a="yes" style="padding:8px 16px;border:0;border-radius:8px;background:#d97706;color:#fff;font-size:14px;font-weight:600;cursor:pointer">Send for approval</button>
      </div>
    </div>`;
  const done = (yes) => { wrap.remove(); resolve(yes); };
  wrap.addEventListener('click', (e) => {
    const a = e.target?.getAttribute?.('data-a');
    if (a) done(a === 'yes');
    else if (e.target === wrap) done(false);
  });
  document.body.appendChild(wrap);
  wrap.querySelector('[data-a="yes"]')?.focus();
});

api.interceptors.response.use(
  (response) => {
    if (response?.status === 202 && response.data?.pendingApproval) {
      const text = response.data.message || 'Sent for approval.';
      holdErrorToastsUntil = Date.now() + 2000;
      import('react-hot-toast').then(({ toast }) => toast(text, { id: `pending-approval-${response.data.approvalId || ''}`, icon: '⏳', duration: 7000 })).catch(() => {});
      const err = new Error(text);
      err.response = response;
      err.config = response.config;
      err.isPendingApproval = true;
      return Promise.reject(err);
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config;

    // Wallet limit reached: ask, then send the same request again marked "send for approval"
    if (error.response?.status === 409 && error.response.data?.limitReached && originalRequest && !originalRequest._approvalAsked) {
      originalRequest._approvalAsked = true;
      const yes = await askSendForApproval(error.response.data);
      holdErrorToastsUntil = Date.now() + 2000; // the page's own error toast is not needed either way
      if (yes) {
        originalRequest.headers = { ...(originalRequest.headers || {}), 'x-confirm-approval': '1' };
        return api(originalRequest); // comes back 202 -> "Sent for approval" toast above
      }
      error.isLimitCancelled = true;
      return Promise.reject(error);
    }

    // If error is 401
    if (error.response?.status === 401) {
      const { access, refresh, role } = getTokenKeys(originalRequest.url);

      if (originalRequest._retry) {
        console.warn('API: Request failed with 401 even after retry. Logging out...', originalRequest.url);
        handleLogout(role);
        return Promise.reject(error);
      }

      if (isRefreshing) {
        console.log('API: isRefreshing is true, pushing to failedQueue', originalRequest.url);
        // If already refreshing, queue this request
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then(token => {
            console.log('API: Promise resolved from failedQueue', originalRequest.url);
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch(err => {
            console.error('API: Promise rejected from failedQueue', originalRequest.url);
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;
      console.log('API: isRefreshing set to true for url', originalRequest.url);

      const refreshToken = sessionStorage.getItem(refresh) || localStorage.getItem(refresh);

      if (!refreshToken) {
        console.log('API: No refresh token found, setting isRefreshing = false, logging out');
        isRefreshing = false;
        handleLogout(role);
        return Promise.reject(error);
      }

      try {
        console.log('API: Attempting to refresh token');
        let refreshEndpoint = '/users/auth/refresh-token';
        if (role === 'vendor' || role === 'worker') refreshEndpoint = '/vendors/auth/refresh-token';
        else if (role === 'admin') refreshEndpoint = '/admin/auth/refresh-token';

        // Try to refresh the token
        const response = await axios.post(`${API_BASE_URL}${refreshEndpoint}`, {
          refreshToken
        });

        const { accessToken, refreshToken: newRefreshToken } = response.data;

        // Save new access token - Try session first, then local (update where it was found)
        if (sessionStorage.getItem(access)) {
          sessionStorage.setItem(access, accessToken);
          if (newRefreshToken) {
            sessionStorage.setItem(refresh, newRefreshToken);
          }
        } else {
          localStorage.setItem(access, accessToken);
          if (newRefreshToken) {
            localStorage.setItem(refresh, newRefreshToken);
          }
        }

        // Update authorization header
        api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;

        // Process queued requests
        processQueue(null, accessToken);
        isRefreshing = false;

        // Retry original request
        return api(originalRequest);
      } catch (refreshError) {
        console.error('RefreshToken failed:', refreshError);
        if (refreshError.response) {
          console.error('RefreshToken response data:', refreshError.response.data);
        }
        
        // If refresh fails with 401/403/400/404, the token is dead. Clear it to prevent infinite loops.
        const status = refreshError.response?.status;
        if (status === 401 || status === 403 || status === 400 || status === 404) {
          console.warn('Refresh token invalid, expired, or user deleted. Logging out...');
          handleLogout(role);
        }

        processQueue(refreshError, null);
        isRefreshing = false;
        return Promise.reject(refreshError);
      }
    }

    // Handle 403 Forbidden - Role mismatch or Invalid Token
    if (error.response?.status === 403) {
      const { code } = error.response.data;
      
      if (code === 'SUBSCRIPTION_REQUIRED') {
        console.warn('Subscription expired or inactive. Redirecting...');
        // Only redirect if not already on the subscription page
        if (!window.location.pathname.includes('/vendor/subscription')) {
          window.location.href = '/vendor/subscription';
        }
      } else if (code === 'TRAINING_REQUIRED' || code === 'TRAINING_COOLDOWN') {
        console.warn('Training not completed. Redirecting to training...');
        if (!window.location.pathname.includes('/vendor/training')) {
          window.location.href = '/vendor/training';
        }
      } else if (code === 'ACCOUNT_PENDING') {
        console.warn('Account is pending. Redirecting...');
        const path = window.location.pathname;
        if (!path.includes('/vendor/pending-approval') && !path.includes('/vendor/verification') && !path.includes('/vendor/login') && !path.includes('/vendor/register')) {
          window.location.href = '/vendor/pending-approval';
        }
      } else if (code === 'ACCOUNT_FROZEN') {
        console.error('Account frozen:', error.response.data.message);
        // Don't redirect; let the component handle the frozen state
      } else if (code === 'PERMISSION_DENIED' && originalRequest?.method && originalRequest.method.toLowerCase() !== 'get') {
        // Roles & Permissions: tell the admin why a save/action did not go through (one toast at a time)
        const msg = error.response.data.message || 'You do not have permission for this action.';
        import('react-hot-toast').then(({ toast }) => toast.error(msg, { id: 'permission-denied' })).catch(() => {});
      } else {
        console.error('Access Denied (403):', error.response?.data?.message || 'Forbidden');
      }
    }

    // Automatic retry for transient Network Errors (e.g. ERR_NETWORK_CHANGED) on GET requests
    if ((error.code === 'ERR_NETWORK' || error.message === 'Network Error') && originalRequest && !originalRequest._retryNetwork) {
      if (!originalRequest.method || originalRequest.method.toLowerCase() === 'get') {
        originalRequest._retryNetwork = true;
        await new Promise(res => setTimeout(res, 600));
        return api(originalRequest);
      }
    }

    return Promise.reject(error);
  }
);

// Handle logout
export const handleLogout = (role = null) => {
  if (!role) {
    // Determine role from path if not provided
    const path = window.location.pathname;
    if (path.startsWith('/admin')) role = 'admin';
    else if (path.startsWith('/vendor')) role = 'vendor';
    else if (path.startsWith('/worker')) role = 'worker';
    else role = 'user';
  }

  // Clear role-specific tokens selectively
  const clearTokens = (prefix) => {
    // Clear both sessionStorage and localStorage to prevent state mismatch
    sessionStorage.removeItem(`${prefix}AccessToken`);
    sessionStorage.removeItem(`${prefix}RefreshToken`);
    sessionStorage.removeItem(`${prefix}Data`);

    localStorage.removeItem(`${prefix}AccessToken`);
    localStorage.removeItem(`${prefix}RefreshToken`);
    localStorage.removeItem(`${prefix}Data`);
  };

  if (role === 'vendor') {
    clearTokens('vendor');
    sessionStorage.removeItem('pendingVendorId');
    localStorage.removeItem('role');
    const path = window.location.pathname;
    // Public vendor pages (support, policies) must stay open for logged-out visitors: global components
    // (booking alert, cash-limit modal, ...) call authenticated APIs on every /vendor page, and their 401
    // used to throw the visitor onto the login screen.
    const isPublicVendorPage = ['/vendor/login', '/vendor/signup', '/vendor/contact-support', '/vendor/privacy-policy', '/vendor/terms-and-conditions']
      .some((p) => path === p || path === `${p}/`);
    if (!isPublicVendorPage) {
      window.location.href = '/vendor/login';
    }
  } else if (role === 'worker') {
    clearTokens('worker');
    if (window.location.pathname !== '/worker/login') {
      window.location.href = '/worker/login';
    }
  } else if (role === 'admin') {
    clearTokens('admin');
    if (window.location.pathname !== '/admin/login') {
      window.location.href = '/admin/login';
    }
  } else {
    // User
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('userData');
    sessionStorage.removeItem('accessToken');
    sessionStorage.removeItem('refreshToken');
    sessionStorage.removeItem('userData');

    // Only redirect to login if the user is currently on a protected page.
    // Do NOT kick guest visitors who are browsing public website pages.
    const path = window.location.pathname;
    const isPublicUserPage = 
      path === '/' || 
      path === '/Home' ||
      path === '/user' || 
      path === '/user/' || 
      path.startsWith('/user/home') ||
      path.startsWith('/user/category') ||
      path.startsWith('/user/categories') ||
      path.startsWith('/user/brand') ||
      path.startsWith('/user/service') ||
      path.startsWith('/user/select-location') ||
      path.startsWith('/user/about') ||
      path.startsWith('/user/contact') ||
      path.startsWith('/user/privacy-policy') ||
      path.startsWith('/user/terms-and-conditions') ||
      path.startsWith('/user/cancellation-policy') ||
      path.startsWith('/user/welcome');

    if (!path.includes('/login') && !path.includes('/signup') && !isPublicUserPage) {
      window.location.href = '/user/login';
    }
  }
};

export { apiCache };
export default api;
