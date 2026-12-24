/**
 * Reads a product description written as a list of points ("Sweet and crunchy, good for eyesight, rich in Vitamin A") so
 * the product page can show them as "Key benefits". Module: utils; used by components/product/ProductTabs.tsx.
 * A plain function, tested in tests/audit-step-7.test.ts.
 */
const FEWEST_POINTS = 3;

/**
 * The points, each once and with a capital letter; none when the description is ordinary text: several sentences or
 * lines, or fewer than three parts ("Fresh tomatoes from Techiman, Bono East").
 */
export function descriptionPoints(description: string): string[] {
  const text = description.trim().replace(/\.$/, "");
  if (/\n|[.!?]\s/.test(text)) return [];
  // A comma inside a number ("1,000 g") has no space after it.
  const parts = text.split(/,\s+/).map((part) => part.trim()).filter(Boolean).map((part) => part[0]!.toUpperCase() + part.slice(1));
  const points = [...new Set(parts)];
  return points.length >= FEWEST_POINTS ? points : [];
}
