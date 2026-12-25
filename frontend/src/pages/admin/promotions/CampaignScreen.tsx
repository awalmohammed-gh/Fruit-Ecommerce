/**
 * CampaignScreen: loads one campaign (or starts a new one) and opens its form. Module: pages/admin/promotions; used by
 * pages/admin/AdminPromotions.tsx. The form starts afresh for every saved version, so it always holds what the server has.
 * Props: id ("new" or a campaign's), step, onOpen(id, step) and onClose.
 */
import { ErrorState, LoadingState } from "../../../components/admin/States";
import { promotionsAdminApi } from "../../../frontApisRoute/promotions";
import { useResource } from "../../../hooks/useResource";
import { stepFrom, type StepNumber } from "../lib/promotionPage";
import ui from "../../../components/admin/ui.module.css";
import CampaignEditor from "./CampaignEditor";

export default function CampaignScreen({ id, step, onOpen, onClose }: { id: string; step: string | null; onOpen: (id: string, step: StepNumber) => void; onClose: () => void }) {
  const isNew = id === "new";
  const detail = useResource(isNew ? null : `admin-promotion:${id}`, () => promotionsAdminApi.get(id), id);
  const shared = { onClose, onStep: (next: StepNumber) => onOpen(id, next) };
  if (isNew) return <CampaignEditor saved={null} step={stepFrom(step, false)} {...shared} onSaved={({ campaign }, next) => onOpen(campaign._id, next)} onReload={onClose} />;
  if (!detail.data) return detail.error
    ? <><ErrorState message={detail.error} onRetry={detail.reload} /><button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>All campaigns</button></>
    : <LoadingState label="Loading the campaign" />;
  return (
    <CampaignEditor key={detail.data.campaign.updatedAt} saved={detail.data} step={stepFrom(step, detail.data.campaign.published)} {...shared} onReload={detail.reload}
      onSaved={(next, nextStep) => { detail.update(() => next); onOpen(id, nextStep); }} />
  );
}
