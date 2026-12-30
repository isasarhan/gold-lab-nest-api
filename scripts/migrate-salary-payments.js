// Copies the payments inside the old `salaryreports` (one per month) to `salarypayments` (one record
// per payment, dated by the day it was paid). `salaryreports` is left as it is, as a backup.
//
//   npm run migrate:salary-payments -- --tz Asia/Beirut            shows what it would do
//   npm run migrate:salary-payments -- --tz Asia/Beirut --apply    does it
//
// --tz is the workshop's time zone: old dates are timestamps, and it decides which day they fall on.
// Uses DATABASE_HOST from the environment, or from .env.
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const timeZone = args.includes('--tz') ? args[args.indexOf('--tz') + 1] : undefined;

const sum = (payments) => payments.reduce((total, { amount }) => total + (amount || 0), 0);

async function main() {
  if (!timeZone || timeZone.startsWith('--')) throw new Error('Add the time zone, e.g. --tz Asia/Beirut');
  if (!process.env.DATABASE_HOST) throw new Error('DATABASE_HOST is not set');
  // en-CA writes days as yyyy-MM-dd.
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });

  await mongoose.connect(process.env.DATABASE_HOST);
  const { db, host } = mongoose.connection;
  console.log(`Database: ${db.databaseName} on ${host}`);

  const target = db.collection('salarypayments');
  const existing = await target.countDocuments();
  if (existing) throw new Error(`salarypayments already has ${existing} records, nothing was changed`);

  const reports = await db.collection('salaryreports').find().toArray();
  const problems = [];
  const payments = reports.flatMap((report) =>
    (report.payments || []).map((payment) => {
      const period = `${report.employee?.name}, ${report.date?.month} ${report.date?.year}`;
      let date = payment.date && new Date(`${dayFormat.format(new Date(payment.date))}T00:00:00Z`);
      if (!date) {
        const month = MONTHS.indexOf(report.date?.month);
        date = new Date(Date.UTC(Number(report.date?.year), month, 1));
        if (month < 0 || isNaN(date)) problems.push(`No date and no month: ${period}`);
        else console.log(`No date, using the 1st: ${period}, ${payment.amount}`);
      }
      if (!report.employee?._id) problems.push(`No employee: report ${report._id}`);
      if (typeof payment.amount !== 'number') problems.push(`No amount: ${period}`);

      const createdAt = report.createdAt || report._id.getTimestamp();
      return {
        employee: { ...report.employee, _id: report.employee && new mongoose.Types.ObjectId(String(report.employee._id)) },
        date,
        amount: payment.amount,
        type: payment.type || 'monthly',
        ...(payment.description && { description: payment.description }),
        createdAt,
        updatedAt: createdAt,
        __v: 0,
      };
    }),
  );

  console.log(`${reports.length} monthly reports, ${payments.length} payments, total ${sum(payments)}`);
  if (problems.length) throw new Error(`Fix these first, nothing was changed:\n${problems.join('\n')}`);
  if (!apply) return console.log('Nothing was changed. Add --apply to copy them.');
  if (!payments.length) return console.log('Nothing to copy.');

  // Outside the transaction: the collection may not exist yet.
  await db.createCollection('salarypayments').catch((error) => {
    if (error.codeName !== 'NamespaceExists') throw error;
  });
  await mongoose.connection.transaction((session) => target.insertMany(payments, { session }));

  const saved = await target.find().toArray();
  console.log(`Copied ${saved.length} payments, total ${sum(saved)}. salaryreports was not changed.`);
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
