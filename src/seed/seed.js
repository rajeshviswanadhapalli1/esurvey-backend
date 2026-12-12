const bcrypt = require('bcryptjs');
const env = require('../config/env');
const connectDB = require('../config/db');
const { safeMessage } = require('../config/db');
const User = require('../models/User');
const Category = require('../models/Category');
const Movie = require('../models/Movie');
const Poll = require('../models/Poll');
const Vote = require('../models/Vote');
const Setting = require('../models/Setting');
const RefreshToken = require('../models/RefreshToken');

const CATEGORIES = [
  { name: 'Politics', slug: 'politics', icon: 'landmark', color: '#3B82F6', sortOrder: 1 },
  { name: 'Movies', slug: 'movies', icon: 'clapperboard', color: '#8B5CF6', sortOrder: 2 },
  { name: 'General', slug: 'general', icon: 'messages', color: '#22C55E', sortOrder: 3 },
  { name: 'Trending', slug: 'trending', icon: 'flame', color: '#F59E0B', sortOrder: 4 },
];

const MOVIES = [
  { title: 'Dune: Part Two', releaseYear: 2024, genre: 'Science Fiction', description: 'Demo catalog item for movie polls.' },
  { title: 'Oppenheimer', releaseYear: 2023, genre: 'Drama', description: 'Demo catalog item for movie polls.' },
  { title: 'Barbie', releaseYear: 2023, genre: 'Comedy', description: 'Demo catalog item for movie polls.' },
];

async function migrateUsersForPhoneAuth() {
  // Older accounts may have blank phones; unique phone index needs values.
  const missing = await User.find({
    $or: [{ phone: { $exists: false } }, { phone: null }, { phone: '' }],
  }).select('_id');
  for (const row of missing) {
    const generated = `9${String(row._id).replace(/[^a-f0-9]/gi, '').slice(-9)}`.padEnd(10, '0');
    await User.updateOne({ _id: row._id }, { $set: { phone: generated.slice(0, 15) } });
  }

  // Drop legacy non-sparse email unique index if present so optional emails work.
  try {
    const indexes = await User.collection.indexes();
    const emailIdx = indexes.find(
      (idx) => idx.key && idx.key.email === 1 && idx.unique && !idx.sparse
    );
    if (emailIdx?.name) {
      await User.collection.dropIndex(emailIdx.name);
    }
  } catch (error) {
    if (error?.codeName !== 'IndexNotFound') {
      console.warn('Email index migration skipped:', error.message || error);
    }
  }
}

async function ensureIndexes() {
  await migrateUsersForPhoneAuth();
  await Promise.all([
    User.init(),
    Category.init(),
    Movie.init(),
    Poll.init(),
    Vote.init(),
    Setting.init(),
    RefreshToken.init(),
  ]);
}

async function ensureAdmin() {
  const email = env.adminEmail;
  const phone = env.adminPhone;
  const existing = await User.findOne({
    $or: [{ email }, { phone }],
  }).select('+passwordHash +failedLoginAttempts +lockUntil');
  if (!existing) {
    return User.create({
      name: env.adminName,
      email,
      phone,
      passwordHash: await bcrypt.hash(env.adminPassword, env.bcryptRounds),
      role: 'admin',
      status: 'active',
      tokenVersion: 0,
    });
  }

  const matches = await bcrypt.compare(env.adminPassword, existing.passwordHash);
  let dirty = false;
  if (!matches || existing.role !== 'admin' || existing.status !== 'active') {
    existing.passwordHash = await bcrypt.hash(env.adminPassword, env.bcryptRounds);
    existing.role = 'admin';
    existing.status = 'active';
    existing.failedLoginAttempts = 0;
    existing.lockUntil = null;
    dirty = true;
  }
  if (!existing.phone || existing.phone !== phone) {
    existing.phone = phone;
    dirty = true;
  }
  if (!existing.email) {
    existing.email = email;
    dirty = true;
  }
  if (dirty) await existing.save();
  return existing;
}

async function ensureCategories() {
  for (const category of CATEGORIES) {
    await Category.updateOne({ slug: category.slug }, { $setOnInsert: category }, { upsert: true });
  }
}

async function ensureMovies(adminId) {
  for (const movie of MOVIES) {
    await Movie.updateOne(
      { title: movie.title },
      { $setOnInsert: { ...movie, isActive: true, createdBy: adminId } },
      { upsert: true }
    );
  }
}

async function ensureDemoPolls(adminId) {
  const settings = await Setting.findOne({ singleton: 'app' });
  if (settings.demoSeeded) return;

  const politics = await Category.findOne({ slug: 'politics' });
  const movies = await Category.findOne({ slug: 'movies' });
  const dune = await Movie.findOne({ title: 'Dune: Part Two' });
  const oppenheimer = await Movie.findOne({ title: 'Oppenheimer' });
  const barbie = await Movie.findOne({ title: 'Barbie' });
  const now = Date.now();

  const samples = [
    {
      title: 'Who will be the next Prime Minister?',
      description: 'Demo politics poll. Voting stays open only inside the time limit.',
      category: politics._id,
      startsAt: new Date(now - 60 * 60 * 1000),
      endsAt: new Date(now + 7 * 24 * 60 * 60 * 1000),
      options: [
        { label: 'Narendra Modi', votes: 0 },
        { label: 'Rahul Gandhi', votes: 0 },
        { label: 'Others', votes: 0 },
      ],
    },
    {
      title: 'Which movie do you prefer this year?',
      description: 'Demo movie poll. Voting stays open only inside the time limit.',
      category: movies._id,
      startsAt: new Date(now - 60 * 60 * 1000),
      endsAt: new Date(now + 3 * 24 * 60 * 60 * 1000),
      options: [
        { label: dune.title, movie: dune._id, votes: 0 },
        { label: oppenheimer.title, movie: oppenheimer._id, votes: 0 },
        { label: barbie.title, movie: barbie._id, votes: 0 },
      ],
    },
  ];

  for (const sample of samples) {
    const exists = await Poll.findOne({ title: sample.title });
    if (exists) continue;
    await Poll.create({
      ...sample,
      published: true,
      showLiveResults: true,
      allowVoteChange: false,
      createdBy: adminId,
    });
  }

  settings.demoSeeded = true;
  await settings.save();
}

async function seed() {
  await ensureIndexes();
  let settings = await Setting.findOne({ singleton: 'app' });
  if (!settings) settings = await Setting.create({ singleton: 'app' });
  const admin = await ensureAdmin();
  await ensureCategories();
  await ensureMovies(admin._id);
  await ensureDemoPolls(admin._id);
  Setting.clearCache();
  console.log('Seed complete');
}

if (require.main === module) {
  connectDB()
    .then(() => seed())
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(safeMessage(error));
      process.exit(1);
    });
}

module.exports = { seed };
