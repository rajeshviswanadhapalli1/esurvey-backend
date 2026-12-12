const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

function hashToken(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function newRefreshToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function encryptionKey() {
  return crypto.createHash('sha256').update(env.jwtRefreshSecret).digest();
}

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

function decrypt(payload) {
  const data = Buffer.from(payload, 'base64url');
  const iv = data.subarray(0, 12);
  const tag = data.subarray(12, 28);
  const encrypted = data.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

function signAccess(user, familyId) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      tv: user.tokenVersion,
      fid: familyId,
      type: 'access',
    },
    env.jwtAccessSecret,
    {
      expiresIn: env.accessTtlSeconds,
      algorithm: 'HS256',
      issuer: 'esurvey',
      audience: 'esurvey-app',
    }
  );
}

function verifyAccess(token) {
  return jwt.verify(token, env.jwtAccessSecret, {
    algorithms: ['HS256'],
    issuer: 'esurvey',
    audience: 'esurvey-app',
  });
}

module.exports = {
  hashToken,
  newRefreshToken,
  encrypt,
  decrypt,
  signAccess,
  verifyAccess,
};
