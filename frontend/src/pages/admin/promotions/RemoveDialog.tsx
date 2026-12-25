/**
 * RemoveDialog: asks before a campaign is ended, cancelled (it hasn't started) or, for a draft, deleted, and does it.
 * Module: pages/admin/promotions; used by the list and the form. Props: campaign (null: closed), onClose, onDone(the ended
 * campaign, or null for a deleted draft) and onFailed (the page may need the newest version). State: busy.
 */
import { useState } from "react";
import { ConfirmDialog } from "../../../components/admin/Modal";
import toast from "../../../components/toast/toast";
import { promotionsAdminApi, type CampaignDetail, type CampaignSummary } from "../../../frontApisRoute/promotions";

const WORDS = {
  draft: { title: "Delete this draft?", button: "Delete draft", text: "It was never published, so no shopper or seller has seen it. It can't be brought back.", failed: "We couldn't delete the draft" },
  scheduled: { title: "Cancel this campaign?", button: "Cancel campaign", text: "Shoppers will never see it. It stays on record and can't be restarted.", failed: "We couldn't cancel the campaign" },
  running: { title: "End this campaign now?", button: "End campaign", text: "Its banner and page leave the store at once. Prices stay as the sellers set them. The campaign and its results stay on record, and it can't be restarted.", failed: "We couldn't end the campaign" },
};

interface RemoveDialogProps { campaign: CampaignSummary | null; onClose: () => void; onDone: (ended: CampaignDetail | null) => void; onFailed: (failure: unknown, fallback: string) => void }

export default function RemoveDialog({ campaign, onClose, onDone, onFailed }: RemoveDialogProps) {
  const [busy, setBusy] = useState(false);
  if (!campaign || campaign.state === "ended") return null;
  const { _id: id, state, updatedAt, name } = campaign, words = WORDS[state];
  const remove = async () => {
    setBusy(true);
    try {
      const ended = state === "draft" ? null : await promotionsAdminApi.end(id, updatedAt);
      const { message } = ended ?? await promotionsAdminApi.remove(id, updatedAt);
      toast.success(message);
      onClose();
      onDone(ended);
    } catch (failure) {
      onClose();
      onFailed(failure, words.failed);
    } finally {
      setBusy(false);
    }
  };
  return <ConfirmDialog open title={words.title} confirmLabel={words.button} busy={busy} onClose={onClose} onConfirm={remove} message={<><strong>{name}</strong><br />{words.text}</>} />;
}
