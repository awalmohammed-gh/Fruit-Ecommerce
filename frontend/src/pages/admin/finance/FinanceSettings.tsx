/**
 * Tax and money settings (/admin/finance/settings). Module: admin, finance.
 * The rules behind every new order: tax, the rider's part of the delivery fee, the day GreenFarm starts keeping its
 * percentage, and whether and when sellers are paid. Its parts are in finance/settings/.
 *
 * Props: none. Loads the settings and who accepted the seller agreement. Only the Super Admin may save (the server
 * checks too); other finance staff see the same page read-only.
 */
import PageHeader from "../../../components/admin/PageHeader";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { financeApi } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import AgreementSection from "./settings/AgreementSection";
import SettingsForm from "./settings/SettingsForm";
import SummaryCards from "./settings/SummaryCards";
import styles from "./settings/settings.module.css";

export default function FinanceSettings() {
  const { admin } = useAdminAuth();
  const { data, error, reload } = useResource("admin-finance-settings", financeApi.settings);
  // Helps only: the settings work without it.
  const agreements = useResource("admin-seller-agreements", financeApi.agreements);
  const progress = agreements.data?.sellers ? agreements.data : null;
  const canWrite = admin?.platformRole === "super-admin";
  return (
    <div className={styles.page}>
      <PageHeader title="Tax & money settings" description="Tax, how the delivery fee is shared, GreenFarm's commission, and how sellers are paid." />
      {!canWrite && <Notice tone="info">You can look at these settings. Only the Super Admin can change them.</Notice>}
      {data ? <>
        <SummaryCards settings={data.settings} progress={progress} />
        {progress && <AgreementSection progress={progress} canWrite={canWrite} onChanged={agreements.reload} />}
        <SettingsForm key={data.settings.updatedAt ?? "start"} settings={data.settings} missing={progress ? progress.sellers - progress.accepted : 0} canWrite={canWrite} onSaved={reload} />
      </> : error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the settings" />}
    </div>
  );
}
