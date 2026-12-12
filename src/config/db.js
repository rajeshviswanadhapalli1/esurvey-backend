const mongoose = require('mongoose');
const env = require('./env');

mongoose.set('strictQuery', true);
mongoose.set('autoIndex', false);

function safeMessage(error) {
  return String(error && error.message ? error.message : error).replace(/\/\/[^@\s]+@/g, '//***@');
}

async function connectDB() {
  try {
    await mongoose.connect(env.mongoUri, {
      dbName: 'esurvey',
      serverSelectionTimeoutMS: 15000,
      autoIndex: false,
    });
  } catch (error) {
    const wrapped = new Error(`Database connection failed: ${safeMessage(error)}`);
    throw wrapped;
  }

  return mongoose.connection;
}

module.exports = connectDB;
module.exports.safeMessage = safeMessage;
