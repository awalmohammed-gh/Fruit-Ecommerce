/**
 * Seller workspace context (Phase 9): the business being managed and the member's unread notification count, shared by
 * SellerLayout with every page under /seller/:slug, plus SellerGate, which shows a "not available" state for pages the member can't open.
 *
 * Module: pages/seller. Provided by SellerLayout from the server's /vendors/mine answer (the user's own
 * memberships, with the permissions the server computed). Pages read it with useSellerWorkspace().
 * Reusable by every seller page; not used elsewhere.
 *
 * Security: the slug in the address only selects one of the user's own memberships. The context holds no secret
 * and grants nothing: each page's API calls are authorized by the backend for that membership.
 */
import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { LockIcon } from "lucide-react";
import { EmptyState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import type { Seller } from "../../../frontApisRoute/vendors";
import { sellerCanOpen, type SellerNavItem } from "./navigation";

interface SellerWorkspace {
  seller: Seller;
  /** Re-reads the user's memberships, e.g. after a profile save changes the business status. */
  reload: () => void;
  /** Address of a page of this business, e.g. path("orders") gives /seller/farm-a/orders. */
  path: (page: string) => string;
  /** The member's unread notices (the sidebar badge); null until loaded or when the feed isn't open. */
  unread: number | null;
  /** Sets the badge from a server answer, e.g. after marking notices read. */
  setUnread: (count: number) => void;
}

const Context = createContext<SellerWorkspace | null>(null);

/** Props: seller (the selected membership), reload, unread and setUnread (owned by SellerLayout), children. */
export function SellerWorkspaceProvider({
  seller,
  reload,
  unread,
  setUnread,
  children,
}: {
  seller: Seller;
  reload: () => void;
  unread: number | null;
  setUnread: (count: number) => void;
  children: ReactNode;
}) {
  const path = (page: string) =>
    `/seller/${encodeURIComponent(seller.slug)}/${page}`;
  return (
    <Context.Provider value={{ seller, reload, path, unread, setUnread }}>
      {children}
    </Context.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSellerWorkspace() {
  const context = useContext(Context);
  if (!context) throw new Error("Seller pages need SellerLayout");
  return context;
}

/**
 * Renders the page when the member may open it, otherwise an explanation with a way back to the overview.
 * Used for addresses typed or bookmarked by hand; the sidebar already hides these pages.
 * Props: page (its navigation entry: path, permission, openWhileSuspended), children (the page).
 */
export function SellerGate({
  page,
  children,
}: {
  page: Pick<SellerNavItem, "path" | "permission" | "openWhileSuspended">;
  children: ReactNode;
}) {
  const { seller, path } = useSellerWorkspace();
  if (sellerCanOpen(seller, page)) return <>{children}</>;
  const reason =
    seller.status !== "approved" && seller.status !== "suspended"
      ? "This page opens once GreenFarm approves the business."
      : seller.status === "suspended"
        ? "This business is suspended. Only its overview, notifications and order history stay open."
        : "Your role in this business doesn't include this page. The business owner can change your access.";
  return (
    <EmptyState
      icon={LockIcon}
      title="This page isn't available"
      text={reason}
      action={
        <Link to={path("overview")} className={`${ui.button} ${ui.secondary}`}>
          Go to the overview
        </Link>
      }
    />
  );
}
