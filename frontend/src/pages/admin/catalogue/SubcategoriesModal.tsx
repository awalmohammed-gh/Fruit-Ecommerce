/**
 * SubcategoriesModal: every subcategory under its category, to add, rename or switch off. Module: pages/admin/catalogue;
 * used by AdminProductTypes. API: productTypesApi.createSubcategory and updateSubcategory.
 */
import { useState, type FormEvent } from "react";
import { PencilIcon, PlusIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import { Notice } from "../../../components/admin/States";
import { productTypesApi, type ManagedSubcategory } from "../../../frontApisRoute/productTypes";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";
import own from "./taxonomy.module.css";

interface SubcategoriesProps { subcategories: ManagedSubcategory[]; categories: { slug: string; name: string }[]; onClose: () => void; onSaved: () => void }

/** Every subcategory under its category, to rename or switch off, and a form to add one. State: the one being renamed, the new one, saving and the error. */
export default function SubcategoriesModal({ subcategories, categories, onClose, onSaved }: SubcategoriesProps) {
  const [renaming, setRenaming] = useState<{ code: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  /** Saves one change and refreshes the list behind this dialog, which stays open. @returns whether it was saved. */
  const run = async (change: () => Promise<{ message: string }>) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      toast.success((await change()).message);
      onSaved();
      return true;
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this subcategory"));
      return false;
    } finally { setBusy(false); }
  };
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim() && category && await run(() => productTypesApi.createSubcategory({ name: name.trim(), category }))) setName("");
  };
  const rename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (renaming?.name.trim() && await run(() => productTypesApi.updateSubcategory(renaming.code, { name: renaming.name.trim() }))) setRenaming(null);
  };

  return (
    <Modal open wide onClose={onClose} busy={busy} title="Subcategories" description="Each one is part of a category and holds its product types. Shoppers still browse by category."
      footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Close</button>}>
      <div className={styles.stack16}>
        {error && <Notice tone="error">{error}</Notice>}
        {categories.filter(({ slug }) => subcategories.some((entry) => entry.category === slug)).map(({ slug, name: title }) => (
          <section key={slug}>
            <h3 className={own.category}>{title}</h3>
            <ul className={own.list}>
              {subcategories.filter((entry) => entry.category === slug).map((entry) => (
                <li key={entry.code}>
                  {renaming?.code === entry.code ? (
                    <form className={own.rename} onSubmit={rename}>
                      <input className={ui.input} maxLength={60} value={renaming.name} onChange={(event) => setRenaming({ code: entry.code, name: event.target.value })} aria-label={`New name for ${entry.name}`} autoFocus />
                      <button type="submit" className={`${ui.button} ${ui.primary} ${ui.small}`} disabled={busy || !renaming.name.trim()}>Save</button>
                      <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setRenaming(null)} disabled={busy}>Cancel</button>
                    </form>
                  ) : <>
                    <span>{entry.name}</span>
                    <button type="button" className={ui.iconButton} onClick={() => setRenaming({ code: entry.code, name: entry.name })} disabled={busy} aria-label={`Rename ${entry.name}`} title="Rename"><PencilIcon aria-hidden="true" /></button>
                    <input type="checkbox" role="switch" className={ui.switch} checked={entry.isActive} disabled={busy} aria-label={`Offer ${entry.name} to sellers`} onChange={(event) => { const isActive = event.target.checked; void run(() => productTypesApi.updateSubcategory(entry.code, { isActive })); }} />
                  </>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <form onSubmit={add} className={styles.stack16}>
          <h3 className={own.category}>Add a subcategory</h3>
          <div className={ui.formGrid}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="subcategory-name">Name</label>
              <input id="subcategory-name" className={ui.input} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Gift hampers" />
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="subcategory-category">Category</label>
              <select id="subcategory-category" className={ui.select} value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">Choose</option>
                {categories.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
              </select>
            </div>
          </div>
          <div><button type="submit" className={`${ui.button} ${ui.primary} ${ui.small}`} disabled={busy || !name.trim() || !category}><PlusIcon aria-hidden="true" /> Add subcategory</button></div>
        </form>
      </div>
    </Modal>
  );
}
