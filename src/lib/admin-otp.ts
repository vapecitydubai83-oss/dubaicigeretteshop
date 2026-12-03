// Email login codes for the admin panel (owner 2026-12-04: every email account confirms each login with a code
// sent to its mailbox; "Forgot password" works the same way). Pending codes live in memory: a restart only means
// asking for a new code.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";

export type CodePurpose = "login" | "reset";
type Pending = { userId: string; codeHash: string; exp: number; tries: number; purpose: CodePurpose };

const TTL_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;
const SEND_WINDOW_MS = 15 * 60 * 1000;
const MAX_SENDS = 4; // codes per email per 15 minutes

const pending = new Map<string, Pending>();
const sends = new Map<string, number[]>();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, name.length - 2))}@${domain}`;
}

/** false = this email already got MAX_SENDS codes in the last 15 minutes. */
export function canSend(email: string, now = Date.now()): boolean {
  const recent = (sends.get(email) || []).filter((t) => now - t < SEND_WINDOW_MS);
  if (recent.length >= MAX_SENDS) return false;
  sends.set(email, [...recent, now]);
  return true;
}

export function newChallenge(userId: string, purpose: CodePurpose, now = Date.now()) {
  pending.forEach((p, k) => { if (p.exp < now) pending.delete(k); });
  const id = randomBytes(18).toString("hex");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  pending.set(id, { userId, codeHash: sha(`${id}:${code}`), exp: now + TTL_MS, tries: 0, purpose });
  return { id, code };
}

/** -> the user id when the code is right; the code then can't be used again. */
export function checkChallenge(id: string, code: string, purpose: CodePurpose, now = Date.now()): string | null {
  const p = pending.get(id);
  if (!p || p.purpose !== purpose) return null;
  if (p.exp < now || p.tries >= MAX_TRIES) {
    pending.delete(id);
    return null;
  }
  const a = Buffer.from(sha(`${id}:${String(code).replace(/\D/g, "")}`));
  if (a.length === Buffer.from(p.codeHash).length && timingSafeEqual(a, Buffer.from(p.codeHash))) {
    pending.delete(id);
    return p.userId;
  }
  p.tries += 1;
  return null;
}

/** Brevo HTTP API, same sender domain as the order alerts. -> true when Brevo accepted it. */
export async function sendCode(to: string, code: string, purpose: CodePurpose): Promise<boolean> {
  const key = process.env.BREVO_API_KEY;
  if (!key) return false;
  const what = purpose === "login" ? "sign in to" : "reset your password for";
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": key, accept: "application/json" },
      body: JSON.stringify({
        sender: { email: process.env.ORDER_EMAIL_FROM || "orders@dubaicigeretteshop.ae", name: "Dubai Cigerette Shop admin" },
        to: [{ email: to }],
        subject: `${code} is your admin code`,
        textContent: `Your code to ${what} the Dubai Cigerette Shop admin panel is ${code}.\n\nIt works for 10 minutes. If you did not ask for it, someone knows your password: change it now.`,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) console.error("Admin code email not sent:", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) {
    console.error("Admin code email failed:", (e as Error)?.message || e);
    return false;
  }
}
