/**
 * AdminCategories (/admin/categories): the shop's categories as shoppers see them: a picture card each, in the shop's order,
 * with how many products are GreenFarm's own and how many are vendors'. Module: pages/admin.
 * Addresses that products use but that have no category yet stand at the top, to be set up. A category with products
 * can't be deleted (the server refuses too). catalogue/CategoryModal.tsx adds and edits.
 * API: categoriesApi.manage and remove; changing needs categories:manage, which the server checks. The product counts link
 * to their lists only for staff who may open those.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRightIcon, EyeOffIcon, FolderTreeIcon, ImagePlusIcon, PencilIcon, PlusIcon, StoreIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import { ConfirmDialog } from "../../components/admin/Modal";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { categoriesApi, labelFromSlug, type StoreCategory } from "../../frontApisRoute/categories";
import { useResource } from "../../hooks/useResource";
import { invalidateStoreCategories } from "../../hooks/useStoreCategories";
import { categoryPhoto, inHomeOrder } from "../../utils/categoryPhotos";
import { categoryPath, sizedImage } from "../../utils/links";
import CatalogueHeader from "./catalogue/CatalogueHeader";
import CategoryModal, { type Editing } from "./catalogue/CategoryModal";
import ListStates from "./catalogue/ListStates";
import { number, plural } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./catalogue/taxonomy.module.css";

/** How many products are GreenFarm's own and how many are vendors'; links when this operator may open the lists. */
function Counts({ slug, own, all, linked }: { slug: string; own: number; all: number; linked: boolean }) {
  const category = encodeURIComponent(slug), parts = [
    { name: "GreenFarm", count: own, to: `/admin/products?category=${category}` },
    { name: "Vendors", count: all - own, to: `/admin/marketplace/products?state=all&category=${category}` },
  ];
  return <span className={styles.counts}>{parts.map(({ name, count, to }) => {
    const text = <>{name} <strong>{number(count)}</strong></>;
    return linked && count > 0 ? <Link key={name} to={to} aria-label={`${name}: ${plural(count, "product")}, open the list`}>{text}</Link> : <span key={name}>{text}</span>;
  })}</span>;
}

export default function AdminCategories() {
  const { admin } = useAdminAuth();
  const linked = adminCan(admin, "catalog:read", "catalog:write");
  const categories = useResource("categories", () => categoriesApi.manage());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<StoreCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const { data } = categories, rows = data && inHomeOrder(data.categories), hidden = rows?.filter((category) => !category.isActive).length ?? 0;

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await categoriesApi.remove(deleting._id);
      invalidateStoreCategories();
      toast.success(`${deleting.name} deleted`);
      setDeleting(null);
      categories.reload();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to delete the category"));
    } finally {
      setBusy(false);
    }
  };

  const add = <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing({ mode: "create", name: "", slug: "" })}><PlusIcon aria-hidden="true" /> Add category</button>;
  return (
    <>
      <CatalogueHeader icon={FolderTreeIcon} title="Categories" count={rows ? `${number(rows.length - hidden)} in the shop${hidden ? `, ${number(hidden)} hidden` : ""}` : undefined} text="How shoppers find their way around, in the order the shop shows them. The numbers are products.">{add}</CatalogueHeader>

      {!!data?.unlisted.length && (
        <section className={styles.setup} aria-labelledby="setup-title">
          <h2 id="setup-title"><TriangleAlertIcon aria-hidden="true" /> {number(data.unlisted.length)} to set up</h2>
          <p>Products are in these groups, but there is no category for them, so shoppers can't browse to them.</p>
          <ul>{data.unlisted.map(({ slug, productCount, ownCount }) => (
            <li key={slug}>
              <b>{labelFromSlug(slug)}</b>
              <Counts slug={slug} own={ownCount} all={productCount} linked={linked} />
              <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setEditing({ mode: "create", name: labelFromSlug(slug), slug })}><PlusIcon aria-hidden="true" /> Set up<span className="sr-only"> {labelFromSlug(slug)}</span></button>
            </li>
          ))}</ul>
        </section>
      )}

      <ListStates rows={rows} error={categories.error} onRetry={categories.reload} shape="card" empty={{ icon: FolderTreeIcon, title: "No categories yet", text: "Add the first one, so shoppers can browse.", action: add }}>
        <ul className={styles.aisles} aria-label="Categories" aria-busy={categories.loading}>
          {rows?.map((category) => {
            const { name, slug, productCount } = category, photo = categoryPhoto(category) || category.cover;
            return (
              <li key={category._id} className={styles.aisle} data-hidden={!category.isActive || undefined}>
                <div className={styles.picture}>
                  {photo ? <img src={sizedImage(photo, 640)} alt="" loading="lazy" decoding="async" /> : <StoreIcon aria-hidden="true" />}
                  {!category.isActive && <span className={styles.flag}><EyeOffIcon aria-hidden="true" /> Hidden from shoppers</span>}
                  {category.isActive && !category.image && <button type="button" className={styles.flag} onClick={() => setEditing({ mode: "edit", category })} aria-label={`Give ${name} its own picture`}><ImagePlusIcon aria-hidden="true" /> No picture of its own</button>}
                </div>
                <div className={styles.sign}>
                  <h2>{name}</h2>
                  <p>{category.description || "No description yet."}</p>
                  <Counts slug={slug} own={category.ownCount ?? productCount} all={productCount} linked={linked} />
                </div>
                <div className={styles.foot}>
                  <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setEditing({ mode: "edit", category })}><PencilIcon aria-hidden="true" /> Edit<span className="sr-only"> {name}</span></button>
                  {category.isActive && <Link to={categoryPath(slug)} className={ui.iconButton} aria-label={`See ${name} in the shop`} title="See it in the shop"><ArrowUpRightIcon aria-hidden="true" /></Link>}
                  <button type="button" className={ui.iconButton} onClick={() => setDeleting(category)} disabled={productCount > 0} aria-label={`Delete ${name}`} title={productCount > 0 ? "Move or delete its products first" : "Delete"}><Trash2Icon aria-hidden="true" /></button>
                </div>
              </li>
            );
          })}
        </ul>
      </ListStates>

      {editing && <CategoryModal editing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); categories.reload(); }} />}
      <ConfirmDialog open={!!deleting} busy={busy} onClose={() => setDeleting(null)} onConfirm={remove} title="Delete category?" confirmLabel="Delete category"
        message={<><strong>{deleting?.name}</strong> has no products. It is removed for good, with the subcategories and product types you added to it.</>} />
    </>
  );
}
