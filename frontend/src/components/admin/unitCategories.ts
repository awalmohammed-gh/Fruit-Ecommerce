/** Names of the kinds of selling unit, in the order the server lists them. Module: components/admin (shared wording). */
import type { UnitCategory } from "../../frontApisRoute/sellingUnits";

export const unitCategoryLabels: Record<UnitCategory, string> = {
  weight: "By weight", volume: "By volume", individual: "By the piece", packaging: "Packages", market: "Market measures", grouped: "Groups",
};
