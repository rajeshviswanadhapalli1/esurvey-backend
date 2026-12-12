const mongoose = require('mongoose');
const env = require('./env');

function safeMessage(error) {
  return String(error && error.message ? error.message : error).replace(/\/\/[^@\s]+@/g, '//***@');
}

async function connectDB() {
  mongoose.set('strictQuery', true);

  try {
    await mongoose.connect(env.mongoUri, {
      dbName: 'esurvey',
      serverSelectionTimeoutMS: 15000,
      autoIndex: true,
    });
  } catch (error) {
    const wrapped = new Error(`Database connection failed: ${safeMessage(error)}`);
    throw wrapped;
  }

  return mongoose.connection;
}

module.exports = connectDB;
module.exports.safeMessage = safeMessage;
