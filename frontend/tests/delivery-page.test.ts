/**
 * The rules of the admin delivery pages (src/pages/admin/lib/deliveryPage.ts): the address, what rows and events say,
 * which rider is suggested, and finding riders.
 */
import assert from "node:assert/strict";
import test from "node:test";
import type { PartnerRow, WaitingOrder } from "../src/frontApisRoute/delivery.ts";
import { applicationChecks, areasInUse, canReassign, daysWaiting, eventText, filtersFrom, findRiders, initials, isLate, loadsOf, paymentNote, riderState, successRate, suggestRiders, tabOf, waitingState } from "../src/pages/admin/lib/deliveryPage.ts";

const areas = ["Ashanti", "Greater Accra"];
const from = (query: string) => filtersFrom(new URLSearchParams(query), 20, areas);

test("the address opens a list, and values nobody offers are ignored", () => {
  assert.deepEqual(from(""), { view: "waiting", q: "", vendor: "", area: "", payment: "", days: "", page: 1, limit: 20 });
  assert.deepEqual(from("status=failed&q=ama&area=Ashanti&payment=collect&days=7&page=2&rows=50&vendor=000000000000000000000001"),
    { view: "failed", q: "ama", vendor: "000000000000000000000001", area: "Ashanti", payment: "collect", days: "7", page: 2, limit: 50 });
  assert.deepEqual(from("status=lost&area=Lagos&payment=x&days=9&vendor=1&page=-1&rows=3"), { view: "waiting", q: "", vendor: "", area: "", payment: "", days: "", page: 1, limit: 20 });
  assert.deepEqual([tabOf("open"), tabOf("closed"), tabOf("failed"), tabOf("delivered")], ["all", "all", "issues", "delivered"]);
});

test("a row says why the order waits, and whether money is still to collect", () => {
  const state = (fields: object) => waitingState({ status: "Packed", deliveryStatus: null, fulfilment: "delivery", ...fields } as never).label;
  assert.deepEqual([state({}), state({ status: "Confirmed" }), state({ deliveryStatus: "Failed Delivery" }), state({ deliveryStatus: "Declined" }), state({ deliveryStatus: "Failed Delivery", fulfilment: "pickup" })],
    ["Ready for Pickup", "Being packed", "Failed Delivery", "Rider declined", "Customer's rider"]);
  assert.deepEqual([paymentNote({ isPaid: false }), paymentNote({ isPaid: true, payment: { method: "cash" } }).label, paymentNote({ isPaid: true, payment: { method: "mobile-money" } }).label, paymentNote({ isPaid: true }).label],
    [{ label: "Collect at door", paid: false }, "Paid in cash", "Paid by MoMo", "Paid"]);
  assert.equal(canReassign({ active: true, order: { status: "Out for Delivery" } } as never), true);
  assert.equal(canReassign({ active: false, order: { status: "Packed" } } as never), false);
});

test("an event names the rider and says why it failed", () => {
  assert.deepEqual(eventText({ kind: "Failed Delivery", rider: "Kwame", note: "Customer unreachable" }), { verb: "failed", look: "bad", detail: "Kwame: Customer unreachable" });
  assert.equal(eventText({ kind: "Assigned", rider: "Kwame", note: "" }).detail, "To rider: Kwame");
  assert.equal(eventText({ kind: "Ready", rider: "", note: "" }).detail, "Ready for a rider");
});

const order = (_id: string, region: string, city = "Accra", extra: object = {}) => ({ _id, trip: null, fulfilment: "delivery", lastAttempt: null, shippingAddress: { region, city }, ...extra }) as unknown as WaitingOrder;
const rider = (_id: string, region: string, activeDeliveries = 0, extra: object = {}) => ({ _id, region, city: "Accra", activeDeliveries, atCashLimit: false, ...extra });

test("the parts of one checkout are one load, and the customer's own rider needs none of ours", () => {
  const loads = loadsOf([order("a", "Ashanti", "Kumasi", { trip: "t" }), order("b", "Ashanti", "Kumasi", { trip: "t" }), order("c", "Volta"), order("d", "Volta", "Ho", { fulfilment: "pickup" })]);
  assert.deepEqual(loads.map(({ key, orders }) => [key, orders.map(({ _id }) => _id)]), [["t", ["a", "b"]], ["c", ["c"]]]);
});

test("orders go to riders of the same area, shared out evenly", () => {
  const loads = loadsOf(["1", "2", "3", "4"].map((id) => order(id, "Greater Accra")));
  const chosen = suggestRiders(loads, [rider("busy", "Greater Accra", 3), rider("free", "Greater Accra"), rider("other", "Ashanti")]);
  assert.deepEqual(chosen, { 1: "free", 2: "free", 3: "free", 4: "busy" });
  assert.deepEqual(suggestRiders(loadsOf([order("5", "Volta")]), [rider("free", "Ashanti")]), {}, "nobody lives there");
});

test("never the rider who just failed the order or must hand in cash, and the same town first", () => {
  const failed = loadsOf([order("1", "Greater Accra", "Tema", { lastAttempt: { riderId: "kwame" } })]);
  assert.deepEqual(suggestRiders(failed, [rider("kwame", "Greater Accra"), rider("rich", "Greater Accra", 0, { atCashLimit: true })]), {});
  assert.deepEqual(suggestRiders(failed, [rider("accra", "Greater Accra"), rider("tema", "Greater Accra", 0, { city: "Tema" })]), { 1: "tema" });
});

const partner = (fields: object) => ({ fullName: "Kwame Asante", email: "k@x.test", phone: "+233 24 555 6677", city: "Accra", region: "Greater Accra", transportType: "motorbike", applicationStatus: "Approved", accountActivated: true,
  atCashLimit: false, activeDeliveries: 0, completedDeliveries: 0, failedDeliveries: 0, approvedAt: "2026-01-01", ...fields }) as PartnerRow;

test("a rider's state, and how often they reach the customer", () => {
  assert.deepEqual([{}, { activeDeliveries: 2 }, { activeDeliveries: 2, atCashLimit: true }, { accountActivated: false }, { applicationStatus: "Suspended", accountActivated: false }].map((fields) => riderState(partner(fields))),
    ["free", "carrying", "cash", "invited", "suspended"]);
  assert.equal(successRate(partner({ completedDeliveries: 9, failedDeliveries: 1 })), 90);
  assert.equal(successRate(partner({})), null);
});

test("riders are found by name, town or phone, however the number is typed, and sorted", () => {
  const list = [partner({}), partner({ fullName: "Esi Boateng", phone: "0201112223", city: "Kumasi", region: "Ashanti", completedDeliveries: 5 })];
  const none = { q: "", state: "", area: "", transport: "", sort: "" }, names = (filters: object) => findRiders(list, { ...none, ...filters }).map((row) => row.fullName);
  assert.deepEqual(names({}), ["Kwame Asante", "Esi Boateng"]);
  assert.deepEqual([names({ q: "0245556677" }), names({ q: "kumasi" }), names({ area: "Ashanti" }), names({ state: "carrying" })], [["Kwame Asante"], ["Esi Boateng"], ["Esi Boateng"], []]);
  assert.deepEqual(names({ sort: "delivered" }), ["Esi Boateng", "Kwame Asante"]);
});

test("areas with orders and no rider come first, and empty ones are left out", () => {
  assert.deepEqual(areasInUse([{ id: 1, waiting: 9, riders: 2 }, { id: 2, waiting: 0, riders: 0 }, { id: 3, waiting: 1, riders: 0 }, { id: 4, waiting: 0, riders: 3 }]).map(({ id }) => id), [3, 1, 4]);
});

test("an application is late after three days without an answer", () => {
  const now = Date.parse("2026-12-25T12:00:00Z"), row = (createdAt: string, applicationStatus = "Pending") => ({ createdAt, applicationStatus }) as never;
  assert.equal(daysWaiting("2026-12-20T12:00:00Z", now), 5);
  assert.deepEqual([isLate(row("2026-12-20T12:00:00Z"), now), isLate(row("2026-12-23T12:00:00Z"), now), isLate(row("2026-12-01T12:00:00Z", "Approved"), now)], [true, false, false]);
  assert.deepEqual([initials("Kwame Nana Asante"), initials("Esi"), initials("")], ["KA", "E", ""]);
});

test("an application's checks point out what is missing", () => {
  const person = { dateOfBirth: "2000-01-01", transportType: "motorbike", licenseNumber: "", vehicleRegistration: "M-1", digitalAddress: "GA-1", region: "Volta" } as const;
  const now = new Date("2026-12-25"), missing = (fields: object) => applicationChecks({ ...person, ...fields }, undefined, now).filter(({ fine }) => !fine).map(({ text }) => text);
  assert.deepEqual(missing({}), ["No driver's licence given"]);
  assert.deepEqual(missing({ transportType: "bicycle", vehicleRegistration: "" }), [], "a bicycle needs no licence");
  assert.deepEqual(missing({ dateOfBirth: "2008-12-26", licenseNumber: "x" }), ["Younger than 18"], "18 tomorrow");
  assert.equal(applicationChecks(person, { waiting: 2, riders: 0 }, now).at(-1)!.text, "Nobody delivers in Volta yet, and 2 orders wait there");
});
