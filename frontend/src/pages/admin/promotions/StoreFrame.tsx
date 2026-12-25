/**
 * StoreFrame: a small copy of the shop's top with a campaign's banner under it, as shoppers see it. Module:
 * pages/admin/promotions; used by the page's "Campaign preview" and beside the campaign form.
 * The banner is the shop's own (components/promotions/CampaignBanner.tsx). Always in the shop's light colours. Can't be
 * clicked. No state, no requests.
 */
import { ShoppingCartIcon } from "lucide-react";
import CampaignBanner from "../../../components/promotions/CampaignBanner";
import styles from "./promotions.module.css";

export default function StoreFrame({ name, headline, banner, ends }: { name: string; headline: string; banner: string; ends?: string }) {
  return (
    <div className={styles.store} inert>
      <div className={styles.storeTop} aria-hidden="true">
        <img src="/icons/pwa-192.png" alt="" width={18} height={18} /><b>Green<i>Farm</i></b>
        <span /><span /><span /><span />
        <ShoppingCartIcon />
      </div>
      <CampaignBanner name={name} headline={headline} banner={banner} {...(ends && { ends })} />
    </div>
  );
}
