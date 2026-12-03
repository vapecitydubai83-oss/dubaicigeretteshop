// run: node src/lib/order-contact.test.ts
import assert from "node:assert/strict";
import { oneClickOrderId, orderRefIn, withContact } from "./order-contact.ts";

assert.equal(orderRefIn("Hello!\nOrder Reference: *#EC-9123*\n• Product: x"), "EC-9123");
assert.equal(orderRefIn("order reference: #ec-1234-567"), "EC-1234-567");
assert.equal(orderRefIn("my order is EC-9123"), null);
assert.equal(orderRefIn(""), null);

const base = { createdAt: "", deliveryArea: "", addressNote: "", paymentMethod: "Cash on Delivery", items: [], subtotal: 0, deliveryFee: 0, total: 0, status: "New WhatsApp Lead", source: "Express 1-Click" } as const;
const orders = [
  { ...base, id: "EC-1234-AB12CD", customerName: "WhatsApp Express Guest", customerPhone: "Via WhatsApp Concierge" },
  { ...base, id: "EC-2", customerName: "Sara", customerPhone: "+971 50 111 2222" },
];
const leads = [{ id: "LE-1", createdAt: "", customerName: "WhatsApp Express Guest", customerPhone: "Chat on WhatsApp", deliveryArea: "", lastOrderId: "EC-1234-AB12CD", totalOrders: 1, totalSpent: 0, lastProductInterest: "", source: "Express 1-Click" as const }];

const r = withContact(orders, leads, "ec-1234-ab12cd", "971501234567", "Ahmed");
assert.ok(r);
assert.equal(r.order.customerPhone, "+971501234567");
assert.equal(r.order.customerName, "Ahmed");
assert.equal(r.orders[1], orders[1]); // others untouched
assert.equal(r.leads[0].customerPhone, "+971501234567");
assert.equal(r.leads[0].customerName, "Ahmed");
assert.equal(withContact(orders, leads, "EC-2", "971509999999", "X"), null); // never replaces a number
assert.equal(withContact(orders, leads, "EC-9", "971509999999", "X"), null); // unknown order
assert.equal(withContact(orders, leads, "EC-1234-AB12CD", "", "X"), null); // number hidden (@lid)
assert.equal(withContact(orders, leads, "EC-1234-AB12CD", "971501234567", "")!.order.customerName, "WhatsApp Express Guest");
// old guessable ids and orders staff already handled cannot be claimed
const old = [{ ...orders[0], id: "EC-9001" }, { ...orders[0], status: "Confirmed" as const }];
assert.equal(withContact(old, [], "EC-9001", "971501234567", "X"), null);
assert.equal(withContact(old, [], "EC-1234-AB12CD", "971501234567", "X"), null);
for (let i = 0; i < 200; i++) assert.match(oneClickOrderId(), /^EC-\d{4}-[A-Z0-9]{6}$/);
assert.equal(orderRefIn(`Order Reference: *#${"EC-5555-ZZ23AB"}*`), "EC-5555-ZZ23AB");
console.log("order-contact ok");

// Google review line: only Google links reach customer messages (PLAN 74x2)
import { googleReviewLine } from "./catalog-data.ts";
assert.equal(googleReviewLine(""), "");
assert.equal(googleReviewLine(undefined), "");
assert.equal(googleReviewLine("https://evil.example/x"), "");
assert.equal(googleReviewLine("http://g.page/r/abc/review"), "");
assert.match(googleReviewLine("https://g.page/r/abc/review"), /Google review.*https:\/\/g\.page\/r\/abc\/review$/);
assert.match(googleReviewLine("https://search.google.com/local/writereview?placeid=X"), /placeid=X$/);
console.log("google review line ok");
