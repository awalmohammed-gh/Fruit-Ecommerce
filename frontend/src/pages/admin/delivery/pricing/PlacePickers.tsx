/**
 * The two pickers of a route. Module: pages/admin/delivery/pricing; used by the route form and the calculator.
 * PickupPicker: one shop (GreenFarm's store first), or every shop in a region. AreaPicker: a whole region, or one town in it.
 * Both are real selects, so phones and keyboards use their own list. Values: lib/deliveryPricing.ts pickupValue, areaValue.
 */
import { useId, type ReactNode } from "react";
import { MapPinIcon, StoreIcon, type LucideIcon } from "lucide-react";
import type { DeliveryPrices } from "../../../../frontApisRoute/deliveryRates";
import { areaValue, pickupValue } from "../../lib/deliveryPricing";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./pricing.module.css";

interface PickerProps { label: string; prices: DeliveryPrices; value: string; disabled?: boolean; onChange: (value: string) => void }

function Picker({ label, icon: Icon, value, disabled, onChange, children }: Omit<PickerProps, "prices"> & { icon: LucideIcon; children: ReactNode }) {
  const id = useId();
  return (
    <div className={ui.field}>
      <label className={ui.label} htmlFor={id}>{label}</label>
      <div className={styles.picker}>
        <Icon aria-hidden="true" />
        <select id={id} className={ui.select} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{children}</select>
      </div>
    </div>
  );
}

export function PickupPicker({ prices, ...picker }: PickerProps) {
  return (
    <Picker {...picker} icon={StoreIcon}>
      <optgroup label="One shop">{prices.sellers.map((shop) => <option key={shop._id} value={pickupValue({ seller: shop._id })}>{shop.name}</option>)}</optgroup>
      <optgroup label="Every shop in a region">{prices.regions.map((region) => <option key={region} value={pickupValue({ fromRegion: region })}>Every shop in {region}</option>)}</optgroup>
    </Picker>
  );
}

export function AreaPicker({ prices, ...picker }: PickerProps) {
  return (
    <Picker {...picker} icon={MapPinIcon}>
      {prices.regions.map((region) => (
        <optgroup key={region} label={region}>
          <option value={areaValue({ toRegion: region, town: "" })}>All of {region}</option>
          {prices.towns[region]?.map((town) => <option key={town} value={areaValue({ toRegion: region, town })}>{town}</option>)}
        </optgroup>
      ))}
    </Picker>
  );
}
