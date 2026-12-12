const { rateLimit } = require('express-rate-limit');

function limiter({ limit, windowMs, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests,
    message: {
      success: false,
      message: 'Too many requests. Please try again later.',
      code: 'RATE_LIMITED',
    },
  });
}

const globalLimiter = limiter({ limit: 300, windowMs: 15 * 60 * 1000 });
const loginLimiter = limiter({ limit: 10, windowMs: 15 * 60 * 1000, skipSuccessfulRequests: true });
const registerLimiter = limiter({ limit: 8, windowMs: 15 * 60 * 1000 });
const refreshLimiter = limiter({ limit: 30, windowMs: 15 * 60 * 1000 });
const voteLimiter = limiter({ limit: 40, windowMs: 15 * 60 * 1000 });
const uploadLimiter = limiter({ limit: 20, windowMs: 15 * 60 * 1000 });

module.exports = {
  globalLimiter,
  loginLimiter,
  registerLimiter,
  refreshLimiter,
  voteLimiter,
  uploadLimiter,
};
