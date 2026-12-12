import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { readFile } from "fs/promises";
import path from "path";
import { reorderButton } from "@/lib/reorder-run";
import { allowedChat, SAFE_ID, STATUS_CODES, StatusCode, statusKeyboard, tgApi } from "@/lib/shop-telegram";

// Telegram bot @Dubaicigaretteshopbot webhook (owner 2026-12-01: change order status from Telegram with buttons).
// Telegram sends the secret set with setWebhook in X-Telegram-Bot-Api-Secret-Token (env TG_WEBHOOK_SECRET).
// Only chats listed in TG_NOTIFY_CHATS / TG_ESCALATE_CHATS may press buttons; anyone else only gets their chat id.
const ORDERS = path.join(process.cwd(), "public", "uploads", "_store", "orders.json");

function secretOk(request: NextRequest): boolean {
  const expected = process.env.TG_WEBHOOK_SECRET || "";
  const got = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!expected || got.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

async function findOrder(id: string): Promise<{ id: string; status: string } | null> {
  try {
    const orders: { id: string; status: string }[] = JSON.parse(await readFile(ORDERS, "utf-8")).orders || [];
    return orders.find((o) => o.id === id) || null;
  } catch {
    return null;
  }
}

// same path as the admin panel (so "Delivered" still sends the customer the review request)
async function setStatus(id: string, status: string): Promise<boolean> {
  const r = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-key": process.env.ADMIN_API_KEY || "" },
    body: JSON.stringify({ action: "status", id, status }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  return !!r?.ok;
}

const STAMP = "\n\n➡️ Status:";

export async function POST(request: NextRequest) {
  if (!secretOk(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const u = await request.json().catch(() => ({}));

  if (u.message?.chat?.id) {
    const chat = u.message.chat.id;
    await tgApi("sendMessage", {
      chat_id: chat,
      text: allowedChat(chat)
        ? "You get Dubai Cigerette Shop order alerts here. Use the buttons under each order to change its status."
        : `Hello! Your chat id is ${chat}. Send this number to the shop's website manager to get order alerts here.`,
    }).catch(() => null);
    return NextResponse.json({ ok: true });
  }

  const cb = u.callback_query;
  if (!cb?.id) return NextResponse.json({ ok: true });
  const answer = (text: string) => tgApi("answerCallbackQuery", { callback_query_id: cb.id, text }).catch(() => null);
  const chat = cb.message?.chat?.id;
  if (!chat || !allowedChat(chat)) {
    await answer("Not allowed.");
    return NextResponse.json({ ok: true });
  }

  const parts = String(cb.data || "").split("|");
  // PLAN 74z reorder reminder buttons: r|<phone>|s (send) or r|<phone>|k (skip)
  if (parts[0] === "r") {
    const ok = parts.length === 3 && /^\d{9,15}$/.test(parts[1]);
    const res = ok ? await reorderButton(parts[1], parts[2]) : { toast: "Unknown button." };
    if (res.done) {
      const who = String(cb.from?.first_name || "staff").replace(/[\x00-\x1f]+/g, " ").slice(0, 40);
      await tgApi("editMessageText", {
        chat_id: chat, message_id: cb.message.message_id, disable_web_page_preview: true,
        text: `${String(cb.message.text || "")}\n\n${res.done} (${who})`,
      }).catch(() => null);
    }
    await answer(res.toast);
    return NextResponse.json({ ok: true });
  }
  const [kind, id = "", code = ""] = parts;
  const shapeOk = SAFE_ID.test(id) && (kind === "s" ? parts.length === 3 && code in STATUS_CODES : (kind === "x" || kind === "n") && parts.length === 2);
  const order = shapeOk ? await findOrder(id) : null;
  if (!order) {
    await answer("This order no longer exists.");
    return NextResponse.json({ ok: true });
  }
  const msg = { chat_id: chat, message_id: cb.message.message_id };

  // Cancel asks once more, so a slip of the finger does not cancel an order
  if (kind === "s" && code === "X") {
    await tgApi("editMessageReplyMarkup", {
      ...msg,
      reply_markup: { inline_keyboard: [[
        { text: "Yes, cancel this order", callback_data: `x|${id}` },
        { text: "No, keep it", callback_data: `n|${id}` },
      ]] },
    }).catch(() => null);
    await answer("Cancel order " + id + "?");
    return NextResponse.json({ ok: true });
  }
  if (kind === "n") {
    await tgApi("editMessageReplyMarkup", { ...msg, reply_markup: statusKeyboard(id, order.status) }).catch(() => null);
    await answer("Kept.");
    return NextResponse.json({ ok: true });
  }

  const status = kind === "x" ? "Cancelled" : kind === "s" ? STATUS_CODES[code as StatusCode] : undefined;
  if (!status) {
    await answer("Unknown button.");
    return NextResponse.json({ ok: true });
  }
  if (!(await setStatus(id, status))) {
    await answer("Could not save. Try again or use the admin panel.");
    return NextResponse.json({ ok: true });
  }
  const who = String(cb.from?.first_name || "staff").replace(/[\x00-\x1f]+/g, " ").slice(0, 40);
  const when = new Date().toLocaleTimeString("en-AE", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" });
  const base = String(cb.message.text || "").split(STAMP)[0];
  await tgApi("editMessageText", {
    ...msg,
    text: `${base}${STAMP} ${status} (by ${who}, ${when})`,
    disable_web_page_preview: true,
    reply_markup: statusKeyboard(id, status),
  }).catch(() => null);
  await answer(`Order ${id}: ${status}`);
  return NextResponse.json({ ok: true });
}
