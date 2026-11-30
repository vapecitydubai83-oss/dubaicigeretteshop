// Owner 2026-12-01: the seller does not watch the admin panel; a Telegram bot message always rings the phone
// (alerts from the shop's own WhatsApp to itself arrive silently). Bot @Dubaicigaretteshopbot; each recipient
// presses Start once, then their chat id goes into TG_NOTIFY_CHATS (comma-separated). Off until both are set.
// extraChats: env var name with more chat ids (e.g. TG_ESCALATE_CHATS for the owner).
export function telegramShop(text: string, extraChats = "") {
  const { TG_NOTIFY_TOKEN: token, TG_NOTIFY_CHATS: chats = "" } = process.env;
  const list = `${chats},${extraChats ? process.env[extraChats] || "" : ""}`.split(",").map((c) => c.trim()).filter(Boolean);
  if (!token || !list.length) return;
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://dubaicigeretteshop.ae";
  for (const chat of Array.from(new Set(list))) {
    fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat,
        text: text.replace(/\*/g, ""),
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [[{ text: "Open admin panel", url: `${site}/admin` }]] },
      }),
      signal: AbortSignal.timeout(8000),
    })
      .then(async (r) => { if (!r.ok) console.error("Telegram alert not sent:", r.status, (await r.text()).slice(0, 200)); })
      .catch((e) => console.error("Telegram alert failed:", e?.message || e));
  }
}
