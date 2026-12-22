/**
 * OrderOTP: the customer's delivery (or pickup) code on the order tracking page, given to the rider at the door.
 * It says the order of things at the door (check the items, give the code, then pay: the rider checks the code before
 * taking any money) and where to pay by mobile money, when GreenFarm
 * takes it (order.payTo), with a button that copies the number. Module: components/OrderTracking. Props: order.
 * The server only includes the code while a partner is on the way, or while the customer's own rider is due to collect, so nothing shows otherwise.
 * An order travelling with other sellers' parts of the same checkout shares their code and is paid once (dueAtDoor).
 */
import { CopyIcon, KeyRoundIcon } from 'lucide-react'
import toast from '../toast/toast'
import type { Order } from '../../types'
import { dueAtDoor, payIn } from '../../utils/doorPayment'

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" })

/** Copies the mobile money number for the customer's mobile money app. Without clipboard access, they read it. */
const CopyNumber = ({ number }: { number: string }) => (
    <button type="button" className="mt-2 mb-1 min-h-11 px-4 rounded-xl bg-white text-app-green text-ui-button font-semibold flex items-center gap-2"
        onClick={() => { void Promise.resolve().then(() => navigator.clipboard.writeText(number.replace(/\s/g, ""))).then(() => toast.success("Number copied"), () => toast.error("Couldn't copy. Please type the number.")); }}>
        <CopyIcon className="size-4" aria-hidden="true" />Copy the number
    </button>
)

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
                        {pickup ? `Give this code and order #${order.number} to your rider. GreenFarm hands the order over only when they match.` : "Give this code to your rider after you have checked your items, then pay."}
                    </p>
                </div>
            </div>
            {!pickup && <ol className="list-decimal pl-5 mb-4 space-y-1 text-ui-body text-white/90">
                <li>Check your items while the rider waits.</li>
                <li>Give the rider this code. Something wrong? Keep the code and tell the rider.</li>
                {order.isPaid ? <li>Paid. Don't pay the rider anything.</li>
                : order.momo?.online ? <li>Pay {money(dueAtDoor(order))} in cash, or by mobile money: the rider sends a request to your phone and you approve it with your PIN.</li>
                : <li>Pay {money(dueAtDoor(order))} {payIn(!!order.payTo)}.{order.payTo && <> For mobile money, pay GreenFarm's number, not the rider's: <strong className="text-white">{order.payTo.network} <span className="whitespace-nowrap">{order.payTo.number}</span>, {order.payTo.name}</strong>. <CopyNumber number={order.payTo.number} /></>}</li>}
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
