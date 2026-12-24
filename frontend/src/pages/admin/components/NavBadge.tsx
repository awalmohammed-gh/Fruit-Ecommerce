/**
 * NavBadge: the count beside a sidebar link in the admin and seller workspaces (the rider portal draws its own, in its
 * own style). Module: pages/admin/components; used by AdminSidebar and SellerLayout.
 * Props: badge (utils/navBadges.ts BadgeView: the count, whether it is urgent, and what it means).
 * Every count is solid amber in both sidebars (AdminLayout.module.css .greenSidebar and .sellerSidebar); what makes one
 * urgent is said in words, and shown by the dots (SellerBar, the collapsed sidebar). The number reads "99+" past 99, and screen readers hear what it
 * counts. With the sidebar collapsed to icons the number is hidden and a dot on the icon says there is something.
 */
import { compactCount, type BadgeView } from "../../../utils/navBadges";
import styles from "../AdminLayout.module.css";

export default function NavBadge({ badge }: { badge: BadgeView }) {
  return (
    <>
      <span className={`${styles.linkBadge} ${badge.urgent ? styles.linkBadgeUrgent : ""}`} aria-label={badge.label} title={badge.label}>{compactCount(badge.count)}</span>
      <span className={`${styles.linkDot} ${badge.urgent ? styles.linkBadgeUrgent : ""}`} aria-hidden="true" />
    </>
  );
}
