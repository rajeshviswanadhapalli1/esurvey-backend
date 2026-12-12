const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const { absoluteUrl, escapeRegex, pageMeta, sanitizeImageRef } = require('../utils/http');
const { assertLanguageText } = require('../utils/language');
const { getPhase, percentages, activeFilter } = require('../utils/poll');
const Poll = require('../models/Poll');
const Vote = require('../models/Vote');
const Category = require('../models/Category');
const Movie = require('../models/Movie');
const Setting = require('../models/Setting');
const Notification = require('../models/Notification');

const MIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_WINDOW_MS = 366 * 24 * 60 * 60 * 1000;

function assertPollCopy(language, title, description, options) {
  const code = language || 'en';
  assertLanguageText(title, code, 'The question');
  assertLanguageText(description, code, 'The description');
  (options || []).forEach((option, index) => {
    assertLanguageText(option.label, code, `Choice ${index + 1}`);
  });
}

function assertWindow(startsAt, endsAt) {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  const span = end - start;
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    throw new ApiError(422, 'End time must be after the start time', 'VALIDATION_ERROR');
  }
  if (span < MIN_WINDOW_MS || span > MAX_WINDOW_MS) {
    throw new ApiError(422, 'Poll time limit must be between 5 minutes and 366 days', 'VALIDATION_ERROR');
  }
}

function serializePoll(poll, { vote = null, isAdmin = false } = {}) {
  const phase = getPhase(poll);
  const hasVoted = Boolean(vote);
  const reveal = Boolean(isAdmin || poll.showLiveResults || phase === 'ended' || hasVoted);
  const counts = poll.options.map((option) => option.votes || 0);
  const shares = percentages(counts);
  let leadingOptionId = null;
  if (reveal && poll.totalVotes > 0) {
    let best = -1;
    poll.options.forEach((option) => {
      if ((option.votes || 0) > best) {
        best = option.votes || 0;
        leadingOptionId = option._id;
      }
    });
  }

  const now = Date.now();
  const category = poll.category && poll.category.slug
    ? {
      id: poll.category._id,
      name: poll.category.name,
      slug: poll.category.slug,
      icon: poll.category.icon,
      color: poll.category.color,
    }
    : null;

  const body = {
    id: poll._id,
    title: poll.title,
    description: poll.description || '',
    language: poll.language || 'en',
    category,
    coverImage: absoluteUrl(poll.coverImage),
    phase,
    startsAt: poll.startsAt,
    endsAt: poll.endsAt,
    remainingSeconds: phase === 'active'
      ? Math.max(0, Math.floor((new Date(poll.endsAt).getTime() - now) / 1000))
      : 0,
    startsInSeconds: phase === 'scheduled'
      ? Math.max(0, Math.floor((new Date(poll.startsAt).getTime() - now) / 1000))
      : 0,
    totalVotes: reveal ? poll.totalVotes : null,
    hasVoted,
    myOptionId: vote ? vote.optionId : null,
    canVote: phase === 'active' && (!hasVoted || Boolean(poll.allowVoteChange)),
    showLiveResults: poll.showLiveResults,
    allowVoteChange: poll.allowVoteChange,
    leadingOptionId,
    options: poll.options.map((option, index) => ({
      id: option._id,
      label: option.label,
      image: absoluteUrl(option.image),
      movieId: option.movie || null,
      votes: reveal ? option.votes : null,
      percentage: reveal ? shares[index] : null,
    })),
    createdAt: poll.createdAt,
  };

  if (isAdmin) {
    body.published = poll.published;
    body.closedEarly = poll.closedEarly;
    body.updatedAt = poll.updatedAt;
  }

  return body;
}

async function voteMapFor(polls, userId) {
  const ids = [...new Set(polls.map((poll) => String(poll._id)))];
  if (!ids.length) return new Map();
  const votes = await Vote.find({ user: userId, poll: { $in: ids } });
  return new Map(votes.map((vote) => [String(vote.poll), vote]));
}

async function activeCategoryIds() {
  return Category.find({ isActive: true }).distinct('_id');
}

function sortSpec(sort) {
  if (sort === 'popular') return { totalVotes: -1, createdAt: -1 };
  if (sort === 'ending') return { endsAt: 1 };
  return { createdAt: -1 };
}

function phaseFilter(phase, now) {
  if (phase === 'active') return activeFilter(now);
  if (phase === 'scheduled') {
    return { published: true, closedEarly: false, startsAt: { $gt: now } };
  }
  if (phase === 'ended') {
    return { published: true, $or: [{ endsAt: { $lt: now } }, { closedEarly: true }] };
  }
  if (phase === 'draft') return { published: false };
  return {};
}

async function resolveCategory(category) {
  if (!category) return null;
  if (mongoose.isValidObjectId(category)) {
    return Category.findById(category);
  }
  return Category.findOne({ slug: String(category).toLowerCase() });
}

async function buildOptions(options) {
  const built = [];
  for (const option of options) {
    let movie = null;
    let image = '';
    if (option.image) {
      image = sanitizeImageRef(option.image);
      if (!image) {
        throw new ApiError(400, 'Option image must be an uploaded file path or an https URL', 'INVALID_IMAGE');
      }
    }
    if (option.movieId) {
      movie = await Movie.findOne({ _id: option.movieId, isActive: true });
      if (!movie) throw new ApiError(400, 'One of the selected movies is unavailable', 'INVALID_MOVIE');
      if (!image && movie.poster) image = movie.poster;
    }
    built.push({
      label: option.label,
      image,
      movie: movie ? movie._id : null,
      votes: 0,
    });
  }
  return built;
}

async function home(user) {
  const settings = await Setting.getApp();
  const now = new Date();
  const categories = await Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 });
  const filter = { ...activeFilter(now), category: { $in: categories.map((category) => category._id) } };
  const [activePolls, trending, counts] = await Promise.all([
    Poll.find(filter).sort({ endsAt: 1 }).limit(10).populate('category', 'name slug icon color'),
    Poll.find(filter).sort({ totalVotes: -1, createdAt: -1 }).limit(10).populate('category', 'name slug icon color'),
    Poll.aggregate([
      { $match: filter },
      { $group: { _id: '$category', count: { $sum: 1 } } },
    ]),
  ]);
  const countMap = new Map(counts.map((row) => [String(row._id), row.count]));
  const votes = await voteMapFor([...activePolls, ...trending], user._id);
  return {
    greeting: `Hello, ${user.name.split(' ')[0]}`,
    appName: settings.appName,
    tagline: settings.tagline,
    categories: categories.map((category) => ({
      id: category._id,
      name: category.name,
      slug: category.slug,
      icon: category.icon,
      color: category.color,
      activePolls: countMap.get(String(category._id)) || 0,
    })),
    activePolls: activePolls.map((poll) => serializePoll(poll, { vote: votes.get(String(poll._id)) })),
    trending: trending.map((poll) => serializePoll(poll, { vote: votes.get(String(poll._id)) })),
  };
}

async function listPolls({ query, user, adminView = false }) {
  const now = new Date();
  const filter = {};

  if (query.q) filter.title = new RegExp(escapeRegex(query.q), 'i');

  if (query.category) {
    const category = await resolveCategory(query.category);
    if (!category || (!adminView && !category.isActive)) {
      return { items: [], ...pageMeta(query.page, query.limit, 0) };
    }
    filter.category = category._id;
  } else if (!adminView) {
    filter.category = { $in: await activeCategoryIds() };
  }

  if (!adminView && query.phase === 'draft') {
    throw new ApiError(403, 'You do not have access to this resource', 'FORBIDDEN');
  }

  const phase = query.phase && query.phase !== 'all' ? query.phase : (adminView ? 'all' : 'active');
  if (phase !== 'all') Object.assign(filter, phaseFilter(phase, now));
  if (!adminView && phase === 'all') filter.published = true;

  const skip = (query.page - 1) * query.limit;
  const [total, polls] = await Promise.all([
    Poll.countDocuments(filter),
    Poll.find(filter)
      .sort(sortSpec(query.sort))
      .skip(skip)
      .limit(query.limit)
      .populate('category', 'name slug icon color'),
  ]);
  const votes = await voteMapFor(polls, user._id);
  return {
    items: polls.map((poll) => serializePoll(poll, { vote: votes.get(String(poll._id)), isAdmin: adminView })),
    ...pageMeta(query.page, query.limit, total),
  };
}

async function listResults(query, user) {
  const votedIds = await Vote.find({ user: user._id }).distinct('poll');
  const now = new Date();
  const filter = {
    published: true,
    category: { $in: await activeCategoryIds() },
    $or: [
      { _id: { $in: votedIds } },
      { endsAt: { $lt: now } },
      { closedEarly: true },
    ],
  };
  if (query.category) {
    const category = await resolveCategory(query.category);
    if (!category || !category.isActive) {
      return { items: [], ...pageMeta(query.page, query.limit, 0) };
    }
    filter.category = category._id;
  }
  const skip = (query.page - 1) * query.limit;
  const [total, polls] = await Promise.all([
    Poll.countDocuments(filter),
    Poll.find(filter)
      .sort({ endsAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .populate('category', 'name slug icon color'),
  ]);
  const votes = await voteMapFor(polls, user._id);
  const items = polls
    .map((poll) => serializePoll(poll, { vote: votes.get(String(poll._id)), isAdmin: user.role === 'admin' }))
    .filter((poll) => poll.totalVotes !== null);
  return { items, ...pageMeta(query.page, query.limit, total) };
}

async function getPoll(id, user, adminView = false) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const poll = await Poll.findById(id).populate('category', 'name slug icon color isActive');
  if (!poll) throw new ApiError(404, 'Poll not found', 'NOT_FOUND');
  if (!adminView) {
    if (!poll.published || (poll.category && poll.category.isActive === false)) {
      throw new ApiError(404, 'Poll not found', 'NOT_FOUND');
    }
  }
  const vote = await Vote.findOne({ poll: poll._id, user: user._id });
  return serializePoll(poll, { vote, isAdmin: adminView });
}

async function getResults(id, user) {
  const poll = await getPoll(id, user, user.role === 'admin');
  if (poll.totalVotes === null) {
    throw new ApiError(403, 'Results unlock after you vote or when the poll ends', 'RESULTS_LOCKED');
  }
  return poll;
}

async function vote(pollId, user, optionId) {
  if (!mongoose.isValidObjectId(pollId) || !mongoose.isValidObjectId(optionId)) {
    throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  }

  const preview = await Poll.findById(pollId).populate('category', 'isActive');
  if (!preview || !preview.published || (preview.category && preview.category.isActive === false)) {
    throw new ApiError(404, 'Poll not found', 'NOT_FOUND');
  }
  if (getPhase(preview) !== 'active') {
    throw new ApiError(403, 'This poll is outside the time limit set by the admin', 'POLL_NOT_ACTIVE');
  }
  if (!preview.options.id(optionId)) {
    throw new ApiError(400, 'That option is not part of this poll', 'INVALID_OPTION');
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const now = new Date();
    const poll = await Poll.findOne({
      _id: pollId,
      published: true,
      closedEarly: false,
      startsAt: { $lte: now },
      endsAt: { $gte: now },
    }).session(session);

    if (!poll) {
      throw new ApiError(403, 'This poll is outside the time limit set by the admin', 'POLL_NOT_ACTIVE');
    }

    const existing = await Vote.findOne({ poll: pollId, user: user._id }).session(session);
    if (existing) {
      if (!poll.allowVoteChange) {
        throw new ApiError(409, 'You have already voted in this poll', 'ALREADY_VOTED');
      }
      if (String(existing.optionId) !== String(optionId)) {
        await Poll.updateOne(
          { _id: pollId, options: { $elemMatch: { _id: existing.optionId, votes: { $gt: 0 } } } },
          { $inc: { 'options.$.votes': -1, totalVotes: -1 } },
          { session }
        );
        await Poll.updateOne(
          { _id: pollId, 'options._id': optionId },
          { $inc: { 'options.$.votes': 1, totalVotes: 1 } },
          { session }
        );
        existing.optionId = optionId;
        existing.votedAt = now;
        await existing.save({ session });
      }
    } else {
      await Vote.create([{ poll: pollId, user: user._id, optionId, votedAt: now }], { session });
      await Poll.updateOne(
        { _id: pollId, 'options._id': optionId },
        { $inc: { 'options.$.votes': 1, totalVotes: 1 } },
        { session }
      );
    }

    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    if (error && error.code === 11000) {
      throw new ApiError(409, 'You have already voted in this poll', 'ALREADY_VOTED');
    }
    throw error;
  } finally {
    session.endSession();
  }

  return getPoll(pollId, user, false);
}

async function createPoll(input, adminId) {
  assertWindow(input.startsAt, input.endsAt);
  assertPollCopy(input.language, input.title, input.description, input.options);
  const category = await Category.findById(input.categoryId);
  if (!category) throw new ApiError(404, 'Category not found', 'NOT_FOUND');

  let coverImage = '';
  if (input.coverImage) {
    coverImage = sanitizeImageRef(input.coverImage);
    if (!coverImage) {
      throw new ApiError(400, 'Cover image must be an uploaded file path or an https URL', 'INVALID_IMAGE');
    }
  }

  const poll = await Poll.create({
    title: input.title,
    description: input.description || '',
    language: input.language || 'en',
    category: category._id,
    coverImage,
    options: await buildOptions(input.options),
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    published: input.published,
    showLiveResults: input.showLiveResults,
    allowVoteChange: input.allowVoteChange,
    createdBy: adminId,
  });

  if (poll.published) {
    await Notification.create({
      audience: 'admin',
      type: 'poll_published',
      title: 'Poll published',
      body: poll.title,
      meta: { pollId: String(poll._id) },
    });
  }

  return getPoll(poll._id, { _id: adminId, role: 'admin' }, true);
}

async function updatePoll(id, input) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const poll = await Poll.findById(id);
  if (!poll) throw new ApiError(404, 'Poll not found', 'NOT_FOUND');

  if (input.categoryId) {
    const category = await Category.findById(input.categoryId);
    if (!category) throw new ApiError(404, 'Category not found', 'NOT_FOUND');
    poll.category = category._id;
  }

  if (input.language !== undefined) poll.language = input.language;
  if (input.title !== undefined) poll.title = input.title;
  if (input.description !== undefined) poll.description = input.description;
  if (input.published !== undefined) poll.published = input.published;
  if (input.showLiveResults !== undefined) poll.showLiveResults = input.showLiveResults;
  if (input.allowVoteChange !== undefined) poll.allowVoteChange = input.allowVoteChange;
  if (input.closedEarly !== undefined) poll.closedEarly = input.closedEarly;

  if (input.coverImage !== undefined) {
    if (!input.coverImage) poll.coverImage = '';
    else {
      const coverImage = sanitizeImageRef(input.coverImage);
      if (!coverImage) {
        throw new ApiError(400, 'Cover image must be an uploaded file path or an https URL', 'INVALID_IMAGE');
      }
      poll.coverImage = coverImage;
    }
  }

  const startsAt = input.startsAt || poll.startsAt;
  const endsAt = input.endsAt || poll.endsAt;
  if (input.startsAt || input.endsAt) {
    assertWindow(startsAt, endsAt);
    if (poll.totalVotes > 0 && new Date(startsAt) > new Date()) {
      throw new ApiError(400, 'Start time cannot move to the future after voting has started', 'WINDOW_LOCKED');
    }
    poll.startsAt = startsAt;
    poll.endsAt = endsAt;
  }

  if (input.options) {
    if (poll.totalVotes > 0) {
      throw new ApiError(400, 'Options cannot be changed after voting has started', 'OPTIONS_LOCKED');
    }
    poll.options = await buildOptions(input.options);
  }

  assertPollCopy(poll.language, poll.title, poll.description, poll.options);
  await poll.save();
  return getPoll(poll._id, { _id: poll.createdBy, role: 'admin' }, true);
}

async function closePoll(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const poll = await Poll.findById(id);
  if (!poll) throw new ApiError(404, 'Poll not found', 'NOT_FOUND');
  poll.closedEarly = true;
  await poll.save();
  return getPoll(poll._id, { _id: poll.createdBy, role: 'admin' }, true);
}

async function deletePoll(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const poll = await Poll.findById(id);
  if (!poll) throw new ApiError(404, 'Poll not found', 'NOT_FOUND');
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    await Vote.deleteMany({ poll: poll._id }).session(session);
    await Poll.deleteOne({ _id: poll._id }).session(session);
    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
}

module.exports = {
  home,
  listPolls,
  listResults,
  getPoll,
  getResults,
  vote,
  createPoll,
  updatePoll,
  closePoll,
  deletePoll,
  getPhase,
};
