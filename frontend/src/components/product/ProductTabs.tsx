/**
 * The product page's information tabs. Feature: storefront (product page redesign). Used by pages/ProductPage.tsx.
 * Props: product (as it reads with the chosen selling option), options (every option on sale), its category name, whether its seller takes online orders (checkoutAvailable) and whether its stock
 * count may be shown (exact). Replaces the earlier collapsible panels; the same information is kept:
 * - Description (only when the seller wrote one): "About this product" and, when the description lists several points, "Key benefits".
 * - Specifications: category, unit, organic, availability, seller, and the storage instructions when there are any.
 * - Delivery & Returns: the delivery fee and free-delivery threshold (loaded when the tab is first opened) and the
 *   store's phone and email from Admin → Settings for a problem with an order.
 * - Reviews (n): a link to the reviews section further down the page, so reviews are shown in one place only.
 * Accessibility: a WAI-ARIA tablist; Left/Right/Home/End move between tabs, and hidden panels are not rendered.
 */
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Leaf, Mail, Phone } from "lucide-react";
import type { Product, ProductVariant } from "../../types";
import { expectedText, preorderClosedText } from "../../utils/preorders";
import { usePricing } from "../../hooks/usePricing";
import { useStoreContact } from "../../hooks/useSiteContent";

const currency = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/** The description's comma-separated points ("Sweet and crunchy, Good for eyesight, ...") as a list. */
const benefitsOf = (description: string) => description.split(/,\s*/).map((part) => part.trim().replace(/\.$/, "")).filter(Boolean)
  .map((part) => part[0]!.toUpperCase() + part.slice(1));

/** The same points as one sentence: "Fresh and organic, rich in carbohydrates, ideal for curries and fries." */
const sentenceOf = (benefits: string[]) => `${benefits.map((part, index) => index ? part[0]!.toLowerCase() + part.slice(1) : part).join(", ")}.`;

type TabKey = "description" | "specifications" | "delivery";
const allTabs: { key: TabKey; label: string }[] = [
  { key: "description", label: "Description" },
  { key: "specifications", label: "Specifications" },
  { key: "delivery", label: "Delivery & Returns" },
];

/** Description, Specifications and Delivery & Returns, with a Reviews link that scrolls to the reviews section. */
export default function ProductTabs({ product, options, categoryName, checkoutAvailable, exact }: { product: Product; options: ProductVariant[]; categoryName: string; checkoutAvailable: boolean; exact: boolean }) {
  const tabs = product.description.trim() ? allTabs : allTabs.filter((tab) => tab.key !== "description");
  const [chosen, setActive] = useState<TabKey>("description");
  const active = tabs.some((tab) => tab.key === chosen) ? chosen : tabs[0]!.key;
  const [deliveryOpened, setDeliveryOpened] = useState(false);
  const { pricing } = usePricing(deliveryOpened);
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const benefits = benefitsOf(product.description);
  const available = product.stock > 0;
  const { phone, email } = useStoreContact();

  const choose = (key: TabKey) => {
    if (key === "delivery") setDeliveryOpened(true);
    setActive(key);
  };
  // Arrow keys move along the tabs (and wrap); Home and End jump to the first and last.
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const position = (next + tabs.length) % tabs.length;
    choose(tabs[position]!.key);
    buttons.current[position]?.focus();
  };

  return (
    <section className="pd-tabs" aria-label="Product information">
      <div className="pd-tabs-bar">
        <div role="tablist" aria-label="Product information" className="pd-tabs-list">
          {tabs.map((tab, index) => (
            <button key={tab.key} ref={(element) => { buttons.current[index] = element; }} type="button" role="tab" id={`${id}-${tab.key}-tab`}
              aria-selected={active === tab.key} aria-controls={`${id}-${tab.key}`} tabIndex={active === tab.key ? 0 : -1}
              className="pd-tab" onClick={() => choose(tab.key)} onKeyDown={(event) => onKey(event, index)}>
              {tab.label}
            </button>
          ))}
        </div>
        <a href="#product-reviews" className="pd-tab">Reviews ({product.reviewCount})</a>
      </div>

      <div role="tabpanel" id={`${id}-${active}`} aria-labelledby={`${id}-${active}-tab`} tabIndex={0} className="pd-tab-panel" key={active}>
        {active === "description" && (
          <div className={benefits.length > 1 ? "pd-about has-benefits" : "pd-about"}>
            <div>
              <h3>About this product</h3>
              <p>{benefits.length > 1 ? sentenceOf(benefits) : product.description}</p>
            </div>
            {benefits.length > 1 && (
              <div className="pd-benefits">
                <h3>Key benefits</h3>
                <ul>{benefits.map((benefit) => <li key={benefit}><Check aria-hidden="true" />{benefit}</li>)}</ul>
                <span className="pd-benefits-mark" aria-hidden="true"><Leaf /></span>
              </div>
            )}
          </div>
        )}

        {active === "specifications" && (
          <div className="pd-specs">
            <dl className="pd-facts">
              <div><dt>Category</dt><dd>{categoryName}</dd></div>
              <div><dt>{options.length > 1 ? "Sold as" : "Unit"}</dt><dd>{options.length > 1 ? options.map((option) => option.label).join(", ") : product.unit}</dd></div>
              <div><dt>Organic</dt><dd>{product.isOrganic ? "Yes" : "No"}</dd></div>
              <div><dt>Availability</dt><dd>{available ? checkoutAvailable && exact ? `${product.stock} in stock` : "In stock" : product.preorder ? `${preorderClosedText(product.preorder) ?? "Pre-order"}, expected ${expectedText(product.preorder)}` : "Out of stock"}</dd></div>
              {product.seller && <div><dt>Sold by</dt><dd>{product.seller.name}</dd></div>}
            </dl>
            {product.storage && <div className="pd-storage"><h3>Storage instructions</h3><p className="whitespace-pre-line">{product.storage}</p></div>}
          </div>
        )}

        {active === "delivery" && (
          <div className="pd-delivery">
            <div>
              <h3>Delivery</h3>
              {!checkoutAvailable ? <p>Online checkout is currently unavailable for this seller.</p>
                : pricing ? (
                  <ul>
                    {pricing.feeEnabled === false ? <li><Check aria-hidden="true" />Delivery is free on every order.</li> : <>
                      {pricing.freeDeliveryEnabled !== false && <li><Check aria-hidden="true" />Free delivery on orders over {currency(pricing.freeDeliveryOver)}.</li>}
                      <li><Check aria-hidden="true" />{pricing.freeDeliveryEnabled !== false ? "Below that, delivery" : "Delivery"} usually costs {currency(pricing.deliveryFee)}. Some regions have their own fee.</li>
                    </>}
                    <li><Check aria-hidden="true" />We deliver across Ghana, and the exact total is confirmed at checkout.</li>
                  </ul>
                ) : <p>Delivery fees are shown at checkout.</p>}
            </div>
            <div>
              <h3>Problem with an order?</h3>
              <p>If something isn't right with your delivery, get in touch and we'll look into it.</p>
              <p className="pd-contact">
                <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}><Phone aria-hidden="true" />{phone}</a>
                <a href={`mailto:${email}`}><Mail aria-hidden="true" />{email}</a>
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
