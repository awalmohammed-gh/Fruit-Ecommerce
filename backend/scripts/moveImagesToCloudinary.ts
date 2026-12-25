// One-off: copies product and category pictures that are hosted elsewhere (e.g. raw.githubusercontent.com) to
// Cloudinary and points the records at the copies. Cloudinary pictures are resized and converted to WebP/AVIF for
// each card on request (frontend sizedImage), so a 155 px product card stops downloading a 140 KB, 432 px PNG.
// Covers GreenFarm's product pictures and the platform taxonomy's pictures. Vendor-supplied
// URLs must stay outside this operator tool, which downloads images from a server process.
//
//   npx tsx scripts/moveImagesToCloudinary.ts                          lists what would move (changes nothing)
//   npx tsx scripts/moveImagesToCloudinary.ts --apply --backup <file>  uploads and updates the records
//   npx tsx scripts/moveImagesToCloudinary.ts --restore <file>         puts the old addresses back
//   On the live site's database, --apply and --restore also need --live-database (config/liveDatabase.ts).
//
// --apply saves every changed field's old and new address to the backup file before changing that record, so
// --restore can undo the move. Restoring only resets a field that still holds the address this script set; the
// uploaded copies stay in Cloudinary.
//
// Uses MONGODB_URI, MONGODB_DB_NAME and the CLOUD_* settings from backend/.env: check which database they name first.
import 'dotenv/config';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { checkScriptDatabase } from '../config/liveDatabase.js';
import cloudinary, { connectCloudinary } from '../config/cloudinary.js';
import { greenFarmOwnership } from '../config/vendorOwnership.js';
import { uploadImage } from '../services/images.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';

const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(name); return at === -1 ? undefined : args[at + 1]; };
const apply = args.includes('--apply');
const backupFile = option('--backup');
const restoreFile = option('--restore');
if (apply && restoreFile) throw new Error('Use either --apply or --restore, not both.');
if (apply && !backupFile) throw new Error('--apply needs --backup <file>, so the move can be undone.');
if (apply && fs.existsSync(backupFile!)) throw new Error(`${backupFile} already exists. Choose a new backup file.`);

const MAX_BYTES = 10 * 1024 * 1024;
const external = (url: unknown): url is string => typeof url === 'string' && /^https?:\/\//.test(url) && !url.includes('res.cloudinary.com');
const models = { Product, Category } as const;
type ModelName = keyof typeof models;
interface Change { model: ModelName; id: string; field: string; from: string; to: string }
interface Backup { database: string; startedAt: string; changes: Change[] }

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) throw new Error(`not an image (${type || 'no content type'})`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_BYTES) throw new Error('larger than 10 MB');
  return buffer;
}

// A plain connection (not openDatabase, which also prepares the database): nothing is created, indexed or written on
// connect, so a dry run really changes nothing.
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

async function restore(file: string) {
  const backup = JSON.parse(fs.readFileSync(file, 'utf8')) as Backup;
  if (backup.database !== database) throw new Error(`The backup is for ${backup.database}, but this is ${database}.`);
  console.log(`Database: ${database}. Restoring ${backup.changes.length} field${backup.changes.length === 1 ? '' : 's'}.`);
  let restored = 0;
  for (const change of backup.changes) {
    const result = await models[change.model].collection.updateOne(
      { _id: new mongoose.Types.ObjectId(change.id), [change.field]: change.to, ...(change.model === 'Product' && greenFarmOwnership) },
      { $set: { [change.field]: change.from } });
    restored += result.modifiedCount;
    if (!result.modifiedCount) console.log(`  skipped ${change.model} ${change.id} ${change.field}: it no longer holds the moved address`);
  }
  console.log(`Restored ${restored} of ${backup.changes.length}.`);
}

async function move() {
  connectCloudinary();
  console.log(`Database: ${database}${apply ? '' : ' (dry run: nothing is changed)'}`);
  console.log(`Cloudinary: ${cloudinary.config().cloud_name ? 'configured' : 'NOT configured (uploads would fail)'}`);

  // Every place a picture address is stored: [model, record id, field path, address].
  const [products, categories] = await Promise.all([
    Product.find(greenFarmOwnership).select('name image gallery').lean(),
    Category.find().select('name image seoImage').lean(),
  ]);
  const places: Array<{ model: ModelName; id: string; name: string; field: string; url: string }> = [];
  for (const product of products) {
    places.push({ model: 'Product', id: String(product._id), name: product.name, field: 'image', url: product.image });
    (product.gallery ?? []).forEach((url, index) => places.push({ model: 'Product', id: String(product._id), name: product.name, field: `gallery.${index}`, url }));
  }
  for (const category of categories) {
    places.push({ model: 'Category', id: String(category._id), name: category.name, field: 'image', url: category.image });
    places.push({ model: 'Category', id: String(category._id), name: category.name, field: 'seoImage', url: category.seoImage });
  }
  const moving = places.filter((place) => external(place.url));
  const urls = [...new Set(moving.map((place) => place.url))];
  const count = (model: ModelName) => new Set(moving.filter((place) => place.model === model).map((place) => place.id)).size;
  console.log(`${products.length} products and ${categories.length} categories. ${urls.length} picture${urls.length === 1 ? '' : 's'} hosted outside Cloudinary, used in ${moving.length} field${moving.length === 1 ? '' : 's'} of ${count('Product')} products and ${count('Category')} categories.`);
  const hosts = new Map<string, number>();
  for (const url of urls) { const host = new URL(url).host; hosts.set(host, (hosts.get(host) ?? 0) + 1); }
  for (const [host, total] of hosts) console.log(`  ${host}: ${total}`);

  if (!apply) {
    for (const url of urls) console.log(`  would move ${url}\n     used by ${moving.filter((place) => place.url === url).map((place) => `${place.model} "${place.name}" ${place.field}`).join(', ')}`);
    return;
  }

  const backup: Backup = { database, startedAt: new Date().toISOString(), changes: [] };
  const save = () => fs.writeFileSync(backupFile!, JSON.stringify(backup, null, 2));
  save();
  let moved = 0;
  for (const url of urls) {
    try {
      const uploaded = await uploadImage(await download(url), { folder: 'greenfarm/products' });
      const targets = moving.filter((place) => place.url === url);
      // Written down before any record changes, so a crash part-way through can still be undone.
      backup.changes.push(...targets.map(({ model, id, field }) => ({ model, id, field, from: url, to: uploaded.secure_url })));
      save();
      let updated = 0;
      for (const { model, id, field } of targets) {
        // Only if the field still holds the old address, in case an admin changed the picture meanwhile.
        const result = await models[model].collection.updateOne(
          { _id: new mongoose.Types.ObjectId(id), [field]: url, ...(model === 'Product' && greenFarmOwnership) },
          { $set: { [field]: uploaded.secure_url } });
        updated += result.modifiedCount;
      }
      moved++;
      console.log(`  moved ${url}\n     -> ${uploaded.secure_url} (${updated} of ${targets.length} fields)`);
    } catch (error) {
      console.error(`  kept  ${url}: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`Moved ${moved} of ${urls.length}. Backup: ${backupFile}`);
}

// Ends on its own rather than with process.exit, which can cut off output that is still being written to a pipe.
try {
  if (restoreFile) await restore(restoreFile);
  else await move();
} finally {
  await mongoose.disconnect();
}
