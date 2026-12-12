const { safeMessage } = require('../config/db');
const ApiError = require('../utils/ApiError');

function sendError(res, status, message, code, errors) {
  const body = { success: false, message, code };
  if (errors) body.errors = errors;
  return res.status(status).json(body);
}

function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return sendError(res, err.statusCode, err.message, err.code, err.errors);
  }

  if (err && err.name === 'MulterError') {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 2MB or smaller' : 'Upload failed';
    return sendError(res, 400, message, 'UPLOAD_FAILED');
  }

  if (err && (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413)) {
    return sendError(res, 413, 'Request is too large', 'PAYLOAD_TOO_LARGE');
  }

  if (err && err.status === 404) {
    return sendError(res, 404, 'Not found', 'NOT_FOUND');
  }

  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, 400, 'Request body must be valid JSON', 'INVALID_JSON');
  }

  if (err && err.code === 11000) {
    return sendError(res, 409, 'This value is already in use', 'DUPLICATE');
  }

  if (err && err.name === 'CastError') {
    const message = err.kind === 'ObjectId' ? 'Invalid id' : 'Invalid value';
    return sendError(res, 400, message, 'INVALID_ID');
  }

  if (err && err.name === 'TokenExpiredError') {
    return sendError(res, 401, 'Access token expired', 'TOKEN_EXPIRED');
  }

  if (err && err.name === 'JsonWebTokenError') {
    return sendError(res, 401, 'Invalid access token', 'INVALID_TOKEN');
  }

  console.error(safeMessage(err));
  return sendError(res, 500, 'Something went wrong', 'SERVER_ERROR');
}

function notFound(_req, res) {
  return sendError(res, 404, 'Route not found', 'NOT_FOUND');
}

module.exports = { errorHandler, notFound };
