const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const Setting = require('../models/Setting');
const Notification = require('../models/Notification');
const {
  hashToken,
  newRefreshToken,
  encrypt,
  decrypt,
  signAccess,
} = require('./tokenService');

const LOCK_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
const REUSE_WINDOW_MS = 2 * 60 * 1000;
let dummyHash;

async function getDummyHash() {
  if (!dummyHash) dummyHash = await bcrypt.hash('invalid-password-placeholder', env.bcryptRounds);
  return dummyHash;
}

function normalizeIp(ip) {
  if (!ip) return '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

function refreshExpiry(from = Date.now()) {
  return new Date(from + env.refreshDays * 24 * 60 * 60 * 1000);
}

async function issueSession(user, meta) {
  const familyId = crypto.randomUUID();
  const refreshToken = newRefreshToken();
  await RefreshToken.create({
    user: user._id,
    familyId,
    tokenHash: hashToken(refreshToken),
    expiresAt: refreshExpiry(),
    userAgent: meta.userAgent,
    ip: normalizeIp(meta.ip),
  });
  return {
    accessToken: signAccess(user, familyId),
    refreshToken,
  };
}

function normalizePhone(value) {
  return String(value || '').replace(/[^\d+]/g, '').trim();
}

async function register(input, meta) {
  const settings = await Setting.getApp();
  if (settings.maintenanceMode) {
    throw new ApiError(503, 'E-Poll is under maintenance. Please try again later.', 'MAINTENANCE');
  }
  if (!settings.allowRegistration) {
    throw new ApiError(403, 'New registrations are closed', 'REGISTRATION_CLOSED');
  }

  const phone = normalizePhone(input.phone);
  if (!/^\+?[0-9]{10,15}$/.test(phone)) {
    throw new ApiError(422, 'Enter a valid phone number', 'VALIDATION_ERROR');
  }

  const phoneTaken = await User.findOne({ phone });
  if (phoneTaken) {
    throw new ApiError(409, 'An account with this phone already exists', 'PHONE_IN_USE');
  }

  const email = input.email ? String(input.email).trim().toLowerCase() : '';
  if (email) {
    const emailTaken = await User.findOne({ email });
    if (emailTaken) {
      throw new ApiError(409, 'An account with this email already exists', 'EMAIL_IN_USE');
    }
  }

  const created = await User.create({
    name: input.name,
    ...(email ? { email } : {}),
    phone,
    passwordHash: await bcrypt.hash(input.password, env.bcryptRounds),
    role: 'user',
    status: 'active',
    tokenVersion: 0,
    lastLoginAt: new Date(),
    lastLoginIp: normalizeIp(meta.ip),
  });
  const user = await User.findById(created._id).select('+tokenVersion');

  await Notification.create({
    audience: 'admin',
    type: 'user_registered',
    title: 'New voter joined',
    body: `${user.name} created an account`,
    meta: { userId: String(user._id) },
  });

  const tokens = await issueSession(user, meta);
  return { user, ...tokens };
}

async function login(input, meta) {
  const settings = await Setting.getApp();
  const byEmail = Boolean(input.email);
  const query = byEmail
    ? { email: String(input.email).toLowerCase() }
    : { phone: normalizePhone(input.phone) };
  const user = await User.findOne(query).select(
    '+passwordHash +failedLoginAttempts +lockUntil +tokenVersion +lastLoginIp'
  );
  const hash = user ? user.passwordHash : await getDummyHash();
  const locked = Boolean(user && user.lockUntil && user.lockUntil > new Date());
  const matches = await bcrypt.compare(input.password, hash);

  if (locked) {
    const minutes = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
    throw new ApiError(429, `Too many attempts. Try again in ${minutes} minute(s).`, 'ACCOUNT_LOCKED');
  }

  if (!user || !matches) {
    if (user) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= LOCK_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_MS);
        user.failedLoginAttempts = 0;
      }
      await user.save();
    }
    throw new ApiError(401, byEmail ? 'Invalid email or password' : 'Invalid phone or password', 'INVALID_CREDENTIALS');
  }

  if (user.status !== 'active') {
    throw new ApiError(403, 'This account is disabled', 'ACCOUNT_DISABLED');
  }

  if (settings.maintenanceMode && user.role !== 'admin') {
    throw new ApiError(503, 'E-Poll is under maintenance. Please try again later.', 'MAINTENANCE');
  }

  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  user.lastLoginIp = normalizeIp(meta.ip);
  await user.save();

  const tokens = await issueSession(user, meta);
  return { user, ...tokens };
}

async function refresh(rawToken, meta) {
  if (!rawToken) throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');

  const existing = await RefreshToken.findOne({ tokenHash: hashToken(rawToken) }).select('+successorCipher +ip');
  if (!existing) throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');

  if (existing.revokedAt) {
    const age = Date.now() - new Date(existing.revokedAt).getTime();
    const sameClient = existing.ip === normalizeIp(meta.ip) && existing.userAgent === meta.userAgent;
    if (existing.replacedBy && existing.successorCipher && age <= REUSE_WINDOW_MS && sameClient) {
      const user = await User.findById(existing.user).select('+tokenVersion');
      const successor = await RefreshToken.findOne({ _id: existing.replacedBy, revokedAt: null });
      if (!user || user.status !== 'active' || !successor) {
        throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
      }
      return {
        user,
        accessToken: signAccess(user, existing.familyId),
        refreshToken: decrypt(existing.successorCipher),
      };
    }

    if (existing.replacedBy) {
      await RefreshToken.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
      await User.updateOne({ _id: existing.user }, { $inc: { tokenVersion: 1 } });
    }
    throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
  }

  if (existing.expiresAt <= new Date()) {
    throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
  }

  const user = await User.findById(existing.user).select('+tokenVersion');
  if (!user || user.status !== 'active') {
    throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
  }

  const refreshToken = newRefreshToken();
  const successor = await RefreshToken.create({
    user: user._id,
    familyId: existing.familyId,
    tokenHash: hashToken(refreshToken),
    expiresAt: refreshExpiry(),
    userAgent: meta.userAgent,
    ip: normalizeIp(meta.ip),
  });

  existing.revokedAt = new Date();
  existing.replacedBy = successor._id;
  existing.successorCipher = encrypt(refreshToken);
  existing.expiresAt = new Date(Date.now() + REUSE_WINDOW_MS);
  await existing.save();

  return {
    user,
    accessToken: signAccess(user, existing.familyId),
    refreshToken,
  };
}

async function logout(rawToken) {
  if (!rawToken) return;
  const existing = await RefreshToken.findOne({ tokenHash: hashToken(rawToken) });
  if (!existing || existing.revokedAt) return;
  existing.revokedAt = new Date();
  existing.expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  await existing.save();
}

async function logoutAll(userId) {
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date(), expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) } }
  );
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

async function changePassword(userId, currentPassword, newPassword, meta) {
  const user = await User.findById(userId).select('+passwordHash +tokenVersion');
  if (!user) throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');

  const matches = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!matches) throw new ApiError(401, 'Current password is incorrect', 'INVALID_CREDENTIALS');
  if (currentPassword === newPassword) {
    throw new ApiError(422, 'Choose a password you have not used', 'VALIDATION_ERROR');
  }

  user.passwordHash = await bcrypt.hash(newPassword, env.bcryptRounds);
  user.tokenVersion += 1;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();
  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  const tokens = await issueSession(user, meta);
  return { user, ...tokens };
}

async function updateProfile(userId, input) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
  if (input.name) user.name = input.name;
  if (input.phone !== undefined) {
    const phone = normalizePhone(input.phone);
    if (!/^\+?[0-9]{10,15}$/.test(phone)) {
      throw new ApiError(422, 'Enter a valid phone number', 'VALIDATION_ERROR');
    }
    const taken = await User.findOne({ phone, _id: { $ne: userId } });
    if (taken) {
      throw new ApiError(409, 'An account with this phone already exists', 'PHONE_IN_USE');
    }
    user.phone = phone;
  }
  if (input.email !== undefined) {
    const email = String(input.email || '').trim().toLowerCase();
    if (email) {
      const taken = await User.findOne({ email, _id: { $ne: userId } });
      if (taken) {
        throw new ApiError(409, 'An account with this email already exists', 'EMAIL_IN_USE');
      }
      user.email = email;
    } else {
      user.email = undefined;
    }
  }
  await user.save();
  return user;
}

async function updateAvatar(userId, avatarPath) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(401, 'Session ended. Please log in again.', 'SESSION_REVOKED');
  const previous = user.avatar;
  user.avatar = avatarPath;
  await user.save();
  return { user, previous };
}

async function listSessions(userId, currentFamily) {
  const sessions = await RefreshToken.find({
    user: userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  return sessions.map((session) => ({
    id: session._id,
    userAgent: session.userAgent || 'Unknown device',
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    current: session.familyId === currentFamily,
  }));
}

async function revokeSession(userId, sessionId, currentFamily) {
  const session = await RefreshToken.findOne({ _id: sessionId, user: userId, revokedAt: null });
  if (!session) throw new ApiError(404, 'Session not found', 'NOT_FOUND');
  session.revokedAt = new Date();
  session.expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  await session.save();
  return { loggedOut: session.familyId === currentFamily };
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  changePassword,
  updateProfile,
  updateAvatar,
  listSessions,
  revokeSession,
};
