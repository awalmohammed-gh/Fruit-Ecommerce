/** The places a commission rule can be set, the most exact first, and the icon each has on the page. Module: admin, finance. */
import { BoxIcon, LayoutGridIcon, SettingsIcon, TagIcon, type LucideIcon } from "lucide-react";
import type { RatePlace } from "../../../../utils/commissionRanges";

export type Level = RatePlace["from"];
export const LEVEL_ICON: Record<Level, LucideIcon> = { size: TagIcon, product: BoxIcon, category: LayoutGridIcon, normal: SettingsIcon };
/** In the order they are asked. `data-level` in commission.module.css gives each its colour. */
export const LEVELS: { level: Level; name: string; example: string }[] = [
  { level: "size", name: "Variant / Size", example: "a 25kg bag" },
  { level: "product", name: "Product", example: "one seller's rice" },
  { level: "category", name: "Category", example: "all rice and grains" },
  { level: "normal", name: "Default", example: "when nothing else is set" },
];
