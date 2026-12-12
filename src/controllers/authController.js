const env = require('../config/env');
const asyncHandler = require('../utils/asyncHandler');
const { send, clientMeta, publicUser } = require('../utils/http');
const authService = require('../services/authService');
const Vote = require('../models/Vote');
const { saveImage, removeUpload } = require('../middleware/upload');

const COOKIE = 'esurvey_refresh';

function cookieOptions() {
  const secure = env.cookieSecure;
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/api/v1/auth',
    ...(secure ? { partitioned: true } : {}),
  };
}

function setRefreshCookie(res, token) {
  res.cookie(COOKIE, token, {
    ...cookieOptions(),
    maxAge: env.refreshDays * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(COOKIE, cookieOptions());
}

function authPayload(user, accessToken, refreshToken) {
  return {
    user: publicUser(user),
    accessToken,
    refreshToken,
    expiresIn: env.accessTtlSeconds,
    tokenType: 'Bearer',
  };
}

function rawRefresh(req) {
  return req.body.refreshToken || (req.cookies && req.cookies[COOKIE]);
}

const register = asyncHandler(async (req, res) => {
  const result = await authService.register(req.body, clientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.set('Cache-Control', 'no-store');
  return send(res, 201, 'Account created', authPayload(result.user, result.accessToken, result.refreshToken));
});

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.body, clientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.set('Cache-Control', 'no-store');
  return send(res, 200, 'Login successful', authPayload(result.user, result.accessToken, result.refreshToken));
});

const refresh = asyncHandler(async (req, res) => {
  const result = await authService.refresh(rawRefresh(req), clientMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.set('Cache-Control', 'no-store');
  return send(res, 200, 'Session restored', authPayload(result.user, result.accessToken, result.refreshToken));
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout(rawRefresh(req));
  clearRefreshCookie(res);
  res.set('Cache-Control', 'no-store');
  return send(res, 200, 'Logged out');
});

const logoutAll = asyncHandler(async (req, res) => {
  await authService.logoutAll(req.user._id);
  clearRefreshCookie(res);
  res.set('Cache-Control', 'no-store');
  return send(res, 200, 'Logged out of every device');
});

const me = asyncHandler(async (req, res) => {
  const votesCast = await Vote.countDocuments({ user: req.user._id });
  return send(res, 200, 'Profile fetched', publicUser(req.user, { votesCast }));
});

const updateProfile = asyncHandler(async (req, res) => {
  const user = await authService.updateProfile(req.user._id, req.body);
  return send(res, 200, 'Profile updated', publicUser(user));
});

const changePassword = asyncHandler(async (req, res) => {
  const result = await authService.changePassword(
    req.user._id,
    req.body.currentPassword,
    req.body.newPassword,
    clientMeta(req)
  );
  setRefreshCookie(res, result.refreshToken);
  res.set('Cache-Control', 'no-store');
  return send(res, 200, 'Password changed', authPayload(result.user, result.accessToken, result.refreshToken));
});

const avatar = asyncHandler(async (req, res) => {
  const imagePath = await saveImage(req.file);
  const { user, previous } = await authService.updateAvatar(req.user._id, imagePath);
  await removeUpload(previous);
  return send(res, 200, 'Avatar updated', publicUser(user));
});

const sessions = asyncHandler(async (req, res) => {
  const data = await authService.listSessions(req.user._id, req.sessionFamily);
  return send(res, 200, 'Sessions fetched', data);
});

const revokeSession = asyncHandler(async (req, res) => {
  const result = await authService.revokeSession(req.user._id, req.validated.params.id, req.sessionFamily);
  if (result.loggedOut) clearRefreshCookie(res);
  return send(res, 200, result.loggedOut ? 'Logged out' : 'Session revoked', result);
});

module.exports = {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  me,
  updateProfile,
  changePassword,
  avatar,
  sessions,
  revokeSession,
};
