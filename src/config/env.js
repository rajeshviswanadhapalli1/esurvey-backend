require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`${name} is required`);
  }
  return String(value).trim();
}

function integer(name, fallback, min, max) {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}

function assertSecret(name, value) {
  if (value.length < 32 || /change-me|replace-with|secret|password/i.test(value)) {
    throw new Error(`${name} must be a random string of at least 32 characters`);
  }
}

function assertStrongPassword(name, value) {
  const strong = value.length >= 12
    && /[a-z]/.test(value)
    && /[A-Z]/.test(value)
    && /[0-9]/.test(value)
    && /[^A-Za-z0-9]/.test(value);
  if (!strong) {
    throw new Error(`${name} must be at least 12 characters and include uppercase, lowercase, a number, and a symbol`);
  }
}

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtAccessSecret = required('JWT_ACCESS_SECRET');
const jwtRefreshSecret = required('JWT_REFRESH_SECRET');
const adminPassword = required('ADMIN_PASSWORD');

assertSecret('JWT_ACCESS_SECRET', jwtAccessSecret);
assertSecret('JWT_REFRESH_SECRET', jwtRefreshSecret);
if (jwtAccessSecret === jwtRefreshSecret) {
  throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
}
assertStrongPassword('ADMIN_PASSWORD', adminPassword);

const corsOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

if (corsOrigins.includes('*')) {
  throw new Error('CORS_ORIGINS cannot contain a wildcard');
}

const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: integer('PORT', 5000, 1, 65535),
  appUrl: (process.env.APP_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/$/, ''),
  mongoUri: required('MONGODB_URI'),
  jwtAccessSecret,
  jwtRefreshSecret,
  accessTtlSeconds: integer('JWT_ACCESS_TTL_SECONDS', 900, 60, 3600),
  refreshDays: integer('JWT_REFRESH_EXPIRES_DAYS', 90, 1, 365),
  bcryptRounds: integer('BCRYPT_ROUNDS', 12, 12, 15),
  corsOrigins,
  cookieSecure: process.env.COOKIE_SECURE === 'true' || nodeEnv === 'production',
  adminName: process.env.ADMIN_NAME || 'Admin',
  adminEmail: required('ADMIN_EMAIL').toLowerCase(),
  adminPassword,
};

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.adminEmail)) {
  throw new Error('ADMIN_EMAIL must be a valid email');
}

module.exports = env;
