/**
 * Admin "Revenue" page (/admin/revenue, reports:read). Staff who may see money (finance:read or finance:write) get two
 * tabs: GreenFarm's income (revenue/IncomeTab.tsx) and the marketplace's sales (revenue/SalesTab.tsx). Others see the
 * sales only, without tabs. The tab is in the address (?tab=sales), and each tab loads its figures only while it is open.
 */
import { useSearchParams } from "react-router-dom";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import IncomeTab from "./revenue/IncomeTab";
import type { RevenueTab } from "./revenue/RevenueHead";
import SalesTab from "./revenue/SalesTab";
import styles from "./revenue/revenue.module.css";

export default function AdminRevenue() {
  const { admin } = useAdminAuth();
  const [params, setParams] = useSearchParams();
  const canMoney = adminCan(admin, "finance:read", "finance:write");
  const showTab = (tab: RevenueTab) => setParams(tab === "sales" ? { tab } : {}, { replace: true });
  return (
    <div className={styles.page}>
      {canMoney && params.get("tab") !== "sales" ? <IncomeTab onTab={showTab} /> : <SalesTab tabs={canMoney} onTab={showTab} />}
    </div>
  );
}
