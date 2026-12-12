import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";
import { readCatalogStore } from "./catalog-store";
import { SAFE_ID, tgApi } from "./shop-telegram";
import {
  DAY_MAX, Due, ROOrder, ROProduct, ROStore, SIGN, dubaiDay, dueCustomers, nextSlot, reminderStats, phoneKey, reminderText, replyKind, sentToday,
} from "./reorder";

// PLAN 74z runner: once a Dubai day (from 11:00) the due customers go to the shop Telegram, one message each with the
// exact WhatsApp text; they are queued automatically and go out one per hour from the shop session (owner rules). Replies 1/2/STOP are handled
// by the WhatsApp webhook through handleReorderReply. Store: uploads/_store/reorder.json.
const DIR = path.join(process.cwd(), "public", "uploads", "_store");
const FILE = path.join(DIR, "reorder.json");
const ORDERS = path.join(DIR, "orders.json");
const LIST_HOUR = 11;
const REPLY_WINDOW_MS = 7 * 86400000;

async function readStore(): Promise<ROStore> {
  try {
    const j = JSON.parse(await readFile(FILE, "utf-8"));
    return { sent: j.sent || {}, stop: j.stop || {}, listDay: j.listDay || "", newItemId: j.newItemId ?? "mazaya-cloud-aura-50000-puffs-disposable-vape", queue: j.queue || [], lastSendAt: j.lastSendAt || 0, replied: j.replied || {}, statsWeek: j.statsWeek || "" };
  } catch {
    return { sent: {}, stop: {}, listDay: "", newItemId: "mazaya-cloud-aura-50000-puffs-disposable-vape", queue: [], lastSendAt: 0, replied: {}, statsWeek: "" };
  }
}
let queue: Promise<unknown> = Promise.resolve();
function update<T>(fn: (s: ROStore) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const s = await readStore();
    const out = await fn(s);
    await mkdir(DIR, { recursive: true });
    await writeFile(FILE + ".tmp", JSON.stringify(s, null, 1));
    await rename(FILE + ".tmp", FILE);
    return out;
  });
  queue = run.catch(() => null);
  return run;
}

async function load() {
  const orders: ROOrder[] = JSON.parse(await readFile(ORDERS, "utf-8").catch(() => "{}")).orders || [];
  const products = ((await readCatalogStore().catch(() => null))?.products || {}) as unknown as Record<string, ROProduct>;
  return { orders, products };
}

const list = (v = "") => v.split(",").map((c) => c.trim()).filter(Boolean);
const ownerChats = () => Array.from(new Set([...list(process.env.TG_NOTIFY_CHATS), ...list(process.env.TG_ESCALATE_CHATS)]));

const hhmm = (t: number) => new Date(t).toLocaleString("en-AE", { timeZone: "Asia/Dubai", weekday: "short", hour: "2-digit", minute: "2-digit" });
const tgNote = (text: string) => { for (const chat_id of ownerChats()) tgApi("sendMessage", { chat_id, text }).catch(() => null); };

// owner 2026-12-12 "it should be automatic. from vps": no tap needed. Telegram only shows what is queued, with a
// "Don't send" button to take one customer out.
function card(d: Due, text: string, at: number) {
  return `🔁 Reorder reminder queued: ${d.name.replace(/[\x00-\x1f]+/g, " ").slice(0, 40)} · +${d.phone}\n` +
    (d.orders > 1 ? `Repeat buyer: ${d.orders} orders, usually every ~${d.every} days.` : "First order: reminder 7 days after delivery.") +
    ` Last order #${d.order.id}, ${d.days} days ago. Goes out automatically ${hhmm(at)}:\n\n${text}`;
}
const buttons = (phone: string) => ({ inline_keyboard: [[{ text: "🚫 Don't send", callback_data: `r|${phone}|k` }]] });

// called by shop-watch every 5 minutes: send what is due in the queue; from 11:00 Dubai, once a day, queue the due customers
export async function reorderTick(now = Date.now()) {
  await sendQueued(now);
  const day = dubaiDay(now);
  if (new Date(now + 4 * 3600000).getUTCHours() < LIST_HOUR) return;
  const go = await update((s) => (s.listDay === day ? false : ((s.listDay = day), true)));
  if (!go) return;
  const { orders, products } = await load();
  // Mondays: last week's results to Telegram
  if (new Date(now + 4 * 3600000).getUTCDay() === 1) {
    const weekly = await update((s) => (s.statsWeek === day ? null : ((s.statsWeek = day), reminderStats(orders, s, now))));
    if (weekly && weekly.sent) {
      tgNote(`📊 Reorder reminders, last 7 days: ${weekly.sent} sent · ${weekly.replied} replied 1/2 · ` +
        `${weekly.ordered} ordered within 7 days (AED ${weekly.revenue}).`);
    }
  }
  const added = await update((s) => {
    const out: { d: Due; at: number }[] = [];
    for (const d of dueCustomers(orders, products, s, now).slice(0, DAY_MAX)) {
      if (!SAFE_ID.test(d.phone) || s.queue.some((x) => x.phone === d.phone)) continue;
      const at = nextSlot(Math.max(s.lastSendAt, ...s.queue.map((x) => x.at)), now);
      s.queue.push({ phone: d.phone, at });
      out.push({ d, at });
    }
    return out;
  });
  const s = await readStore();
  for (const { d, at } of added) {
    const text = card(d, reminderText(d, products, s), at);
    for (const chat_id of ownerChats()) {
      await tgApi("sendMessage", { chat_id, text, disable_web_page_preview: true, reply_markup: buttons(d.phone) }).catch(() => null);
    }
  }
}

async function waSend(phone: string, text: string): Promise<boolean> {
  const { WA_NOTIFY_URL: url, WA_NOTIFY_KEY: key, WA_NOTIFY_SESSION: session } = process.env;
  if (!url || !key || !session) return false;
  const r = await fetch(`${url.replace(/\/$/, "")}/api/messages/${encodeURIComponent(session)}/${encodeURIComponent(`${phone}@s.whatsapp.net`)}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": key },
    body: JSON.stringify({ message: { text } }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  return !!r?.ok;
}

// Telegram button r|<phone>|k: take that customer out of the queue (and skip this reminder)
export async function reorderButton(phone: string, action: string): Promise<{ toast: string; done?: string }> {
  if (action !== "k") return { toast: "Unknown button." };
  const was = await update((st) => {
    const had = st.queue.some((x) => x.phone === phone);
    st.queue = st.queue.filter((x) => x.phone !== phone);
    return had;
  });
  return was ? { toast: "Will not be sent.", done: "🚫 Not sent (taken out of the queue)." } : { toast: "Already sent or not queued.", done: "ℹ️ Nothing to cancel: already sent or not queued." };
}

// every 5 min: send the first queued reminder whose slot has come (never two within an hour)
async function sendQueued(now: number) {
  const s = await readStore();
  const q = s.queue[0];
  if (!q || q.at > now || nextSlot(s.lastSendAt, now) > now || sentToday(s, now) >= DAY_MAX) return;
  const { orders, products } = await load();
  const d = dueCustomers(orders, products, s, now).find((x) => x.phone === q.phone);
  if (!d) { await update((st) => { st.queue = st.queue.filter((x) => x.phone !== q.phone); }); return; } // STOP / ordered meanwhile
  const text = reminderText(d, products, s);
  await update((st) => { st.lastSendAt = now; }); // also on failure: a failing gateway is not retried every 5 min
  if (!(await waSend(q.phone, text))) { tgNote(`⚠️ Reorder reminder to +${q.phone} did not send (shop WhatsApp not connected?). It will try again in an hour.`); return; }
  await update((st) => {
    st.sent[q.phone] = { at: now, orderId: d.order.id };
    st.queue = st.queue.filter((x) => x.phone !== q.phone);
  });
  tgNote(`✅ Reorder reminder sent on WhatsApp to ${d.name.replace(/[\x00-\x1f]+/g, " ").slice(0, 40)} · +${q.phone}.`);
}

export const isReminderEcho = (text: string) => text.endsWith(SIGN) && text.includes("STOP");

// WhatsApp webhook: a customer message. Returns the reply to send (bot then stays out of it), or null = not ours.
// openOrder: the bot has an order open in this chat, where "stop" means cancel that order, not unsubscribe
export async function handleReorderReply(rawPhone: string, name: string, text: string, openOrder: boolean, now = Date.now()): Promise<{ reply: string; alert?: string } | null> {
  const phone = phoneKey(rawPhone);
  const kind = replyKind(text);
  if (!phone || !kind) return null;
  const s = await readStore();
  const sent = s.sent[phone];
  const recent = !!sent && now - sent.at < REPLY_WINDOW_MS;
  if (kind === "stop") {
    if (s.stop[phone] || (openOrder && !recent)) return null;
    await update((st) => { st.stop[phone] = now; });
    return { reply: "تم، ما راح نرسل لك رسايل بعد الحين. ✅\nDone, we will not send you these messages again. You can still order any time." };
  }
  if (!recent) return null; // "1" with no reminder sent lately is the normal bot's business
  await update((st) => { st.replied[phone] = now; });
  const want = kind === "same" ? `the same order again (#${sent.orderId})` : `the NEW item (${s.newItemId})`;
  return {
    reply: "تمام! بنأكد طلبك الحين ونتواصل معك. 🙏\nGreat! We will confirm your order with you in a moment.",
    alert: `🔁 Reorder reply: ${name.replace(/[\x00-\x1f]+/g, " ").slice(0, 40) || "customer"} · +${phone} (wa.me/${phone}) wants ${want}. Reply to them in WhatsApp to confirm area and payment.`,
  };
}
