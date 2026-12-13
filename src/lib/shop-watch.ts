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

// owner 2026-12-13: "no alert without order goes to the dubai cigerette shop telegram": the WhatsApp-disconnected alert was removed
// (the admin panel's "Shop WhatsApp connection" box still shows the status)
export function startShopWatch() {
  const g = globalThis as unknown as { __shopWatch?: boolean };
  if (g.__shopWatch) return;
  g.__shopWatch = true;
  const tick = () => {
    checkOrders().catch((e) => console.error("order reminders:", e?.message || e));
    reorderTick().catch((e) => console.error("reorder reminders:", e?.message || e)); // PLAN 74z: daily due list at 11:00 Dubai
  };
  setTimeout(tick, 60 * 1000);
  setInterval(tick, EVERY_MS);
}
