/**
 * Keeps the file an operator script needs to undo its change. Module: maintenance.
 * Interactions: used only by scripts/adoptMainCategories.ts and scripts/migrateSellingOptions.ts, never by a request.
 */
import fs from 'node:fs';

/**
 * Saves the record first, then makes the change. If the file can't be written, nothing is changed; if the program stops
 * right after the change, the record is already there.
 * @param file a new file, as chosen with --backup.
 * @param draft everything known before the change.
 * @param apply makes the change in one transaction and returns the full record.
 * @throws what `apply` throws. When the change itself was refused, nothing happened and the file goes again. When the
 * database failed, it may have saved the change without saying so: the file stays, and the message says what to do.
 */
export async function withSavedRecord<T extends object>(file: string, draft: object, apply: () => Promise<T>): Promise<T> {
  const save = (record: object) => fs.writeFileSync(file, JSON.stringify(record, null, 2));
  save(draft);
  try {
    const record = await apply();
    save(record);
    return record;
  } catch (error) {
    if (error instanceof Error && /^Mongo/.test(error.name)) console.error(`The database failed during the change. Run the script without --apply to see whether it was made; if it was, ${file} can undo it.`);
    else fs.rmSync(file);
    throw error;
  }
}
