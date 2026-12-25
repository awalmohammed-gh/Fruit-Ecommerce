/**
 * The order's progress on the tracking page (/my-orders/:id): one step per status from "Order Placed" to "Delivered"
 * (or "Collected" when the customer's own rider picks it up), each with its time from the order's status history.
 * A cancelled order shows only the steps it reached, then a red "Cancelled" step with when and why, instead of a full
 * row of unreached steps. A finished order (delivered or cancelled) has no pulsing "Current" step.
 * After a failed or declined delivery the order is back at "Packed" and says another attempt is being arranged; the
 * later steps are empty again, and a step reached twice shows its latest time.
 * A pre-order starts at "Pre-ordered" instead of "Order Placed", and is confirmed when its goods arrive.
 * Props: order. Not reusable outside order tracking.
 */
import { type LucideIcon,
  ClockIcon,
  CheckIcon,
  TruckIcon,
  PackageIcon,
  CircleIcon,
  XIcon,
} from "lucide-react";
import type { Order } from "../../types";

/**
 * Timeline for one order.
 * @param order - The customer's order, with its status history.
 */
export const OrderTimeLine = ({ order }: { order: Order }) => {
  // The customer's own rider collects from the store: no GreenFarm rider steps.
  const pickup = order.fulfilment === "pickup";
  const fullPath = [order.preorder ? "Pre-ordered" : "Order Placed", "Confirmed", "Packed", ...(pickup ? [] : ["Assigned", "Out for Delivery"]), "Delivered"];
  const cancelled = order.status === "Cancelled";
  // A cancelled order never reaches the later steps: show the ones it did reach, then the cancellation.
  const reached = fullPath.filter((status, i) => i === 0 || order.statusHistory?.some((h) => h.status === status));
  const allStatuses = cancelled ? [...reached, "Cancelled"] : fullPath;
  const label = (status: string) => (pickup && status === "Delivered" ? "Collected" : status);
  const currentIdx = allStatuses.indexOf(order.status);
  // Delivered and cancelled orders are finished: nothing is "current" any more.
  const finished = cancelled || order.status === "Delivered";

  // The last attempt failed or the rider declined, and nobody has it now.
  const nextAttempt = order.status === "Packed" && (order.deliveryStatus === "Failed Delivery" || order.deliveryStatus === "Declined");

  const statusIcons: Record<string, LucideIcon> = {
    "Pre-ordered": ClockIcon,
    "Order Placed": ClockIcon,
    Confirmed: CheckIcon,
    Assigned: TruckIcon,
    Packed: PackageIcon,
    "Out for Delivery": TruckIcon,
    Delivered: CheckIcon,
    Cancelled: XIcon,
  };

  const getStatusMessage = (status: string) => {
    switch (status) {
      case "Pre-ordered":
        return "Your place is kept until the goods arrive";
      case "Order Placed":
        return "Your order has been placed successfully";
      case "Confirmed":
        return order.preorder ? "Your goods have arrived and your order is confirmed" : "Your order has been confirmed by the seller";
      case "Packed":
        if (nextAttempt) return "GreenFarm is arranging another delivery attempt";
        return pickup ? "Your items are packed and ready for your rider" : "Your items are packed and ready for delivery";
      case "Assigned":
        return "A delivery partner has been assigned";
      case "Out for Delivery":
        return "Your order is on the way!";
      case "Delivered":
        return pickup ? "Your rider collected your order" : "Your order has been delivered";
      case "Cancelled":
        // A seller's reason for a pre-order is the end of a sentence (backend config/preorderPolicy.ts).
        return `${order.preorder && order.cancelCode === "seller" ? `The seller cancelled: ${order.cancelReason}` : order.cancelReason || "This order was cancelled"}. Nothing is due.`;
      default:
        return "";
    }
  };

  return (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-app-border/50 hover:shadow-md transition-all duration-300">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-ui-section text-gray-800 flex items-center gap-2">
          <span className="w-1 h-6 bg-app-orange rounded-full"></span>
          {pickup ? "Order Progress" : "Delivery Progress"}
        </h2>
        {cancelled ? (
          <span className="text-ui-caption font-semibold text-red-700">Cancelled</span>
        ) : (
          <span className="text-ui-caption text-app-text-light">
            {currentIdx + 1} of {allStatuses.length} steps
          </span>
        )}
      </div>

      <div className="space-y-0">
        {allStatuses.map((status, i) => {
          const Icon = statusIcons[status] || PackageIcon;
          const isCompleted = i <= currentIdx;
          const isCurrent = i === currentIdx && !finished;
          const isCancelStep = status === "Cancelled";

          const historyEntry = isCompleted ? order.statusHistory?.filter((h) => h.status === status).at(-1) : undefined;

          return (
            <div key={status} className="flex gap-4 group">
              {/* Icon Column */}
              <div className="flex flex-col items-center">
                <div
                  className={`
                                    size-10 rounded-full flex items-center justify-center shrink-0 
                                    transition-all duration-300
                                    ${
                                      isCancelStep
                                        ? "bg-red-600 text-white shadow-md"
                                        : isCompleted
                                        ? "bg-app-green text-white shadow-md"
                                        : "bg-app-cream text-app-text-light border-2 border-app-border/50"
                                    }
                                    ${isCurrent ? "ring-4 ring-app-green/30 scale-110" : ""}
                                    ${!isCompleted && !isCurrent ? "group-hover:border-app-green/30" : ""}
                                `}
                >
                  {isCurrent ? (
                    <div className="relative">
                      <Icon className="size-4" />
                      <div className="absolute -top-1 -right-1 w-3 h-3 bg-white rounded-full animate-ping opacity-75"></div>
                    </div>
                  ) : (
                    <Icon className="size-4" />
                  )}
                </div>
                {i < allStatuses.length - 1 && (
                  <div
                    className={`
                                        w-0.5 h-14 
                                        transition-all duration-500
                                        ${i < currentIdx ? "bg-app-green" : "bg-app-border"}
                                        ${isCurrent ? "bg-gradient-to-b from-app-green to-app-border" : ""}
                                    `}
                  />
                )}
              </div>

              {/* Content Column */}
              <div
                className={`pb-7 flex-1 ${i === allStatuses.length - 1 ? "pb-0" : ""}`}
              >
                <div className="flex items-center gap-2">
                  <p
                    className={`
 text-ui-body font-semibold
 transition-colors duration-300
 ${isCompleted ? "text-gray-800" : "text-app-text-light"}
                                    `}
                  >
                    {label(status)}
                  </p>
                  {isCurrent && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-ui-caption font-bold bg-app-orange-dark text-white rounded-full animate-pulse">
                      <CircleIcon className="size-2 fill-white" />
                      Current
                    </span>
                  )}
                  {isCompleted && !isCurrent && !isCancelStep && (
                    <span className="inline-flex items-center gap-0.5 text-ui-caption text-green-600 font-medium">
                      <CheckIcon className="size-3" />
                      Done
                    </span>
                  )}
                </div>

                {/* Status message */}
                {isCompleted && (
                  <p className={`text-ui-caption mt-0.5 ${isCancelStep ? "text-red-700" : "text-app-text-light"}`}>
                    {getStatusMessage(status)}
                  </p>
                )}

                {/* Timestamp */}
                {historyEntry && (
                  <div className="flex items-center gap-1 mt-1">
                    <ClockIcon className="size-3 text-app-text-light" />
                    <p className="text-ui-caption text-app-text-light">
                      {new Date(historyEntry.timestamp).toLocaleString(
                        "en-GH",
                        {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        },
                      )}
                    </p>
                  </div>
                )}

                {/* Progress bar for current step */}
                {isCurrent && i < allStatuses.length - 1 && (
                  <div className="mt-2 w-full max-w-[200px]">
                    <div className="h-1 bg-app-cream rounded-full overflow-hidden">
                      <div
                        className="h-full bg-app-orange rounded-full animate-progress"
                        style={{ width: "60%" }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
