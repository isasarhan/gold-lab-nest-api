// Drops the old index that made every employee need a different phone, even an empty one.
// The API creates its replacement (`phone_when_set`) when it starts, so deploy the API first.
//
//   npm run migrate:employee-phone               shows what it would do
//   npm run migrate:employee-phone -- --apply    does it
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

  const employees = db.collection('employees');
  const names = (await employees.indexes()).map(({ name }) => name);
  const empty = await employees.countDocuments({ phone: '' });
  if (!names.includes('phone_when_set')) {
    console.log('The new index is missing. Start the new API version first, then run this again.');
    if (apply) process.exitCode = 1;
    return;
  }

  console.log(`Empty phones to clear: ${empty}`);
  console.log(`Old index to drop: ${names.includes('phone_1') ? 'phone_1' : 'none, already done'}`);
  if (!apply) return console.log('Nothing was changed. Add --apply to do it.');

  // First the index: clearing a phone leaves null, and the old index allows only one null.
  if (names.includes('phone_1')) await employees.dropIndex('phone_1');
  await employees.updateMany({ phone: '' }, { $set: { phone: null } });
  console.log('Done.');
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
