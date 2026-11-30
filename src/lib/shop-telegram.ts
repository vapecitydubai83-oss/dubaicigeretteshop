// Owner 2026-12-01: the seller does not watch the admin panel; a Telegram bot message always rings the phone
// (alerts from the shop's own WhatsApp to itself arrive silently). Bot @Dubaicigaretteshopbot; each recipient
// presses Start (the bot answers with their chat id), then the id goes into TG_NOTIFY_CHATS (comma-separated).
// Order messages carry status buttons; taps arrive at /api/telegram/webhook.

const site = () => process.env.NEXT_PUBLIC_SITE_URL || "https://dubaicigeretteshop.ae";

export const STATUS_CODES = {
  C: "Confirmed",
  O: "Out for Delivery",
  D: "Delivered",
  X: "Cancelled",
} as const;
export type StatusCode = keyof typeof STATUS_CODES;

const list = (v = "") => v.split(",").map((c) => c.trim()).filter(Boolean);

// chats allowed to receive alerts and press order buttons
export function allowedChat(id: number | string): boolean {
  return [...list(process.env.TG_NOTIFY_CHATS), ...list(process.env.TG_ESCALATE_CHATS)].includes(String(id));
}

// order ids are partly chosen by the customer's browser: buttons only for plain ids (no "|", fits Telegram's 64-byte limit)
export const SAFE_ID = /^[A-Za-z0-9-]{1,40}$/;

export function statusKeyboard(orderId: string, current = "") {
  const b = (code: StatusCode, label: string) => ({
    text: `${STATUS_CODES[code] === current ? "• " : ""}${label}`,
    callback_data: `s|${orderId}|${code}`,
  });
  return {
    inline_keyboard: [
      [b("C", "✅ Confirmed"), b("O", "🚚 Out for delivery")],
      [b("D", "📦 Delivered"), b("X", "❌ Cancel")],
      [{ text: "Open admin panel", url: `${site()}/admin` }],
    ],
  };
}

export async function tgApi(method: string, body: object): Promise<Response | null> {
  const token = process.env.TG_NOTIFY_TOKEN;
  if (!token) return null;
  return fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}

// extraChats: env var name with more chat ids (e.g. TG_ESCALATE_CHATS for the owner). orderId adds status buttons.
export function telegramShop(text: string, extraChats = "", orderId?: string) {
  const chats = [...list(process.env.TG_NOTIFY_CHATS), ...(extraChats ? list(process.env[extraChats]) : [])];
  if (!process.env.TG_NOTIFY_TOKEN || !chats.length) return;
  const reply_markup = orderId && SAFE_ID.test(orderId) ? statusKeyboard(orderId) : { inline_keyboard: [[{ text: "Open admin panel", url: `${site()}/admin` }]] };
  for (const chat_id of Array.from(new Set(chats))) {
    tgApi("sendMessage", { chat_id, text: text.replace(/\*/g, ""), disable_web_page_preview: true, reply_markup })
      .then(async (r) => { if (r && !r.ok) console.error("Telegram alert not sent:", r.status, (await r.text()).slice(0, 200)); })
      .catch((e) => console.error("Telegram alert failed:", e?.message || e));
  }
}
