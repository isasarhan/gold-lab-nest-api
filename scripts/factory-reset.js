// Deletes the practice entries of the factory (movements, balances, melts and closing counts), to start again with the real
// opening balance. Lines, sections, settings and employees stay. Refuses once the go-live date is set.
//
//   npm run factory:reset               shows what it would do
//   npm run factory:reset -- --apply    does it
//
// Uses DATABASE_HOST from the environment, or from .env.
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const apply = process.argv.includes('--apply');

async function main() {
  if (!process.env.DATABASE_HOST) throw new Error('DATABASE_HOST is not set');
  await mongoose.connect(process.env.DATABASE_HOST);
  const { db, host } = mongoose.connection;
  console.log(`Database: ${db.databaseName} on ${host}`);

  const settings = db.collection('factorysettings');
  const setting = await settings.findOne({ key: 'factory' });
  if (!setting) throw new Error('This database has no factory settings. Is it the right one?');
  if (setting.goLiveDate) {
    throw new Error(`The factory is live since ${setting.goLiveDate.toISOString().slice(0, 10)}, so nothing was deleted`);
  }

  const collections = ['goldmovements', 'goldbalances', 'melts', 'closings'];
  for (const name of collections) console.log(`${name}: ${await db.collection(name).countDocuments()} to delete`);
  if (!apply) return console.log('Nothing was changed. Add --apply to delete them.');

  const session = await mongoose.connection.startSession();
  try {
    await session.withTransaction(async () => {
      // Checked again here, in case someone goes live at this moment.
      const { matchedCount } = await settings.updateOne({ key: 'factory', goLiveDate: null }, { $set: { lastMovementNo: 0, lastMeltNo: 0, lastClosingNo: 0 } }, { session });
      if (!matchedCount) throw new Error('The factory just went live, so nothing was deleted');
      for (const name of collections) await db.collection(name).deleteMany({}, { session });
    });
  } finally {
    await session.endSession();
  }
  console.log('Done.');
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
