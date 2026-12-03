import { NextRequest, NextResponse } from "next/server";
import type { AdminUser } from "@/lib/catalog-data";
import { makePasswordHash, readAdminUsers, verifyAdminPassword, withOwner, writeAdminUsers } from "@/lib/admin-users-store";
import { canSend, checkChallenge, isEmail, maskEmail, newChallenge, sendCode } from "@/lib/admin-otp";

// Owner 2026-12-04: accounts sign in with their email + password, then a 6-digit code mailed to that email.
// The old env "admin" username no longer signs in. Accounts without an email (the staff "manager") keep
// password-only until they get one.
//   {username, password}               -> {otp, challenge, to} (email account) or the session (no email)
//   {challenge, code}                  -> the session
//   {action:"forgot", email}           -> {ok, challenge} (same answer whether or not the email exists)
//   {action:"reset", challenge, code, password} -> {ok}

// Per-IP brute-force limiter: max 8 failed attempts per 10-minute window (wrong password or wrong code).
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS = 8;
const attempts = new Map<string, { count: number; resetAt: number }>();

// Traefik sets X-Real-Ip; the shop is not behind Cloudflare, so CF-Connecting-IP / X-Forwarded-For are client-controlled.
const clientIp = (request: NextRequest) =>
  request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(request: NextRequest) {
  const key = process.env.ADMIN_API_KEY || "";
  if (!key) {
    return NextResponse.json({ error: "Server admin login is not configured" }, { status: 503 });
  }

  const ip = clientIp(request);
  const now = Date.now();
  const entry = attempts.get(ip);
  if (entry && entry.resetAt > now && entry.count >= MAX_FAILS) {
    return NextResponse.json({ error: "Too many failed attempts. Try again in 10 minutes." }, { status: 429 });
  }
  const fail = (error: string, status = 401) => {
    const prev = entry && entry.resetAt > now ? entry.count : 0;
    attempts.set(ip, { count: prev + 1, resetAt: now + WINDOW_MS });
    return NextResponse.json({ error }, { status });
  };
  const session = (u: AdminUser) => {
    attempts.delete(ip);
    return NextResponse.json({
      ok: true,
      key,
      user: { id: u.id, username: u.username, role: u.role, displayName: u.displayName, createdAt: u.createdAt },
    });
  };

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const users = await withOwner(await readAdminUsers());
  const challenge = str(body.challenge, 80);
  const code = str(body.code, 12);

  if (body.action === "forgot") {
    const email = str(body.email).toLowerCase();
    const u = isEmail(email) ? users.find((x) => x.username.toLowerCase() === email) : undefined;
    // a forgot request counts against the IP; its own send bucket, so it cannot block real login codes
    attempts.set(ip, { count: (entry && entry.resetAt > now ? entry.count : 0) + 1, resetAt: now + WINDOW_MS });
    if (!canSend(`reset:${email}`)) return NextResponse.json({ error: "Too many codes asked for. Wait 15 minutes." }, { status: 429 });
    if (!u) return NextResponse.json({ ok: true, challenge: newChallenge("none", "reset").id });
    const c = newChallenge(u.id, "reset");
    if (!(await sendCode(u.username, c.code, "reset"))) {
      return NextResponse.json({ error: "Could not send the email. Try again in a minute." }, { status: 502 });
    }
    return NextResponse.json({ ok: true, challenge: c.id });
  }

  if (body.action === "reset") {
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 10) return NextResponse.json({ error: "Use at least 10 characters." }, { status: 400 });
    const id = checkChallenge(challenge, code, "reset");
    const u = id && users.find((x) => x.id === id);
    if (!u) return fail("Wrong or expired code.");
    u.passwordHash = makePasswordHash(password);
    await writeAdminUsers(users);
    attempts.delete(ip);
    return NextResponse.json({ ok: true });
  }

  if (challenge) {
    const id = checkChallenge(challenge, code, "login");
    const u = id && users.find((x) => x.id === id);
    return u ? session(u) : fail("Wrong or expired code.");
  }

  const username = str(body.username, 120).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const u = username && password ? users.find((x) => x.username.toLowerCase() === username) : undefined;
  if (!u || !verifyAdminPassword(password, u.passwordHash)) return fail("Wrong email or password.");

  if (!isEmail(u.username)) return session(u); // staff account without an email yet
  if (!canSend(`login:${u.username}`)) return NextResponse.json({ error: "Too many codes asked for. Wait 15 minutes." }, { status: 429 });
  const c = newChallenge(u.id, "login");
  if (!(await sendCode(u.username, c.code, "login"))) {
    return NextResponse.json({ error: "Could not send the login code email. Try again in a minute." }, { status: 502 });
  }
  return NextResponse.json({ otp: true, challenge: c.id, to: maskEmail(u.username) });
}
