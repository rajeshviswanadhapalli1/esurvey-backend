const mongoose = require('mongoose');

const movieSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 2000 },
    poster: { type: String, default: '' },
    releaseYear: { type: Number, min: 1900, max: 2100, default: null },
    genre: { type: String, default: '', maxlength: 60 },
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

movieSchema.index({ title: 1 });

module.exports = mongoose.model('Movie', movieSchema);
