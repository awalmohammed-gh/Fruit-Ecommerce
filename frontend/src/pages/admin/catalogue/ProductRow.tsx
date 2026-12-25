/**
 * ProductRow: one of GreenFarm's own products on the Products page: photo, name, category, every selling option with its
 * price and stock, and what can be done with it. Module: pages/admin/catalogue.
 * Props: product, category (its name), threshold, canWrite (view-only staff get no buttons; the server refuses them too),
 * and onStock, onDeal, onSoldOut, onDelete, which open the page's windows.
 */
import { Link } from "react-router-dom";
import { ArrowUpRightIcon, BadgePercentIcon, BoxesIcon, LeafIcon, PackageXIcon, PencilIcon, Trash2Icon } from "lucide-react";
import ActionMenu from "../../../components/admin/ActionMenu";
import Thumb from "../../../components/admin/Thumb";
import type { AdminProduct } from "../../../frontApisRoute/products";
import { productPath } from "../../../utils/links";
import { activeOptions, soldFromStock } from "../../../utils/sellingOptions";
import { date, relativeDate } from "../lib/format";
import { productStockState } from "../lib/stock";
import OptionChips from "./OptionChips";
import ui from "../../../components/admin/ui.module.css";
import styles from "./catalogue.module.css";

interface Props { product: AdminProduct; category: string; threshold: number; canWrite: boolean; onStock: () => void; onDeal: () => void; onSoldOut: () => void; onDelete: () => void }

export default function ProductRow({ product, category, threshold, canWrite, onStock, onDeal, onSoldOut, onDelete }: Props) {
  const edit = `/admin/products/${product._id}/edit`, { name } = product;
  const inStock = activeOptions(product).some((option) => soldFromStock(option) && option.stock > 0);
  return (
    <li className={styles.product} data-state={productStockState(product, threshold)}>
      <Thumb src={product.image} size={72} />
      <div className={styles.productName}>
        {canWrite ? <Link to={edit}>{name}</Link> : <b>{name}</b>}
        <span>{category}{product.isOrganic && <em><LeafIcon aria-hidden="true" /> Organic</em>}</span>
        <small title={date(product.updatedAt, true)}>Changed {relativeDate(product.updatedAt).toLowerCase()}</small>
      </div>
      <OptionChips product={product} threshold={threshold} max={4} />
      <div className={styles.rowActions}>
        {canWrite && <Link to={edit} className={ui.iconButton} aria-label={`Edit ${name}`} title="Edit"><PencilIcon aria-hidden="true" /></Link>}
        <ActionMenu label={`More for ${name}`} actions={[
          ...(canWrite ? [
            { label: "Update stock", icon: BoxesIcon, onSelect: onStock },
            { label: product.discount > 0 ? "Edit deal" : "Put on a deal", icon: BadgePercentIcon, onSelect: onDeal },
            ...(inStock ? [{ label: "Mark as sold out", icon: PackageXIcon, onSelect: onSoldOut }] : []),
          ] : []),
          { label: "See it in the shop", icon: ArrowUpRightIcon, to: productPath(product) },
          ...(canWrite ? [{ label: "Delete product", icon: Trash2Icon, danger: true, separated: true, onSelect: onDelete }] : []),
        ]} />
      </div>
    </li>
  );
}
