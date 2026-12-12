const mongoose = require('mongoose');

const voteSchema = new mongoose.Schema(
  {
    poll: { type: mongoose.Schema.Types.ObjectId, ref: 'Poll', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    optionId: { type: mongoose.Schema.Types.ObjectId, required: true },
    votedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

voteSchema.index({ poll: 1, user: 1 }, { unique: true });
voteSchema.index({ votedAt: 1 });
voteSchema.index({ user: 1, votedAt: -1 });

module.exports = mongoose.model('Vote', voteSchema);
