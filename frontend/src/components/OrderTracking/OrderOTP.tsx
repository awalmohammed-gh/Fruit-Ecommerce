/**
 * OrderOTP: the customer's delivery (or pickup) code on the order tracking page, given to the rider at the door.
 * It says the order of things at the door (check, pay, code last) and where to pay by mobile money, when GreenFarm
 * takes it (order.payTo). Module: components/OrderTracking. Props: order. The server only includes the code while a partner is on the way, or
 * while the customer's own rider is due to collect, so nothing shows otherwise.
 */
import { KeyRoundIcon } from 'lucide-react'
import type { Order } from '../../types'
import { payIn } from '../../utils/doorPayment'

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" })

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
                        {pickup ? `Give this code and order #${order.number} to your rider. GreenFarm hands the order over only when they match.` : "Give this code only after you have checked your items and paid."}
                    </p>
                </div>
            </div>
            {!pickup && <ol className="list-decimal pl-5 mb-4 space-y-1 text-ui-body text-white/90">
                <li>Check your items while the rider waits.</li>
                <li>Pay {money(order.total)} {payIn(!!order.payTo)}.{order.payTo && <> For mobile money, pay GreenFarm's number, not the rider's: <strong className="text-white">{order.payTo.network} <span className="whitespace-nowrap">{order.payTo.number}</span>, {order.payTo.name}</strong>.</>}</li>
                <li>Give the rider this code. Something wrong? Keep the code and tell the rider.</li>
            </ol>}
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
