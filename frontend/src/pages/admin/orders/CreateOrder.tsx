/**
 * CreateOrder: places an order for a customer who phones or walks in. Module: pages/admin/orders. Parent: AdminOrders.tsx
 * (only for staff with orders:write). Props: onClose, onPlaced(order).
 *
 * Three parts, top to bottom: who it is for, what they want, and where it goes. The server does the counting: every
 * change asks for a new price (stock, delivery fee and tax included), and the order is placed only at the total shown.
 * API: adminOrdersApi.findCustomer, quoteNew, placeNew; productsApi.list and get (what shoppers see).
 * One order is one seller's, so after the first product the search stays with that seller.
 */
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { LoaderCircleIcon, MapPinIcon, MinusIcon, PlusIcon, SearchIcon, ShoppingBasketIcon, Trash2Icon, UserRoundIcon, type LucideIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal, { ConfirmDialog } from "../../../components/admin/Modal";
import Thumb from "../../../components/admin/Thumb";
import { ghanaRegions } from "../../../frontApisRoute/addresses";
import { adminOrdersApi, type NewOrder, type PhoneCustomer } from "../../../frontApisRoute/orders";
import { productsApi } from "../../../frontApisRoute/products";
import { useResource } from "../../../hooks/useResource";
import type { Order, OrderAddress, Product, ProductVariant } from "../../../types";
import { MAX_PER_PRODUCT, newCheckoutKey } from "../../../utils/orderLimits";
import { activeOptions, soldFromStock } from "../../../utils/sellingOptions";
import { money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "./orders.module.css";

interface Line { productId: string; variantId: string; name: string; option: string; image: string; price: number; most: number; quantity: number }
const NEW_ADDRESS = "new";
const NO_ADDRESS: OrderAddress = { label: "Phone order", fullName: "", phone: "", addressLine1: "", city: "", region: "", landmark: "" };

function Part({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return <section className={styles.part}><h3><Icon aria-hidden="true" />{title}</h3>{children}</section>;
}

/** Finds an account by its whole phone number or email. */
function CustomerPart({ customer, onChoose }: { customer: PhoneCustomer | null; onChoose: (customer: PhoneCustomer | null) => void }) {
  const [contact, setContact] = useState("");
  const [found, setFound] = useState<PhoneCustomer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const find = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { customers } = await adminOrdersApi.findCustomer(contact.trim());
      setFound(customers);
      if (customers.length === 1) onChoose(customers[0]!);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to look for the customer"));
    } finally {
      setBusy(false);
    }
  };
  if (customer) return (
    <div className={styles.person}>
      <span><b>{customer.fullName}</b><small>{[customer.phone, customer.email].filter(Boolean).join(" · ")}</small></span>
      <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => { setFound(null); onChoose(null); }}>Change</button>
    </div>
  );
  return (
    <>
      <form className={styles.find} onSubmit={find}>
        <input className={ui.input} aria-label="Customer's phone number or email" placeholder="Their whole phone number or email" value={contact} onChange={(event) => setContact(event.target.value)} required autoComplete="off" />
        <button type="submit" className={`${ui.button} ${ui.secondary}`} disabled={busy || !contact.trim()}>{busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SearchIcon aria-hidden="true" />} Find</button>
      </form>
      {found?.length === 0 && <p className={styles.say} role="status">No account has that phone number or email. The customer needs a GreenFarm account first, so they can follow the order.</p>}
      {!!found && found.length > 1 && found.map((person) => <button key={person._id} type="button" className={styles.option} onClick={() => onChoose(person)}><b>{person.fullName}</b><small>{person.email}</small></button>)}
    </>
  );
}

/** Searches what shoppers can buy; a product sold in several sizes asks which one. */
function ProductSearch({ seller, onAdd }: { seller: { name: string; slug: string } | null; onAdd: (product: Product, option: ProductVariant) => void }) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [sizes, setSizes] = useState<{ product: Product; options: ProductVariant[] } | null>(null);
  const [opening, setOpening] = useState("");
  const results = useResource(q ? `new-order-products:${q}:${seller?.slug ?? ""}` : null, () => productsApi.list({ q, limit: 8, ...(seller && { vendor: seller.slug }) }));
  const products = q ? results.data?.products.filter((product) => product.checkoutAvailable !== false) : undefined;
  const open = async (id: string) => {
    setOpening(id);
    try {
      const { product } = await productsApi.get(id);
      const options = activeOptions(product).filter((option) => soldFromStock(option) && option.stock > 0);
      if (!options.length) toast.error(`${product.name} is out of stock`);
      else if (options.length === 1) onAdd(product, options[0]!);
      else setSizes({ product, options });
    } catch (error) {
      toast.error(errorMessage(error, "Unable to open that product"));
    } finally {
      setOpening("");
    }
  };
  return (
    <>
      <form className={styles.find} onSubmit={(event) => { event.preventDefault(); setSizes(null); setQ(text.trim()); }}>
        <input type="search" className={ui.input} aria-label="Search products" placeholder={seller ? `Search ${seller.name}'s products` : "Search products"} value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className={`${ui.button} ${ui.secondary}`} disabled={!text.trim()}>{results.loading && q ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SearchIcon aria-hidden="true" />} Search</button>
      </form>
      {results.error && <p className={styles.say} role="alert">{results.error}</p>}
      {sizes ? (
        <div className={styles.sizes}>
          <p>Which size of <b>{sizes.product.name}</b>?</p>
          {sizes.options.map((option) => <button key={option._id} type="button" onClick={() => { onAdd(sizes.product, option); setSizes(null); }}>{option.label} <b>{money(option.price)}</b></button>)}
          <button type="button" onClick={() => setSizes(null)}>Back</button>
        </div>
      ) : products && (products.length ? (
        <ul className={styles.results}>
          {products.map((product) => (
            <li key={product._id}>
              <Thumb src={product.image} size={40} />
              <span><b>{product.name}</b><small>{product.seller?.name ?? "GreenFarm"} · {(product.optionCount ?? 1) > 1 ? `${product.optionCount} sizes` : product.unit}</small></span>
              <strong>{product.priceVaries ? "From " : ""}{money(product.price)}</strong>
              <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} aria-label={`Add ${product.name}`} disabled={product.stock <= 0 || !!opening} onClick={() => open(product._id)}>
                {opening === product._id ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <PlusIcon aria-hidden="true" />} {product.stock > 0 ? "Add" : "Sold out"}
              </button>
            </li>
          ))}
        </ul>
      ) : !results.loading && <p className={styles.say}>Nothing found for "{q}"{seller ? ` at ${seller.name}` : ""}.</p>)}
    </>
  );
}

export default function CreateOrder({ onClose, onPlaced }: { onClose: () => void; onPlaced: (order: Order) => void }) {
  const [customer, setCustomer] = useState<PhoneCustomer | null>(null);
  const [seller, setSeller] = useState<{ name: string; slug: string } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [place, setPlace] = useState("");
  const [address, setAddress] = useState(NO_ADDRESS);
  // The town as it was when its box was left: a town can have its own delivery fee, but not every letter needs a new price.
  const [town, setTown] = useState("");
  const [instructions, setInstructions] = useState("");
  const [placing, setPlacing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // The same order keeps its key, so a second press can't place it twice; any change makes it another order.
  const attempt = useRef({ body: "", key: "" });

  const saved = customer?.addresses.find((entry) => entry._id === place);
  const region = saved?.region ?? (place === NEW_ADDRESS ? address.region : "");
  const city = saved?.city ?? (place === NEW_ADDRESS ? town : "");
  const items = lines.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity }));
  const priced = useResource(seller && lines.length ? `new-order-quote:${seller.slug}:${region}:${city}:${JSON.stringify(items)}` : null, () => adminOrdersApi.quoteNew(seller!.slug, items, region, city));
  const quote = lines.length && !priced.loading ? priced.data?.quote : undefined;
  const wholeAddress = !!saved || (place === NEW_ADDRESS && !!(address.fullName.trim() && address.phone.trim() && address.addressLine1.trim() && address.city.trim() && address.region));
  const ready = !!customer && !!quote && !quote.problems.length && wholeAddress && quote.delivery?.available === true;

  const chooseCustomer = (next: PhoneCustomer | null) => {
    setCustomer(next);
    const usual = next?.addresses.find((entry) => entry.isDefault) ?? next?.addresses[0];
    setPlace(next ? usual?._id ?? NEW_ADDRESS : "");
    setAddress({ ...NO_ADDRESS, fullName: next?.fullName ?? "", phone: next?.phone ?? "" });
  };
  const add = (product: Product, option: ProductVariant) => {
    if (!seller) setSeller(product.seller ?? { name: "GreenFarm", slug: "greenfarm" });
    const most = Math.min(option.stock, MAX_PER_PRODUCT);
    setLines((current) => current.some((line) => line.variantId === option._id)
      ? current.map((line) => line.variantId === option._id ? { ...line, quantity: Math.min(line.quantity + 1, most) } : line)
      : [...current, { productId: product._id, variantId: option._id, name: product.name, option: option.label, image: product.image, price: option.price, most, quantity: 1 }]);
  };
  const setQuantity = (variantId: string, quantity: number) => {
    const next = quantity < 1 ? lines.filter((line) => line.variantId !== variantId) : lines.map((line) => line.variantId === variantId ? { ...line, quantity } : line);
    setLines(next);
    if (!next.length) setSeller(null);
  };

  const submit = async () => {
    if (!ready) return;
    const order: NewOrder = { customer: customer._id, seller: seller!.slug, items, ...(saved ? { addressId: saved._id } : { address }), deliveryInstructions: instructions.trim(), expectedTotal: quote.total };
    const body = JSON.stringify(order);
    if (attempt.current.body !== body) attempt.current = { body, key: newCheckoutKey() };
    setPlacing(true);
    try {
      const result = await adminOrdersApi.placeNew(order, attempt.current.key);
      toast.success(result.message);
      onPlaced(result.order);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to place the order"));
      // Usually the price or the stock moved: show what they are now.
      priced.reload();
      setPlacing(false);
    }
  };
  const close = () => customer || lines.length ? setLeaving(true) : onClose();
  const field = (key: keyof OrderAddress, label: string, extra = {}) => (
    <label className={ui.field}><span className={ui.label}>{label}</span><input className={ui.input} value={address[key] ?? ""} onChange={(event) => setAddress({ ...address, [key]: event.target.value })} {...extra} /></label>
  );

  return (
    <>
      <Modal open wide onClose={close} busy={placing} title="Create Order" description="For a customer who phones or visits. They get the usual messages, can follow or cancel it in My Orders, and pay at the door."
        footer={<>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={close} disabled={placing}>Cancel</button>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={submit} disabled={!ready || placing}>{placing && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />}{quote ? `Place order · ${money(quote.total)}` : "Place order"}</button>
        </>}>
        <Part icon={UserRoundIcon} title="Customer"><CustomerPart customer={customer} onChoose={chooseCustomer} /></Part>

        <Part icon={ShoppingBasketIcon} title={seller ? `Goods from ${seller.name}` : "Goods"}>
          {!!lines.length && <ul className={styles.basket}>
            {lines.map((line) => (
              <li key={line.variantId}>
                <Thumb src={line.image} size={40} />
                <span><b>{line.name}</b><small>{line.option} · {money(quote?.items.find((item) => item.variant === line.variantId)?.price ?? line.price)}</small></span>
                <div className={styles.amount}>
                  <button type="button" aria-label={line.quantity > 1 ? `One less ${line.name}` : `Remove ${line.name}`} onClick={() => setQuantity(line.variantId, line.quantity - 1)}>{line.quantity > 1 ? <MinusIcon aria-hidden="true" /> : <Trash2Icon aria-hidden="true" />}</button>
                  <output>{line.quantity}</output>
                  <button type="button" aria-label={`One more ${line.name}`} disabled={line.quantity >= line.most} onClick={() => setQuantity(line.variantId, line.quantity + 1)}><PlusIcon aria-hidden="true" /></button>
                </div>
              </li>
            ))}
          </ul>}
          <ProductSearch seller={seller} onAdd={add} />
        </Part>

        {customer && <Part icon={MapPinIcon} title="Deliver to">
          <div role="radiogroup" aria-label="Delivery address" className={styles.places}>
            {customer.addresses.map((entry) => (
              <label key={entry._id} className={styles.option}><input type="radio" name="place" checked={place === entry._id} onChange={() => setPlace(entry._id)} />
                <span><b>{entry.label} · {entry.fullName}</b><small>{[entry.addressLine1, entry.city, entry.region].join(", ")} · {entry.phone}</small></span></label>
            ))}
            <label className={styles.option}><input type="radio" name="place" checked={place === NEW_ADDRESS} onChange={() => setPlace(NEW_ADDRESS)} /><span><b>Another address</b><small>Used for this order only</small></span></label>
          </div>
          {place === NEW_ADDRESS && <div className={styles.address}>
            {field("fullName", "Who receives it", { maxLength: 100 })}{field("phone", "Phone", { type: "tel", maxLength: 25 })}
            {field("addressLine1", "Street and house", { maxLength: 200 })}{field("city", "Town or city", { maxLength: 100, onBlur: () => setTown(address.city.trim()) })}
            <label className={ui.field}><span className={ui.label}>Region</span><select className={ui.select} value={address.region} onChange={(event) => setAddress({ ...address, region: event.target.value })}><option value="">Choose a region</option>{ghanaRegions.map((name) => <option key={name}>{name}</option>)}</select></label>
            {field("landmark", "Near (optional)", { maxLength: 200 })}
          </div>}
          <label className={ui.field}><span className={ui.label}>Delivery instructions <span className={ui.optional}>(optional)</span></span><textarea className={ui.textarea} rows={2} maxLength={500} value={instructions} onChange={(event) => setInstructions(event.target.value)} /></label>
        </Part>}

        {!!lines.length && <div className={styles.sums} aria-live="polite">
          {priced.error ? <p role="alert">{priced.error}</p> : !quote ? <p>Working out the price…</p> : <>
            {quote.problems.map((problem) => <p key={problem.variantId ?? problem.productId} role="alert">{problem.reason === "insufficient_stock" ? `Only ${problem.available} of ${problem.name} left.` : `${problem.name ?? "One of the goods"} can't be bought any more. Remove it.`}</p>)}
            {quote.delivery?.available === false && <p role="alert">GreenFarm doesn't deliver {quote.seller.name}'s orders to {quote.delivery.region} yet. Choose another address.</p>}
            <dl><div><dt>Goods</dt><dd>{money(quote.subtotal)}</dd></div><div><dt>Delivery{quote.delivery ? "" : " (usual fee)"}</dt><dd>{quote.deliveryFee ? money(quote.deliveryFee) : "Free"}</dd></div>{quote.tax > 0 && <div><dt>Tax</dt><dd>{money(quote.tax)}</dd></div>}<div><dt>Total</dt><dd>{money(quote.total)}</dd></div></dl>
          </>}
        </div>}
      </Modal>
      <ConfirmDialog open={leaving} title="Leave without placing it?" message="What you filled in for this order will be lost." confirmLabel="Leave" onConfirm={onClose} onClose={() => setLeaving(false)} />
    </>
  );
}
