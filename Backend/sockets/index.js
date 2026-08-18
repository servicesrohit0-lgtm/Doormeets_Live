// Socket.io initialization
const { Server } = require('socket.io');
const { authenticateSocket } = require('../middleware/authMiddleware');

let io = null;
const userSockets = new Map();

const initializeSocket = (server) => {
  io = new Server(server, {
    pingTimeout: 60000,
    pingInterval: 25000,
    cors: {
      origin: [process.env.FRONTEND_URL, 'http://localhost:5173', 'http://127.0.0.1:5173'].filter(Boolean),
      credentials: true,
      methods: ["GET", "POST"]
    },
    transports: ['polling', 'websocket']
  });

  // Authentication middleware for Socket.io
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');

      if (!token) {
        return next(new Error('Authentication error: No token provided'));
      }

      // Verify token using the same method as HTTP middleware
      const { verifyAccessToken } = require('../utils/tokenService');
      const decoded = verifyAccessToken(token);

      socket.userId = decoded.userId;
      socket.userRole = decoded.role;

      next();
    } catch (error) {
      next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id} (User: ${socket.userId}, Role: ${socket.userRole})`);

    // Track active socket connections per user
    if (socket.userId) {
      const userIdStr = socket.userId.toString();
      if (!userSockets.has(userIdStr)) {
        userSockets.set(userIdStr, new Set());
      }
      userSockets.get(userIdStr).add(socket.id);
      console.log(`[Socket] User ${userIdStr} connection added. Active sockets: ${userSockets.get(userIdStr).size}`);
    }

    // Join user-specific room for notifications
    if (socket.userRole === 'USER') {
      socket.join(`user_${socket.userId.toString()}`);
    } else if (socket.userRole === 'VENDOR') {
      socket.join(`vendor_${socket.userId.toString()}`);
      socket.join('all_vendors'); // Join global vendor room for broadcasts
      console.log(`[Socket] Vendor ${socket.userId} joined private room and all_vendors room`);
      // Update vendor online status
      updateVendorOnlineStatus(socket.userId, true, socket.id);
      // Re-send still-open nearby offers. The original emit often lands while this socket is
      // reconnecting (FCM save / tab background), and FCM is disabled — without a replay the
      // vendor never sees the search popup.
      setImmediate(() => {
        try {
          const { getScheduler } = require('../services/bookingScheduler');
          const scheduler = getScheduler();
          if (scheduler) {
            scheduler.replayPendingAlertsForVendor(socket.userId, socket).catch((err) => {
              console.error('[Socket] Pending booking replay failed:', err);
            });
          }
        } catch (err) {
          console.error('[Socket] Pending booking replay setup failed:', err);
        }
      });
    } else if (socket.userRole === 'WORKER') {
      socket.join(`worker_${socket.userId.toString()}`);
      // Update worker online status
      updateWorkerOnlineStatus(socket.userId, true, socket.id);
    } else if (socket.userRole === 'ADMIN') {
      socket.join('all_admins');
      console.log(`[Socket] Admin ${socket.userId} joined private room and all_admins room`);
    }

    // Explicit Room Join Events (Fallback/Frontend Initiated)
    socket.on('join_admin_room', (adminId) => {
      if (socket.userRole === 'ADMIN' && socket.userId.toString() === adminId.toString()) {
        socket.join(`admin_${adminId.toString()}`);
        socket.join('all_admins');
        console.log(`Socket ${socket.id} explicitly joined room admin_${adminId} and all_admins`);
      }
    });
    socket.on('join_vendor_room', (vendorId) => {
      // Security check: ensure the socket user actually IS this vendor
      if (socket.userRole === 'VENDOR' && socket.userId.toString() === vendorId.toString()) {
        socket.join(`vendor_${vendorId.toString()}`);
        console.log(`Socket ${socket.id} explicitly joined room vendor_${vendorId}`);
      }
    });

    socket.on('join_user_room', (userId) => {
      // Ensure strings for comparison
      if (socket.userRole === 'USER' && socket.userId.toString() === userId.toString()) {
        socket.join(`user_${userId.toString()}`);
        console.log(`Socket ${socket.id} explicitly joined room user_${userId}`);
      }
    });

    socket.on('join_worker_room', (workerId) => {
      if (socket.userRole === 'WORKER' && socket.userId.toString() === workerId.toString()) {
        socket.join(`worker_${workerId.toString()}`);
        console.log(`Socket ${socket.id} explicitly joined room worker_${workerId}`);
      }
    });

    // Live Tracking Events
    socket.on('join_tracking', async (bookingId) => {
      socket.join(`booking_${bookingId}`);
      console.log(`User ${socket.userId} joined tracking for booking_${bookingId}`);

      // Disconnect Recovery: Send last known location from Redis
      try {
        const { getLiveLocation } = require('../services/redisService');
        const cachedLocation = await getLiveLocation(bookingId);
        if (cachedLocation) {
          socket.emit('live_location_update', cachedLocation);
          console.log(`[Socket] Sent cached location to user for booking ${bookingId}`);
        }
      } catch (error) {
        console.error('[Socket] Error fetching cached location:', error);
      }
    });

    // User asks vendor to wait for 5 minutes
    socket.on('user_wait_request', async (data) => {
      // data: { bookingId, vendorId }
      try {
        const Booking = require('../models/Booking');
        const newExpiresAt = new Date(Date.now() + 300000); // 5 minutes from now

        await Booking.findByIdAndUpdate(data.bookingId, {
          expiresAt: newExpiresAt,
          isBidding: true
        });

        console.log(`[Socket] User ${socket.userId} asked Vendor ${data.vendorId} to wait. Extended to: ${newExpiresAt}`);
        
        if (io) {
          io.to(`vendor_${data.vendorId}`).emit('user_waiting', {
            bookingId: data.bookingId,
            expiresAt: newExpiresAt,
            message: 'User is waiting for more quotes. Please wait 5 minutes.'
          });
        }
      } catch (error) {
        console.error('[Socket] Error handling wait request:', error);
      }
    });

    // Vendor acknowledges receiving booking alert
    socket.on('booking_alert_received', async (data) => {
      try {
        const BookingRequest = require('../models/BookingRequest');
        await BookingRequest.findOneAndUpdate(
          { bookingId: data.bookingId, vendorId: socket.userId },
          { status: 'VIEWED', viewedAt: new Date(), socketDelivered: true }
        );
        console.log(`[Socket] Vendor ${socket.userId} viewed booking ${data.bookingId}`);
      } catch (error) {
        console.error('[Socket] Error updating booking request:', error);
      }
    });

    // Worker/Vendor sets availability
    socket.on('set_availability', async (data) => {
      try {
        const Vendor = require('../models/Vendor');
        const mongoose = require('mongoose');
        const Worker = mongoose.model('Worker');

        if (socket.userRole === 'VENDOR') {
          await Vendor.findByIdAndUpdate(socket.userId, {
            availability: data.status // 'AVAILABLE', 'BUSY', etc.
          });
        } else if (socket.userRole === 'WORKER') {
          await Worker.findByIdAndUpdate(socket.userId, {
            status: data.status, // 'ONLINE', 'BUSY', etc.
            currentAvailability: data.status
          });
        }
        console.log(`[Socket] ${socket.userRole} ${socket.userId} set availability to ${data.status}`);
      } catch (error) {
        console.error('[Socket] Error setting availability:', error);
      }
    });

    // Rate limiting map for location updates
    const locationUpdateTimestamps = new Map();

    socket.on('update_location', async (data) => {
      // data: { bookingId, lat, lng, heading }
      const lat = parseFloat(data.lat);
      const lng = parseFloat(data.lng);
      const heading = parseFloat(data.heading) || 0;

      if (isNaN(lat) || isNaN(lng)) return;

      // Rate limiting: max 1 update per 2 seconds per booking
      const rateLimitKey = `${socket.userId}:${data.bookingId}`;
      const lastUpdate = locationUpdateTimestamps.get(rateLimitKey) || 0;
      const now = Date.now();
      if (now - lastUpdate < 2000) {
        return; // Skip this update, too frequent
      }
      locationUpdateTimestamps.set(rateLimitKey, now);

      const locationPayload = {
        lat,
        lng,
        heading,
        role: socket.userRole
      };

      // DEBUG: Log the broadcast
      console.log(`[Socket] 📍 Broadcasting location to booking_${data.bookingId}:`, { lat: lat.toFixed(6), lng: lng.toFixed(6), heading });

      // 1. Broadcast to everyone in the booking room (User is listening)
      socket.to(`booking_${data.bookingId}`).emit('live_location_update', locationPayload);

      // 2. Cache in Redis with TTL for disconnect recovery
      try {
        const { setLiveLocation, setVendorLocation } = require('../services/redisService');
        await setLiveLocation(data.bookingId, locationPayload, 30); // 30 second TTL

        // Also update vendor geo cache
        if (socket.userRole === 'VENDOR') {
          await setVendorLocation(socket.userId, lat, lng);
        }
      } catch (error) {
        console.error('[Socket] Error caching live location:', error);
      }

      // 3. Save latest location to Database (for initial tracking load)
      try {
        const Vendor = require('../models/Vendor');
        const mongoose = require('mongoose');
        const Worker = mongoose.model('Worker');

        const updateData = {
          location: {
            lat,
            lng,
            heading,
            updatedAt: new Date()
          },
          geoLocation: {
            type: 'Point',
            coordinates: [lng, lat]
          }
        };

        if (socket.userRole === 'VENDOR') {
          await Vendor.findByIdAndUpdate(socket.userId, updateData);
        } else if (socket.userRole === 'WORKER') {
          await Worker.findByIdAndUpdate(socket.userId, updateData);
        }
      } catch (error) {
        console.error('Error saving live location:', error);
      }
    });

    socket.on('disconnect', () => {
      console.log(`Socket disconnected: ${socket.id}`);
      
      let isLastSocket = true;
      if (socket.userId) {
        const userIdStr = socket.userId.toString();
        const sockets = userSockets.get(userIdStr);
        if (sockets) {
          sockets.delete(socket.id);
          console.log(`[Socket] User ${userIdStr} connection removed. Remaining active sockets: ${sockets.size}`);
          if (sockets.size > 0) {
            isLastSocket = false;
          } else {
            userSockets.delete(userIdStr);
          }
        }
      }

      // Update online status ONLY if this was the last active socket connection
      if (isLastSocket) {
        if (socket.userRole === 'VENDOR') {
          updateVendorOnlineStatus(socket.userId, false, null);
        } else if (socket.userRole === 'WORKER') {
          updateWorkerOnlineStatus(socket.userId, false, null);
        }
      }
    });
  });

  console.log('Socket.io initialized successfully');
};

const updateVendorOnlineStatus = async (vendorId, isConnected, socketId) => {
  try {
    const Vendor = require('../models/Vendor');

    // We no longer override isOnline/availability. That is controlled manually by the vendor via API.
    const updateData = {
      currentSocketId: isConnected ? socketId : null,
    };
    
    if (!isConnected) {
      updateData.lastSeenAt = new Date();
    }

    // Update MongoDB
    await Vendor.findByIdAndUpdate(vendorId, updateData);

    console.log(`[Socket] Vendor ${vendorId} is now ${isConnected ? 'CONNECTED' : 'DISCONNECTED'} (socketId=${socketId})`);
  } catch (error) {
    console.error('[Socket] Error updating vendor online status:', error);
  }
};

// Helper function to update worker online status
const updateWorkerOnlineStatus = async (workerId, isConnected, socketId) => {
  try {
    const mongoose = require('mongoose');
    const Worker = mongoose.model('Worker');

    // We no longer override worker status. That is controlled manually via API.
    const updateData = {
      currentSocketId: isConnected ? socketId : null,
    };

    if (!isConnected) {
      updateData.lastSeenAt = new Date();
    }

    // Update MongoDB
    await Worker.findByIdAndUpdate(workerId, updateData);

    console.log(`[Socket] Worker ${workerId} is now ${isConnected ? 'CONNECTED' : 'DISCONNECTED'}`);
  } catch (error) {
    console.error('[Socket] Error updating worker online status:', error);
  }
};

// Get io instance for emitting notifications
const getIO = () => {
  if (!io) {
    throw new Error('Socket.io not initialized');
  }
  return io;
};

module.exports = { initializeSocket, getIO };

