/**
 * The steps of the seller's product form: what the product is, its photo and description, its sizes and prices, then a
 * check before sending. Module: pages/seller. Pure functions (no React), so tests/product-steps.test.ts runs under Node.
 * Used by SellerProductForm.tsx and ProductSteps.tsx. The step is in the address (?step=photo), so a phone's Back button
 * goes to the previous step instead of losing what was typed.
 */
export const PRODUCT_STEPS = ["product", "photo", "prices", "finish"] as const;
export type ProductStep = (typeof PRODUCT_STEPS)[number];

/** Short names for the step bar. */
export const stepNames: Record<ProductStep, string> = { product: "Product", photo: "Photo", prices: "Prices", finish: "Check" };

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
