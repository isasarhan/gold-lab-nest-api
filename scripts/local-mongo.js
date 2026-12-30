// Starts a local mongod on localhost:27017 with data persisted in .mongo-data/.
// Used for local dev when a system MongoDB install isn't available.
// Runs as a single-node replica set (rs0) because the API uses transactions,
// which standalone mongod rejects.
const path = require('path');
const fs = require('fs');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const dbPath = path.join(__dirname, '..', '.mongo-data');
fs.mkdirSync(dbPath, { recursive: true });

(async () => {
  const mongod = await MongoMemoryReplSet.create({
    replSet: { count: 1, name: 'rs0', storageEngine: 'wiredTiger' },
    instanceOpts: [{ port: 27017, dbPath }],
  });
  console.log(`MongoDB running at ${mongod.getUri()} (data: ${dbPath})`);

  const shutdown = async () => {
    await mongod.stop({ doCleanup: false });
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
