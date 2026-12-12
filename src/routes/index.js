const express = require('express');
const mongoose = require('mongoose');
const validate = require('../middleware/validate');
const { requireAuth, requireRole, requireOpenApp } = require('../middleware/auth');
const { loginLimiter, registerLimiter, refreshLimiter, voteLimiter, uploadLimiter } = require('../middleware/security');
const { upload } = require('../middleware/upload');
const schemas = require('../validators/schemas');
const auth = require('../controllers/authController');
const user = require('../controllers/userController');
const admin = require('../controllers/adminController');

const router = express.Router();
const authRouter = express.Router();
const adminRouter = express.Router();

router.get('/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  return res.status(connected ? 200 : 503).json({
    success: connected,
    message: connected ? 'API is healthy' : 'Database unavailable',
    code: connected ? undefined : 'DATABASE_UNAVAILABLE',
    data: { status: connected ? 'ok' : 'degraded', service: 'esurvey-api' },
  });
});

router.get('/app', user.appConfig);

authRouter.post('/register', registerLimiter, validate(schemas.register), auth.register);
authRouter.post('/login', loginLimiter, validate(schemas.login), auth.login);
authRouter.post('/refresh', refreshLimiter, validate(schemas.refresh), auth.refresh);
authRouter.post('/logout', validate(schemas.refresh), auth.logout);
authRouter.get('/me', requireAuth, auth.me);
authRouter.patch('/profile', requireAuth, validate(schemas.updateProfile), auth.updateProfile);
authRouter.post('/change-password', requireAuth, validate(schemas.changePassword), auth.changePassword);
authRouter.post('/avatar', requireAuth, uploadLimiter, upload.single('image'), auth.avatar);
authRouter.post('/logout-all', requireAuth, auth.logoutAll);
authRouter.get('/sessions', requireAuth, auth.sessions);
authRouter.delete('/sessions/:id', requireAuth, validate(schemas.idParam, 'params'), auth.revokeSession);

adminRouter.get('/dashboard', validate(schemas.daysQuery, 'query'), admin.dashboard);
adminRouter.get('/analytics', validate(schemas.monthsQuery, 'query'), admin.analytics);
adminRouter.get('/reports/polls', validate(schemas.adminPollQuery, 'query'), admin.pollReport);
adminRouter.get('/reports/users', validate(schemas.reportUsersQuery, 'query'), admin.userReport);
adminRouter.get('/search', validate(schemas.searchQuery, 'query'), admin.search);
adminRouter.get('/notifications', admin.notifications);
adminRouter.post('/notifications/read-all', admin.readAllNotifications);
adminRouter.post('/notifications/:id/read', validate(schemas.idParam, 'params'), admin.readNotification);
adminRouter.get('/audit-logs', validate(schemas.pageQuery, 'query'), admin.auditLogs);
adminRouter.get('/settings', admin.settings);
adminRouter.patch('/settings', validate(schemas.settings), admin.updateSettings);
adminRouter.post('/uploads/image', uploadLimiter, upload.single('image'), admin.uploadImage);

adminRouter.get('/users', validate(schemas.userQuery, 'query'), admin.users);
adminRouter.get('/users/:id', validate(schemas.idParam, 'params'), admin.user);
adminRouter.patch('/users/:id', validate(schemas.idParam, 'params'), validate(schemas.updateUser), admin.updateUser);
adminRouter.delete('/users/:id', validate(schemas.idParam, 'params'), admin.deleteUser);

adminRouter.get('/polls', validate(schemas.adminPollQuery, 'query'), admin.listPolls);
adminRouter.post('/polls', validate(schemas.createPoll), admin.createPoll);
adminRouter.get('/polls/:id', validate(schemas.idParam, 'params'), admin.poll);
adminRouter.patch('/polls/:id', validate(schemas.idParam, 'params'), validate(schemas.updatePoll), admin.updatePoll);
adminRouter.post('/polls/:id/close', validate(schemas.idParam, 'params'), admin.closePoll);
adminRouter.delete('/polls/:id', validate(schemas.idParam, 'params'), admin.deletePoll);

adminRouter.get('/categories', admin.categories);
adminRouter.post('/categories', validate(schemas.createCategory), admin.createCategory);
adminRouter.patch('/categories/:id', validate(schemas.idParam, 'params'), validate(schemas.updateCategory), admin.updateCategory);
adminRouter.delete('/categories/:id', validate(schemas.idParam, 'params'), admin.deleteCategory);

adminRouter.get('/movies', validate(schemas.movieQuery, 'query'), admin.movies);
adminRouter.post('/movies', validate(schemas.createMovie), admin.createMovie);
adminRouter.get('/movies/:id', validate(schemas.idParam, 'params'), admin.movie);
adminRouter.patch('/movies/:id', validate(schemas.idParam, 'params'), validate(schemas.updateMovie), admin.updateMovie);
adminRouter.delete('/movies/:id', validate(schemas.idParam, 'params'), admin.deleteMovie);

router.use('/auth', authRouter);
router.use('/admin', requireAuth, requireRole('admin'), adminRouter);

router.get('/home', requireAuth, requireOpenApp, user.home);
router.get('/categories', requireAuth, requireOpenApp, user.categories);
router.get('/movies', requireAuth, requireOpenApp, validate(schemas.movieQuery, 'query'), user.movies);
router.get('/movies/:id', requireAuth, requireOpenApp, validate(schemas.idParam, 'params'), user.movie);
router.get('/polls/results', requireAuth, requireOpenApp, validate(schemas.pollQuery, 'query'), user.results);
router.get('/polls', requireAuth, requireOpenApp, validate(schemas.pollQuery, 'query'), user.listPolls);
router.get('/polls/:id/results', requireAuth, requireOpenApp, validate(schemas.idParam, 'params'), user.pollResults);
router.get('/polls/:id', requireAuth, requireOpenApp, validate(schemas.idParam, 'params'), user.poll);
router.post('/polls/:id/vote', requireAuth, requireOpenApp, voteLimiter, validate(schemas.idParam, 'params'), validate(schemas.vote), user.vote);

module.exports = router;
