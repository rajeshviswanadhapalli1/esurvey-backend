const env = require('../config/env');

function send(res, status, message, data, meta) {
  const body = { success: true, message };
  if (data !== undefined) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

function pageMeta(page, limit, total) {
  return {
    page,
    limit,
    total,
    pages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function absoluteUrl(value) {
  if (!value) return null;
  if (/^https:\/\//i.test(value)) return value;
  if (value.startsWith('/uploads/')) return `${env.appUrl}${value}`;
  return null;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function clientMeta(req) {
  return {
    ip: req.ip || '',
    userAgent: String(req.get('user-agent') || '').slice(0, 200),
  };
}

function maskIp(ip) {
  if (!ip) return '';
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  }
  return `${ip.slice(0, 4)}…`;
}

function publicUser(user, extras = {}) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    avatar: absoluteUrl(user.avatar),
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt || null,
    ...extras,
  };
}

function sanitizeImageRef(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const text = String(value).trim();
  if (/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

module.exports = {
  send,
  pageMeta,
  absoluteUrl,
  escapeRegex,
  slugify,
  clientMeta,
  maskIp,
  publicUser,
  sanitizeImageRef,
};
