// 1-Click orders are saved before the customer's WhatsApp opens, so they carry no phone number.
// When the customer sends the prefilled message ("Order Reference: *#EC-1234*") to the shop's WhatsApp,
// the webhook copies the sender's number and WhatsApp name onto that order (and its lead).
import type { Lead, WhatsAppOrder } from "./catalog-data";

export function orderRefIn(text: string): string | null {
  const m = /Order Reference:\s*\*?#\s*([A-Z]{2}-[\w-]{2,20})/i.exec(text || "");
  return m ? m[1].toUpperCase() : null;
}

// 1-Click reference = EC-1234-XXXXXX: the random part makes it unguessable, so only the person who
// placed the order (whose WhatsApp got the prefilled message) can attach a number to it.
const CLAIMABLE = /^EC-\d{4}-[A-Z0-9]{6}$/;
export function oneClickOrderId(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint8Array(6));
  return `EC-${1000 + (r[0] * 256 + r[1]) % 9000}-${Array.from(r, (b) => abc[b % 32]).join("")}`;
}

const realPhone =(p: string) => (p || "").replace(/\D/g, "").length >= 9;
const isGuest = (n: string) => !n || /guest|walk-in/i.test(n);

// Fills only what is missing: a number already on the order is never replaced (someone else
// sending the same reference cannot take the order over). Returns null when nothing changed.
export function withContact(
  orders: WhatsAppOrder[], leads: Lead[], id: string, phone: string, name: string
): { orders: WhatsAppOrder[]; leads: Lead[]; order: WhatsAppOrder } | null {
  const digits = (phone || "").replace(/\D/g, "");
  const o = orders.find((x) => x.id.toUpperCase() === id.toUpperCase());
  if (!o || !CLAIMABLE.test(o.id) || o.status !== "New WhatsApp Lead" || digits.length < 9 || realPhone(o.customerPhone)) return null;
  const nm = (name || "").replace(/[\x00-\x1f\x7f]+/g, " ").trim().slice(0, 80);
  const order: WhatsAppOrder = {
    ...o,
    customerPhone: `+${digits}`,
    customerName: isGuest(o.customerName) && nm ? nm : o.customerName,
  };
  return {
    orders: orders.map((x) => (x === o ? order : x)),
    leads: leads.map((l) =>
      l.lastOrderId === o.id && !realPhone(l.customerPhone)
        ? { ...l, customerPhone: order.customerPhone, customerName: isGuest(l.customerName) ? order.customerName : l.customerName }
        : l
    ),
    order,
  };
}
