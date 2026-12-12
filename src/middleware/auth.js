const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const Setting = require('../models/Setting');
const { verifyAccess } = require('../services/tokenService');

const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.get('authorization') || '';
  const match = header.match(/^Bearer\s+(\S+)$/);
  if (!match) throw new ApiError(401, 'Authentication required', 'INVALID_TOKEN');

  let payload;
  try {
    payload = verifyAccess(match[1]);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new ApiError(401, 'Access token expired', 'TOKEN_EXPIRED');
    }
    throw new ApiError(401, 'Invalid access token', 'INVALID_TOKEN');
  }

  if (payload.type !== 'access' || !payload.sub || !payload.fid) {
    throw new ApiError(401, 'Invalid access token', 'INVALID_TOKEN');
  }

  const user = await User.findById(payload.sub).select('+tokenVersion');
  if (!user) {
    throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
  }
  if (user.status !== 'active') {
    throw new ApiError(403, 'This account is disabled', 'ACCOUNT_DISABLED');
  }
  if (user.tokenVersion !== payload.tv) {
    throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
  }

  const live = await RefreshToken.exists({
    familyId: payload.fid,
    user: user._id,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!live) throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');

  req.user = user;
  req.sessionFamily = payload.fid;
  next();
});

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new ApiError(403, 'You do not have access to this resource', 'FORBIDDEN'));
    }
    return next();
  };
}

const requireOpenApp = asyncHandler(async (req, _res, next) => {
  if (req.user && req.user.role === 'admin') return next();
  const settings = await Setting.getApp();
  if (settings.maintenanceMode) {
    throw new ApiError(503, 'E-Poll is under maintenance. Please try again later.', 'MAINTENANCE');
  }
  return next();
});

module.exports = { requireAuth, requireRole, requireOpenApp };
