import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { runTurn } from "@/lib/bot-turn";
import { orderRefIn } from "@/lib/order-contact";
import { addMsg, chatOf, readBotStore, update } from "@/lib/wa-bot-store";
import { handleReorderReply, isReminderEcho } from "@/lib/reorder-run";
import { telegramShop } from "@/lib/shop-telegram";

// WhatsApp auto-replies for the shop number. The WhatsApp gateway (WA-AKG, session WA_NOTIFY_SESSION)
// POSTs every message here, signed with WA_BOT_SECRET (X-Webhook-Signature: sha256=<hmac of the body>).
// The bot answers prices/stock/delivery from the live catalog; orders, location pins and "talk to a person"
// alert the shop and pause the bot in that chat. A message staff type on the phone also pauses it.
const PAUSE_MS = 60 * 60 * 1000;
const MIN_GAP_MS = 4 * 1000; // at most one bot reply per chat every 4 s (20 s dropped real quick follow-ups)
const DAY_MAX = 15; // bot replies per chat per day
const HOUR_MAX = 200; // bot replies per hour, all chats
// while an order is open (PLAN 74p) the customer answers menus quickly: a short gap and a higher daily cap
const ORDER_GAP_MS = 3 * 1000;
const ORDER_DAY_MAX = 60;
const ORDER_TTL_MS = 6 * 3600 * 1000; // an order left open this long starts again
const chains = new Map<string, Promise<unknown>>(); // one message at a time per chat, so order steps keep their order
const sentTimes: number[] = [];

function verify(raw: string, header: string | null): boolean {
  const secret = process.env.WA_BOT_SECRET || "";
  if (!secret || !header?.startsWith("sha256=")) return false;
  const a = Buffer.from(header);
  const b = Buffer.from("sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));
  return a.length === b.length && timingSafeEqual(a, b);
}

const shopNumbers = () =>
  (process.env.WA_NOTIFY_TO || "").split(",").map((x) => x.replace(/\D/g, "")).filter((x) => x.length >= 9);

async function send(jid: string, text: string) {
  const { WA_NOTIFY_URL: url, WA_NOTIFY_KEY: key, WA_NOTIFY_SESSION: session } = process.env;
  if (!url || !key || !session) return false;
  const r = await fetch(`${url.replace(/\/$/, "")}/api/messages/${encodeURIComponent(session)}/${encodeURIComponent(jid)}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": key },
    body: JSON.stringify({ message: { text } }),
    signal: AbortSignal.timeout(15000),
  }).catch((e) => { console.error("wa-bot send failed:", e?.message || e); return null; });
  if (r && !r.ok) console.error("wa-bot send refused:", r.status);
  return !!r?.ok;
}

const flat = (s: string) => s.replace(/\s+/g, " ").slice(0, 300);

const phoneOf = (jid: string) => (jid.endsWith("@s.whatsapp.net") ? jid.split("@")[0] : "");

// A 1-Click order message arrived: put the sender's number on that order and tell the shop it can call.
async function linkOrder(id: string, phone: string, name: string) {
  try {
    const r = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": process.env.ADMIN_API_KEY || "" },
      body: JSON.stringify({ action: "contact", id, phone, name }),
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.updated) return;
    const alert = `📲 *Order #${flat(id)}* was sent on WhatsApp by ${flat(j.order.customerName)} · +${phone} (wa.me/${phone}). The number is on the order now: call to confirm.`;
    for (const n of shopNumbers()) await send(`${n}@s.whatsapp.net`, alert);
  } catch (e) {
    console.error("order link failed:", (e as Error)?.message || e);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handle(ev: { event?: string; sessionId?: string; data?: Record<string, any> }) {
  const d = ev.data || {};
  if (ev.sessionId !== process.env.WA_NOTIFY_SESSION) return;
  if (d.isGroup || (d.chatType && d.chatType !== "PERSONAL")) return;
  const jid = String(d.key?.remoteJid || "");
  if (!/^[\w.+-]+@(s\.whatsapp\.net|lid)$/.test(jid)) return;
  if (shopNumbers().includes(phoneOf(jid))) return; // the shop's own alert chat
  const text = String(d.content || d.caption || "").trim();
  const now = Date.now();

  if (ev.event === "message.sent" || d.key?.fromMe) {
    if (text.includes("dubaicigeretteshop.ae/review/")) return; // automatic review request, not staff typing
    if (isReminderEcho(text)) return; // reorder reminder the owner sent from Telegram (PLAN 74z), not staff typing
    // the bot's own replies come back here too; anything else was typed by staff: the bot steps back
    await update((s) => {
      const c = s.chats[jid];
      if (!c) return;
      if (c.msgs.some((m) => m.from === "bot" && m.text === text && now - m.at < 5 * 60 * 1000)) return;
      addMsg(c, "staff", text || `[${String(d.type || "message").toLowerCase()}]`, now);
      c.pausedUntil = now + PAUSE_MS;
      c.needsPerson = false;
      c.order = undefined; // staff took over: the bot's open order is theirs now
    });
    return;
  }
  if (ev.event !== "message.received") return;

  const ref = orderRefIn(text);
  if (ref) await linkOrder(ref, phoneOf(jid), String(d.pushName || ""));

  // PLAN 74z: answers to a reorder reminder (1 / 2 / STOP) are handled here, the bot stays out of them
  if (phoneOf(jid)) {
    const openOrder = !!(await readBotStore()).chats[jid]?.order;
    const ro = await handleReorderReply(phoneOf(jid), String(d.pushName || ""), text, openOrder).catch(() => null);
    if (ro) {
      await update((s) => {
        const c = chatOf(s, jid, String(d.pushName || ""));
        addMsg(c, "customer", text, now);
        addMsg(c, "bot", ro.reply, Date.now());
        if (ro.alert) { c.pausedUntil = Date.now() + PAUSE_MS; c.needsPerson = true; }
      });
      await send(jid, ro.reply);
      return;
    }
  }

  const type = String(d.type || "TEXT");
  // step 1 (short, under the store lock): record the message, apply the limits, read the chat's order
  const plan = await update((s) => {
    const c = chatOf(s, jid, String(d.pushName || ""));
    const hadBot = c.msgs.some((m) => m.from === "bot");
    const lastBot = [...c.msgs].reverse().find((m) => m.from === "bot")?.text || "";
    const recent = c.msgs.slice(-6).map((m) => `${m.from}: ${m.text.slice(0, 200)}`);
    addMsg(c, "customer", text || `[${type.toLowerCase()}]`, now);
    if (!s.enabled || c.pausedUntil > now) return null;
    if (c.order && now - c.order.at > ORDER_TTL_MS) c.order = undefined;
    const day = new Date(now + 4 * 3600 * 1000).toISOString().slice(0, 10); // Dubai day
    if (c.botDay !== day) { c.botDay = day; c.botCount = 0; }
    while (sentTimes.length && sentTimes[0] < now - 3600 * 1000) sentTimes.shift();
    const gap = c.order ? ORDER_GAP_MS : MIN_GAP_MS;
    const dayMax = c.order ? ORDER_DAY_MAX : DAY_MAX;
    if (now - c.lastBotAt < gap || c.botCount >= dayMax || sentTimes.length >= HOUR_MAX) return null;
    c.lastBotAt = now;
    c.botCount += 1;
    sentTimes.push(now);
    return { name: c.name, hadBot, lastBot, recent, state: c.order || null, last: c.last || null };
  });
  if (!plan) return;

  // step 2 (no lock: AI and saving can take seconds)
  const { r, reply, orderId } = await runTurn({
    text, type, ch: "wa", state: plan.state, last: plan.last, hadBot: plan.hadBot,
    lastBot: plan.lastBot, recent: plan.recent, phone: phoneOf(jid), name: plan.name,
  });

  // step 3: save the new state and the reply before sending, so its echo is not taken for staff
  await update((s) => {
    const c = chatOf(s, jid);
    c.order = r.state ? { ...r.state, at: Date.now() } : undefined;
    if (r.order && orderId) c.last = { cart: r.order.cart, area: r.order.area, name: r.order.name };
    addMsg(c, "bot", reply, Date.now());
    if (r.handover) { c.pausedUntil = Date.now() + PAUSE_MS; c.needsPerson = true; }
  });
  await send(jid, reply);
  if (r.handover) {
    const who = phoneOf(jid) ? `+${phoneOf(jid)} (wa.me/${phoneOf(jid)})` : "a customer (number hidden by WhatsApp)";
    const alert = [
      `🙋 *Customer needs a person*: ${flat(plan.name || "no name")} · ${who}`,
      `Said: "${flat(text || `[${type.toLowerCase()}]`)}"`,
      `Bot is paused in that chat for 60 min. Reply to them in WhatsApp.`,
    ].join("\n");
    // owner 2026-12-16 "fix it": a customer waiting for a person is a possible order, so it goes to the shop Telegram too
    // (16 Dec an order was lost: the only alert went to the shop's own WhatsApp, which nobody watched)
    telegramShop(alert);
    for (const n of shopNumbers()) await send(`${n}@s.whatsapp.net`, alert);
  }
}

export async function GET() {
  return NextResponse.json({ status: "active", service: "Dubai Cigerette Shop WhatsApp auto-reply" });
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verify(raw, request.headers.get("x-webhook-signature"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  let ev;
  try { ev = JSON.parse(raw); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  // the gateway waits only 10 s: answer now, reply in the background
  const jid = String(ev?.data?.key?.remoteJid || "");
  const prev = chains.get(jid) || Promise.resolve();
  const job = prev.then(() => handle(ev)).catch((e) => console.error("wa-bot error:", e?.message || e));
  chains.set(jid, job);
  job.finally(() => { if (chains.get(jid) === job) chains.delete(jid); });
  return NextResponse.json({ ok: true });
}
