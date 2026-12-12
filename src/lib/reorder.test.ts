// run: node src/lib/reorder.test.ts
import assert from "node:assert/strict";
import { nextSlot, dueCustomers, firstName, orderTime, phoneKey, reminderText, replyKind, sentToday, SIGN, type ROStore } from "./reorder.ts";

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
const store = (): ROStore => ({ sent: {}, stop: {}, listDay: "", newItemId: "maz", queue: [], lastSendAt: 0 });

const orders = [
  o("A", "0501110001", 12, "marl"), // cartons, 12 days: due
  o("B", "0501110002", 12, "vape"), // vape, 12 days: not yet (21)
  o("C", "0501110003", 25, "vape"), // vape, 25 days: due
  o("D", "0501110004", 90, "marl"), // too old
  o("E", "0501110005", 12, "marl", "Cancelled"), // not delivered
  o("F1", "0501110006", 20, "marl"), o("F2", "+971501110006", 2, "marl"), // ordered again 2 days ago: not due
];
let due = dueCustomers(orders, products, store(), now);
assert.deepEqual(due.map((d) => d.order.id).sort(), ["A", "C"]);

const s = store();
s.stop["971501110001"] = now;
s.sent["971501110003"] = { at: now - 40 * DAY, orderId: "C" }; // already reminded about this order
assert.equal(dueCustomers(orders, products, s, now).length, 0);

due = dueCustomers(orders, products, store(), now);
const cart = reminderText(due.find((d) => d.order.id === "A")!, products, store());
assert.ok(cart.startsWith("هلا Sara 👋") && cart.includes("180 درهم") && cart.includes("AED 180") && cart.endsWith(SIGN) && cart.includes("STOP"));
const vapeMsg = reminderText(due.find((d) => d.order.id === "C")!, products, store());
assert.ok(vapeMsg.includes("Mazaya Cloud Aura") && vapeMsg.includes("AED 55") && vapeMsg.includes("2 flavours") && vapeMsg.includes("رد بـ 1"));
assert.ok(!reminderText(due.find((d) => d.order.id === "C")!, products, { ...store(), newItemId: "" }).includes("Mazaya"));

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
console.log("reorder: all checks passed");
