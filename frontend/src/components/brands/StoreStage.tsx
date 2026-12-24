/**
 * StoreStage: a small moving model of the GreenFarm store that shows where a brand's picture stands. Module: brand
 * advertising. Used by the home page's BrandInvite and the page for brands (pages/promoteBrand/BrandLanding.tsx).
 *
 * It copies the real store (Hero.tsx, Home.tsx, Product.tsx): the second slide of the home banner, the wide picture
 * between two rows of the home page, and the picture after the first four products of a category. The pictures have
 * their real shapes, the brand's own one is shown whole over a blurred copy, and every one says "Advertisement", as in
 * components/brands/BrandAdvert.tsx. Only CSS moves it: `place` says which place is lit, and the page glides there.
 *
 * Props: place (null: the plain store), name, picture (an address, or empty for the drawn example), device (both, or one
 * of them, larger) and label (what screen readers hear; without it the model is only decoration).
 * Everything is measured in --u, a share of the screen's width, so it looks the same at any size.
 */
import { SearchIcon, ShoppingBasketIcon } from "lucide-react";
import type { CSSProperties } from "react";
import type { BrandPlace } from "../../frontApisRoute/brands";
import { sizedImage } from "../../utils/links";
import styles from "./StoreStage.module.css";

export type StageDevice = "both" | "wide" | "phone";
interface Shown { name: string; picture: string }

const photo = (name: string, width = 160) => sizedImage(`/content/${name}.jpg`, width);
const GOODS = ["mangoes", "category-bakery", "avocados", "category-beverages", "oranges", "category-snacks", "category-dairy-eggs", "category-pantry-staples"];
const FRUITS = ["mangoes", "oranges", "avocados", "category-fruits-vegetables"];
const OFFERS = ["#b3261e", "#92600a", "#0b6b36", "#14608f", "#0b6b36", "#c2410c", "#14608f", "#b3261e"];

/** The example's own drawing: three packs in the brand's colours. */
function Packs() {
  return (
    <svg className={styles.packs} viewBox="0 0 132 100" fill="none">
      <ellipse cx="66" cy="93" rx="62" ry="6" fill="#000" opacity=".22" />
      <path d="M19 24h12v9c0 5 9 8 9 18v35a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V51c0-10 9-13 9-18z" fill="#f2c14e" />
      <rect x="18" y="16" width="14" height="9" rx="2.5" fill="#fff4dc" />
      <path d="M10 56h30v22H10z" fill="#fff4dc" /><path d="M16 63h18M19 70h12" stroke="#4b1f3f" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M47 26l8-12h28l8 12v66H47z" fill="#ef7f5a" /><path d="M47 26h44" stroke="#c95c3a" strokeWidth="2" /><path d="M55 14h28l8 12H47z" fill="#f79a7a" />
      <circle cx="69" cy="55" r="15" fill="#fff4dc" /><path d="M60 52h18M63 60h12" stroke="#4b1f3f" strokeWidth="3.4" strokeLinecap="round" />
      <rect x="98" y="50" width="28" height="42" rx="7" fill="#fff4dc" /><rect x="96" y="42" width="32" height="10" rx="3" fill="#f2c14e" />
      <path d="M98 62h28v18H98z" fill="#ef7f5a" /><path d="M105 68h14M108 74h8" stroke="#fff4dc" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** The brand's picture, in the shape of the screen it is on. `lit`: it is the place being shown. */
function Poster({ name, picture, lit }: Shown & { lit: boolean }) {
  return (
    <div className={styles.poster} data-lit={lit} style={{ "--letters": Math.max(name.length, 6) } as CSSProperties}>
      {picture ? <><img className={styles.posterBack} src={picture} alt="" /><img className={styles.posterOwn} src={picture} alt="" /></> : (
        <div className={styles.example}>
          <p><strong>{name}</strong><span>Your picture and message here</span></p>
          <Packs />
        </div>
      )}
      <span className={styles.tag}>Advertisement · {name}</span>
    </div>
  );
}

const Goods = ({ from, count, of = GOODS }: { from: number; count: number; of?: string[] }) => (
  <div className={styles.goods}>
    {Array.from({ length: count }, (_, index) => <span key={index}><img src={photo(of[(from + index) % of.length]!)} alt="" /><i /><b /></span>)}
  </div>
);
const Shelf = ({ title, from, count, deals = false }: { title: string; from: number; count: number; deals?: boolean }) => (
  <div className={styles.shelf} data-deals={deals}><p>{title}</p><Goods from={from} count={count} /></div>
);

function Screen({ phone = false, place, ...shown }: Shown & { phone?: boolean; place: BrandPlace | null }) {
  const across = phone ? 3 : 5;
  return (
    <div className={styles.device} data-phone={phone}>
      <div className={styles.screen}>
        <div className={styles.top}><img src="/favicon.png" alt="" /><span className={styles.search}><SearchIcon />Search on GreenFarm</span><ShoppingBasketIcon /></div>
        <div className={styles.view}>
          <div className={styles.home}>
            <div className={styles.hero}>
              <div className={styles.slides}>
                <div className={styles.own}><img src={photo("hero-orchard-fruits", 640)} alt="" /><p>Fresh from the farm to your door</p></div>
                <Poster {...shown} lit={place === "home-banner"} />
              </div>
            </div>
            <div className={styles.offers}>{OFFERS.slice(0, phone ? 5 : 8).map((color, index) => <span key={index} style={{ background: color }} />)}</div>
            <Shelf title="Flash Deals" from={0} count={across} deals />
            <Shelf title="Affordable Finds" from={3} count={across} />
            <Poster {...shown} lit={place === "home-row"} />
            <Shelf title="Popular Products" from={5} count={across} />
          </div>
          <div className={styles.category}>
            <p className={styles.heading}>Fresh Fruits</p>
            <Goods of={FRUITS} from={0} count={4} />
            <Poster {...shown} lit={place === "category"} />
            <Goods of={FRUITS} from={2} count={4} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function StoreStage({ place, name, picture = "", device = "both", label }: { place: BrandPlace | null; name: string; picture?: string; device?: StageDevice; label?: string }) {
  const shown = { place, name, picture };
  return (
    <div className={styles.stage} data-place={place ?? "none"} data-device={device} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {device !== "phone" && <Screen {...shown} />}
      {device !== "wide" && <Screen {...shown} phone />}
    </div>
  );
}
