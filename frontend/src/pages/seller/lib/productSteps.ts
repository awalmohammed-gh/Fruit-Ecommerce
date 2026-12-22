/**
 * The steps of the seller's product form: what the product is, its photo and description, its sizes and prices, then a
 * check before sending. Module: pages/seller. Pure functions (no React), so tests/product-steps.test.ts runs under Node.
 * Used by SellerProductForm.tsx, ProductSteps.tsx and pages/admin/AdminProductForm.tsx (which has its own directions). The step is in the address (?step=photo), so a phone's Back button
 * goes to the previous step instead of losing what was typed.
 */
export const PRODUCT_STEPS = ["product", "photo", "prices", "finish"] as const;
export type ProductStep = (typeof PRODUCT_STEPS)[number];

/** Short names for the step bar. */
export const stepNames: Record<ProductStep, string> = { product: "Product", photo: "Photo", prices: "Prices", finish: "Check" };

/**
 * What to do on each step, in the order it is done.
 * @param send what the last button says: "Publish for review", "Publish" or "Save changes".
 */
/** What to do in Quick Entry, which fills in the steps from the seller's own words. */
export const quickGuide: readonly string[] = [
  "Write the name, the size, the price and how many you have.",
  'Press "Fill in the form".',
  "Check each step, add your photo, and send it.",
];

export const stepGuide = (step: ProductStep, send: string): readonly string[] => ({
  product: [
    "Write the name of your product. We try to recognise it for you.",
    "Tap the category it belongs to.",
    "Tap what it is. This brings up the right packages and sizes later.",
  ],
  photo: [
    "Add one clear photo of the real product, taken in daylight.",
    "If you like, write a few words about it: where it is from, or how to use it.",
    "You can also say how to store it and whether it is certified organic.",
  ],
  prices: [
    "Tap the package you sell, such as a bag or a bottle, and then its size.",
    "Write the price of one, and how many you have.",
    'Do you sell more than one size? Press "Add another size" at the bottom.',
  ],
  finish: [
    "Read through it the way a shopper would.",
    'Press "Change" beside anything that is wrong.',
    `Press "${send}" when it is right.`,
  ],
})[step];

/** The first step with something missing or wrong, or the last one. */
export const firstProblem = (problems: ReadonlySet<ProductStep>): ProductStep => PRODUCT_STEPS.find((step) => problems.has(step)) ?? "finish";

/**
 * Whether a step can be opened. A new product's steps open one after the other, so nobody meets questions that depend
 * on an answer they haven't given. A saved product opens at any step.
 */
export const canReach = (step: ProductStep, problems: ReadonlySet<ProductStep>, saved: boolean) =>
  saved || PRODUCT_STEPS.indexOf(step) <= PRODUCT_STEPS.indexOf(firstProblem(problems));

/** The step to show for an address. One that isn't known, or can't be opened yet (after a reload), gives the nearest before it. */
export function stepFromParam(param: string | null, problems: ReadonlySet<ProductStep>, saved: boolean): ProductStep {
  const asked = PRODUCT_STEPS.find((step) => step === param) ?? "product";
  return canReach(asked, problems, saved) ? asked : firstProblem(problems);
}
