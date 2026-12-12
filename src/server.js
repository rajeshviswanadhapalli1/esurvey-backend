const mongoose = require('mongoose');
const env = require('./config/env');
const connectDB = require('./config/db');
const { safeMessage } = require('./config/db');
const createApp = require('./app');
const { seed } = require('./seed/seed');

async function main() {
  await connectDB();
  await seed();
  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`E-Survey API listening on port ${env.port}`);
  });

  async function shutdown() {
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(safeMessage(error));
  process.exit(1);
});
