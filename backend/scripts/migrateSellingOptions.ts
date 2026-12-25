// One-off: gives older products a saved selling option made from their own unit, price and stock. See
// services/optionMigration.ts for exactly what changes. The store works the same before and after; it can be undone.
//
//   npx tsx scripts/migrateSellingOptions.ts                          shows what would change (changes nothing)
//   npx tsx scripts/migrateSellingOptions.ts --apply --backup <file>  makes the change and saves a record of it
//   npx tsx scripts/migrateSellingOptions.ts --restore <file>         undoes the change recorded in <file>
//   On the live site's database, --apply and --restore also need --live-database (config/liveDatabase.ts).
//
// Uses MONGODB_URI and MONGODB_DB_NAME from backend/.env: check which database they name first. Release the version of
// the site that knows selling options before applying it, so no older server sells from the wrong stock figure.
import 'dotenv/config';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { checkScriptDatabase } from '../config/liveDatabase.js';
import { withSavedRecord } from '../services/changeRecord.js';
import { applyOptionPlan, planOptions, restoreOptions, type OptionRecord } from '../services/optionMigration.js';

const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(name); return at === -1 ? undefined : args[at + 1]; };
const apply = args.includes('--apply');
const backupFile = option('--backup');
const restoreFile = option('--restore');
if (apply && restoreFile) throw new Error('Use either --apply or --restore, not both.');
if (apply && !backupFile) throw new Error('--apply needs --backup <file>, so the change can be undone.');
if (apply && fs.existsSync(backupFile!)) throw new Error(`${backupFile} already exists. Choose a new backup file.`);

// A plain connection (not openDatabase, which also prepares the database): a dry run writes nothing.
const dbName = process.env.MONGODB_DB_NAME?.trim() || undefined;
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false, ...(dbName && { dbName }) });
const database = mongoose.connection.name;
// The live site's database is only changed when the command says so (config/liveDatabase.ts). Dry runs only read.
try {
  if (await checkScriptDatabase(args, apply || !!restoreFile)) console.log(`Database ${database} is the live site's.`);
} catch (error) {
  await mongoose.disconnect();
  throw error;
}

try {
  if (restoreFile) {
    const record = JSON.parse(fs.readFileSync(restoreFile, 'utf8')) as OptionRecord;
    console.log(`Database: ${database}. Undoing the change of ${record.appliedAt}.`);
    const { restored, kept } = await restoreOptions(record);
    console.log(`${restored} of ${record.options.length} products went back to having no saved option.`);
    if (kept.length) console.log(`Left as they are, because options were added since: ${kept.join(', ')}`);
  } else {
    const plan = await planOptions();
    console.log(`Database: ${database}${apply ? '' : ' (dry run: nothing is changed)'}`);
    console.log(`\nAlready have options: ${plan.done}`);
    console.log(`\nGive one option to ${plan.options.length} product${plan.options.length === 1 ? '' : 's'}:`);
    for (const item of plan.options)
      console.log(`  ${item.name}: "${item.unit}" -> ${item.packageQuantity} ${item.measurementUnit}, GH₵${item.price}, stock ${item.stock}${item.seller ? ` (seller ${item.seller})` : ''}`);
    if (plan.review.length) {
      console.log(`\nNeed a person to choose their selling unit in the product form (left as they are, still on sale):`);
      for (const item of plan.review) console.log(`  ${item.name}: "${item.unit}"${item.seller ? ` (seller ${item.seller})` : ''}`);
    }
    if (apply) {
      const record = await withSavedRecord(backupFile!, { ...plan, database, appliedAt: new Date().toISOString() }, () => applyOptionPlan(plan));
      console.log(`\nDone. Products ${record.after.products}, stock ${record.after.stock}, stock value GH₵${record.after.value}: the same as before.`);
      console.log(`Record saved to ${backupFile}; undo with --restore ${backupFile}`);
    }
  }
} finally {
  await mongoose.disconnect();
}
