// run: node src/lib/reorder.test.ts
import assert from "node:assert/strict";
import { reminderStats, nextSlot, usualGap, dueCustomers, firstName, orderTime, phoneKey, reminderText, replyKind, sentToday, SIGN, type ROStore } from "./reorder.ts";

const DAY = 86400000;
const now = Date.UTC(2026, 11, 12, 8, 0); // 12 Dec 2026 12:00 Dubai
assert.equal(phoneKey("+971 50 111 2222"), "971501112222");
assert.equal(phoneKey("0501112222"), "971501112222");
assert.equal(phoneKey("Via WhatsApp Concierge"), "");
assert.equal(orderTime({ id: "a", status: "", customerName: "", customerPhone: "", items: [], createdAt: "01/12/2026, 1:33:07 PM" }), Date.UTC(2026, 11, 1, 9, 33, 7));

const products = {
  marl: { id: "marl", title: "Marlboro Red", category: "cigarettes", cartonPrice: 180 },
  vape: { id: "vape", title: "Fummo Nova 50000 Puffs Disposable Vape", category: "vapes", cartonPrice: 50 },
  maz: { id: "maz", title: "Mazaya Cloud Aura 50000 Puffs Disposable Vape", category: "vapes", cartonPrice: 55, flavorOptions: ["a", "b"] },
};
const o = (id: string, phone: string, daysAgo: number, pid: string, status = "Delivered") =>
  ({ id, status, customerName: "Sara Khan", customerPhone: phone, placedAt: now - daysAgo * DAY, items: [{ productId: pid, title: "", quantity: 1 }] });
const store = (): ROStore => ({ sent: {}, stop: {}, listDay: "", newItemId: "maz", queue: [], lastSendAt: 0, replied: {}, statsWeek: "" });

assert.equal(usualGap([now]), 7);
assert.equal(usualGap([now - 20 * DAY, now - 10 * DAY, now]), 10);
assert.equal(usualGap([now - 2 * DAY, now - DAY, now]), 5); // daily buyer: never under 5 days
assert.equal(usualGap([now - 200 * DAY, now]), 45);

const orders = [
  o("A", "0501110001", 8, "marl"), // one order, 8 days: due (7)
  o("B", "0501110002", 5, "vape"), // one order, 5 days: not yet
  o("C1", "0501110003", 40, "vape"), o("C2", "0501110003", 20, "vape"), o("C3", "0501110003", 15, "vape"), // repeat buyer, gaps 20 and 5
  o("D", "0501110004", 90, "marl"), // too old
  o("E", "0501110005", 12, "marl", "Cancelled"), // not delivered
  o("F1", "0501110006", 20, "marl"), o("F2", "+971501110006", 2, "marl"), // ordered again 2 days ago: not due
  o("G1", "0501110007", 30, "marl"), o("G2", "0501110007", 20, "marl"), o("G3", "0501110007", 10, "marl"), // every 10 days, last 10 days ago: due
];
let due = dueCustomers(orders, products, store(), now);
// C: gaps 20 and 5 -> median (upper) 20; last order 15 days ago -> not yet due
assert.deepEqual(due.map((d) => d.order.id).sort(), ["A", "G3"]);
assert.equal(due.find((d) => d.order.id === "G3")!.every, 10);
assert.equal(due.find((d) => d.order.id === "G3")!.orders, 3);

const s = store();
s.stop["971501110001"] = now;
s.sent["971501110007"] = { at: now - 3 * DAY, orderId: "G2" }; // reminded 3 days ago: not again within a week
assert.equal(dueCustomers(orders, products, s, now).length, 0);
s.sent["971501110007"] = { at: now - 9 * DAY, orderId: "G3" }; // already reminded about this order
assert.equal(dueCustomers(orders, products, s, now).length, 0);

due = dueCustomers([...orders, o("H", "0501110008", 25, "vape")], products, store(), now);
const cart = reminderText(due.find((d) => d.order.id === "A")!, products, store());
assert.ok(cart.startsWith("هلا Sara 👋") && cart.includes("180 درهم") && cart.includes("AED 180") && cart.endsWith(SIGN) && cart.includes("STOP"));
const vapeMsg = reminderText(due.find((d) => d.order.id === "H")!, products, store());
assert.ok(vapeMsg.includes("Mazaya Cloud Aura") && vapeMsg.includes("AED 55") && vapeMsg.includes("2 flavours") && vapeMsg.includes("رد بـ 1"));
assert.ok(!reminderText(due.find((d) => d.order.id === "H")!, products, { ...store(), newItemId: "" }).includes("Mazaya"));

assert.equal(firstName("WhatsApp Express Guest"), "");
assert.equal(firstName("Ali *bold*\nnew line"), "Ali");
assert.equal(replyKind(" STOP "), "stop");
assert.equal(replyKind("وقف"), "stop");
assert.equal(replyKind("١"), "same");
assert.equal(replyKind("2"), "new");
assert.equal(replyKind("1 carton marlboro"), null);
assert.equal(sentToday({ ...store(), sent: { a: { at: now - 3600000, orderId: "x" }, b: { at: now - DAY, orderId: "y" } } }, now), 1);
const H = 3600000;
assert.equal(nextSlot(0, now), now); // 12:00 Dubai, nothing sent: now
assert.equal(nextSlot(now - 20 * 60000, now), now + 40 * 60000); // last one 20 min ago: wait to the full hour
const late = Date.UTC(2026, 11, 12, 16, 30); // 20:30 Dubai -> +1 h = 21:30 is outside: next day 10:00
assert.equal(nextSlot(late, late), Date.UTC(2026, 11, 13, 6, 0));
assert.equal(nextSlot(0, Date.UTC(2026, 11, 12, 2, 0)), Date.UTC(2026, 11, 12, 6, 0)); // 06:00 Dubai -> 10:00
assert.equal(nextSlot(now, now + 3 * H), now + 3 * H);
const st2 = { ...store(), sent: { "971501110001": { at: now - 3 * DAY, orderId: "A" }, "971501110002": { at: now - 2 * DAY, orderId: "B" }, "971501110009": { at: now - 20 * DAY, orderId: "Z" } }, replied: { "971501110001": now - 3 * DAY + H } };
const later = [{ ...o("A2", "0501110001", 1, "marl"), total: 180 }, { ...o("B2", "0501110002", 1, "marl", "Cancelled"), total: 99 }];
assert.deepEqual(reminderStats([...orders, ...later], st2, now), { sent: 2, replied: 1, ordered: 1, revenue: 180 });
console.log("reorder: all checks passed");
