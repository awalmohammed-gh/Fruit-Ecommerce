/**
 * useSaveCharges: saves a change to the delivery charges. Module: pages/admin/delivery/pricing.
 * Each part of the page changes only its own values; the others are sent as they are, with the version the page was given,
 * so the server refuses a save over someone else's change. API: PUT /api/admin/delivery/settings.
 * @returns save(change): true when it was saved; saving; error (what the server said).
 */
import { useState } from "react";
import toast, { errorMessage } from "../../../../components/toast/toast";
import { deliveryRatesApi, type DeliveryCharges, type DeliverySettings } from "../../../../frontApisRoute/deliveryRates";

export function useSaveCharges(settings: DeliverySettings, onSaved: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async (change: Partial<DeliveryCharges>) => {
    const { feeEnabled, method, deliveryFee, distanceBase, distancePerKm, freeDeliveryEnabled, freeDeliveryOver, version } = settings;
    setSaving(true);
    setError("");
    try {
      const { message } = await deliveryRatesApi.saveSettings({ feeEnabled, method, deliveryFee, distanceBase, distancePerKm, freeDeliveryEnabled, freeDeliveryOver, version, ...change });
      toast.success(message);
      onSaved();
      return true;
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save the delivery charges"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { save, saving, error };
}
