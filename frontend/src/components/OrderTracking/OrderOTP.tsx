/**
 * OrderOTP: the customer's delivery (or pickup) code on the order tracking page, given to the rider at the door.
 * Module: components/OrderTracking. Props: order. The server only includes the code while a partner is on the way, or
 * while the customer's own rider is due to collect, so nothing shows otherwise.
 */
import { KeyRoundIcon } from 'lucide-react'
import type { Order } from '../../types'

// The server only includes the code while a partner is on the way, or while the customer's own rider is due to collect.
export const OrderOTP = ({ order }: { order: Order }) => {
    if (!order.deliveryOtp) return null;
    const pickup = order.fulfilment === "pickup";
    return (
        <div className="bg-linear-to-r from-app-green to-app-green-light rounded-2xl p-6 text-white">
            <div className="flex items-center gap-3 mb-3">
                <div className="size-10 rounded-full bg-white/15 flex-center">
                    <KeyRoundIcon className="size-5" />
                </div>
                <div>
                    <h3 className="font-semibold">{pickup ? "Pickup code" : "Delivery OTP"}</h3>
                    <p className="text-ui-caption text-white/70">
                        {pickup ? `Give this code and order #${order.number} to your rider. GreenFarm hands the order over only when they match.` : "Share this with your delivery partner"}
                    </p>
                </div>
            </div>
            <div className="flex gap-2 mt-2">
                {order.deliveryOtp.split("").map((digit, i) => (
                    <div key={i} className="w-11 h-13 rounded-xl bg-white/15 flex-center text-ui-stat font-mono font-bold tracking-wider">
                        {digit}
                    </div>
                ))}
            </div>
        </div>
    )
}
