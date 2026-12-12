const asyncHandler = require('../utils/asyncHandler');
const { send } = require('../utils/http');
const catalog = require('../services/catalogService');
const polls = require('../services/pollService');

function withPage(result) {
  const { items, page, limit, total, pages, ...rest } = result;
  const data = Object.keys(rest).length ? { ...rest, items } : items;
  return { data, meta: { page, limit, total, pages } };
}

const appConfig = asyncHandler(async (_req, res) => {
  return send(res, 200, 'App config fetched', await catalog.appConfig());
});

const home = asyncHandler(async (req, res) => {
  return send(res, 200, 'Home fetched', await polls.home(req.user));
});

const categories = asyncHandler(async (_req, res) => {
  return send(res, 200, 'Categories fetched', await catalog.listCategories());
});

const movies = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await catalog.listMovies(req.validated.query));
  return send(res, 200, 'Movies fetched', data, meta);
});

const movie = asyncHandler(async (req, res) => {
  return send(res, 200, 'Movie fetched', await catalog.getMovie(req.validated.params.id));
});

const listPolls = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await polls.listPolls({ query: req.validated.query, user: req.user }));
  return send(res, 200, 'Polls fetched', data, meta);
});

const results = asyncHandler(async (req, res) => {
  const { data, meta } = withPage(await polls.listResults(req.validated.query, req.user));
  return send(res, 200, 'Results fetched', data, meta);
});

const poll = asyncHandler(async (req, res) => {
  return send(res, 200, 'Poll fetched', await polls.getPoll(req.validated.params.id, req.user));
});

const pollResults = asyncHandler(async (req, res) => {
  return send(res, 200, 'Poll results fetched', await polls.getResults(req.validated.params.id, req.user));
});

const vote = asyncHandler(async (req, res) => {
  const data = await polls.vote(req.validated.params.id, req.user, req.body.optionId);
  return send(res, 200, 'Vote submitted', data);
});

module.exports = {
  appConfig,
  home,
  categories,
  movies,
  movie,
  listPolls,
  results,
  poll,
  pollResults,
  vote,
};
