import { readFile } from "fs/promises";
import path from "path";
import { telegramShop } from "./shop-telegram";
import { reorderTick } from "./reorder-run";

// Owner 2026-12-01: every 5 minutes (started once per server by src/instrumentation.ts)
//  1. chase orders still "New WhatsApp Lead" 15 and 45 minutes after they were placed (45 min also -> TG_ESCALATE_CHATS);
//  2. tell the shop on Telegram when its WhatsApp is not linked for 2 checks in a row, with reconnect steps; repeat every 2 h.
// shortcut: what was already sent is kept in memory, so a server restart can repeat one reminder; move it to the store if that annoys.
const ORDERS = path.join(process.cwd(), "public", "uploads", "_store", "orders.json");
const EVERY_MS = 5 * 60 * 1000;
const sentStage = new Map<string, number>();
let waBad = 0;
let waAlerted = false;

type O = { id: string; status: string; placedAt?: number; total: number; customerName: string; customerPhone: string; deliveryArea: string };

// customer-typed text: one line, so it cannot fake extra lines of the reminder (same rule as the order alert)
const flat = (v: unknown) => String(v ?? "").replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, " ").slice(0, 80);
const MAX_PER_TICK = 3; // more due at once (spam burst) -> one summary line instead of many messages

export function reminderStage(ageMin: number): number {
  return ageMin >= 45 ? 2 : ageMin >= 15 ? 1 : 0;
}

async function checkOrders() {
  let orders: O[] = [];
  try { orders = JSON.parse(await readFile(ORDERS, "utf-8")).orders || []; } catch { return; }
  const now = Date.now();
  const due: { o: O; stage: number }[] = [];
  for (const o of orders) {
    if (o.status !== "New WhatsApp Lead" || typeof o.placedAt !== "number") continue;
    const age = (now - o.placedAt) / 60000;
    if (age > 180) continue; // old forgotten leads are not chased
    const stage = reminderStage(age);
    if (stage <= (sentStage.get(o.id) || 0)) continue;
    sentStage.set(o.id, stage);
    due.push({ o, stage });
  }
  if (due.length > MAX_PER_TICK) {
    telegramShop(`⏰ ${due.length} orders are still NOT confirmed (possible spam if you do not know them). Check the admin panel.`, "TG_ESCALATE_CHATS");
    due.length = 0;
  }
  for (const { o, stage } of due) {
    const digits = (o.customerPhone || "").replace(/\D/g, "");
    const who = digits.length >= 9 ? `Call ${flat(o.customerName)}: +${digits.replace(/^0(5\d{8})$/, "971$1")}` : `${flat(o.customerName)} (no number: check WhatsApp chats)`;
    telegramShop(
      `${stage === 2 ? "🚨" : "⏰"} Order #${flat(o.id)} (AED ${Number(o.total) || 0}, ${flat(o.deliveryArea)}) is still NOT confirmed after ${stage === 2 ? 45 : 15} minutes.\n` +
        `${who}\nThen tap Confirmed (or Cancel) below to stop these reminders.`,
      stage === 2 ? "TG_ESCALATE_CHATS" : "",
      o.id
    );
  }
  for (const id of Array.from(sentStage.keys())) if (!orders.some((o) => o.id === id)) sentStage.delete(id);
}

export function reconnectSteps(status: string): string {
  const phone = process.env.WA_NOTIFY_TO?.split(",")[0] || "the shop phone";
  if (status === "UNREACHABLE") {
    return "📵 The WhatsApp service is not answering (a problem on the server side, not your phone). " +
      "Shomoy has been alerted. Orders still arrive here on Telegram and by email.";
  }
  return [
    `📵 Shop WhatsApp is DISCONNECTED (status: ${status}).`,
    "Customers get no automatic WhatsApp reply and WhatsApp order alerts stop. Orders still arrive here on Telegram and by email.",
    "",
    "How to reconnect (2 minutes):",
    "1. On a computer or a second phone open https://dubaicigeretteshop.ae/admin and log in.",
    "2. Open the tab \"1. WhatsApp & Social Links\" and find the box \"Shop WhatsApp connection\".",
    "3. Press \"Reconnect\" if you see it and wait 1 minute. If the box then says linked, you are done.",
    "4. Otherwise press \"Connect (show QR code)\".",
    `5. On the shop phone (+${phone}): open WhatsApp → Settings (or ⋮ menu) → Linked devices → Link a device, and scan the QR code on the screen.`,
    "   No second screen? Press \"Link with phone number instead\" → \"Get pairing code\". On the phone choose \"Link with phone number instead\" and type the 8-digit code.",
    "6. When it is linked you get a ✅ message here.",
    "",
    "Also check that the shop phone has internet. Do not remove the linked device from the phone unless you want to scan again.",
  ].join("\n");
}

async function checkWhatsApp() {
  const { WA_NOTIFY_URL: url, WA_NOTIFY_KEY: key, WA_NOTIFY_SESSION: session } = process.env;
  if (!url || !key || !session) return;
  let status = "UNREACHABLE";
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/api/sessions/${encodeURIComponent(session)}`, {
      headers: { "x-api-key": key }, signal: AbortSignal.timeout(20000), cache: "no-store",
    });
    const b = await r.json().catch(() => ({}));
    status = String(b?.data?.status || (r.ok ? "UNKNOWN" : "UNREACHABLE"));
  } catch { /* stays UNREACHABLE */ }
  if (status === "CONNECTED") {
    if (waAlerted) telegramShop("✅ Shop WhatsApp is connected again. Automatic replies and WhatsApp order alerts work again.");
    waBad = 0;
    waAlerted = false;
    return;
  }
  waBad++;
  // 2 checks (5-10 min) ignore short reconnects; repeat every 24 checks (2 h) while still down
  if (waBad === 2 || (waAlerted && waBad % 24 === 2)) {
    waAlerted = true;
    telegramShop(reconnectSteps(status));
  }
}

export function startShopWatch() {
  const g = globalThis as unknown as { __shopWatch?: boolean };
  if (g.__shopWatch) return;
  g.__shopWatch = true;
  const tick = () => {
    checkOrders().catch((e) => console.error("order reminders:", e?.message || e));
    checkWhatsApp().catch((e) => console.error("whatsapp watch:", e?.message || e));
    reorderTick().catch((e) => console.error("reorder reminders:", e?.message || e)); // PLAN 74z: daily due list at 11:00 Dubai
  };
  setTimeout(tick, 60 * 1000);
  setInterval(tick, EVERY_MS);
}
