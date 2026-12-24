/**
 * CheckoutAddress: where the order goes. Module: components/Checkout; used by pages/Checkout.tsx.
 *
 * Shows the chosen address; Change opens the shopper's saved addresses (useAddresses, their own) to choose another, edit
 * one or add a new one with AddressForm (which is then chosen). Under it, instructions for the rider.
 * Props: address (the chosen one), onChoose(id), instructions, onInstructions, disabled (the order is being placed).
 * The server checks again that the address belongs to the shopper and can be delivered to.
 */
import { useState, type ChangeEvent, type FormEvent } from "react";
import { BriefcaseBusiness, House, MapPin, PencilLine, Plus } from "lucide-react";
import type { AddressInput, SavedAddress } from "../../frontApisRoute/addresses";
import { useAddresses } from "../../hooks/useAddresses";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import AddressForm from "../common/AddressForm";
import toast, { errorMessage } from "../toast/toast";
import CheckoutCard from "./CheckoutCard";

interface Props {
  address: SavedAddress | undefined;
  onChoose: (id: string) => void;
  instructions: string;
  onInstructions: (value: string) => void;
  disabled: boolean;
}

/** A briefcase for work, a house for home, a pin for anything else. */
function AddressIcon({ label }: { label: string }) {
  if (/work|office/i.test(label)) return <BriefcaseBusiness aria-hidden="true" />;
  return /home/i.test(label) ? <House aria-hidden="true" /> : <MapPin aria-hidden="true" />;
}

/** One address as it is read: its name, who receives it, and where. */
function AddressText({ item }: { item: SavedAddress }) {
  return (
    <span className="checkout-address">
      <AddressIcon label={item.label} />
      <span>
        <strong>{item.label}{item.isDefault && <span className="checkout-tag">Default</span>}</strong>
        <span>{item.fullName} · {item.phone}</span>
        <span>{[item.addressLine1, item.addressLine2, item.city, item.region, item.digitalAddress].filter(Boolean).join(", ")}</span>
      </span>
    </span>
  );
}

export default function CheckoutAddress({ address, onChoose, instructions, onInstructions, disabled }: Props) {
  const { addresses, loading, saving, error, refresh, createAddress, updateAddress } = useAddresses();
  const { user } = useCustomerAuth();
  const [choosing, setChoosing] = useState(false);
  // The address form: closed, or open for a new address (id null) or a saved one.
  const [form, setForm] = useState<{ id: string | null; data: AddressInput } | null>(null);
  const [formError, setFormError] = useState("");
  const busy = saving || disabled;

  const open = (item?: SavedAddress) => {
    setFormError("");
    if (!item) {
      return setForm({ id: null, data: { label: "Home", fullName: user?.fullName || "", phone: user?.phone || "", addressLine1: "", addressLine2: "", city: "", region: "", digitalAddress: "", landmark: "", country: "Ghana", isDefault: addresses.length === 0 } });
    }
    const { label, fullName, phone, addressLine1, addressLine2, city, region, digitalAddress, landmark, country, isDefault } = item;
    setForm({ id: item._id, data: { label, fullName, phone, addressLine1, addressLine2, city, region, digitalAddress, landmark, country, isDefault } });
  };
  const change = ({ target }: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = target instanceof HTMLInputElement && target.type === "checkbox" ? target.checked : target.value;
    setForm((previous) => previous && { ...previous, data: { ...previous.data, [target.name]: value } });
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !form) return;
    setFormError("");
    try {
      if (form.id) await updateAddress(form.id, form.data);
      else {
        // Deliver to the address the shopper just added.
        const created = await createAddress(form.data);
        if (created) onChoose(created._id);
        setChoosing(false);
      }
      toast.success(form.id ? "Address updated" : "Address added");
      setForm(null);
    } catch (failure) { setFormError(errorMessage(failure, "Unable to save this address")); }
  };

  return (
    <CheckoutCard number={1} title="Delivery address"
      action={address && <button type="button" className="checkout-link" aria-expanded={choosing} disabled={busy} onClick={() => setChoosing(!choosing)}>{choosing ? "Done" : "Change"}</button>}>
      {loading ? <p role="status">Loading your saved addresses…</p>
        : error ? <div className="checkout-alert is-error" role="alert"><p>{error}</p><button type="button" onClick={refresh}>Try again</button></div>
        : !address ? <p>Add the address where we should bring your groceries.</p>
        : !choosing ? <AddressText item={address} />
        : (
          <fieldset className="checkout-addresses" disabled={busy}>
            <legend className="sr-only">Choose a delivery address</legend>
            {addresses.map((item) => (
              <div key={item._id} data-selected={item._id === address._id || undefined}>
                <label>
                  <input type="radio" name="checkout-address" checked={item._id === address._id} onChange={() => onChoose(item._id)} />
                  <AddressText item={item} />
                </label>
                <button type="button" className="checkout-link" onClick={() => open(item)} aria-label={`Edit ${item.label} address`}><PencilLine aria-hidden="true" /> Edit</button>
              </div>
            ))}
          </fieldset>
        )}
      {(choosing || !address) && <button type="button" className="checkout-secondary" disabled={loading || busy || !!error} onClick={() => open()}><Plus aria-hidden="true" /> Add a new address</button>}
      <label className="checkout-instructions">
        <span>Delivery instructions <small>(optional)</small></span>
        <textarea maxLength={500} rows={2} disabled={disabled} placeholder="Landmark, gate number or directions for the rider" value={instructions} onChange={(event) => onInstructions(event.target.value)} />
      </label>
      {form && <AddressForm resetForm={() => { if (!saving) setForm(null); }} handleSubmit={submit} formData={form.data} editingId={form.id} handleChanges={change} saving={saving} error={formError} />}
    </CheckoutCard>
  );
}
