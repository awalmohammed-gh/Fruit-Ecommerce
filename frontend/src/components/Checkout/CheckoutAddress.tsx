/**
 * CheckoutAddress: the delivery step of checkout. Module: components/Checkout; used by pages/Checkout.tsx.
 *
 * Lists the shopper's saved addresses (useAddresses, the signed-in shopper's own) to choose one, adds a new one with
 * AddressForm (and delivers to it straight away), and takes delivery instructions for the rider.
 * Props: address (the chosen one), setAddress, setStep (moves on to payment), instructions, setInstructions.
 * The server checks again at checkout that the address belongs to the shopper and can be delivered to.
 */
import { useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowRight, BriefcaseBusiness, House, MapPin, MessageSquare, PencilLine, Plus } from "lucide-react";
import type { AddressInput, SavedAddress } from "../../frontApisRoute/addresses";
import { useAddresses } from "../../hooks/useAddresses";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import AddressForm from "../common/AddressForm";
import toast, { errorMessage } from "../toast/toast";

interface Props {
  address: SavedAddress | undefined;
  setAddress: (address: SavedAddress) => void;
  setStep: (step: string) => void;
  instructions: string;
  setInstructions: (value: string) => void;
}

export default function CheckoutAddress({ address, setAddress, setStep, instructions, setInstructions }: Props) {
  const { addresses, loading, saving, error, refresh, createAddress, updateAddress } = useAddresses();
  const { user } = useCustomerAuth();
  const emptyForm = (): AddressInput => ({label:"Home",fullName:user?.fullName || "",phone:user?.phone || "",addressLine1:"",addressLine2:"",city:"Accra",region:"Greater Accra",digitalAddress:"",landmark:"",country:"Ghana",isDefault:addresses.length===0});
  const [form, setForm] = useState<AddressInput>(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const closeForm = () => { if (!saving) { setShowForm(false); setEditingId(null); setFormError(""); } };
  const edit = (item: SavedAddress) => {
    const {label,fullName,phone,addressLine1,addressLine2,city,region,digitalAddress,landmark,country,isDefault} = item;
    setForm({label,fullName,phone,addressLine1,addressLine2,city,region,digitalAddress,landmark,country,isDefault});
    setEditingId(item._id); setFormError(""); setShowForm(true);
  };
  const handleChanges = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const target = event.target;
    setForm(previous => ({...previous,[target.name]:target instanceof HTMLInputElement && target.type==="checkbox" ? target.checked : target.value}));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (saving) return; setFormError("");
    try {
      if (editingId) await updateAddress(editingId,form);
      else {
        // Deliver to the address the shopper just added.
        const created = await createAddress(form);
        if (created) setAddress(created);
      }
      toast.success(editingId ? "Address updated" : "Address added");
      setShowForm(false); setEditingId(null);
    } catch (failure) { setFormError(errorMessage(failure, "Unable to save this address")); }
  };
  return <section className="checkout-panel checkout-address" aria-labelledby="delivery-address-heading">
    <div className="checkout-panel-heading"><MapPin aria-hidden="true" /><h2 id="delivery-address-heading">Delivery address</h2></div>
    <p className="checkout-panel-description">Choose where to receive your groceries.</p>
    {loading ? <p className="checkout-inline-status" role="status">Loading your saved addresses...</p> : error ? <div className="checkout-alert" role="alert"><p>{error}</p><button onClick={refresh}>Try again</button></div> : addresses.length ? <fieldset className="checkout-address-list"><legend className="sr-only">Choose a delivery address</legend>{addresses.map(item => {
      const selected = address?._id === item._id;
      const Icon = /work|office/i.test(item.label) ? BriefcaseBusiness : /home/i.test(item.label) ? House : MapPin;
      return <div key={item._id} className={`checkout-address-option${selected ? " is-selected" : ""}`}>
        <label><input type="radio" name="checkout-delivery-address" value={item._id} checked={selected} disabled={saving} onChange={() => setAddress(item)} /><Icon className="checkout-address-kind" aria-hidden="true" /><span className="checkout-address-details"><span className="checkout-address-label">{item.label}{item.isDefault && <span className="checkout-default">Default</span>}</span>{selected && <span>{item.fullName}</span>}<span>{item.addressLine1}{!selected && `, ${item.city}`}</span>{selected && <>{item.addressLine2 && <span>{item.addressLine2}</span>}<span>{item.city}, {item.region}</span>{item.digitalAddress && <span>{item.digitalAddress}</span>}</>}</span></label>
        <button type="button" disabled={saving} onClick={() => edit(item)} aria-label={`Edit ${item.label} address`} className="checkout-edit-address"><PencilLine aria-hidden="true" />Edit</button>
      </div>;
    })}</fieldset> : <p className="checkout-inline-status">Add a delivery address to continue.</p>}
    <button type="button" className="checkout-add-address" disabled={loading || saving || !!error} onClick={() => { setEditingId(null); setForm(emptyForm()); setFormError(""); setShowForm(true); }}><Plus size={21} aria-hidden="true" />Add a new address</button>
    <label className="checkout-instructions-label" htmlFor="checkout-instructions"><MessageSquare aria-hidden="true" /><span>Delivery instructions <span className="checkout-muted">(optional)</span></span></label>
    <textarea id="checkout-instructions" maxLength={500} rows={2} placeholder="Landmark, gate number or additional directions..." value={instructions} onChange={event => setInstructions(event.target.value)} />
    <button type="button" className="checkout-primary" disabled={loading || saving || !!error || !address} onClick={() => { setStep("payment"); window.scrollTo({top:0}); }}>Continue to payment <ArrowRight aria-hidden="true" /></button>
    {showForm && <AddressForm resetForm={closeForm} handleSubmit={submit} formData={form} editingId={editingId} handleChanges={handleChanges} saving={saving} error={formError} />}
  </section>;
}
