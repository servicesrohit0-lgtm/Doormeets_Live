/**
 * Admin Notification Controller
 * Allows admins to send targeted or broadcast push notifications
 * to users and/or vendors — Zomato-style with image & URL support.
 */

const Notification = require('../../models/Notification');
const User = require('../../models/User');
const { getCityOnlyFilter, getVendorQueryFilter, getWorkerQueryFilter } = require('../../utils/adminFilterHelper');

// Zone/City admins may only message (or even search for) people inside their own scope. Each
// scope is {} for Super Admin (no restriction). inScope() is the single-target check.
const inScope = async (Model, id, scope) =>
  Object.keys(scope).length === 0 || !!(await Model.exists({ $and: [{ _id: id }, scope] }));
const OUT_OF_SCOPE = { success: false, message: 'This recipient is outside your assigned zone.' };
const Vendor = require('../../models/Vendor');
const {
  sendNotificationToUser,
  sendNotificationToVendor,
  sendNotificationToWorker,
  sendBroadcastToAllUsers,
  sendBroadcastToAllVendors,
  sendBroadcastToAllWorkers
} = require('../../services/firebaseAdmin');
const mongoose = require('mongoose');
const Worker = require('../../models/Worker');

// ─── Helper: build FCM payload from admin form data ─────────────────────────
function buildFCMPayload({ title, body, imageUrl, actionUrl }) {
  return {
    title,
    body,
    imageUrl: imageUrl || null,
    actionUrl: actionUrl || null,
    highPriority: true,
    data: {
      type: 'admin_broadcast',
      ...(actionUrl && { actionUrl }),
      ...(imageUrl && { imageUrl })
    }
  };
}

// ─── 1. Send notification to a specific User ─────────────────────────────────
const sendToUser = async (req, res) => {
  try {
    const { userId, title, body, imageUrl, actionUrl } = req.body;

    if (!userId || !title || !body) {
      return res.status(400).json({
        success: false,
        message: 'userId, title, and body are required'
      });
    }

    const user = await User.findById(userId).select('name phone fcmTokens fcmTokenMobile');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (!(await inScope(User, userId, await getCityOnlyFilter(req.user)))) {
      return res.status(403).json(OUT_OF_SCOPE);
    }

    // Save notification to DB
    const notification = await Notification.create({
      userId,
      type: 'admin_broadcast',
      title,
      message: body,
      imageUrl: imageUrl || null,
      actionUrl: actionUrl || null,
      data: { sentBy: req.user?.id, targetType: 'specific_user' }
    });

    // Send FCM push
    const payload = buildFCMPayload({ title, body, imageUrl, actionUrl });
    await sendNotificationToUser(userId, payload);

    // Real-time socket event emission to user's room for instant UI update
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        io.to(`user_${userId.toString()}`).emit('notification', notification);
      }
    } catch (sockErr) {
      console.log('[Admin Notif] Socket emit user error:', sockErr.message);
    }

    console.log(`[Admin Notif] Sent to user: ${user.name} (${userId})`);

    res.status(200).json({
      success: true,
      message: `Notification "${title}" sent to user ${user.name}`,
      notification
    });
  } catch (error) {
    console.error('[Admin Notif] sendToUser error:', error);
    res.status(500).json({ success: false, message: 'Failed to send notification' });
  }
};

// ─── 2. Broadcast to ALL Users ────────────────────────────────────────────────
const sendToAllUsers = async (req, res) => {
  try {
    const { title, body, imageUrl, actionUrl } = req.body;

    if (!title || !body) {
      return res.status(400).json({
        success: false,
        message: 'title and body are required'
      });
    }

    const payload = buildFCMPayload({ title, body, imageUrl, actionUrl });

    // 1. Fetch all active users
    const allUsers = await User.find({ $and: [{ isActive: true }, await getCityOnlyFilter(req.user)] }).select('_id');

    // 2. Insert notification records for all users in DB so it shows in in-app notification bell
    if (allUsers.length > 0) {
      const docsToInsert = allUsers.map(u => ({
        userId: u._id,
        type: 'admin_broadcast',
        title,
        message: body,
        imageUrl: imageUrl || null,
        actionUrl: actionUrl || null,
        data: {
          sentBy: req.user?.id,
          targetType: 'all_users',
          isBroadcast: true
        }
      }));
      await Notification.insertMany(docsToInsert);
    }

    // 3. Send FCM Push Notification
    const result = await sendBroadcastToAllUsers(payload);

    console.log(`[Admin Notif] Broadcast to all users (${allUsers.length}): Success=${result.successCount}, Failed=${result.failureCount}`);

    res.status(200).json({
      success: true,
      message: `Broadcast "${title}" sent to ${allUsers.length} users`,
      stats: result
    });
  } catch (error) {
    console.error('[Admin Notif] sendToAllUsers error:', error);
    res.status(500).json({ success: false, message: 'Failed to send broadcast notification' });
  }
};

// ─── 3. Send notification to a specific Vendor ───────────────────────────────
const sendToVendor = async (req, res) => {
  try {
    const { vendorId, title, body, imageUrl, actionUrl } = req.body;

    if (!vendorId || !title || !body) {
      return res.status(400).json({
        success: false,
        message: 'vendorId, title, and body are required'
      });
    }

    const vendor = await Vendor.findById(vendorId).select('name businessName fcmTokens fcmTokenMobile');
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }
    if (!(await inScope(Vendor, vendorId, await getVendorQueryFilter(req.user)))) {
      return res.status(403).json(OUT_OF_SCOPE);
    }

    const notification = await Notification.create({
      vendorId,
      type: 'admin_broadcast',
      title,
      message: body,
      imageUrl: imageUrl || null,
      actionUrl: actionUrl || null,
      data: { sentBy: req.user?.id, targetType: 'specific_vendor' }
    });

    const payload = buildFCMPayload({ title, body, imageUrl, actionUrl });
    await sendNotificationToVendor(vendorId, payload);

    // Real-time socket event emission to vendor's room for instant UI update
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        io.to(`vendor_${vendorId.toString()}`).emit('notification', notification);
      }
    } catch (sockErr) {
      console.log('[Admin Notif] Socket emit vendor error:', sockErr.message);
    }

    const vendorName = vendor.businessName || vendor.name;
    console.log(`[Admin Notif] Sent to vendor: ${vendorName} (${vendorId})`);

    res.status(200).json({
      success: true,
      message: `Notification "${title}" sent to vendor ${vendorName}`,
      notification
    });
  } catch (error) {
    console.error('[Admin Notif] sendToVendor error:', error);
    res.status(500).json({ success: false, message: 'Failed to send notification' });
  }
};

// ─── 4. Broadcast to ALL Vendors ─────────────────────────────────────────────
const sendToAllVendors = async (req, res) => {
  try {
    const { title, body, imageUrl, actionUrl } = req.body;

    if (!title || !body) {
      return res.status(400).json({
        success: false,
        message: 'title and body are required'
      });
    }

    const payload = buildFCMPayload({ title, body, imageUrl, actionUrl });

    // 1. Fetch all active vendors
    const allVendors = await Vendor.find({ $and: [{ isActive: true }, await getVendorQueryFilter(req.user)] }).select('_id');

    // 2. Insert notification records for all vendors in DB so it shows in in-app notification bell
    if (allVendors.length > 0) {
      const docsToInsert = allVendors.map(v => ({
        vendorId: v._id,
        type: 'admin_broadcast',
        title,
        message: body,
        imageUrl: imageUrl || null,
        actionUrl: actionUrl || null,
        data: {
          sentBy: req.user?.id,
          targetType: 'all_vendors',
          isBroadcast: true
        }
      }));
      await Notification.insertMany(docsToInsert);
    }

    // 3. Send FCM Push Notification
    const result = await sendBroadcastToAllVendors(payload);

    console.log(`[Admin Notif] Broadcast to all vendors (${allVendors.length}): Success=${result.successCount}, Failed=${result.failureCount}`);

    res.status(200).json({
      success: true,
      message: `Broadcast "${title}" sent to ${allVendors.length} vendors`,
      stats: result
    });
  } catch (error) {
    console.error('[Admin Notif] sendToAllVendors error:', error);
    res.status(500).json({ success: false, message: 'Failed to send broadcast notification' });
  }
};

// ─── 5. Get Admin Broadcast History ──────────────────────────────────────────
const getBroadcastHistory = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Fetch admin_broadcast notifications (no userId/vendorId = broadcast, others = targeted)
    const notifications = await Notification.find({ type: 'admin_broadcast' })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Notification.countDocuments({ type: 'admin_broadcast' });

    res.status(200).json({
      success: true,
      data: notifications,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('[Admin Notif] getBroadcastHistory error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch notification history' });
  }
};

// ─── 6. Search Users for targeting ───────────────────────────────────────────
const searchUsers = async (req, res) => {
  try {
    const { q } = req.query;
    let queryObj = { isActive: true };

    if (q && q.trim().length >= 1) {
      queryObj.$or = [
        { name: { $regex: q.trim(), $options: 'i' } },
        { phone: { $regex: q.trim(), $options: 'i' } },
        { email: { $regex: q.trim(), $options: 'i' } }
      ];
    }

    const users = await User.find({ $and: [queryObj, await getCityOnlyFilter(req.user)] })
      .select('name phone email profilePhoto')
      .limit(30)
      .lean();

    res.status(200).json({ success: true, data: users });
  } catch (error) {
    console.error('[Admin Notif] searchUsers error:', error);
    res.status(500).json({ success: false, message: 'Failed to search users' });
  }
};

// ─── 7. Search Vendors for targeting ─────────────────────────────────────────
const searchVendors = async (req, res) => {
  try {
    const { q } = req.query;
    let queryObj = { isActive: true };

    if (q && q.trim().length >= 1) {
      queryObj.$or = [
        { businessName: { $regex: q.trim(), $options: 'i' } },
        { name: { $regex: q.trim(), $options: 'i' } },
        { phone: { $regex: q.trim(), $options: 'i' } }
      ];
    }

    const vendors = await Vendor.find({ $and: [queryObj, await getVendorQueryFilter(req.user)] })
      .select('name businessName phone')
      .limit(30)
      .lean();

    res.status(200).json({ success: true, data: vendors });
  } catch (error) {
    console.error('[Admin Notif] searchVendors error:', error);
    res.status(500).json({ success: false, message: 'Failed to search vendors' });
  }
};

// ─── 8. Delete a Broadcast Notification ──────────────────────────────────────
const deleteNotification = async (req, res) => {
  try {
    const { id } = req.params;
    const notification = await Notification.findByIdAndDelete(id);

    if (!notification) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    res.status(200).json({ success: true, message: 'Notification deleted successfully' });
  } catch (error) {
    console.error('[Admin Notif] deleteNotification error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete notification' });
  }
};

// ─── 9. Send notification to a specific Worker ───────────────────────────────
const sendToWorker = async (req, res) => {
  try {
    const { workerId, title, body, imageUrl, actionUrl } = req.body;

    if (!workerId || !title || !body) {
      return res.status(400).json({
        success: false,
        message: 'workerId, title, and body are required'
      });
    }

    const worker = await Worker.findById(workerId).select('name phone fcmTokens fcmTokenMobile');
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    if (!(await inScope(Worker, workerId, await getWorkerQueryFilter(req.user)))) {
      return res.status(403).json(OUT_OF_SCOPE);
    }

    const notification = await Notification.create({
      workerId,
      type: 'admin_broadcast',
      title,
      message: body,
      imageUrl: imageUrl || null,
      actionUrl: actionUrl || null,
      data: { sentBy: req.user?.id, targetType: 'specific_worker' }
    });

    const payload = buildFCMPayload({ title, body, imageUrl, actionUrl });
    await sendNotificationToWorker(workerId, payload);

    console.log(`[Admin Notif] Sent to worker: ${worker.name} (${workerId})`);

    res.status(200).json({
      success: true,
      message: `Notification "${title}" sent to worker ${worker.name}`,
      notification
    });
  } catch (error) {
    console.error('[Admin Notif] sendToWorker error:', error);
    res.status(500).json({ success: false, message: 'Failed to send notification' });
  }
};

// ─── 10. Broadcast to ALL Workers ─────────────────────────────────────────────
const sendToAllWorkers = async (req, res) => {
  try {
    const { title, body, imageUrl, actionUrl } = req.body;

    if (!title || !body) {
      return res.status(400).json({
        success: false,
        message: 'title and body are required'
      });
    }

    const payload = buildFCMPayload({ title, body, imageUrl, actionUrl });

    // 1. Fetch all active workers
    const allWorkers = await Worker.find({ $and: [{ status: 'active' }, await getWorkerQueryFilter(req.user)] }).select('_id');

    // 2. Insert notification records for all workers in DB so it shows in in-app notification bell
    if (allWorkers.length > 0) {
      const docsToInsert = allWorkers.map(w => ({
        workerId: w._id,
        type: 'admin_broadcast',
        title,
        message: body,
        imageUrl: imageUrl || null,
        actionUrl: actionUrl || null,
        data: {
          sentBy: req.user?.id,
          targetType: 'all_workers',
          isBroadcast: true
        }
      }));
      await Notification.insertMany(docsToInsert);
    }

    // 3. Send FCM Push Notification
    const result = await sendBroadcastToAllWorkers(payload);

    console.log(`[Admin Notif] Broadcast to all workers (${allWorkers.length}): Success=${result.successCount}, Failed=${result.failureCount}`);

    res.status(200).json({
      success: true,
      message: `Broadcast "${title}" sent to ${allWorkers.length} workers`,
      stats: result
    });
  } catch (error) {
    console.error('[Admin Notif] sendToAllWorkers error:', error);
    res.status(500).json({ success: false, message: 'Failed to send broadcast notification' });
  }
};

// ─── 11. Search Workers for targeting ─────────────────────────────────────────
const searchWorkers = async (req, res) => {
  try {
    const { q } = req.query;
    let queryObj = {};

    if (q && q.trim().length >= 1) {
      queryObj.$or = [
        { name: { $regex: q.trim(), $options: 'i' } },
        { phone: { $regex: q.trim(), $options: 'i' } }
      ];
    }

    const workers = await Worker.find({ $and: [queryObj, await getWorkerQueryFilter(req.user)] })
      .select('name phone')
      .limit(30)
      .lean();

    res.status(200).json({ success: true, data: workers });
  } catch (error) {
    console.error('[Admin Notif] searchWorkers error:', error);
    res.status(500).json({ success: false, message: 'Failed to search workers' });
  }
};

module.exports = {
  sendToUser,
  sendToAllUsers,
  sendToVendor,
  sendToAllVendors,
  sendToWorker,
  sendToAllWorkers,
  getBroadcastHistory,
  searchUsers,
  searchVendors,
  searchWorkers,
  deleteNotification
};
