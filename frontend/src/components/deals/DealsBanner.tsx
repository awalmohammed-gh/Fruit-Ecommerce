/**
 * DealsBanner: the banner on top of the Deals page (pages/FlashDeals.tsx). Feature: promotions and discovery.
 * It leads with the biggest live discount, then shows the three best deals as small cards that open their products, in the
 * orange of Flash Deals on the home page. On phones the cards sit in a row under the words. Styles: dealsBanner.css.
 * Props: maxDiscount and offers (how many deals are in stock), both the server's, 0 while they load or when nothing is on
 * offer: the title then makes no promise; best (the deals, biggest discount first; null while they load, so the cards keep
 * their place); onShop (goes to all the deals). No state of its own. Not reusable: one page.
 */
import { ArrowRight, Flame } from "lucide-react";
import { Link } from "react-router-dom";
import type { Product } from "../../types";
import { productPath, sizedImage } from "../../utils/links";
import { pricePrefix } from "../../utils/sellingOptions";
import "./dealsBanner.css";

const CARDS = 3;
const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

interface DealsBannerProps { maxDiscount: number; offers: number; best: Product[] | null; onShop: () => void }

export default function DealsBanner({ maxDiscount, offers, best, onShop }: DealsBannerProps) {
  return (
    <header className="deals-banner offers-container">
      <div className="deals-banner-copy">
        <p className="deals-banner-label"><Flame aria-hidden="true" />Weekly deals</p>
        <h1>{maxDiscount > 0 ? <>Save up to <strong>{maxDiscount}%</strong></> : "Bigger savings"} <span>on fresh groceries</span></h1>
        <p className="deals-banner-detail">
          {offers > 0 ? `${offers.toLocaleString("en-GH")} ${offers === 1 ? "deal" : "deals"} in stock from GreenFarm and local sellers.` : "Top deals from GreenFarm and local sellers."}
        </p>
        <button type="button" onClick={onShop} className="deals-banner-shop">Shop all deals <ArrowRight aria-hidden="true" /></button>
      </div>
      {best?.length !== 0 && (
        <ul className="deals-banner-best" aria-label="Best deals now" aria-busy={!best || undefined}>
          {best
            ? best.slice(0, CARDS).map((product) => (
              <li key={product._id}>
                <Link to={productPath(product)}>
                  <span className="deals-banner-photo"><img src={sizedImage(product.image, 480)} alt="" width={240} height={240} decoding="async" /></span>
                  <span className="deals-banner-off">-{product.discount}%</span>
                  <span className="deals-banner-name">{product.name}</span>
                  <span className="deals-banner-price">{pricePrefix(product)}{money(product.price)}</span>
                </Link>
              </li>
            ))
            : Array.from({ length: CARDS }, (_, index) => <li key={index} className="deals-banner-waiting" aria-hidden="true" />)}
        </ul>
      )}
    </header>
  );
}
