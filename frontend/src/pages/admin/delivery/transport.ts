/** The picture of each means of transport. Module: pages/admin/delivery (rider cards, applicants). */
import { BikeIcon, CarIcon, MotorbikeIcon, PackageIcon, VanIcon, type LucideIcon } from "lucide-react";
import type { TransportType } from "../../../types";

export const TRANSPORT_ICON: Record<TransportType, LucideIcon> = { motorbike: MotorbikeIcon, bicycle: BikeIcon, car: CarIcon, van: VanIcon, other: PackageIcon };
