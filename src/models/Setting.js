const mongoose = require('mongoose');

const settingSchema = new mongoose.Schema(
  {
    singleton: { type: String, default: 'app', unique: true },
    appName: { type: String, default: 'E-Poll', maxlength: 40 },
    tagline: { type: String, default: 'Vote • Decide • Be Heard', maxlength: 80 },
    supportEmail: { type: String, default: '', maxlength: 120 },
    allowRegistration: { type: Boolean, default: true },
    maintenanceMode: { type: Boolean, default: false },
    demoSeeded: { type: Boolean, default: false },
  },
  { timestamps: true }
);

let cache = { at: 0, value: null };

settingSchema.statics.getApp = async function getApp() {
  if (cache.value && Date.now() - cache.at < 15000) return cache.value;
  let settings = await this.findOne({ singleton: 'app' });
  if (!settings) {
    settings = await this.create({ singleton: 'app' });
  }
  cache = { at: Date.now(), value: settings };
  return settings;
};

settingSchema.statics.clearCache = function clearCache() {
  cache = { at: 0, value: null };
};

module.exports = mongoose.model('Setting', settingSchema);
