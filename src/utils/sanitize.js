const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== 'object') return value;
  const clean = {};
  for (const key of Object.keys(value)) {
    if (BLOCKED_KEYS.has(key) || key.startsWith('$') || key.includes('.')) continue;
    clean[key] = sanitize(value[key]);
  }
  return clean;
}

module.exports = { sanitize };
