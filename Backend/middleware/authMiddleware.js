const { verifyAccessToken } = require('../utils/tokenService');
const User = require('../models/User');
const Vendor = require('../models/Vendor');
const Worker = require('../models/Worker');
const Admin = require('../models/Admin');
const ShopOwner = require('../models/ShopOwner');
const { USER_ROLES } = require('../utils/constants');
const { getAdminZoneScope } = require('../utils/adminFilterHelper');

const isAdminRole = (role) => role === USER_ROLES.ADMIN || role === 'super_admin' || role === 'admin' || role === 'ADMIN' || role === 'ZONE_ADMIN' || role === 'zone_admin' || role === 'CITY_ADMIN';

const authMemoryCache = new Map();
// 100ms micro-cache, purely to collapse duplicate simultaneous lookups. It caches the
// DB read only -- account-status gates re-run on every request (see checkAccountStatus).
const CACHE_TTL_MS = 100;

const getCachedUser = (key) => {
  const cached = authMemoryCache.get(key);
  if (cached && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
    return cached.data;
  }
  return null;
};

const setCachedUser = (key, data) => {
  authMemoryCache.set(key, { timestamp: Date.now(), data });
};

/**
 * Per-request account status gates.
 *
 * These MUST run on every request, including cache hits -- they are the checks that
 * revoke access for deleted, frozen, unapproved, or superseded-session accounts. They
 * are field reads on an already-loaded object, so running them on the cache-hit path
 * costs nothing the cache exists to save.
 *
 * Returns null when the request may proceed, or { status, body } to reject with.
 */
const checkAccountStatus = (user, role, decoded, req) => {
  if (!user) return null;

  if (user.isDeleted) {
    return { status: 401, body: { success: false, message: 'Account has been deleted.' } };
  }

  if (user.isFrozen) {
    return {
      status: 403,
      body: {
        success: false,
        code: 'ACCOUNT_FROZEN',
        message: `Your account has been frozen. Reason: ${user.freezeReason || 'Contact support'}. Please contact support.`
      }
    };
  }

  // Vendors awaiting approval may only reach onboarding-related endpoints.
  if ((role === USER_ROLES.VENDOR || role === 'vendor') && user.approvalStatus !== 'approved') {
    const allowedPaths = ['/verification', '/training', '/profile', '/subscription', '/auth'];
    const isAllowedPath = allowedPaths.some(p => req.baseUrl.includes(p) || req.path.includes(p));
    if (!isAllowedPath) {
      return {
        status: 403,
        body: {
          success: false,
          code: 'ACCOUNT_PENDING',
          message: 'Your vendor account is pending approval or has been rejected.'
        }
      };
    }
  }

  // Admin sign-out of every device: a token issued before the last forced reset is dead.
  if (isAdminRole(role) && user.passwordChangedAt && decoded && decoded.iat &&
    decoded.iat < Math.floor(new Date(user.passwordChangedAt).getTime() / 1000)) {
    return { status: 401, body: { success: false, message: 'Your session has ended. Please login again.' } };
  }

  // Single-device logout: a newer login invalidates older tokens.
  if (
    process.env.NODE_ENV === 'production' &&
    user.loginSessionId &&
    decoded.loginSessionId &&
    user.loginSessionId !== decoded.loginSessionId
  ) {
    return {
      status: 401,
      body: { success: false, message: 'Account logged in on another device. Please login again.' }
    };
  }

  return null;
};

/**
 * Authentication middleware - verifies JWT token
 */
const authenticate = async (req, res, next) => {
  try {
    // Get token from header
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies && req.cookies.accessToken) {
      token = req.cookies.accessToken;
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please login.'
      });
    }

    // Verify token
    let decoded;
    try {
      decoded = verifyAccessToken(token);
      // console.log('Decoded Token:', decoded); // Debug
    } catch (error) {
      console.error('Token verification failed:', error.message);
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired token. Please login again.'
      });
    }

    // Get user based on role (check cache first)
    const cacheKey = `${decoded.role}:${decoded.userId}`;
    let user = getCachedUser(cacheKey);

    if (user) {
      // Cache hits are still subject to every account-status gate.
      const cachedRejection = checkAccountStatus(user, decoded.role, decoded, req);
      if (cachedRejection) {
        authMemoryCache.delete(cacheKey);
        return res.status(cachedRejection.status).json(cachedRejection.body);
      }

      req.user = { ...user, id: user._id.toString() };
      req.userId = decoded.userId;
      req.userRole = decoded.role;
      if (isAdminRole(decoded.role)) {
        req.admin = req.user;
        // Every admin request gets its zone scope resolved right here, once, regardless of
        // which route file handles it — controllers/middleware read req.zoneScope instead of
        // each re-deriving it (and instead of trusting anything the client supplied). See
        // utils/adminFilterHelper.getAdminZoneScope / middleware/zoneMiddleware.js.
        req.zoneScope = await getAdminZoneScope(req.user);
      }
      return next();
    }

    // Cache miss - Fetch from DB.
    // Status gates are NOT applied here; they run once, below, via checkAccountStatus,
    // so the cache-hit and cache-miss paths cannot drift apart.
    switch (decoded.role) {
      case USER_ROLES.USER:
        user = await User.findById(decoded.userId).select('-password').lean();
        break;
      case USER_ROLES.VENDOR:
      case 'vendor': {
        const userDoc = await Vendor.findById(decoded.userId).select('-password');
        // Auto-reject vendors whose police-verification deadline has passed. This is a
        // write, so it stays on the cache-miss path only.
        if (userDoc && !userDoc.isDeleted) {
          const now = new Date();
          const pv = userDoc.policeVerification || {};
          const isPending = pv.status === 'pending' || !pv.documentUrl;
          if (userDoc.approvalStatus !== 'approved' && isPending && pv.dueDate && new Date(pv.dueDate) < now) {
            userDoc.approvalStatus = 'rejected';
            userDoc.policeVerification.status = 'rejected';
            userDoc.policeVerification.documentUrl = null;
            userDoc.policeVerification.rejectionReason = 'Police verification deadline expired. Please re-fill documents.';
            userDoc.aadhar = { number: null, document: null, backDocument: null };
            userDoc.pan = { number: null, document: null };
            await userDoc.save();
          }
        }
        user = userDoc ? userDoc.toObject() : null;
        break;
      }
      case USER_ROLES.WORKER:
        user = await Worker.findById(decoded.userId).select('-password').lean();
        break;
      case USER_ROLES.ADMIN:
      case 'super_admin':
      case 'admin':
      case 'ADMIN':
      case 'ZONE_ADMIN':
      case 'zone_admin':
      case 'CITY_ADMIN':
        user = await Admin.findById(decoded.userId).select('-password').lean();
        break;
      case USER_ROLES.SHOP_OWNER:
      case 'shop_owner':
        user = await ShopOwner.findById(decoded.userId).select('-password').lean();
        break;
      default:
        console.error('Role mismatch in middleware:', decoded.role);
        return res.status(401).json({
          success: false,
          message: 'Invalid user role.'
        });
    }

    if (!user) {
      console.error('User not found for ID:', decoded.userId);
      return res.status(401).json({
        success: false,
        message: 'User not found. Please login again.'
      });
    }

    const rejection = checkAccountStatus(user, decoded.role, decoded, req);
    if (rejection) {
      return res.status(rejection.status).json(rejection.body);
    }

    // Cache only after every gate has passed, so a rejected account is never
    // served from cache on a subsequent request.
    setCachedUser(cacheKey, user);

    // Attach user to request
    // NOTE: .lean() removes the virtual .id getter — restore it manually
    req.user = { ...user, id: user._id.toString() };
    if (isAdminRole(decoded.role)) {
      req.admin = req.user;
      // See comment on the cache-hit branch above — same guarantee applies here.
      req.zoneScope = await getAdminZoneScope(req.user);
    }
    req.userId = decoded.userId;
    req.userRole = decoded.role;

    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(500).json({
      success: false,
      message: 'Authentication error. Please try again.'
    });
  }
};

// checkAccountStatus is exported for unit testing -- it is the gate that revokes
// access for deleted, frozen, unapproved and superseded-session accounts.
module.exports = { authenticate, checkAccountStatus };

