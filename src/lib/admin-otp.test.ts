// npx tsx src/lib/admin-otp.test.ts : login codes and password hashes behave (owner 2026-12-04 email login).
import assert from "node:assert/strict";
import { canSend, checkChallenge, isEmail, maskEmail, newChallenge } from "./admin-otp.ts";
import { hashAdminPassword, makePasswordHash, verifyAdminPassword } from "./admin-users-store.ts";

const t0 = 1_000_000;
let c = newChallenge("u-admin", "login", t0);
assert.match(c.code, /^\d{6}$/);
assert.equal(checkChallenge(c.id, c.code, "reset", t0), null, "a login code cannot reset a password");
assert.equal(checkChallenge(c.id, c.code, "login", t0), "u-admin");
assert.equal(checkChallenge(c.id, c.code, "login", t0), null, "a code works once");

c = newChallenge("u-admin", "login", t0);
assert.equal(checkChallenge(c.id, c.code, "login", t0 + 11 * 60 * 1000), null, "expires after 10 minutes");

c = newChallenge("u-admin", "login", t0);
const wrong = c.code === "000000" ? "111111" : "000000";
for (let i = 0; i < 5; i++) assert.equal(checkChallenge(c.id, wrong, "login", t0), null);
assert.equal(checkChallenge(c.id, c.code, "login", t0), null, "locked after 5 wrong codes");

for (let i = 0; i < 4; i++) assert.ok(canSend("a@b.co", t0));
assert.ok(!canSend("a@b.co", t0), "max 4 codes per 15 minutes");
assert.ok(canSend("a@b.co", t0 + 16 * 60 * 1000));

assert.ok(isEmail("vapecity@gmail.com") && !isEmail("manager") && !isEmail("admin"));
assert.equal(maskEmail("vapecity@gmail.com"), "va******@gmail.com");

const h = makePasswordHash("correct horse");
assert.ok(h.startsWith("scrypt$") && verifyAdminPassword("correct horse", h) && !verifyAdminPassword("wrong", h));
assert.ok(verifyAdminPassword("old-pass", hashAdminPassword("old-pass")), "old hashes still verify");
assert.ok(!verifyAdminPassword("", ""), "an empty hash never verifies");
console.log("admin-otp ok");
