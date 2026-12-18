/**
 * Seller business profile page (Phase 9), at /seller/:slug/profile: the public profile shoppers see on
 * /vendors/:slug (description, location, category, logo and cover image).
 *
 * Module: pages/seller. Parent: SellerLayout, behind SellerGate (settings:write). Child: SellerProfileForm.
 * Hooks: useSellerWorkspace (the business and reload, so a first completed profile switches selling on).
 * API (in the form): PATCH /api/vendors/:slug/profile.
 *
 * Security: the server checks settings:write and validates every field; the business name is locked once approved.
 */
import PageHeader from "../../components/admin/PageHeader";
import { SellerProfileForm } from "./SellerForms";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

export default function SellerBusinessProfile() {
  const { seller, reload } = useSellerWorkspace();
  return (
    <div className={styles.page}>
      <PageHeader title="Business profile" description="What shoppers see on your public seller page." />
      <SellerProfileForm seller={seller} onSaved={reload} />
    </div>
  );
}
