const mongoose = require('mongoose');

const optionSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 120 },
    image: { type: String, default: '' },
    movie: { type: mongoose.Schema.Types.ObjectId, ref: 'Movie', default: null },
    votes: { type: Number, default: 0, min: 0 },
  },
  { _id: true }
);

const pollSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, default: '', maxlength: 2000 },
    language: { type: String, enum: ['en', 'hi', 'te'], default: 'en', index: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    coverImage: { type: String, default: '' },
    options: {
      type: [optionSchema],
      validate: [(value) => value.length >= 2 && value.length <= 10, 'A poll needs 2 to 10 options'],
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    published: { type: Boolean, default: false, index: true },
    closedEarly: { type: Boolean, default: false },
    showLiveResults: { type: Boolean, default: true },
    allowVoteChange: { type: Boolean, default: false },
    totalVotes: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

pollSchema.index({ published: 1, closedEarly: 1, startsAt: 1, endsAt: 1 });
pollSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Poll', pollSchema);
