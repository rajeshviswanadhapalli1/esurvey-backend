const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    audience: { type: String, enum: ['admin'], default: 'admin', index: true },
    type: { type: String, required: true, maxlength: 40 },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 300 },
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

notificationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
