/**
 * Firebase Admin Service
 * Handles push notification sending via Firebase Cloud Messaging (FCM)
 */

const admin = require('firebase-admin');
const path = require('path');

// Initialize Firebase Admin SDK
let serviceAccount;
let initError = null;

try {
  if (process.env.FIREBASE_CONFIG) {
    // Production: Use environment variable JSON content
    serviceAccount = JSON.parse(process.env.FIREBASE_CONFIG);
  } else if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    // Alternative Env Var
    serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  } else {
    // Local: Use file path
    const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './config/firebase-service-account.json';
    serviceAccount = require(path.resolve(__dirname, '..', serviceAccountPath));
  }
} catch (error) {
  initError = error.code === 'MODULE_NOT_FOUND'
    ? 'credentials file not found'
    : String(error.message || error).split('\n')[0];
}

// Initialize only if not already initialized
if (!admin.apps.length && serviceAccount) {
  try {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount)
    });
    console.log('✅ Firebase Admin SDK initialized');
  } catch (error) {
    initError = String(error.message || error).split('\n')[0];
  }
}

const isFirebaseReady = () => admin.apps.length > 0 && !initError;
const getFirebaseInitError = () => initError;

if (!isFirebaseReady()) {
  const reason = initError || 'no credentials provided';
  if (process.env.NODE_ENV === 'production') {
    console.error(`Push notifications disabled: ${reason}`);
  }
}

// A phone cannot open "/uploads/x.webp" or "/user/category/..." on its own: images and links in a
// push must be full https URLs. PUBLIC_APP_URL wins; else the first non-localhost FRONTEND_URL.
const publicBaseUrl = () => {
  const list = [process.env.PUBLIC_APP_URL, ...String(process.env.FRONTEND_URL || '').split(',')]
    .map((u) => String(u || '').trim().replace(/\/+$/, ''))
    .filter((u) => /^https?:\/\//i.test(u));
  return list.find((u) => !/localhost|127\.0\.0\.1/i.test(u)) || 'https://doormeets.com';
};
const absoluteUrl = (u) => {
  const v = String(u || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  return `${publicBaseUrl()}${v.startsWith('/') ? '' : '/'}${v}`;
};

// Logged at most once per process so a dead Firebase config cannot flood the log.
let warnedUninitialized = false;

/**
 * Send push notification to multiple tokens
 * @param {string[]} tokens - Array of FCM tokens
 * @param {Object} payload - Notification payload
 * @param {string} payload.title - Notification title
 * @param {string} payload.body - Notification body
 * @param {Object} payload.data - Additional data (optional)
 * @param {string} payload.icon - Notification icon (optional)
 * @param {boolean} payload.highPriority - Send as high priority (default: true)
 * @returns {Promise<Object>} - Response with success/failure counts
 */
/**
 * Send push notification to multiple tokens
 * @param {string[]} tokens - Array of FCM tokens
 * @param {Object} payload - Notification payload
 * @param {string} payload.title - Notification title
 * @param {string} payload.body - Notification body
 * @param {Object} payload.data - Additional data (optional)
 * @param {string} payload.icon - Notification icon (optional)
 * @param {boolean} payload.highPriority - Send as high priority (default: true)
 * @returns {Promise<Object>} - Response with success/failure counts
 */
async function sendPushNotification(tokens, payload) {
  try {
    if (!isFirebaseReady()) {
      if (!warnedUninitialized) {
        warnedUninitialized = true;
        console.error('[FCM] Push delivery skipped: Firebase Admin SDK is not initialized. Further occurrences suppressed.');
      }
      return { successCount: 0, failureCount: (tokens || []).length, skipped: true };
    }

    if (!tokens || tokens.length === 0) {
      console.log('No FCM tokens provided');
      return { successCount: 0, failureCount: 0 };
    }

    // Remove duplicates and empty values (Robust deduplication)
    const uniqueTokens = Array.from(new Set(tokens.filter(t => t && typeof t === 'string' && t.trim().length > 0)));

    if (uniqueTokens.length === 0) {
      console.log('No valid FCM tokens after filtering');
      return { successCount: 0, failureCount: 0 };
    }

    // Ensure data values are strings (FCM requirement)
    const stringData = {
      // Always include title and body in data for data-only notifications and Service Worker access
      title: payload.title || (payload.body ? 'New Update' : 'App Notification'),
      body: payload.body || ''
    };
    if (payload.data) {
      Object.keys(payload.data).forEach(key => {
        stringData[key] = String(payload.data[key]);
      });
    }
    if (payload.imageUrl) {
      stringData.imageUrl = absoluteUrl(payload.imageUrl);
      stringData.image = stringData.imageUrl;
    }
    if (payload.actionUrl) {
      stringData.actionUrl = String(payload.actionUrl); // as entered (web opens it on the same site)
      stringData.link = absoluteUrl(payload.actionUrl); // full URL for the mobile app
      stringData.url = stringData.link;
    }

    // Keep pushes data-only so the service worker is the single, reliable notification renderer.
    const message = {
      data: stringData,
      tokens: uniqueTokens,
      // Android/iOS priority still needs to be set outside `notification` for timely delivery.
      android: {
        priority: 'high'
      },
      apns: {
        headers: {
          'apns-priority': '10',
          'apns-push-type': 'background'
        },
        payload: {
          aps: {
            'content-available': 1
          }
        }
      },
      webpush: {
        headers: {
          Urgency: 'high',
          TTL: '86400'
        }
      },
      priority: payload.highPriority !== false ? 'high' : 'normal'
    };

    // Ensure critical fields are also in data for background handling and to prevent double notifications.
    message.data.title = payload.title || 'App Notification';
    message.data.body = payload.body || 'New Update';
    if (payload.icon) message.data.icon = payload.icon;

    // Push metadata stays in message.data so the service worker/app can route notification clicks.

    // Log intent
    console.log(`[FCM] Sending standard notification to ${uniqueTokens.length} tokens:`, payload.title);

    const response = await sendSplit(uniqueTokens, message, stringData);

    console.log(`✅ Push notification sent - Success: ${response.successCount}, Failed: ${response.failureCount}`);

    // Log failed tokens for debugging and cleanup invalid ones
    if (response.failureCount > 0) {
      const invalidTokens = [];
      response.responses.forEach((resp, idx) => {
        if (!resp.success) {
          const errorCode = resp.error?.code;
          console.log(`❌ Failed token[${idx}]: ${errorCode} - ${resp.error?.message}`);

          if (errorCode === 'messaging/registration-token-not-registered' ||
            errorCode === 'messaging/invalid-registration-token') {
            invalidTokens.push(uniqueTokens[idx]);
          }
        }
      });

      // Cleanup invalid tokens
      if (invalidTokens.length > 0) {
        removeInvalidTokens(invalidTokens);
      }
    }

    return response;
  } catch (error) {
    console.error('❌ Error sending push notification:', error);
    throw error;
  }
}

/**
 * When FCM_APP_RICH_NOTIFICATIONS=true, admin notifications (type admin_broadcast) to the mobile app go as a normal "notification" message:
 * the phone itself shows the title, text and image (the app's own handler shows data-only pushes as
 * text only). Web tokens keep the data-only message, which the service worker renders with the image.
 * Other push types are unchanged. Returns one multicast-style response in the order of `tokens`.
 */
async function mobileTokensAmong(tokens) {
  const mongoose = require('mongoose');
  const models = ['User', 'Vendor', 'Worker'].filter((m) => mongoose.modelNames().includes(m)).map((m) => mongoose.model(m));
  const found = await Promise.all(models.map((M) => M.find({ fcmTokenMobile: { $in: tokens } }).select('fcmTokenMobile').lean()));
  const set = new Set();
  found.flat().forEach((d) => (d.fcmTokenMobile || []).forEach((t) => { if (tokens.includes(t)) set.add(t); }));
  return set;
}

async function sendSplit(tokens, message, data) {
  const messaging = admin.messaging();
  // ON by default: admin pushes reach the app as a `notification` message so the image shows. Until the
  // Flutter app stops showing its own copy, the phone shows two (Android's with the image + the app's
  // plain one). Set FCM_APP_RICH_NOTIFICATIONS=false to go back to one plain, data-only notification.
  const rich = String(process.env.FCM_APP_RICH_NOTIFICATIONS || 'true').toLowerCase() !== 'false';
  if (!rich || data.type !== 'admin_broadcast') return messaging.sendEachForMulticast(message);

  const mobile = await mobileTokensAmong(tokens);
  if (mobile.size === 0) return messaging.sendEachForMulticast(message);

  const webTokens = tokens.filter((t) => !mobile.has(t));
  const appTokens = tokens.filter((t) => mobile.has(t));
  let image = data.image || '';
  if (image) {
    // the phone downloads the image itself: a link that does not open (e.g. a file uploaded from a local
    // machine is not on the live site) just gives a notification without the picture
    try {
      const head = await fetch(image, { method: 'HEAD', signal: AbortSignal.timeout(4000) });
      if (!head.ok) throw new Error(`HTTP ${head.status}`);
    } catch (err) {
      console.warn(`[FCM] image not reachable, sending without it: ${image} (${err.message})`);
      image = '';
    }
  }
  const appMessage = {
    tokens: appTokens,
    data,
    notification: { title: data.title, body: data.body, ...(image ? { imageUrl: image } : {}) },
    // same shape as the Dietvala project's working push: the phone itself plays the sound / vibrates / shows the image
    android: {
      priority: 'high',
      notification: {
        ...(image ? { imageUrl: image } : {}),
        sound: 'default',
        defaultVibrateTimings: true,
        defaultLightSettings: true,
        clickAction: 'FLUTTER_NOTIFICATION_CLICK'
      }
    },
    apns: {
      headers: { 'apns-priority': '10', 'apns-push-type': 'alert' },
      payload: { aps: { 'mutable-content': 1, sound: 'default', alert: { title: data.title, body: data.body } } },
      ...(image ? { fcmOptions: { imageUrl: image } } : {})
    }
  };
  const [app, web] = await Promise.all([
    messaging.sendEachForMulticast(appMessage),
    webTokens.length ? messaging.sendEachForMulticast({ ...message, tokens: webTokens }) : Promise.resolve({ successCount: 0, failureCount: 0, responses: [] })
  ]);
  console.log(`[FCM] admin notification: ${appTokens.length} app token(s) with image, ${webTokens.length} web token(s)`);
  const byToken = new Map();
  appTokens.forEach((t, i) => byToken.set(t, app.responses[i]));
  webTokens.forEach((t, i) => byToken.set(t, web.responses[i]));
  return {
    successCount: app.successCount + web.successCount,
    failureCount: app.failureCount + web.failureCount,
    responses: tokens.map((t) => byToken.get(t))
  };
}

/**
 * Remove invalid FCM tokens from all collections
 * @param {string[]} tokens - Array of invalid tokens to remove
 */
async function removeInvalidTokens(tokens) {
  try {
    console.log(`[FCM Cleanup] Removing ${tokens.length} invalid tokens...`);
    const User = require('../models/User');
    const Vendor = require('../models/Vendor');
    const mongoose = require('mongoose');
    const Worker = mongoose.model('Worker');

    const updateQuery = {
      $pull: {
        fcmTokens: { $in: tokens },
        fcmTokenMobile: { $in: tokens }
      }
    };

    // We run updates in parallel for all collections as a token might belong to any
    await Promise.all([
      User.updateMany({ $or: [{ fcmTokens: { $in: tokens } }, { fcmTokenMobile: { $in: tokens } }] }, updateQuery),
      Vendor.updateMany({ $or: [{ fcmTokens: { $in: tokens } }, { fcmTokenMobile: { $in: tokens } }] }, updateQuery),
      Worker.updateMany({ $or: [{ fcmTokens: { $in: tokens } }, { fcmTokenMobile: { $in: tokens } }] }, updateQuery)
    ]);

    console.log('[FCM Cleanup] ✅ Invalid tokens removed from database');
  } catch (err) {
    console.error('[FCM Cleanup] ❌ Error removing tokens:', err);
  }
}

/**
 * Send notification to a specific user
 * @param {string} userId - User's MongoDB _id
 * @param {Object} payload - Notification payload
 * @param {boolean} includeMobile - Include mobile tokens (default: true)
 */
async function sendNotificationToUser(userId, payload, includeMobile = true) {
  try {
    const User = require('../models/User');
    const user = await User.findById(userId);

    if (!user) {
      console.log(`[FCM] ❌ User not found for notification: ${userId}`);
      return;
    }

    let tokens = [];
    if (user.fcmTokens && user.fcmTokens.length > 0) {
      tokens = [...tokens, ...user.fcmTokens];
    }
    if (includeMobile && user.fcmTokenMobile && user.fcmTokenMobile.length > 0) {
      tokens = [...tokens, ...user.fcmTokenMobile];
    }

    if (tokens.length === 0) {
      console.log(`[FCM] ⚠️ No FCM tokens found for user: ${userId}`);
      return;
    }

    console.log(`[FCM] 📤 Sending notification to user ${user.name} (${userId}) on ${tokens.length} devices`);

    // Add priority and sound for user notifications too
    const finalPayload = {
      ...payload,
      highPriority: payload.priority === 'high' ||
        ['booking_accepted', 'worker_started', 'journey_started', 'work_done', 'work_completed', 'booking_completed', 'vendor_reached', 'visit_verified', 'payment_success', 'payment_received', 'work_started', 'in_progress', 'worker_accepted'].includes(payload.data?.type),
      dataOnly: false // Explicitly disable dataOnly to force system tray notification
    };

    await sendPushNotification(tokens, finalPayload);
  } catch (error) {
    console.error(`[FCM] ❌ Error sending notification to user ${userId}:`, error);
  }
}

/**
 * Send notification to a specific vendor
 * @param {string} vendorId - Vendor's MongoDB _id
 * @param {Object} payload - Notification payload
 * @param {boolean} includeMobile - Include mobile tokens (default: true)
 */
async function sendNotificationToVendor(vendorId, payload, includeMobile = true) {
  try {
    const Vendor = require('../models/Vendor');
    const vendor = await Vendor.findById(vendorId);

    if (!vendor) {
      console.log(`[FCM] ❌ Vendor not found for notification: ${vendorId}`);
      return;
    }

    let tokens = [];
    if (vendor.fcmTokens && vendor.fcmTokens.length > 0) {
      tokens = [...tokens, ...vendor.fcmTokens];
    }
    if (includeMobile && vendor.fcmTokenMobile && vendor.fcmTokenMobile.length > 0) {
      tokens = [...tokens, ...vendor.fcmTokenMobile];
    }

    if (tokens.length === 0) {
      console.log(`[FCM] ⚠️ No FCM tokens found for vendor: ${vendorId}`);
      return;
    }

    console.log(`[FCM] 📤 Sending notification to vendor ${vendor.businessName || vendor.name} (${vendorId}) on ${tokens.length} devices`);

    const finalPayload = {
      ...payload,
      title: `🏢 [Partner] ${payload.title}` // Add identification
    };

    await sendPushNotification(tokens, finalPayload);
  } catch (error) {
    console.error(`[FCM] ❌ Error sending notification to vendor ${vendorId}:`, error);
  }
}

/**
 * Send notification to a specific worker
 * @param {string} workerId - Worker's MongoDB _id
 * @param {Object} payload - Notification payload
 * @param {boolean} includeMobile - Include mobile tokens (default: true)
 */
async function sendNotificationToWorker(workerId, payload, includeMobile = true) {
  try {
    const mongoose = require('mongoose');
    const Worker = mongoose.model('Worker');
    const worker = await Worker.findById(workerId);

    if (!worker) {
      console.log(`[FCM] ❌ Worker not found for notification: ${workerId}`);
      return;
    }

    let tokens = [];
    if (worker.fcmTokens && worker.fcmTokens.length > 0) {
      tokens = [...tokens, ...worker.fcmTokens];
    }
    if (includeMobile && worker.fcmTokenMobile && worker.fcmTokenMobile.length > 0) {
      tokens = [...tokens, ...worker.fcmTokenMobile];
    }

    if (tokens.length === 0) {
      console.log(`[FCM] ⚠️ No FCM tokens found for worker: ${workerId}`);
      return;
    }

    console.log(`[FCM] 📤 Sending notification to worker ${worker.name} (${workerId}) on ${tokens.length} devices`);

    const finalPayload = {
      ...payload,
      title: `👷 [Pro] ${payload.title}` // Add identification
    };

    await sendPushNotification(tokens, finalPayload);
  } catch (error) {
    console.error(`[FCM] ❌ Error sending notification to worker ${workerId}:`, error);
  }
}

/**
 * Send notification to a specific admin
 * @param {string} adminId - Admin's MongoDB _id
 * @param {Object} payload - Notification payload
 * @param {boolean} includeMobile - Include mobile tokens (default: true)
 */
async function sendNotificationToAdmin(adminId, payload, includeMobile = true) {
  try {
    const User = require('../models/User'); // Use User model for admin too as they share collection or separate Admin model?

    let adminUser = null;
    try {
      const Admin = require('../models/Admin');
      adminUser = await Admin.findById(adminId);
    } catch (e) {
      // If Admin model doesn't exist, try User model with role check?
      // Or maybe adminId refers to a User document.
      const User = require('../models/User');
      adminUser = await User.findById(adminId);
    }

    if (!adminUser) {
      console.log(`Admin not found: ${adminId}`);
      return;
    }

    let tokens = [];
    if (adminUser.fcmTokens && adminUser.fcmTokens.length > 0) {
      tokens = [...tokens, ...adminUser.fcmTokens];
    }
    if (includeMobile && adminUser.fcmTokenMobile && adminUser.fcmTokenMobile.length > 0) {
      tokens = [...tokens, ...adminUser.fcmTokenMobile];
    }

    console.log(`[FCM] 📤 Sending notification to admin (${adminId}) on ${tokens.length} devices`);

    const finalPayload = {
      ...payload,
      title: `🛡️ [Admin] ${payload.title}` // Add identification
    };

    await sendPushNotification(tokens, finalPayload);
  } catch (error) {
    console.error(`[FCM] ❌ Error sending notification to admin ${adminId}:`, error);
  }
}

/**
 * Send broadcast push notification to ALL users
 * Fetches all users with FCM tokens and sends in batches of 500
 * @param {Object} payload - Notification payload (title, body, imageUrl, actionUrl, data)
 * @returns {Promise<Object>} - { totalUsers, totalTokens, successCount, failureCount }
 */
async function sendBroadcastToAllUsers(payload) {
  try {
    const User = require('../models/User');
    console.log('[FCM Broadcast] Fetching all users with FCM tokens...');

    // Fetch only users with at least one FCM token
    const users = await User.find({
      isActive: true,
      $or: [
        { fcmTokens: { $exists: true, $not: { $size: 0 } } },
        { fcmTokenMobile: { $exists: true, $not: { $size: 0 } } }
      ]
    }).select('fcmTokens fcmTokenMobile name');

    if (!users || users.length === 0) {
      console.log('[FCM Broadcast] No users with FCM tokens found');
      return { totalUsers: 0, totalTokens: 0, successCount: 0, failureCount: 0 };
    }

    // Collect all unique tokens
    const allTokens = [];
    users.forEach(user => {
      if (user.fcmTokens) allTokens.push(...user.fcmTokens);
      if (user.fcmTokenMobile) allTokens.push(...user.fcmTokenMobile);
    });

    const uniqueTokens = [...new Set(allTokens.filter(t => t && t.trim()))]; 
    console.log(`[FCM Broadcast] Found ${users.length} users, ${uniqueTokens.length} unique tokens`);

    // Send in batches of 500 (FCM multicast limit)
    const BATCH_SIZE = 500;
    let totalSuccess = 0;
    let totalFailure = 0;

    for (let i = 0; i < uniqueTokens.length; i += BATCH_SIZE) {
      const batch = uniqueTokens.slice(i, i + BATCH_SIZE);
      console.log(`[FCM Broadcast] Sending batch ${Math.floor(i/BATCH_SIZE)+1} (${batch.length} tokens)...`);
      try {
        const result = await sendPushNotification(batch, payload);
        totalSuccess += result.successCount || 0;
        totalFailure += result.failureCount || 0;
      } catch (batchError) {
        console.error(`[FCM Broadcast] Batch ${Math.floor(i/BATCH_SIZE)+1} failed:`, batchError.message);
        totalFailure += batch.length;
      }
    }

    console.log(`[FCM Broadcast Users] ✅ Done — Success: ${totalSuccess}, Failed: ${totalFailure}`);
    return {
      totalUsers: users.length,
      totalTokens: uniqueTokens.length,
      successCount: totalSuccess,
      failureCount: totalFailure
    };
  } catch (error) {
    console.error('[FCM Broadcast] ❌ Error in sendBroadcastToAllUsers:', error);
    throw error;
  }
}

/**
 * Send broadcast push notification to ALL vendors
 * Fetches all active vendors with FCM tokens and sends in batches of 500
 * @param {Object} payload - Notification payload (title, body, imageUrl, actionUrl, data)
 * @returns {Promise<Object>} - { totalVendors, totalTokens, successCount, failureCount }
 */
async function sendBroadcastToAllVendors(payload) {
  try {
    const Vendor = require('../models/Vendor');
    console.log('[FCM Broadcast] Fetching all vendors with FCM tokens...');

    const vendors = await Vendor.find({
      isActive: true,
      $or: [
        { fcmTokens: { $exists: true, $not: { $size: 0 } } },
        { fcmTokenMobile: { $exists: true, $not: { $size: 0 } } }
      ]
    }).select('fcmTokens fcmTokenMobile businessName name');

    if (!vendors || vendors.length === 0) {
      console.log('[FCM Broadcast] No vendors with FCM tokens found');
      return { totalVendors: 0, totalTokens: 0, successCount: 0, failureCount: 0 };
    }

    const allTokens = [];
    vendors.forEach(vendor => {
      if (vendor.fcmTokens) allTokens.push(...vendor.fcmTokens);
      if (vendor.fcmTokenMobile) allTokens.push(...vendor.fcmTokenMobile);
    });

    const uniqueTokens = [...new Set(allTokens.filter(t => t && t.trim()))];
    console.log(`[FCM Broadcast] Found ${vendors.length} vendors, ${uniqueTokens.length} unique tokens`);

    const BATCH_SIZE = 500;
    let totalSuccess = 0;
    let totalFailure = 0;

    for (let i = 0; i < uniqueTokens.length; i += BATCH_SIZE) {
      const batch = uniqueTokens.slice(i, i + BATCH_SIZE);
      try {
        const result = await sendPushNotification(batch, payload);
        totalSuccess += result.successCount || 0;
        totalFailure += result.failureCount || 0;
      } catch (batchError) {
        console.error(`[FCM Broadcast] Batch failed:`, batchError.message);
        totalFailure += batch.length;
      }
    }

    console.log(`[FCM Broadcast Vendors] ✅ Done — Success: ${totalSuccess}, Failed: ${totalFailure}`);
    return {
      totalVendors: vendors.length,
      totalTokens: uniqueTokens.length,
      successCount: totalSuccess,
      failureCount: totalFailure
    };
  } catch (error) {
    console.error('[FCM Broadcast] ❌ Error in sendBroadcastToAllVendors:', error);
    throw error;
  }
}

/**
 * Send broadcast push notification to ALL workers
 * Fetches all active workers with FCM tokens and sends in batches of 500
 * @param {Object} payload - Notification payload (title, body, imageUrl, actionUrl, data)
 * @returns {Promise<Object>} - { totalWorkers, totalTokens, successCount, failureCount }
 */
async function sendBroadcastToAllWorkers(payload) {
  try {
    const mongoose = require('mongoose');
    const Worker = mongoose.model('Worker');
    console.log('[FCM Broadcast] Fetching all workers with FCM tokens...');

    const workers = await Worker.find({
      status: 'active',
      $or: [
        { fcmTokens: { $exists: true, $not: { $size: 0 } } },
        { fcmTokenMobile: { $exists: true, $not: { $size: 0 } } }
      ]
    }).select('fcmTokens fcmTokenMobile name');

    if (!workers || workers.length === 0) {
      console.log('[FCM Broadcast] No workers with FCM tokens found');
      return { totalWorkers: 0, totalTokens: 0, successCount: 0, failureCount: 0 };
    }

    const allTokens = [];
    workers.forEach(w => {
      if (w.fcmTokens) allTokens.push(...w.fcmTokens);
      if (w.fcmTokenMobile) allTokens.push(...w.fcmTokenMobile);
    });

    const uniqueTokens = [...new Set(allTokens.filter(t => t && t.trim()))];
    console.log(`[FCM Broadcast] Found ${workers.length} workers, ${uniqueTokens.length} unique tokens`);

    const BATCH_SIZE = 500;
    let totalSuccess = 0;
    let totalFailure = 0;

    for (let i = 0; i < uniqueTokens.length; i += BATCH_SIZE) {
      const batch = uniqueTokens.slice(i, i + BATCH_SIZE);
      try {
        const result = await sendPushNotification(batch, payload);
        totalSuccess += result.successCount || 0;
        totalFailure += result.failureCount || 0;
      } catch (batchError) {
        console.error(`[FCM Broadcast] Worker batch failed:`, batchError.message);
        totalFailure += batch.length;
      }
    }

    console.log(`[FCM Broadcast Workers] ✅ Done — Success: ${totalSuccess}, Failed: ${totalFailure}`);
    return {
      totalWorkers: workers.length,
      totalTokens: uniqueTokens.length,
      successCount: totalSuccess,
      failureCount: totalFailure
    };
  } catch (error) {
    console.error('[FCM Broadcast] ❌ Error in sendBroadcastToAllWorkers:', error);
    throw error;
  }
}

/**
 * Closes an already-shown "New Booking Request" (or similar) OS push notification for a vendor
 * whose bookingId this now no longer applies to — the customer cancelled it, another vendor
 * accepted it first, or the wave timed out. A live 'booking_taken'/'removeVendorBooking' socket
 * event already handles this instantly for a vendor with the app open, but it can't reach a
 * notification already sitting in the OS tray from a moment the app was backgrounded/closed —
 * only another push can do that. See firebase-messaging-sw.js's 'booking_removed' handler, which
 * closes any notification sharing this same tag (bookingId) instead of showing a new one.
 */
async function dismissVendorBookingAlert(vendorId, bookingId) {
  if (!vendorId || !bookingId) return;
  try {
    await sendNotificationToVendor(vendorId, {
      title: 'Booking Update',
      body: 'This booking is no longer available.',
      data: {
        type: 'booking_removed',
        bookingId: String(bookingId)
      }
    });
  } catch (error) {
    console.error(`[FCM] Failed to dismiss stale booking alert for vendor ${vendorId}:`, error);
  }
}

module.exports = {
  absoluteUrl,
  isFirebaseReady,
  getFirebaseInitError,
  sendPushNotification,
  sendNotificationToUser,
  sendNotificationToVendor,
  sendNotificationToWorker,
  sendNotificationToAdmin,
  sendBroadcastToAllUsers,
  sendBroadcastToAllVendors,
  sendBroadcastToAllWorkers,
  dismissVendorBookingAlert
};
