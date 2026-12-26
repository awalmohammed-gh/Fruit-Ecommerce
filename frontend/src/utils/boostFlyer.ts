/**
 * The promotional flyer on the seller's Home page: its limits, what the admin form sends, and closing it.
 * Module: promotions; pure functions (tests/boost-flyer.test.ts). Used by components/boosts/BoostFlyer.tsx,
 * pages/seller/FlyerSpot.tsx and pages/admin/boosts/FlyerSettings.tsx. The server has the same limits and checks
 * everything again (backend/services/boostFlyer.ts).
 */
import type { BoostFlyer, FlyerButton, FlyerContent } from "../frontApisRoute/boosts";

/** GreenFarm's own picture, used until another is uploaded. */
export const DEFAULT_PICTURE = "/content/boost-flyer.jpg";
export const FLYER_LIMITS = { headline: 80, description: 200, label: 24 } as const;
export const MIN_PICTURE = { width: 600, height: 300 } as const;

/** A banner-shaped picture fills the whole flyer behind the words; any other shape stands on the right side. */
export const isWide = (width: number, height: number) => width / height >= 2.2;

/** Closing the flyer is kept on this device, for this business. It holds the version closed, so a new one shows again. */
export const closedKey = (slug: string) => `greenfarm:boost-flyer-closed:${slug}`;
export const isClosed = (saved: string | null, version: number) => saved === String(version);
/** How high the flyer was last time, so the page keeps its place free while loading. Never the flyer itself. */
export const heightKey = (slug: string) => `greenfarm:boost-flyer-height:${slug}`;
export function savedHeight(saved: string | null) {
  const height = Number(saved);
  return height >= 100 && height <= 900 ? height : 0;
}

/** Where a button goes: "boost" to the page with all the plans, for this store; "view" (one is running) to the Boosts page. */
export const flyerLink = ({ kind, to }: Pick<FlyerButton, "kind" | "to">, slug: string, boosts: string) =>
  to === "boost" ? `/promote?for=${kind}&store=${encodeURIComponent(slug)}` : kind === "store" ? `${boosts}?type=store` : boosts;

/** The flyer a seller with nothing running would see, for the admin's preview. */
export const previewOf = (content: FlyerContent): BoostFlyer => ({
  headline: content.headline, description: content.description, image: content.image, wide: content.wide, version: 0,
  buttons: (["product", "store"] as const).filter((kind) => content[kind].enabled).map((kind) => ({ kind, label: content[kind].label, to: "boost" })),
});

/** What is wrong with the form, or "". */
export function flyerProblem({ headline, description, product, store }: FlyerContent) {
  if (!headline.trim()) return "Write a headline";
  if (!description.trim()) return "Write a description";
  if (!product.label.trim() || !store.label.trim()) return "Give both buttons a name";
  if ([headline, description, product.label, store.label].some((text) => /[<>]/.test(text))) return "Use plain words, without < or >";
  if (!product.enabled && !store.enabled) return "Keep at least one button on";
  return "";
}

/** Only the parts the admin edits, to tell whether anything changed. */
export const contentOf = ({ headline, description, image, wide, product, store }: FlyerContent): FlyerContent =>
  ({ headline, description, image, wide, product: { enabled: product.enabled, label: product.label }, store: { enabled: store.enabled, label: store.label } });
export const sameContent = (a: FlyerContent, b: FlyerContent) => JSON.stringify(contentOf(a)) === JSON.stringify(contentOf(b));
