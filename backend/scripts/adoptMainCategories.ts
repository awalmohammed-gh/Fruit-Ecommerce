// One-off: moves the store to GreenFarm's main categories (config/mainCategories.ts). See services/categoryAdoption.ts
// for exactly what changes. Nothing is deleted: older categories are hidden once empty, and the change can be undone.
//
//   npx tsx scripts/adoptMainCategories.ts                          shows what would change (changes nothing)
//   npx tsx scripts/adoptMainCategories.ts --apply --backup <file>  makes the change and saves a record of it
//   npx tsx scripts/adoptMainCategories.ts --restore <file>         undoes the change recorded in <file>
//   On the live site's database, --apply and --restore also need --live-database (config/liveDatabase.ts).
//
// Uses MONGODB_URI and MONGODB_DB_NAME from backend/.env: check which database they name first.
import 'dotenv/config';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { checkScriptDatabase } from '../config/liveDatabase.js';
import { applyCategoryAdoption, planCategoryAdoption, restoreCategoryAdoption, type AdoptionRecord } from '../services/categoryAdoption.js';
import { withSavedRecord } from '../services/changeRecord.js';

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
    const record = JSON.parse(fs.readFileSync(restoreFile, 'utf8')) as AdoptionRecord;
    console.log(`Database: ${database}. Undoing the change of ${record.appliedAt}.`);
    const restored = await restoreCategoryAdoption(record);
    console.log(`${restored} of ${record.moves.length} listings went back to their older category.`);
  } else {
    const plan = await planCategoryAdoption();
    console.log(`Database: ${database}${apply ? '' : ' (dry run: nothing is changed)'}`);
    console.log(`\nCreate: ${plan.create.join(', ') || 'none'}`);
    console.log(`Turn back on: ${plan.reactivate.join(', ') || 'none'}`);
    console.log(`\nMove ${plan.moves.length} listing${plan.moves.length === 1 ? '' : 's'}:`);
    for (const move of plan.moves) console.log(`  ${move.name}: ${move.from} -> ${move.to}${move.seller ? ` (seller ${move.seller})` : ''}`);
    if (plan.unplaced.length) {
      console.log(`\nNo main category, left as they are (their categories stay visible):`);
      for (const item of plan.unplaced) console.log(`  ${item.name} (${item.category})`);
    }
    console.log(`\nHide (kept, not deleted): ${plan.hide.join(', ') || 'none'}`);
    if (apply) {
      const draft: AdoptionRecord = { ...plan, database, appliedAt: new Date().toISOString(), createdIds: [] };
      await withSavedRecord(backupFile!, draft, () => applyCategoryAdoption(plan, 'GreenFarm category update'));
      console.log(`\nDone. Record saved to ${backupFile}; undo with --restore ${backupFile}`);
    }
  }
} finally {
  await mongoose.disconnect();
}
