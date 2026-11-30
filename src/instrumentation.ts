// Runs once when the server starts: order reminders + WhatsApp link watch (src/lib/shop-watch.ts).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startShopWatch } = await import("./lib/shop-watch");
    startShopWatch();
  }
}
