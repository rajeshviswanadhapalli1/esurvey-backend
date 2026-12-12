const ApiError = require('../utils/ApiError');
const { sanitize } = require('../utils/sanitize');

function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const current = source === 'body' ? req.body : req[source];
    const { error, value } = schema.validate(sanitize(current || {}), {
      abortEarly: false,
      stripUnknown: true,
      convert: true,
    });

    if (error) {
      return next(new ApiError(
        422,
        'Validation failed',
        'VALIDATION_ERROR',
        error.details.map((detail) => ({
          field: detail.path.join('.') || source,
          message: detail.message.replace(/"/g, ''),
        }))
      ));
    }

    if (source === 'body') req.body = value;
    else {
      req.validated = req.validated || {};
      req.validated[source] = value;
    }
    return next();
  };
}

module.exports = validate;
