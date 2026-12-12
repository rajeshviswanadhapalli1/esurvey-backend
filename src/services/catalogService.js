const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const { absoluteUrl, escapeRegex, pageMeta, sanitizeImageRef, slugify } = require('../utils/http');
const Category = require('../models/Category');
const Movie = require('../models/Movie');
const Poll = require('../models/Poll');
const Setting = require('../models/Setting');

function serializeCategory(category, activePolls = 0) {
  return {
    id: category._id,
    name: category.name,
    slug: category.slug,
    icon: category.icon,
    color: category.color,
    isActive: category.isActive,
    sortOrder: category.sortOrder,
    activePolls,
  };
}

function serializeMovie(movie) {
  return {
    id: movie._id,
    title: movie.title,
    description: movie.description || '',
    poster: absoluteUrl(movie.poster),
    releaseYear: movie.releaseYear,
    genre: movie.genre || '',
    isActive: movie.isActive,
    createdAt: movie.createdAt,
  };
}

function publicSettings(settings) {
  return {
    appName: settings.appName,
    tagline: settings.tagline,
    supportEmail: settings.supportEmail || '',
    allowRegistration: settings.allowRegistration,
    maintenanceMode: settings.maintenanceMode,
  };
}

async function appConfig() {
  const settings = await Setting.getApp();
  return publicSettings(settings);
}

async function uniqueSlug(name, ignoreId) {
  const base = slugify(name) || 'category';
  let slug = base;
  let count = 2;
  while (count < 100) {
    const filter = { slug };
    if (ignoreId) filter._id = { $ne: ignoreId };
    const exists = await Category.exists(filter);
    if (!exists) return slug;
    slug = `${base.slice(0, 34)}-${count}`;
    count += 1;
  }
  throw new ApiError(409, 'Could not create a unique category name', 'DUPLICATE');
}

async function listCategories({ includeInactive = false } = {}) {
  const filter = includeInactive ? {} : { isActive: true };
  const categories = await Category.find(filter).sort({ sortOrder: 1, name: 1 });
  const now = new Date();
  const counts = await Poll.aggregate([
    {
      $match: {
        published: true,
        closedEarly: false,
        startsAt: { $lte: now },
        endsAt: { $gte: now },
        category: { $in: categories.map((category) => category._id) },
      },
    },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((row) => [String(row._id), row.count]));
  return categories.map((category) => serializeCategory(category, countMap.get(String(category._id)) || 0));
}

async function createCategory(input) {
  const category = await Category.create({
    name: input.name,
    slug: await uniqueSlug(input.name),
    icon: input.icon,
    color: input.color,
    isActive: input.isActive,
    sortOrder: input.sortOrder,
  });
  return serializeCategory(category);
}

async function updateCategory(id, input) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, 'Category not found', 'NOT_FOUND');
  if (input.name && input.name !== category.name) {
    category.name = input.name;
    category.slug = await uniqueSlug(input.name, category._id);
  }
  if (input.icon !== undefined) category.icon = input.icon;
  if (input.color !== undefined) category.color = input.color;
  if (input.isActive !== undefined) category.isActive = input.isActive;
  if (input.sortOrder !== undefined) category.sortOrder = input.sortOrder;
  await category.save();
  return serializeCategory(category);
}

async function deleteCategory(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, 'Category not found', 'NOT_FOUND');
  const used = await Poll.exists({ category: category._id });
  if (used) throw new ApiError(409, 'This category still has polls', 'CATEGORY_IN_USE');
  await category.deleteOne();
}

async function listMovies(query, { includeInactive = false } = {}) {
  const filter = {};
  if (!includeInactive) filter.isActive = true;
  else if (query.status === 'active') filter.isActive = true;
  else if (query.status === 'inactive') filter.isActive = false;
  if (query.q) filter.title = new RegExp(escapeRegex(query.q), 'i');

  const skip = (query.page - 1) * query.limit;
  const [total, movies] = await Promise.all([
    Movie.countDocuments(filter),
    Movie.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
  ]);
  return {
    items: movies.map(serializeMovie),
    ...pageMeta(query.page, query.limit, total),
  };
}

async function getMovie(id, { includeInactive = false } = {}) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const movie = await Movie.findById(id);
  if (!movie || (!includeInactive && !movie.isActive)) {
    throw new ApiError(404, 'Movie not found', 'NOT_FOUND');
  }
  return serializeMovie(movie);
}

function cleanPoster(poster) {
  if (poster === undefined) return undefined;
  if (!poster) return '';
  const clean = sanitizeImageRef(poster);
  if (!clean) throw new ApiError(400, 'Poster must be an uploaded file path or an https URL', 'INVALID_IMAGE');
  return clean;
}

async function createMovie(input, adminId) {
  const movie = await Movie.create({
    title: input.title,
    description: input.description || '',
    poster: cleanPoster(input.poster) || '',
    releaseYear: input.releaseYear || null,
    genre: input.genre || '',
    isActive: input.isActive,
    createdBy: adminId,
  });
  return serializeMovie(movie);
}

async function updateMovie(id, input) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const movie = await Movie.findById(id);
  if (!movie) throw new ApiError(404, 'Movie not found', 'NOT_FOUND');
  if (input.title !== undefined) movie.title = input.title;
  if (input.description !== undefined) movie.description = input.description;
  if (input.releaseYear !== undefined) movie.releaseYear = input.releaseYear;
  if (input.genre !== undefined) movie.genre = input.genre;
  if (input.isActive !== undefined) movie.isActive = input.isActive;
  if (input.poster !== undefined) movie.poster = cleanPoster(input.poster) || '';
  await movie.save();
  return serializeMovie(movie);
}

async function deleteMovie(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid id', 'INVALID_ID');
  const movie = await Movie.findById(id);
  if (!movie) throw new ApiError(404, 'Movie not found', 'NOT_FOUND');
  const used = await Poll.exists({ 'options.movie': movie._id });
  if (used) throw new ApiError(409, 'This movie is used by a poll', 'MOVIE_IN_USE');
  await movie.deleteOne();
}

module.exports = {
  appConfig,
  publicSettings,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listMovies,
  getMovie,
  createMovie,
  updateMovie,
  deleteMovie,
  serializeMovie,
};
