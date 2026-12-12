const Joi = require('joi');

const password = Joi.string().min(8).max(72).custom((value, helpers) => {
  const strong = /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value);
  if (!strong) return helpers.error('password.weak');
  return value;
}).messages({
  'password.weak': 'Password must include uppercase, lowercase, a number, and a symbol',
});

const objectId = Joi.string().hex().length(24);
const name = Joi.string().trim().min(2).max(60).pattern(/^[\p{L}][\p{L} .'-]*$/u);
const phone = Joi.string().trim().pattern(/^\+?[0-9]{10,15}$/);

const register = Joi.object({
  name: name.required(),
  phone: phone.required(),
  password: password.required(),
  email: Joi.string().trim().lowercase().email().max(120).allow('', null),
});

const login = Joi.object({
  phone,
  email: Joi.string().trim().lowercase().email().max(120),
  password: Joi.string().min(1).max(72).required(),
}).or('phone', 'email');

const refresh = Joi.object({
  refreshToken: Joi.string().min(20).max(500),
});

const changePassword = Joi.object({
  currentPassword: Joi.string().min(1).max(72).required(),
  newPassword: password.required(),
});

const updateProfile = Joi.object({
  name,
  phone,
  email: Joi.string().trim().lowercase().email().max(120).allow(''),
}).min(1);

const idParam = Joi.object({
  id: objectId.required(),
});

const pagination = {
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
};

const pollQuery = Joi.object({
  ...pagination,
  category: Joi.string().trim().max(40),
  phase: Joi.string().valid('active', 'scheduled', 'ended', 'draft', 'all').default('active'),
  sort: Joi.string().valid('newest', 'ending', 'popular').default('newest'),
  q: Joi.string().trim().max(80),
});

const adminPollQuery = pollQuery.keys({
  phase: Joi.string().valid('active', 'scheduled', 'ended', 'draft', 'all').default('all'),
});

const option = Joi.object({
  label: Joi.string().trim().min(1).max(120).required(),
  image: Joi.string().trim().max(500).allow('', null),
  movieId: objectId,
});

const pollLanguage = Joi.string().valid('en', 'hi', 'te').default('en');

const createPoll = Joi.object({
  title: Joi.string().trim().min(5).max(180).required(),
  description: Joi.string().trim().max(2000).allow(''),
  language: pollLanguage,
  categoryId: objectId.required(),
  coverImage: Joi.string().trim().max(500).allow('', null),
  startsAt: Joi.date().iso().required(),
  endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required(),
  published: Joi.boolean().default(true),
  showLiveResults: Joi.boolean().default(true),
  allowVoteChange: Joi.boolean().default(false),
  options: Joi.array().items(option).min(2).max(10).required(),
});

const updatePoll = Joi.object({
  title: Joi.string().trim().min(5).max(180),
  description: Joi.string().trim().max(2000).allow(''),
  language: Joi.string().valid('en', 'hi', 'te'),
  categoryId: objectId,
  coverImage: Joi.string().trim().max(500).allow('', null),
  startsAt: Joi.date().iso(),
  endsAt: Joi.date().iso(),
  published: Joi.boolean(),
  closedEarly: Joi.boolean(),
  showLiveResults: Joi.boolean(),
  allowVoteChange: Joi.boolean(),
  options: Joi.array().items(option).min(2).max(10),
}).min(1);

const vote = Joi.object({
  optionId: objectId.required(),
});

const createCategory = Joi.object({
  name: Joi.string().trim().min(2).max(40).required(),
  icon: Joi.string().trim().pattern(/^[a-z0-9-]{2,40}$/).default('circle'),
  color: Joi.string().pattern(/^#[0-9A-Fa-f]{6}$/).default('#3B82F6'),
  isActive: Joi.boolean().default(true),
  sortOrder: Joi.number().integer().min(0).max(999).default(0),
});

const updateCategory = Joi.object({
  name: Joi.string().trim().min(2).max(40),
  icon: Joi.string().trim().pattern(/^[a-z0-9-]{2,40}$/),
  color: Joi.string().pattern(/^#[0-9A-Fa-f]{6}$/),
  isActive: Joi.boolean(),
  sortOrder: Joi.number().integer().min(0).max(999),
}).min(1);

const movieBody = {
  title: Joi.string().trim().min(1).max(160),
  description: Joi.string().trim().max(2000).allow(''),
  poster: Joi.string().trim().max(500).allow('', null),
  releaseYear: Joi.number().integer().min(1900).max(2100).allow(null),
  genre: Joi.string().trim().max(60).allow(''),
  isActive: Joi.boolean(),
};

const createMovie = Joi.object({
  ...movieBody,
  title: movieBody.title.required(),
  isActive: Joi.boolean().default(true),
});

const updateMovie = Joi.object(movieBody).min(1);

const movieQuery = Joi.object({
  ...pagination,
  q: Joi.string().trim().max(80),
  status: Joi.string().valid('active', 'inactive', 'all').default('all'),
});

const userQuery = Joi.object({
  ...pagination,
  q: Joi.string().trim().max(80),
  role: Joi.string().valid('user', 'admin'),
  status: Joi.string().valid('active', 'blocked'),
});

const updateUser = Joi.object({
  role: Joi.string().valid('user', 'admin'),
  status: Joi.string().valid('active', 'blocked'),
}).min(1);

const daysQuery = Joi.object({
  days: Joi.number().valid(7, 30, 90).default(30),
});

const monthsQuery = Joi.object({
  months: Joi.number().valid(3, 6, 12).default(6),
});

const searchQuery = Joi.object({
  q: Joi.string().trim().min(1).max(80).required(),
});

const settings = Joi.object({
  appName: Joi.string().trim().min(2).max(40),
  tagline: Joi.string().trim().min(2).max(80),
  supportEmail: Joi.string().trim().lowercase().email().max(120).allow(''),
  allowRegistration: Joi.boolean(),
  maintenanceMode: Joi.boolean(),
}).min(1);

const pageQuery = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
});

const reportUsersQuery = Joi.object({
  ...pagination,
  days: Joi.number().valid(7, 30, 90).default(30),
  q: Joi.string().trim().max(80),
  status: Joi.string().valid('active', 'blocked'),
});

module.exports = {
  register,
  login,
  refresh,
  changePassword,
  updateProfile,
  idParam,
  pollQuery,
  adminPollQuery,
  createPoll,
  updatePoll,
  vote,
  createCategory,
  updateCategory,
  createMovie,
  updateMovie,
  movieQuery,
  userQuery,
  updateUser,
  daysQuery,
  monthsQuery,
  searchQuery,
  settings,
  reportUsersQuery,
  pageQuery,
};
