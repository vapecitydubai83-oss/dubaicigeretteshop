// Reorder reminders on WhatsApp (owner 2026-12-12, PLAN 74z): delivered buyers get ONE message when their last
// order should be running out, in Gulf Arabic + English. Pure logic here (tested by reorder.test.ts);
// sending, stores and Telegram are in reorder-run.ts. Nothing goes out unless the owner taps Send in Telegram.

export interface ROItem { productId: string; title: string; quantity: number; flavor?: string }
export interface ROOrder { id: string; status: string; total?: number; customerName: string; customerPhone: string; placedAt?: number; createdAt?: string; items: ROItem[] }
export interface ROProduct { id: string; title: string; category: string; cartonPrice: number; inStock?: boolean; flavorOptions?: string[] }
export interface ROStore {
  sent: Record<string, { at: number; orderId: string; failed?: boolean }>; // phone -> last reminder (failed = WhatsApp refused it)
  stop: Record<string, number>; // phone -> when they said STOP (never message again)
  listDay: string; // Dubai day the due list last went to Telegram
  newItemId: string; // product offered to vape buyers as "new" (message 2); "" = none
  queue: { phone: string; at: number }[]; // Send taps waiting for their slot
  lastSendAt: number;
  replied: Record<string, number>; // phone -> when they answered 1/2 to a reminder
  statsWeek: string; // Dubai day the weekly summary last went out
}
export interface Due { phone: string; name: string; order: ROOrder; days: number; vape: boolean; orders: number; every: number }

const DAY = 86400000;
// owner 2026-12-12: "1 week after the order, or how frequent the customer ordered us previously"
export const FIRST_DAYS = 7; // one delivered order so far: remind 7 days after it
export const MIN_EVERY = 5; // repeat buyers: their usual gap between orders, kept within 5..45 days
export const MAX_EVERY = 45;
export const MAX_AGE_DAYS = 60; // older buyers are not chased
export const GAP_DAYS = 7; // never two reminders to one customer within a week; also only one per order
export const DAY_MAX = 20; // reminders sent per Dubai day
export const SIGN = "— Dubai Cigerette Shop";
// owner 2026-12-12: "send slowly ... one WhatsApp chat in 1 hour": one reminder per hour, only 10:00-21:00 Dubai
export const GAP_MS = 3600000;
export const SEND_FROM = 10;
export const SEND_TO = 21;

// earliest time a reminder may go out: an hour after the previous one, inside the daily window
export function nextSlot(prev: number, now: number): number {
  let t = Math.max(now, prev + GAP_MS);
  const h = new Date(t + 4 * 3600000).getUTCHours();
  if (h >= SEND_TO || h < SEND_FROM) {
    const d = new Date(t + 4 * 3600000);
    if (h >= SEND_TO) d.setUTCDate(d.getUTCDate() + 1);
    t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), SEND_FROM) - 4 * 3600000;
  }
  return t;
}

// UAE numbers in any spelling -> 9715XXXXXXXX; anything else -> its digits ("" when too short)
export function phoneKey(raw: string): string {
  let d = (raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^05\d{8}$/.test(d)) d = "971" + d.slice(1);
  if (/^5\d{8}$/.test(d)) d = "971" + d;
  return d.length >= 9 && d.length <= 15 ? d : "";
}

// createdAt is "dd/mm/yyyy, h:mm:ss AM" (en-GB, Dubai time) on old orders without placedAt
export function orderTime(o: ROOrder): number {
  if (typeof o.placedAt === "number") return o.placedAt;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?/i.exec(o.createdAt || "");
  if (!m) return 0;
  let h = +m[4] % 12;
  if (/pm/i.test(m[7] || "")) h += 12;
  else if (!m[7]) h = +m[4];
  return Date.UTC(+m[3], +m[2] - 1, +m[1], h, +m[5], +(m[6] || 0)) - 4 * 3600000;
}

export const dubaiDay = (now: number) => new Date(now + 4 * 3600000).toISOString().slice(0, 10);

// a customer's usual reorder gap in days: median gap between their delivered orders (orders on the same day count once)
export function usualGap(times: number[]): number {
  const t = Array.from(new Set(times.map((x) => Math.floor(x / DAY)))).sort((a, b) => a - b);
  if (t.length < 2) return FIRST_DAYS;
  const gaps = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)];
  return Math.min(MAX_EVERY, Math.max(MIN_EVERY, mid));
}

export function dueCustomers(orders: ROOrder[], products: Record<string, ROProduct>, s: ROStore, now: number): Due[] {
  const byPhone = new Map<string, ROOrder[]>();
  for (const o of orders) {
    const p = phoneKey(o.customerPhone);
    if (o.status !== "Delivered" || !p || !o.items?.length) continue;
    byPhone.set(p, [...(byPhone.get(p) || []), o]);
  }
  const out: Due[] = [];
  byPhone.forEach((list, phone) => {
    if (s.stop[phone]) return;
    const o = list.reduce((a, b) => (orderTime(b) > orderTime(a) ? b : a));
    const sent = s.sent[phone];
    if (sent && (sent.orderId === o.id || now - sent.at < GAP_DAYS * DAY)) return;
    const every = usualGap(list.map(orderTime));
    const days = Math.floor((now - orderTime(o)) / DAY);
    if (days < every || days > MAX_AGE_DAYS) return;
    if (!o.items.some((i) => products[i.productId])) return; // nothing they bought is still sold
    const vape = o.items.some((i) => products[i.productId]?.category === "vapes");
    out.push({ phone, name: o.customerName, order: o, days, vape, orders: list.length, every });
  });
  return out.sort((a, b) => b.days - a.days);
}

const clean = (v: string, n = 60) => String(v || "").replace(/[\x00-\x1f\x7f\u2028\u2029*_~`]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export function firstName(name: string): string {
  const f = clean(name, 40).split(" ")[0];
  return !f || /guest|whatsapp|customer|^via$/i.test(f) ? "" : f;
}

// what to offer as "new": the configured product, if still sold, in stock, and not what they bought
export function newItemFor(d: Due, products: Record<string, ROProduct>, s: ROStore): ROProduct | null {
  const p = s.newItemId ? products[s.newItemId] : undefined;
  if (!d.vape || !p || p.inStock === false || d.order.items.some((i) => i.productId === p.id)) return null;
  return p;
}

export function reminderText(d: Due, products: Record<string, ROProduct>, s: ROStore): string {
  const items = d.order.items.filter((i) => products[i.productId]);
  const main = items[0];
  const p = products[main.productId];
  const what = clean(p.title) + (main.flavor ? ` (${clean(main.flavor, 40)})` : "");
  const more = items.length > 1 ? ` +${items.length - 1}` : "";
  const n = firstName(d.name);
  const hiAr = n ? `هلا ${n} 👋` : "هلا 👋";
  const hiEn = n ? `Hi ${n} 👋` : "Hi 👋";
  const fresh = newItemFor(d, products, s);
  if (fresh) {
    const f = fresh.flavorOptions?.length ? `، ${fresh.flavorOptions.length} نكهات` : "";
    const fEn = fresh.flavorOptions?.length ? `, ${fresh.flavorOptions.length} flavours` : "";
    return [
      hiAr,
      `عندنا جديد: ${clean(fresh.title)} بـ ${fresh.cartonPrice} درهم${f} 🔥`,
      `تبي نفس طلبك السابق (${what}${more}) أو تجرب الجديد؟`,
      "رد بـ 1 لنفس الطلب، أو 2 للجديد. للإيقاف رد STOP.",
      "",
      `${hiEn} New in: ${clean(fresh.title)}, AED ${fresh.cartonPrice}${fEn}.`,
      `Reply 1 for your usual ${what}${more}, 2 to try the new one · STOP to stop.`,
      SIGN,
    ].join("\n");
  }
  return [
    hiAr,
    `عساك بخير! وصلك ${what}${more} قبل ${d.days} يوم، إذا خلص عندك نقدر نوصله لك اليوم خلال 45–75 دقيقة.`,
    `السعر الحين: ${p.cartonPrice} درهم.`,
    "رد بـ 1 ونرسل لك نفس الطلب 🚚",
    "وإذا ما تبي رسايل منا، رد STOP.",
    "",
    `${hiEn} Your ${what}${more} should be running low. We can deliver the same again today in 45–75 min, now AED ${p.cartonPrice}.`,
    "Reply 1 to order the same · STOP to stop messages.",
    SIGN,
  ].join("\n");
}

// a customer's answer to a reminder: "1"/"2" (also Arabic digits), or a stop word
export function replyKind(text: string): "same" | "new" | "stop" | null {
  const t = (text || "").trim().toLowerCase().replace(/[.!؟?]+$/, "");
  if (/^(stop|unsubscribe|ستوب|وقف|توقف|لا ترسل|بس)$/.test(t)) return "stop";
  if (t === "1" || t === "١") return "same";
  if (t === "2" || t === "٢") return "new";
  return null;
}

// results of reminders sent in the last 7 days: who answered 1/2, who ordered after the reminder (within 7 days)
export function reminderStats(orders: ROOrder[], s: ROStore, now: number) {
  const recent = Object.entries(s.sent).filter(([, x]) => !x.failed && now - x.at < 7 * DAY);
  let replied = 0, ordered = 0, revenue = 0;
  for (const [phone, x] of recent) {
    if ((s.replied[phone] || 0) >= x.at) replied++;
    const after = orders.filter((o) => phoneKey(o.customerPhone) === phone && o.status !== "Cancelled" &&
      orderTime(o) > x.at && orderTime(o) <= x.at + 7 * DAY);
    if (after.length) { ordered++; revenue += after.reduce((a, o) => a + (Number(o.total) || 0), 0); }
  }
  return { sent: recent.length, replied, ordered, revenue };
}

export const sentToday = (s: ROStore, now: number) =>
  Object.values(s.sent).filter((x) => !x.failed && dubaiDay(x.at) === dubaiDay(now)).length;
