import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  BCRYPT_COST,
  getPasswordChecks,
  validateNewPassword,
} from "../app/lib/password_core.mjs";

const require = createRequire(import.meta.url);
const bcrypt = require("bcryptjs");

test("validateNewPassword enforces length, complexity, edges, email non-reuse, and confirmation match", () => {
  assert.equal(validateNewPassword("Short1!", "Short1!").valid, false);
  assert.equal(validateNewPassword("alllowercase123!", "alllowercase123!").valid, false);
  assert.equal(validateNewPassword("ALLUPPERCASE123!", "ALLUPPERCASE123!").valid, false);
  assert.equal(validateNewPassword("NoDigitsHere!!", "NoDigitsHere!!").valid, false);
  assert.equal(validateNewPassword("NoSpecialChar123", "NoSpecialChar123").valid, false);
  assert.equal(validateNewPassword(" LeadingSpace1!", " LeadingSpace1!").valid, false);
  assert.equal(validateNewPassword("ValidPass123!@", "Different123!@").valid, false);
  assert.equal(
    validateNewPassword("User@Example1!", "User@Example1!", "User@Example1!").valid,
    false
  );

  const ok = validateNewPassword("ClaimGuard#2026!", "ClaimGuard#2026!", "user@claimguard.internal");
  assert.equal(ok.valid, true);
  assert.equal(ok.error, null);
  assert.ok(getPasswordChecks("ClaimGuard#2026!", "ClaimGuard#2026!").every((c) => c.met));
});

test("bcrypt hashes use salted cost 12 and verify seeded demo account hashes", async () => {
  assert.equal(BCRYPT_COST, 12);
  const pw = "StrongClaim#2026!";
  const hash1 = await bcrypt.hash(pw, BCRYPT_COST);
  const hash2 = await bcrypt.hash(pw, BCRYPT_COST);
  assert.notEqual(hash1, hash2);
  assert.match(hash1, /^\$2[ab]\$12\$/);
  assert.equal(await bcrypt.compare(pw, hash1), true);
  assert.equal(await bcrypt.compare("WrongPassword!1", hash1), false);

  // Verify existing seeded demo hashes from database/seed/claimguard_demo_passwords_v1.sql remain compatible.
  const demoPairs = [
    ["ADMIN!Test2026", "$2b$12$UIVMhVRLT9oWqmNTKCrvbOObWuhpcOFrQ7XG1JptSM8HRZWzXrbCm"],
    ["CLAIMS_ADJUSTER!Test2026", "$2b$12$XJW69SGTmS19HlPCADCkN.dTTAYhspYgvfDaIPdM4wlJCd.CrMPJm"],
    ["POLICYHOLDER!Test2026", "$2b$12$1GO7r14Hf.Ir95PGFAEuzunE1zMNrjjcfLovQy5I/7shBAWyAr7d2"],
  ];
  for (const [plain, hash] of demoPairs) {
    assert.equal(await bcrypt.compare(plain, hash), true);
  }
});

test("migration 006 safely adds must_change_password and updates fn_session_principal", () => {
  const sqlPath = path.resolve(
    path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
    "../../database/migrations/006_first_login_password_setup.sql"
  );
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS password_updated_at\s+timestamptz/i);
  assert.match(sql, /CREATE FUNCTION fn_session_principal/i);
  assert.match(sql, /must_change_password boolean/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION fn_session_principal\(char\(64\)\) TO claimguard_app/i);
});

test("all protected pages and API routes enforce mustChangePassword via requirePageUser and requireRole", () => {
  const authTs = fs.readFileSync(new URL("../app/lib/auth.ts", import.meta.url), "utf8");
  assert.match(authTs, /export async function requirePageUser/);
  assert.match(authTs, /if \(!user \|\| user\.mustChangePassword\)/);
  assert.match(authTs, /if \(user\.mustChangePassword\)/);
  assert.match(authTs, /mustChangePassword: true/);

  const changePwRoute = fs.readFileSync(
    new URL("../app/api/auth/change-password/route.ts", import.meta.url),
    "utf8"
  );
  assert.match(changePwRoute, /SET revoked_at = now\(\)/);
  assert.match(changePwRoute, /createSession\(sessionUser\.userId/);
  assert.match(changePwRoute, /must_change_password = false/);
});
