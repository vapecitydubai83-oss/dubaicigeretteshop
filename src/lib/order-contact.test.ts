// run: node src/lib/order-contact.test.ts
import assert from "node:assert/strict";
import { orderRefIn, withContact } from "./order-contact.ts";

assert.equal(orderRefIn("Hello!\nOrder Reference: *#EC-9123*\n• Product: x"), "EC-9123");
assert.equal(orderRefIn("order reference: #ec-1234-567"), "EC-1234-567");
assert.equal(orderRefIn("my order is EC-9123"), null);
assert.equal(orderRefIn(""), null);

const base = { createdAt: "", deliveryArea: "", addressNote: "", paymentMethod: "Cash on Delivery", items: [], subtotal: 0, deliveryFee: 0, total: 0, status: "New WhatsApp Lead", source: "Express 1-Click" } as const;
const orders = [
  { ...base, id: "EC-1", customerName: "WhatsApp Express Guest", customerPhone: "Via WhatsApp Concierge" },
  { ...base, id: "EC-2", customerName: "Sara", customerPhone: "+971 50 111 2222" },
];
const leads = [{ id: "LE-1", createdAt: "", customerName: "WhatsApp Express Guest", customerPhone: "Chat on WhatsApp", deliveryArea: "", lastOrderId: "EC-1", totalOrders: 1, totalSpent: 0, lastProductInterest: "", source: "Express 1-Click" as const }];

const r = withContact(orders, leads, "ec-1", "971501234567", "Ahmed");
assert.ok(r);
assert.equal(r.order.customerPhone, "+971501234567");
assert.equal(r.order.customerName, "Ahmed");
assert.equal(r.orders[1], orders[1]); // others untouched
assert.equal(r.leads[0].customerPhone, "+971501234567");
assert.equal(r.leads[0].customerName, "Ahmed");
assert.equal(withContact(orders, leads, "EC-2", "971509999999", "X"), null); // never replaces a number
assert.equal(withContact(orders, leads, "EC-9", "971509999999", "X"), null); // unknown order
assert.equal(withContact(orders, leads, "EC-1", "", "X"), null); // number hidden (@lid)
assert.equal(withContact(orders, leads, "EC-1", "971501234567", "")!.order.customerName, "WhatsApp Express Guest");
console.log("order-contact ok");
