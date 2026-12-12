const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const { absoluteUrl, escapeRegex, maskIp, pageMeta, publicUser } = require('../utils/http');
const { getPhase, activeFilter } = require('../utils/poll');
const User = require('../models/User');
const Poll = require('../models/Poll');
const Vote = require('../models/Vote');
const Movie = require('../models/Movie');
const Category = require('../models/Category');
const Setting = require('../models/Setting');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const RefreshToken = require('../models/RefreshToken');
const { publicSettings, serializeMovie } = require('./catalogService');
const { listPolls } = require('./pollService');

function percentChange(current, previous) {
  if (previous === 0) return current === 0 ? 0 : 100;
  return Math.round(((current - previous) / previous) * 100);
}

function monthBuckets(count) {
  const now = new Date();
  const months = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const key = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = start.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    months.push({ key, label, start });
  }
  return months;
}

async function audit(req, action, targetType, targetId, meta) {
  await AuditLog.create({
    actor: req.user._id,
    action,
    targetType,
    targetId: targetId ? String(targetId) : '',
    ip: req.ip || '',
    userAgent: String(req.get('user-agent') || '').slice(0, 200),
    meta: meta || {},
  });
}

async function assertOtherAdminsRemain(userId) {
  const others = await User.countDocuments({ role: 'admin', status: 'active', _id: { $ne: userId } });
  if (others === 0) {
    throw new ApiError(409, 'The last active admin cannot be removed or blocked', 'LAST_ADMIN');
  }
}

async function dashboard(days, adminId) {
  const now = new Date();
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const previousSince = new Date(now.getTime() - days * 2 * 24 * 60 * 60 * 1000);
  const previousActiveAt = since;

  const [
    totalPolls,
    totalUsers,
    totalVotes,
    activePolls,
    pollsThis,
    pollsPrev,
    usersThis,
    usersPrev,
    votesThis,
    votesPrev,
    activeThen,
    recent,
    unreadNotifications,
  ] = await Promise.all([
    Poll.countDocuments(),
    User.countDocuments({ role: 'user' }),
    Vote.countDocuments(),
    Poll.countDocuments(activeFilter(now)),
    Poll.countDocuments({ createdAt: { $gte: since } }),
    Poll.countDocuments({ createdAt: { $gte: previousSince, $lt: since } }),
    User.countDocuments({ role: 'user', createdAt: { $gte: since } }),
    User.countDocuments({ role: 'user', createdAt: { $gte: previousSince, $lt: since } }),
    Vote.countDocuments({ votedAt: { $gte: since } }),
    Vote.countDocuments({ votedAt: { $gte: previousSince, $lt: since } }),
    Poll.countDocuments({
      published: true,
      startsAt: { $lte: previousActiveAt },
      endsAt: { $gte: previousActiveAt },
    }),
    Poll.find().sort({ createdAt: -1 }).limit(5).populate('category', 'name slug icon color'),
    Notification.countDocuments({ audience: 'admin', readBy: { $ne: adminId } }),
  ]);

  return {
    periodDays: days,
    totalPolls: { value: totalPolls, changePercent: percentChange(pollsThis, pollsPrev) },
    totalUsers: { value: totalUsers, changePercent: percentChange(usersThis, usersPrev) },
    totalVotes: { value: totalVotes, changePercent: percentChange(votesThis, votesPrev) },
    activePolls: { value: activePolls, changePercent: percentChange(activePolls, activeThen) },
    recentPolls: recent.map((poll) => ({
      id: poll._id,
      title: poll.title,
      coverImage: absoluteUrl(poll.coverImage),
      category: poll.category ? poll.category.name : null,
      votes: poll.totalVotes,
      phase: getPhase(poll),
      startsAt: poll.startsAt,
      endsAt: poll.endsAt,
    })),
    unreadNotifications,
  };
}

async function analytics(months) {
  const buckets = monthBuckets(months);
  const categories = await Category.find().sort({ sortOrder: 1, name: 1 });
  const rows = await Vote.aggregate([
    { $match: { votedAt: { $gte: buckets[0].start } } },
    { $lookup: { from: 'polls', localField: 'poll', foreignField: '_id', as: 'poll' } },
    { $unwind: '$poll' },
    { $group: {
      _id: {
        month: { $dateToString: { format: '%Y-%m', date: '$votedAt', timezone: 'UTC' } },
        category: '$poll.category',
      },
      count: { $sum: 1 },
    } },
  ]);

  const lookup = new Map(rows.map((row) => [`${row._id.month}:${String(row._id.category)}`, row.count]));
  const series = categories.map((category) => ({
    key: category.slug,
    label: category.name,
    color: category.color,
    data: buckets.map((bucket) => lookup.get(`${bucket.key}:${String(category._id)}`) || 0),
  }));

  const breakdownRows = await Vote.aggregate([
    { $lookup: { from: 'polls', localField: 'poll', foreignField: '_id', as: 'poll' } },
    { $unwind: '$poll' },
    { $group: { _id: '$poll.category', votes: { $sum: 1 } } },
  ]);
  const breakdownMap = new Map(breakdownRows.map((row) => [String(row._id), row.votes]));
  const top = await Poll.find({ published: true }).sort({ totalVotes: -1 }).limit(5);

  return {
    chart: {
      labels: buckets.map((bucket) => bucket.label),
      series,
    },
    categoryBreakdown: categories.map((category) => ({
      id: category._id,
      name: category.name,
      slug: category.slug,
      color: category.color,
      votes: breakdownMap.get(String(category._id)) || 0,
    })),
    topPolls: top.map((poll) => ({
      id: poll._id,
      title: poll.title,
      votes: poll.totalVotes,
      phase: getPhase(poll),
    })),
  };
}

async function userReport(query) {
  const days = query.days;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [totalUsers, newUsers, blockedUsers, activeUsers, registrations, list] = await Promise.all([
    User.countDocuments({ role: 'user' }),
    User.countDocuments({ role: 'user', createdAt: { $gte: since } }),
    User.countDocuments({ role: 'user', status: 'blocked' }),
    User.countDocuments({ role: 'user', status: 'active' }),
    User.aggregate([
      { $match: { role: 'user', createdAt: { $gte: since } } },
      { $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
        count: { $sum: 1 },
      } },
      { $sort: { _id: 1 } },
    ]),
    listUsers({ ...query, role: 'user' }),
  ]);

  return {
    summary: { totalUsers, newUsers, blockedUsers, activeUsers, periodDays: days },
    registrations: registrations.map((row) => ({ date: row._id, count: row.count })),
    users: list.items,
    page: list.page,
    limit: list.limit,
    total: list.total,
    pages: list.pages,
  };
}

async function listUsers(query) {
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.q) {
    const regex = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }
  const skip = (query.page - 1) * query.limit;
  const [total, users] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
  ]);
  const ids = users.map((user) => user._id);
  const counts = await Vote.aggregate([
    { $match: { user: { $in: ids } } },
    { $group: { _id: '$user', votes: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((row) => [String(row._id), row.votes]));
  return {
    items: users.map((user) => publicUser(user, { votesCast: countMap.get(String(user._id)) || 0 })),
    ...pageMeta(query.page, query.limit, total),
  };
}

async function getUser(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const user = await User.findById(id).select('+lastLoginIp');
  if (!user) throw new ApiError(404, 'User not found', 'NOT_FOUND');
  const votes = await Vote.find({ user: user._id }).sort({ votedAt: -1 }).limit(10).populate('poll', 'title options');
  return publicUser(user, {
    lastLoginIp: maskIp(user.lastLoginIp),
    votesCast: await Vote.countDocuments({ user: user._id }),
    recentVotes: votes.map((vote) => ({
      pollId: vote.poll ? vote.poll._id : null,
      pollTitle: vote.poll ? vote.poll.title : 'Removed poll',
      optionLabel: vote.poll && vote.poll.options.id(vote.optionId)
        ? vote.poll.options.id(vote.optionId).label
        : 'Removed option',
      votedAt: vote.votedAt,
    })),
  });
}

async function updateUser(id, input, actorId) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  if (String(id) === String(actorId)) {
    throw new ApiError(403, 'Use your profile settings to change your own account', 'FORBIDDEN');
  }
  const user = await User.findById(id).select('+tokenVersion');
  if (!user) throw new ApiError(404, 'User not found', 'NOT_FOUND');

  const removesAdmin = user.role === 'admin' && (
    input.role === 'user' || input.status === 'blocked'
  );
  if (removesAdmin) await assertOtherAdminsRemain(user._id);

  if (input.role) user.role = input.role;
  if (input.status) user.status = input.status;
  if (input.status === 'blocked') {
    user.tokenVersion += 1;
    await RefreshToken.updateMany(
      { user: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }
  await user.save();
  return publicUser(user);
}

async function deleteUser(id, actorId) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  if (String(id) === String(actorId)) {
    throw new ApiError(403, 'You cannot delete your own account from here', 'FORBIDDEN');
  }
  const user = await User.findById(id);
  if (!user) throw new ApiError(404, 'User not found', 'NOT_FOUND');
  if (user.role === 'admin') await assertOtherAdminsRemain(user._id);

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const votes = await Vote.find({ user: user._id }).session(session);
    for (const entry of votes) {
      await Poll.updateOne(
        { _id: entry.poll, options: { $elemMatch: { _id: entry.optionId, votes: { $gt: 0 } } } },
        { $inc: { 'options.$.votes': -1, totalVotes: -1 } },
        { session }
      );
    }
    await Vote.deleteMany({ user: user._id }).session(session);
    await RefreshToken.deleteMany({ user: user._id }).session(session);
    await User.deleteOne({ _id: user._id }).session(session);
    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
}

async function search(q) {
  const regex = new RegExp(escapeRegex(q), 'i');
  const [polls, users, movies] = await Promise.all([
    Poll.find({ title: regex }).sort({ createdAt: -1 }).limit(5).populate('category', 'name'),
    User.find({ $or: [{ name: regex }, { email: regex }, { phone: regex }] }).sort({ createdAt: -1 }).limit(5),
    Movie.find({ title: regex }).sort({ createdAt: -1 }).limit(5),
  ]);
  return {
    polls: polls.map((poll) => ({
      id: poll._id,
      title: poll.title,
      phase: getPhase(poll),
      category: poll.category ? poll.category.name : null,
    })),
    users: users.map((user) => publicUser(user)),
    movies: movies.map(serializeMovie),
  };
}

async function listNotifications(adminId) {
  const items = await Notification.find({ audience: 'admin' }).sort({ createdAt: -1 }).limit(30);
  const unreadCount = items.filter((item) => !item.readBy.some((id) => String(id) === String(adminId))).length;
  return {
    unreadCount,
    items: items.map((item) => ({
      id: item._id,
      type: item.type,
      title: item.title,
      body: item.body,
      isRead: item.readBy.some((id) => String(id) === String(adminId)),
      createdAt: item.createdAt,
    })),
  };
}

async function markNotificationRead(id, adminId) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const notification = await Notification.findOne({ _id: id, audience: 'admin' });
  if (!notification) throw new ApiError(404, 'Notification not found', 'NOT_FOUND');
  await Notification.updateOne({ _id: id }, { $addToSet: { readBy: adminId } });
}

async function markAllNotificationsRead(adminId) {
  await Notification.updateMany(
    { audience: 'admin', readBy: { $ne: adminId } },
    { $addToSet: { readBy: adminId } }
  );
}

async function listAudit(query) {
  const skip = (query.page - 1) * query.limit;
  const [total, logs] = await Promise.all([
    AuditLog.countDocuments(),
    AuditLog.find().sort({ createdAt: -1 }).skip(skip).limit(query.limit).populate('actor', 'name email role'),
  ]);
  return {
    items: logs.map((log) => ({
      id: log._id,
      action: log.action,
      targetType: log.targetType,
      targetId: log.targetId,
      ip: maskIp(log.ip),
      userAgent: log.userAgent,
      meta: log.meta || {},
      actor: log.actor ? { id: log.actor._id, name: log.actor.name, email: log.actor.email, role: log.actor.role } : null,
      createdAt: log.createdAt,
    })),
    ...pageMeta(query.page, query.limit, total),
  };
}

async function getSettings() {
  return publicSettings(await Setting.getApp());
}

async function updateSettings(input) {
  const settings = await Setting.findOne({ singleton: 'app' });
  if (!settings) throw new ApiError(404, 'Settings not found', 'NOT_FOUND');
  ['appName', 'tagline', 'supportEmail', 'allowRegistration', 'maintenanceMode'].forEach((key) => {
    if (input[key] !== undefined) settings[key] = input[key];
  });
  await settings.save();
  Setting.clearCache();
  return publicSettings(settings);
}

async function pollReport(query, admin) {
  const listed = await listPolls({ query, user: admin, adminView: true });
  const [totalPolls, activePolls, votes] = await Promise.all([
    Poll.countDocuments(),
    Poll.countDocuments(activeFilter(new Date())),
    Vote.countDocuments(),
  ]);
  return {
    summary: {
      totalPolls,
      activePolls,
      totalVotes: votes,
      averageVotes: totalPolls === 0 ? 0 : Math.round(votes / totalPolls),
    },
    ...listed,
  };
}

module.exports = {
  audit,
  dashboard,
  analytics,
  userReport,
  listUsers,
  getUser,
  updateUser,
  deleteUser,
  search,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  listAudit,
  getSettings,
  updateSettings,
  pollReport,
};
