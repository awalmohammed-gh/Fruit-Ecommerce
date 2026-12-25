/** The choices of the Area and Transport filters. Module: pages/admin/delivery, used by all three delivery pages. */
import { ghanaRegions } from "../../../frontApisRoute/addresses";
import { TRANSPORT_LABEL } from "../../../utils/delivery";

export const AREAS = [{ value: "", label: "All Areas" }, ...ghanaRegions.map((region) => ({ value: region, label: region }))];
export const TRANSPORTS = [{ value: "", label: "Any transport" }, ...Object.entries(TRANSPORT_LABEL).map(([value, label]) => ({ value, label }))];
