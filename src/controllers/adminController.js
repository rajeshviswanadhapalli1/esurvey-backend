const asyncHandler = require('../utils/asyncHandler');
const { absoluteUrl, send } = require('../utils/http');
const admin = require('../services/adminService');
const catalog = require('../services/catalogService');
const polls = require('../services/pollService');
const { saveImage } = require('../middleware/upload');

function withPage(result) {
  const { items, page, limit, total, pages, ...rest } = result;
  const data = Object.keys(rest).length ? { ...rest, items } : items;
  return { data, meta: { page, limit, total, pages } };
}

const dashboard = asyncHandler(async (req, res) => {
  return send(res, 200, 'Dashboard fetched', await admin.dashboard(req.validated.query.days, req.user._id));
});

const analytics = asyncHandler(async (req, res) => {
  return send(res, 200, 'Analytics fetched', await admin.analytics(req.validated.query.months));
});

const pollReport = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await admin.pollReport(req.validated.query, req.user));
  return send(res, 200, 'Poll report fetched', data, meta);
});

const userReport = asyncHandler(async (req, res) => {
  const report = await admin.userReport(req.validated.query);
  return send(res, 200, 'User report fetched', {
    summary: report.summary,
    registrations: report.registrations,
    users: report.users,
  }, {
    page: report.page,
    limit: report.limit,
    total: report.total,
    pages: report.pages,
  });
});

const search = asyncHandler(async (req, res) => {
  return send(res, 200, 'Search results', await admin.search(req.validated.query.q));
});

const notifications = asyncHandler(async (req, res) => {
  return send(res, 200, 'Notifications fetched', await admin.listNotifications(req.user._id));
});

const readNotification = asyncHandler(async (req, res) => {
  await admin.markNotificationRead(req.validated.params.id, req.user._id);
  return send(res, 200, 'Notification marked read');
});

const readAllNotifications = asyncHandler(async (req, res) => {
  await admin.markAllNotificationsRead(req.user._id);
  return send(res, 200, 'Notifications marked read');
});

const auditLogs = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await admin.listAudit(req.validated.query));
  return send(res, 200, 'Audit log fetched', data, meta);
});

const settings = asyncHandler(async (_req, res) => {
  return send(res, 200, 'Settings fetched', await admin.getSettings());
});

const updateSettings = asyncHandler(async (req, res) => {
  const data = await admin.updateSettings(req.body);
  await admin.audit(req, 'settings.update', 'settings', 'app', req.body);
  return send(res, 200, 'Settings updated', data);
});

const users = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await admin.listUsers(req.validated.query));
  return send(res, 200, 'Users fetched', data, meta);
});

const user = asyncHandler(async (req, res) => {
  return send(res, 200, 'User fetched', await admin.getUser(req.validated.params.id));
});

const updateUser = asyncHandler(async (req, res) => {
  const data = await admin.updateUser(req.validated.params.id, req.body, req.user._id);
  await admin.audit(req, 'user.update', 'user', data.id, req.body);
  return send(res, 200, 'User updated', data);
});

const deleteUser = asyncHandler(async (req, res) => {
  await admin.deleteUser(req.validated.params.id, req.user._id);
  await admin.audit(req, 'user.delete', 'user', req.validated.params.id);
  return send(res, 200, 'User deleted');
});

const listPolls = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await polls.listPolls({
    query: req.validated.query,
    user: req.user,
    adminView: true,
  }));
  return send(res, 200, 'Polls fetched', data, meta);
});

const poll = asyncHandler(async (req, res) => {
  return send(res, 200, 'Poll fetched', await polls.getPoll(req.validated.params.id, req.user, true));
});

const createPoll = asyncHandler(async (req, res) => {
  const data = await polls.createPoll(req.body, req.user._id);
  await admin.audit(req, 'poll.create', 'poll', data.id, { title: data.title, startsAt: data.startsAt, endsAt: data.endsAt });
  return send(res, 201, 'Poll created', data);
});

const updatePoll = asyncHandler(async (req, res) => {
  const data = await polls.updatePoll(req.validated.params.id, req.body);
  await admin.audit(req, 'poll.update', 'poll', data.id, { title: data.title });
  return send(res, 200, 'Poll updated', data);
});

const closePoll = asyncHandler(async (req, res) => {
  const data = await polls.closePoll(req.validated.params.id);
  await admin.audit(req, 'poll.close', 'poll', data.id, { title: data.title });
  return send(res, 200, 'Poll closed', data);
});

const deletePoll = asyncHandler(async (req, res) => {
  await polls.deletePoll(req.validated.params.id);
  await admin.audit(req, 'poll.delete', 'poll', req.validated.params.id);
  return send(res, 200, 'Poll deleted');
});

const categories = asyncHandler(async (_req, res) => {
  return send(res, 200, 'Categories fetched', await catalog.listCategories({ includeInactive: true }));
});

const createCategory = asyncHandler(async (req, res) => {
  const data = await catalog.createCategory(req.body);
  await admin.audit(req, 'category.create', 'category', data.id, { name: data.name });
  return send(res, 201, 'Category created', data);
});

const updateCategory = asyncHandler(async (req, res) => {
  const data = await catalog.updateCategory(req.validated.params.id, req.body);
  await admin.audit(req, 'category.update', 'category', data.id, { name: data.name });
  return send(res, 200, 'Category updated', data);
});

const deleteCategory = asyncHandler(async (req, res) => {
  await catalog.deleteCategory(req.validated.params.id);
  await admin.audit(req, 'category.delete', 'category', req.validated.params.id);
  return send(res, 200, 'Category deleted');
});

const movies = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await catalog.listMovies(req.validated.query, { includeInactive: true }));
  return send(res, 200, 'Movies fetched', data, meta);
});

const movie = asyncHandler(async (req, res) => {
  return send(res, 200, 'Movie fetched', await catalog.getMovie(req.validated.params.id, { includeInactive: true }));
});

const createMovie = asyncHandler(async (req, res) => {
  const data = await catalog.createMovie(req.body, req.user._id);
  await admin.audit(req, 'movie.create', 'movie', data.id, { title: data.title });
  return send(res, 201, 'Movie created', data);
});

const updateMovie = asyncHandler(async (req, res) => {
  const data = await catalog.updateMovie(req.validated.params.id, req.body);
  await admin.audit(req, 'movie.update', 'movie', data.id, { title: data.title });
  return send(res, 200, 'Movie updated', data);
});

const deleteMovie = asyncHandler(async (req, res) => {
  await catalog.deleteMovie(req.validated.params.id);
  await admin.audit(req, 'movie.delete', 'movie', req.validated.params.id);
  return send(res, 200, 'Movie deleted');
});

const uploadImage = asyncHandler(async (req, res) => {
  const imagePath = await saveImage(req.file);
  return send(res, 201, 'Image uploaded', {
    path: imagePath,
    url: absoluteUrl(imagePath),
  });
});

module.exports = {
  dashboard,
  analytics,
  pollReport,
  userReport,
  search,
  notifications,
  readNotification,
  readAllNotifications,
  auditLogs,
  settings,
  updateSettings,
  users,
  user,
  updateUser,
  deleteUser,
  listPolls,
  poll,
  createPoll,
  updatePoll,
  closePoll,
  deletePoll,
  categories,
  createCategory,
  updateCategory,
  deleteCategory,
  movies,
  movie,
  createMovie,
  updateMovie,
  deleteMovie,
  uploadImage,
};
