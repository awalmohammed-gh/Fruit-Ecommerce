/**
 * The seller dashboard's getting-started checklist (seller onboarding redesign). Module: pages/seller.
 * Parent: SellerOverview.tsx, for an approved business that is ready to sell.
 *
 * Optional, never blocking: suggestions for a newly approved seller (add a logo, add a cover image, add the first
 * product, look at the shop page as shoppers see it), each with a link and ticked once done. It hides itself when
 * everything is done, and the seller can hide it any time ("Hide", remembered in this browser for this business).
 * Props: seller (logo and cover come from the workspace), productCount (null while loading or not visible to this
 * member), path (builds workspace links). Steps the member's role can't do are left out.
 * Security: display only; the links lead to pages the server authorizes again.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheckIcon, CircleIcon, ExternalLinkIcon } from "lucide-react";
import Panel from "../../components/admin/Panel";
import type { Seller } from "../../frontApisRoute/vendors";
import ui from "../../components/admin/ui.module.css";
import pages from "../admin/pages.module.css";

const hiddenKey = (slug: string) => `greenfarm:seller-checklist-hidden:${slug}`;
function storedHidden(slug: string) {
  try { return window.localStorage.getItem(hiddenKey(slug)) === "1"; } catch { return false; }
}

export default function GettingStarted({ seller, productCount, path }: {
  seller: Seller; productCount: number | null; path: (to: string) => string;
}) {
  const [hidden, setHidden] = useState(() => storedHidden(seller.slug));
  const canEditProfile = seller.permissions.includes("settings:write");
  const canAddProducts = seller.permissions.includes("catalog:write");
  const items = [
    ...(canEditProfile ? [
      { key: "logo", done: Boolean(seller.logo), title: "Add your logo", text: "Shown on your shop page and seller card.", to: path("profile"), action: "Add logo" },
      { key: "cover", done: Boolean(seller.coverImage), title: "Add a cover image", text: "The banner across your shop page. 1600 × 600 pixels works best; until then shoppers see GreenFarm's default banner.", to: path("profile"), action: "Add cover image" },
    ] : []),
    ...(canAddProducts && productCount !== null ? [
      { key: "product", done: productCount > 0, title: "Add your first product", text: "With a clear photo, price, unit and stock.", to: path("products/new"), action: "Add product" },
    ] : []),
  ];
  if (hidden || !items.length || items.every((item) => item.done)) return null;

  function hide() {
    try { window.localStorage.setItem(hiddenKey(seller.slug), "1"); } catch { /* hidden for this visit only */ }
    setHidden(true);
  }
  const done = items.filter((item) => item.done).length;
  return (
    <Panel title="Get your shop ready" description={`Optional suggestions to help shoppers find and trust your shop. ${done} of ${items.length} done.`} flush
      actions={<button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={hide}>Hide</button>}>
      <ul className={pages.list}>
        {items.map((item) => (
          <li key={item.key} className={pages.listItem}>
            {item.done
              ? <CircleCheckIcon aria-hidden="true" style={{ width: 20, height: 20, color: "var(--gf-accent)", flex: "none" }} />
              : <CircleIcon aria-hidden="true" style={{ width: 20, height: 20, color: "var(--gf-faint)", flex: "none" }} />}
            <span className={pages.listMain}>
              <span className={pages.name} style={{ whiteSpace: "normal", ...(item.done && { textDecoration: "line-through", color: "var(--gf-muted)" }) }}>{item.title}</span>
              <span className={pages.meta} style={{ whiteSpace: "normal" }}>{item.done ? "Done" : item.text}</span>
            </span>
            {!item.done && <Link className={`${ui.button} ${ui.secondary} ${ui.small}`} to={item.to}>{item.action}</Link>}
          </li>
        ))}
        <li className={pages.listItem}>
          <ExternalLinkIcon aria-hidden="true" style={{ width: 20, height: 20, color: "var(--gf-faint)", flex: "none" }} />
          <span className={pages.listMain}>
            <span className={pages.name} style={{ whiteSpace: "normal" }}>See your shop as shoppers do</span>
            <span className={pages.meta} style={{ whiteSpace: "normal" }}>Your public page on the GreenFarm marketplace.</span>
          </span>
          <Link className={`${ui.button} ${ui.ghost} ${ui.small}`} to={`/vendors/${encodeURIComponent(seller.slug)}`} target="_blank" rel="noopener">View shop</Link>
        </li>
      </ul>
    </Panel>
  );
}
