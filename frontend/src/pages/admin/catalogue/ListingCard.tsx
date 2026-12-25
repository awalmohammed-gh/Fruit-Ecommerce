/**
 * ListingCard: one vendor's listing on the Vendors Products page: photo, name, who sells it, the price, its state and how
 * long it has waited, with a button that opens the review. Module: pages/admin/catalogue.
 * Props: listing, category (its name), queue (the review list: says how long it waits), onOpen.
 */
import { FlagIcon, HourglassIcon, SearchCheckIcon, StoreIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import Thumb from "../../../components/admin/Thumb";
import type { MarketplaceListing } from "../../../frontApisRoute/marketplaceListings";
import { listPricePrefix, unitText } from "../../../utils/sellingOptions";
import { waiting } from "../lib/catalogue";
import { date, money, plural, relativeDate } from "../lib/format";
import { listingState, sellerHold } from "../lib/listingState";
import ui from "../../../components/admin/ui.module.css";
import shared from "./catalogue.module.css";
import styles from "./vendors.module.css";

export default function ListingCard({ listing, category, queue, onOpen }: { listing: MarketplaceListing; category: string; queue: boolean; onOpen: () => void }) {
  const { seller, openReports } = listing, state = listingState(listing), hold = sellerHold(seller), wait = waiting(listing.updatedAt);
  return (
    <li className={styles.listing}>
      <Thumb src={listing.image} size={84} />
      <div className={shared.productName}>
        <button type="button" onClick={onOpen}>{listing.name}</button>
        <span>{category} · {unitText(listing)}{listing.isOrganic && " · Organic"}</span>
        <span className={styles.seller}><StoreIcon aria-hidden="true" /> {seller?.name ?? "Unknown vendor"}{seller?.trustedSeller && <Badge tone="success" dot={false}>Trusted</Badge>}{hold && <Badge tone="warning">{hold}</Badge>}</span>
      </div>
      <div className={styles.price}>
        <strong>{listPricePrefix(listing)}{money(listing.price)}</strong>
        {listing.discount > 0 && listing.originalPrice !== undefined && <span className={ui.strike}>{money(listing.originalPrice)}</span>}
      </div>
      <div className={styles.standing}>
        {queue ? <span className={styles.wait} data-late={wait.late || undefined} title={date(listing.updatedAt, true)}><HourglassIcon aria-hidden="true" /> {wait.text}</span>
          : <><Badge tone={state.tone}>{state.label}</Badge><small title={date(listing.updatedAt, true)}>Changed {relativeDate(listing.updatedAt).toLowerCase()}</small></>}
        {openReports > 0 && <span className={styles.reports}><FlagIcon aria-hidden="true" /> {plural(openReports, "report")}</span>}
      </div>
      <button type="button" className={`${ui.button} ${queue || openReports ? ui.primary : ui.secondary}`} onClick={onOpen}>
        <SearchCheckIcon aria-hidden="true" /> {queue || openReports ? "Review" : "Open"}<span className="sr-only"> {listing.name}</span>
      </button>
      {listing.moderationNote && <p className={styles.note}>{listing.moderationStatus === "pending" ? "Why it waits for you: " : "Your note to the vendor: "}{listing.moderationNote}</p>}
    </li>
  );
}
