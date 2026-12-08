// Compares Neon data with the latest Google Sheets backup in backups/.
// Usage: node --env-file=.env.local scripts/verify-neon.mjs
import { readdir, readFile } from "node:fs/promises";
import { neon } from "@neondatabase/serverless";

const dirs = (await readdir(new URL("../backups/", import.meta.url))).filter((d) => d.startsWith("sheets-")).sort();
const latest = dirs.at(-1);
const backup = JSON.parse(await readFile(new URL(`../backups/${latest}/backup.json`, import.meta.url), "utf8"));
const sheetClients = backup.Clients.slice(1).filter((r) => r?.[0]);
const sheetCheckIns = backup.CheckIns.slice(1).filter((r) => r?.[0]);

const sql = neon(process.env.DATABASE_URL);
const clients = await sql`SELECT client_id, name, status, total_sessions, remaining_sessions FROM clients`;
const checkIns = await sql`SELECT client_id, COUNT(*)::int AS n FROM check_ins GROUP BY client_id`;
const byStatus = await sql`SELECT status, COUNT(*)::int AS n FROM clients GROUP BY status ORDER BY status`;

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
const neonClients = new Map(clients.map((c) => [c.client_id, c]));
const mismatches = [];
for (const row of sheetClients) {
  const c = neonClients.get(row[0]);
  if (!c) { mismatches.push(`missing client ${row[0]}`); continue; }
  if (c.name !== (row[1] ?? "")) mismatches.push(`${row[0]} name`);
  if (c.total_sessions !== num(row[5])) mismatches.push(`${row[0]} total_sessions`);
  if (c.remaining_sessions !== num(row[6])) mismatches.push(`${row[0]} remaining_sessions`);
}
const sheetCounts = new Map();
for (const row of sheetCheckIns) sheetCounts.set(row[0], (sheetCounts.get(row[0]) ?? 0) + 1);
const neonCounts = new Map(checkIns.map((r) => [r.client_id, r.n]));
for (const [id, n] of sheetCounts) if (neonCounts.get(id) !== n) mismatches.push(`${id} check-ins sheet=${n} neon=${neonCounts.get(id) ?? 0}`);

console.log(`Backup: ${latest}`);
console.log(`Clients   sheet=${sheetClients.length} neon=${clients.length}`);
console.log(`Check-ins sheet=${sheetCheckIns.length} neon=${[...neonCounts.values()].reduce((a, b) => a + b, 0)}`);
console.log("Clients by status:", byStatus.map((r) => `${r.status}=${r.n}`).join(", "));
console.log(mismatches.length ? `MISMATCHES (${mismatches.length}):\n  ${mismatches.join("\n  ")}` : "All clients, balances and per-client check-in counts match.");
