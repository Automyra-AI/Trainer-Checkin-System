// One-time migration: copies Clients and CheckIns from Google Sheets into Neon.
//
// Usage:  npm run db:backup-sheets   (backup only, touches nothing)
//         npm run db:migrate-sheets  (backup, then copy into Neon)
//
// Every run first saves the full sheet data to backups/ (JSON + CSV per tab).
// Needs DATABASE_URL plus the old GOOGLE_SHEETS_ID / GOOGLE_CLIENT_EMAIL /
// GOOGLE_PRIVATE_KEY in .env.local. Safe to re-run: clients are upserted and
// check-ins are only imported when the check_ins table is empty.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { sheets } from "@googleapis/sheets";
import { JWT } from "google-auth-library";

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function count(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

function validDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function checkInType(row) {
  const value = row[5];
  if (["qr_checkin", "manual_session", "late_cancel", "no_show"].includes(value)) return value;
  return row[4] === "true" ? "manual_session" : "qr_checkin";
}

function nyDateKey(date) {
  return date.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

// 1. Read from Google Sheets.
const auth = new JWT({
  email: env("GOOGLE_CLIENT_EMAIL"),
  key: env("GOOGLE_PRIVATE_KEY").replace(/\\n/g, "\n"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"]
});
const api = sheets({ version: "v4", auth });
const spreadsheetId = env("GOOGLE_SHEETS_ID");
const [clientsRes, checkInsRes] = await Promise.all([
  api.spreadsheets.values.get({ spreadsheetId, range: "Clients!A2:G" }),
  api.spreadsheets.values.get({ spreadsheetId, range: "CheckIns!A2:G" })
]);
const clientRows = (clientsRes.data.values ?? []).filter((row) => row?.[0]);
const checkInRows = (checkInsRes.data.values ?? []).filter((row) => row?.[0]);
console.log(`Sheets: ${clientRows.length} clients, ${checkInRows.length} check-ins.`);

// 2. Back up everything (raw rows, including headers) before touching Neon.
function toCsv(rows) {
  const cell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  return rows.map((row) => row.map(cell).join(",")).join("\r\n");
}
const [rawClients, rawCheckIns] = await Promise.all([
  api.spreadsheets.values.get({ spreadsheetId, range: "Clients" }),
  api.spreadsheets.values.get({ spreadsheetId, range: "CheckIns" })
]);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupDir = new URL(`../backups/sheets-${stamp}/`, import.meta.url);
await mkdir(backupDir, { recursive: true });
await writeFile(new URL("Clients.csv", backupDir), toCsv(rawClients.data.values ?? []), "utf8");
await writeFile(new URL("CheckIns.csv", backupDir), toCsv(rawCheckIns.data.values ?? []), "utf8");
await writeFile(
  new URL("backup.json", backupDir),
  JSON.stringify({ spreadsheetId, takenAt: new Date().toISOString(), Clients: rawClients.data.values ?? [], CheckIns: rawCheckIns.data.values ?? [] }, null, 2),
  "utf8"
);
console.log(`Backup saved to ${fileURLToPath(backupDir)}`);

if (process.argv.includes("--backup-only")) {
  console.log("Backup only; Neon not touched.");
  process.exit(0);
}

// 3. Create the schema in Neon.
const sql = neon(env("DATABASE_URL"));

const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");
for (const statement of schema.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) {
  await sql.query(statement);
}
console.log("Schema ready.");

// 4. Upsert clients.
const clientIds = new Set();
for (const row of clientRows) {
  const status = ["active", "disabled", "deleted"].includes(row[3]) ? row[3] : "active";
  const createdAt = validDate(row[4]) ?? new Date();
  clientIds.add(row[0]);
  await sql`
    INSERT INTO clients (client_id, name, qr_url, status, created_at, total_sessions, remaining_sessions)
    VALUES (${row[0]}, ${row[1] ?? ""}, ${row[2] ?? ""}, ${status}, ${createdAt.toISOString()},
            ${count(row[5])}, ${count(row[6])})
    ON CONFLICT (client_id) DO UPDATE SET
      name = EXCLUDED.name, qr_url = EXCLUDED.qr_url, status = EXCLUDED.status,
      created_at = EXCLUDED.created_at, total_sessions = EXCLUDED.total_sessions,
      remaining_sessions = EXCLUDED.remaining_sessions
  `;
}
console.log(`Clients imported: ${clientIds.size}.`);

// 5. Insert check-ins (only into an empty table, so re-runs don't duplicate).
const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM check_ins`;
if (n > 0) {
  console.log(`check_ins already has ${n} rows; skipping check-in import.`);
} else {
  let imported = 0;
  const skipped = [];
  for (const [index, row] of checkInRows.entries()) {
    const sheetRow = index + 2;
    const timestamp = validDate(row[2]);
    if (!clientIds.has(row[0])) {
      skipped.push(`row ${sheetRow}: unknown client ${row[0]}`);
      continue;
    }
    if (!timestamp) {
      skipped.push(`row ${sheetRow}: invalid timestamp "${row[2]}"`);
      continue;
    }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(row[3] ?? "") ? row[3] : nyDateKey(timestamp);
    await sql`
      INSERT INTO check_ins (client_id, name, "timestamp", date, manual_override, type, sessions_remaining)
      VALUES (${row[0]}, ${row[1] ?? ""}, ${timestamp.toISOString()}, ${date},
              ${row[4] === "true"}, ${checkInType(row)}, ${count(row[6])})
    `;
    imported += 1;
  }
  console.log(`Check-ins imported: ${imported}.`);
  if (skipped.length) {
    console.log(`Skipped ${skipped.length} check-in rows:`);
    for (const line of skipped) console.log(`  - ${line}`);
  }
}

console.log("Done.");
