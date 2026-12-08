// Creates an admin login, or resets the password of an existing one.
//
//   npm run admin:create -- admin@example.com                 # generates a strong password
//   npm run admin:create -- admin@example.com "Their Name"
//   ADMIN_PASSWORD='...' npm run admin:create -- admin@example.com
//
// Resetting a password also signs that admin out everywhere.
// Hash format must match lib/password.ts.
import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { neon } from "@neondatabase/serverless";

const scrypt = promisify(scryptCallback);
const [emailArg, nameArg = ""] = process.argv.slice(2);

if (!emailArg || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailArg)) {
  console.error("Usage: npm run admin:create -- <email> [name]");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set (put it in .env.local).");
  process.exit(1);
}

const email = emailArg.trim().toLowerCase();
const generated = !process.env.ADMIN_PASSWORD;
const password = process.env.ADMIN_PASSWORD || randomBytes(18).toString("base64url");
if (password.length < 12) {
  console.error("ADMIN_PASSWORD must be at least 12 characters.");
  process.exit(1);
}

const salt = randomBytes(16);
const key = await scrypt(password.normalize("NFKC"), salt, 64, { N: 16384, r: 8, p: 1 });
const passwordHash = `scrypt$16384$8$1$${salt.toString("base64")}$${key.toString("base64")}`;

const sql = neon(process.env.DATABASE_URL);

// Same definition as db/schema.sql, so this works on a database that predates the login.
await sql`
  CREATE TABLE IF NOT EXISTS admin_users (
    id               BIGSERIAL PRIMARY KEY,
    email            TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
    name             TEXT NOT NULL DEFAULT '',
    password_hash    TEXT NOT NULL,
    is_active        BOOLEAN NOT NULL DEFAULT true,
    failed_attempts  INTEGER NOT NULL DEFAULT 0,
    locked_until     TIMESTAMPTZ,
    session_version  INTEGER NOT NULL DEFAULT 1,
    last_login_at    TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`;

const [row] = await sql`
  INSERT INTO admin_users (email, name, password_hash)
  VALUES (${email}, ${nameArg}, ${passwordHash})
  ON CONFLICT (email) DO UPDATE SET
    password_hash   = EXCLUDED.password_hash,
    name            = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE admin_users.name END,
    is_active       = true,
    failed_attempts = 0,
    locked_until    = NULL,
    session_version = admin_users.session_version + 1
  RETURNING id, email, (xmax = 0) AS created
`;

console.log(`${row.created ? "Created" : "Updated"} admin #${row.id}: ${row.email}`);
if (generated) {
  console.log(`Password: ${password}`);
  console.log("Store it in a password manager now; it is not saved anywhere in plain text.");
}
