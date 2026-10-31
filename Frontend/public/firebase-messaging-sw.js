/**
 * Firebase Messaging Service Worker
 * Handles background push notifications with sound alerts
 * Like Ola/Uber/Rapido - works even when app is closed
 */

// Take over from an older cached worker immediately instead of waiting for every tab to close.
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

// Handle notification clicks before Firebase Messaging installs its own click handler.
// This keeps FCM from opening its default link (the app home) instead of our admin target.
self.addEventListener('notificationclick', (event) => {
  event.stopImmediatePropagation();
  const data = event.notification.data || {};
  const action = event.action;
  event.notification.close();

  let target = data.actionUrl || data.url || data.link || '/';
  if (action === 'reject' || action === 'decline') return;
  if (action === 'accept' && data.bookingId) {
    target = data.notificationType === 'job_assigned'
      ? `/worker/booking/${data.bookingId}`
      : `/vendor/booking/${data.bookingId}`;
  } else if ((action === 'view' || action === 'track') && data.bookingId) {
    target = data.link || `/user/booking/${data.bookingId}`;
  } else if (action === 'rate' && data.bookingId) {
    target = `/user/booking/${data.bookingId}?rate=true`;
  }
  if (target && !target.startsWith('http')) target = new URL(target, self.location.origin).href;

  event.waitUntil((async () => {
    const openClients = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of openClients) {
      if (!('focus' in client)) continue;
      await client.focus();
      if ('navigate' in client) {
        try {
          await client.navigate(target);
          return;
        } catch (err) {
          console.error('[SW] Navigation failed; opening target in a new window:', err);
        }
      }
    }
    if (clients.openWindow) return clients.openWindow(target);
  })());
});

// Import Firebase scripts
importScripts('https://www.gstatic.com/firebasejs/9.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.0.0/firebase-messaging-compat.js');

// Import Firebase configuration from untracked file to prevent credentials leak in Git
try {
  importScripts('/firebase-config.js');
} catch (err) {
  console.warn('Could not load /firebase-config.js. Push notifications will not work without configuration.', err);
}

// Fallback: the page registers this worker as /firebase-messaging-sw.js?apiKey=...&projectId=...
// (public web config), so it works when /firebase-config.js is missing on the server.
const configFromUrl = (() => {
  const q = new URL(self.location.href).searchParams;
  const c = {};
  ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'].forEach((k) => { if (q.get(k)) c[k] = q.get(k); });
  return c;
})();
const firebaseConfig = (self.firebaseConfig && self.firebaseConfig.apiKey) ? self.firebaseConfig : configFromUrl;

// Initialize Firebase only if config is loaded
if (firebaseConfig.apiKey) {
  firebase.initializeApp(firebaseConfig);
}

// Get messaging instance
const messaging = firebase.apps.length > 0 ? firebase.messaging() : null;

// Notification sounds based on type
const NOTIFICATION_SOUNDS = {
  new_booking: '/booking-alert.mp3',
  booking_accepted: '/success.mp3',
  worker_assigned: '/notification.mp3',
  job_assigned: '/booking-alert.mp3',
  booking_completed: '/success.mp3',
  default: '/notification.mp3'
};

// Handle background messages
if (messaging) {
  messaging.onBackgroundMessage((payload) => {
    console.log('[SW] 🔔 Background message received:', payload);

    const data = payload.data || {};
    const notification = payload.notification || {};
    const notificationType = data.type || 'default';

    // A push with a `notification` block is already shown by FCM/the browser: drawing it again here
    // would be a duplicate. Only data-only pushes are drawn by this worker.
    if (payload.notification && notificationType !== 'booking_removed') {
      console.log('[SW] notification block present, FCM shows it');
      return;
    }

    // A 'new_booking'/'job_assigned' alert already shown in the OS tray (requireInteraction:
    // true, so it sits there until the vendor acts) has no way to be taken back once the booking
    // it was for gets cancelled by the customer, taken by another vendor, or times out — a live
    // socket 'removeVendorBooking' event only ever reaches the app's own in-memory state, it
    // can't reach into the notification shade. This is the other half: a real (silent, no new
    // bubble shown) push carrying the SAME tag (bookingId) as the original alert, whose only job
    // is to find and close it. See userBookingController.js/vendorBookingController.js/
    // bookingScheduler.js's own dismissal points for where this gets sent from.
    if (notificationType === 'booking_removed') {
      const removeTag = data.bookingId;
      if (!removeTag) return;
      // onBackgroundMessage's own return value is what FCM awaits (there is no `event` object
      // here to call waitUntil on, unlike a raw 'push' listener) — same pattern the normal
      // showNotification path below already relies on.
      return self.registration.getNotifications({ tag: removeTag }).then((matches) => {
        matches.forEach((n) => n.close());
      }).catch((err) => console.error('[SW] Failed to close stale booking notification:', err));
    }

    // Determine notification style based on type
    // Prioritize data properties for data-only notifications
    let notificationTitle = data.title || notification.title;
    let notificationBody = data.body || notification.body;

    // If absolutely no content, do not show notification (prevent empty bubbles)
    if (!notificationTitle && !notificationBody) {
      console.log('[SW] 🚫 Skipping empty notification');
      return;
    }

    // Default fallbacks if one is missing
    notificationTitle = notificationTitle || 'App Notification';
    notificationBody = notificationBody || 'You have a new update.';

    let icon = data.icon || notification.icon || '/vite.svg';
    let badge = '/vite.svg';
    let tag = data.bookingId || `notification-${Date.now()}`;
    let requireInteraction = false;
    let vibrate = [200, 100, 200];
    let actions = [];

    // Enhanced styling for different notification types
    switch (notificationType) {
      case 'booking_requested':
        notificationTitle = notificationTitle || '📅 Booking Created!';
        notificationBody = notificationBody || 'Your service request has been received.';
        vibrate = [200, 100];
        actions = [
          { action: 'view', title: '👁️ View Status' }
        ];
        break;

      case 'new_booking':
        // High priority booking alert - like Ola/Uber
        notificationTitle = data.title || notification.title || '🔔 New Booking Request!';
        notificationBody = data.body || notification.body || 'You have a new service request.';
        requireInteraction = true; // Keep notification visible until user interacts
        vibrate = [500, 200, 500, 200, 500]; // Strong vibration pattern
        actions = [
          { action: 'accept', title: '✓ Accept', icon: '/icons/accept.png' },
          { action: 'reject', title: '✗ Decline', icon: '/icons/reject.png' }
        ];
        break;

      case 'job_assigned':
        // Worker job assignment - urgent
        notificationTitle = data.title || notification.title || '🔔 New Job Assigned!';
        notificationBody = data.body || notification.body || 'You have been assigned a new job.';
        requireInteraction = true;
        vibrate = [500, 200, 500, 200, 500];
        actions = [
          { action: 'accept', title: '✓ Accept Job', icon: '/icons/accept.png' },
          { action: 'view', title: '👁️ View Details' }
        ];
        break;

      case 'booking_accepted':
        notificationTitle = data.title || notification.title || '✅ Booking Confirmed!';
        notificationBody = data.body || notification.body || 'Your booking has been accepted.';
        vibrate = [200, 100, 200];
        actions = [
          { action: 'view', title: '👁️ View Booking' }
        ];
        break;

      case 'worker_assigned':
        notificationTitle = data.title || notification.title || '👷 Worker Assigned';
        notificationBody = data.body || notification.body || 'A professional has been assigned to your booking.';
        vibrate = [200, 100, 200];
        actions = [
          { action: 'track', title: '📍 Track Worker' }
        ];
        break;

      case 'journey_started':
      case 'worker_started':
        notificationTitle = data.title || notification.title || '📍 Professional is on the way!';
        notificationBody = data.body || notification.body || 'Your service provider has started their journey.';
        requireInteraction = true;
        vibrate = [500, 200, 500];
        actions = [
          { action: 'track', title: '📍 Track Arrival', icon: '/icons/track.png' }
        ];
        break;

      case 'work_done':
      case 'worker_completed':
        notificationTitle = data.title || notification.title || '✅ Work Finished!';
        notificationBody = data.body || notification.body || 'Professional has finished the work and is preparing the bill.';
        requireInteraction = true;
        vibrate = [200, 100, 200, 100, 200];
        actions = [
          { action: 'view', title: '👁️ View Summary' }
        ];
        break;

      case 'booking_completed':
        notificationTitle = data.title || notification.title || '🎉 Booking Completed!';
        notificationBody = data.body || notification.body || 'Service has been completed successfully.';
        vibrate = [200, 100, 200, 100, 200];
        actions = [
          { action: 'rate', title: '⭐ Rate Now' }
        ];
        break;

      case 'admin_broadcast':
        // Admin-sent marketing / informational notification (Zomato-style)
        notificationTitle = data.title || notification.title || '📢 New Update!';
        notificationBody = data.body || notification.body || 'You have a new message.';
        vibrate = [300, 100, 300];
        // If admin set an action URL, add a CTA button
        if (data.actionUrl) {
          actions = [{ action: 'open_url', title: '👉 Tap to View' }];
        }
        break;
    }

    const notificationOptions = {
      body: notificationBody,
      icon: icon,
      badge: badge,
      tag: tag,
      sound: NOTIFICATION_SOUNDS[notificationType] || NOTIFICATION_SOUNDS.default,
      data: {
        ...data,
        notificationType: notificationType,
        // Support both actionUrl (admin broadcast) and link/url (existing)
        url: data.actionUrl || data.link || data.url || '/',
        timestamp: Date.now()
      },
      // Show image if provided (admin broadcast rich notifications)
      image: data.imageUrl || data.image || notification.image || null,
      // Vibration pattern for mobile devices
      vibrate: vibrate,
      // Keep notification until user interacts (for important ones)
      requireInteraction: requireInteraction,
      // Action buttons
      actions: actions,
      // Sound will be played by the system for high priority
      silent: false,
      // Renotify even if same tag exists
      renotify: true,
      // Timestamp
      timestamp: Date.now()
    };

    // Show the notification ONLY if app is not in foreground (to avoid duplicate with in-app socket toast)
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        const isVisible = clientList.some(function (client) {
          return client.visibilityState === 'visible';
        });

        // Always show admin broadcasts even if tab is visible/focused, so user gets live push validation
        if (isVisible && notificationType !== 'test' && notificationType !== 'admin_broadcast' && !data.imageUrl && !data.image) {
          console.log('[SW] 🚫 App is visible, skipping system notification to avoid duplicate');
          return;
        }

        return self.registration.showNotification(notificationTitle, notificationOptions);
      })
      .catch(function (err) {
        console.error('[SW] ⚠️ Error checking clients, falling back to notification:', err);
        return self.registration.showNotification(notificationTitle, notificationOptions);
      });
  });
}

// Handle notification click
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] 📱 Notification clicked:', event.action, event.notification.data);

  const notification = event.notification;
  const data = notification.data || {};
  const action = event.action;

  // Close the notification
  notification.close();

  let urlToOpen = data.url || data.link || '/';

  // Handle different actions
  switch (action) {
    case 'accept':
      // Accept booking/job - navigate to details page
      if (data.bookingId) {
        if (data.notificationType === 'job_assigned') {
          // Worker routes are mounted as /worker/booking/:id (see WorkerRoutes.jsx) — there is no
          // /worker/job/:id route, so this used to land on a blank screen with no matching route.
          urlToOpen = `/worker/booking/${data.bookingId}`;
        } else {
          // Vendor routes are mounted as /vendor/booking/:id (singular) — the plural form here
          // matched no route either, so tapping "Accept" on a new-booking push notification (or
          // its body, whose data.url is set server-side to the same shape — see
          // userBookingController.js / bookingScheduler.js / bookingAvailabilityScheduler.js)
          // opened a blank screen instead of the booking.
          urlToOpen = `/vendor/booking/${data.bookingId}`;
        }
      }
      break;

    case 'reject':
    case 'decline':
      // User rejected - just close notification
      return;

    case 'view':
    case 'track':
      // View details
      if (data.bookingId) {
        urlToOpen = data.link || `/user/booking/${data.bookingId}`;
      }
      break;

    case 'rate':
      // Navigate to rating page
      if (data.bookingId) {
        urlToOpen = `/user/booking/${data.bookingId}?rate=true`;
      }
      break;

    case 'open_url':
      urlToOpen = data.actionUrl || data.link || data.url || '/';
      break;

    default:
      // Default click - open admin actionUrl if present, else link/url
      urlToOpen = data.actionUrl || data.link || data.url || '/';
  }

  // Ensure URL is absolute
  const origin = self.location.origin;
  if (urlToOpen && !urlToOpen.startsWith('http')) {
    urlToOpen = new URL(urlToOpen, origin).href;
  }

  // Open or focus the app
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // For mobile devices, focus existing client if open and navigate, otherwise open new window
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if (urlToOpen && 'navigate' in client) {
            try {
              client.navigate(urlToOpen);
              return;
            } catch (e) {
              console.error('[SW] Navigation failed, opening new window:', e);
            }
          }
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});

// Handle notification close
self.addEventListener('notificationclose', (event) => {
  console.log('[SW] ❌ Notification closed:', event.notification.data);
});

// Handle push events for additional processing
self.addEventListener('push', (event) => {
  console.log('[SW] 📨 Push event received:', event);
});

// Install event
self.addEventListener('install', (event) => {
  console.log('[SW] 📦 Service Worker installing...');
  self.skipWaiting();
});

// Activate event
self.addEventListener('activate', (event) => {
  console.log('[SW] ✅ Service Worker activated');
  event.waitUntil(clients.claim());
});

console.log('[SW] 🚀 Firebase Messaging Service Worker loaded');
