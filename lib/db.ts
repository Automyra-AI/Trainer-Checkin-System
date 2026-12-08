import { neon, neonConfig, type NeonQueryFunction } from "@neondatabase/serverless";
import type { CheckIn, CheckInType, Client, ClientStatus } from "./types";

// Retry only when the connection itself could not be opened (the query never
// reached Neon), so a retry can never apply a write twice. This covers the
// occasional slow connect while a suspended Neon compute wakes up.
const PRE_SEND_ERRORS = new Set(["UND_ERR_CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);

neonConfig.fetchFunction = async (input: RequestInfo | URL, init?: RequestInit) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetch(input, init);
    } catch (error) {
      const code = (error as { cause?: { code?: string } })?.cause?.code;
      if (attempt >= 3 || !code || !PRE_SEND_ERRORS.has(code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
  }
};

// Check-in types that use up a session. Keep in sync with lib/session-balance.ts.
const SESSION_DEBIT_TYPES: CheckInType[] = ["qr_checkin", "manual_session", "late_cancel"];

let cached: NeonQueryFunction<false, false> | null = null;

function db() {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Missing environment variable: DATABASE_URL");
  cached = neon(url);
  return cached;
}

type ClientRow = {
  client_id: string;
  name: string;
  qr_url: string;
  status: string;
  created_at: string | Date;
  total_sessions: number;
  remaining_sessions: number;
};

type CheckInRow = {
  client_id: string;
  name: string;
  timestamp: string | Date;
  date: string;
  manual_override: boolean;
  type: string;
  sessions_remaining: number;
};

function iso(value: string | Date | null) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function rowToClient(row: ClientRow): Client {
  return {
    clientId: row.client_id,
    name: row.name,
    qrUrl: row.qr_url,
    status: row.status as ClientStatus,
    createdAt: iso(row.created_at),
    totalSessions: Number(row.total_sessions),
    remainingSessions: Number(row.remaining_sessions)
  };
}

function rowToCheckIn(row: CheckInRow): CheckIn {
  return {
    clientId: row.client_id,
    name: row.name,
    timestamp: iso(row.timestamp),
    date: row.date,
    manualOverride: row.manual_override,
    type: row.type as CheckInType,
    sessionsRemaining: Number(row.sessions_remaining)
  };
}

export async function getClients(includeDeleted = false) {
  const sql = db();
  const rows = (await sql`
    SELECT client_id, name, qr_url, status, created_at, total_sessions, remaining_sessions
    FROM clients
    WHERE ${includeDeleted} OR status <> 'deleted'
    ORDER BY created_at ASC, client_id ASC
  `) as ClientRow[];
  return rows.map(rowToClient);
}

export async function getClient(clientId: string) {
  const sql = db();
  const rows = (await sql`
    SELECT client_id, name, qr_url, status, created_at, total_sessions, remaining_sessions
    FROM clients
    WHERE client_id = ${clientId}
  `) as ClientRow[];
  return rows[0] ? rowToClient(rows[0]) : null;
}

export async function addClient(client: Client) {
  const sql = db();
  await sql`
    INSERT INTO clients (client_id, name, qr_url, status, created_at, total_sessions, remaining_sessions)
    VALUES (${client.clientId}, ${client.name}, ${client.qrUrl}, ${client.status}, ${client.createdAt},
            ${client.totalSessions}, ${client.remainingSessions})
  `;
}

export async function updateClient(
  clientId: string,
  updates: Partial<Pick<Client, "name" | "status" | "qrUrl" | "totalSessions" | "remainingSessions">>
) {
  const sql = db();
  const rows = (await sql`
    UPDATE clients SET
      name               = COALESCE(${updates.name ?? null}, name),
      status             = COALESCE(${updates.status ?? null}, status),
      qr_url             = COALESCE(${updates.qrUrl ?? null}, qr_url),
      total_sessions     = COALESCE(${updates.totalSessions ?? null}::int, total_sessions),
      remaining_sessions = COALESCE(${updates.remainingSessions ?? null}::int, remaining_sessions)
    WHERE client_id = ${clientId}
    RETURNING client_id, name, qr_url, status, created_at, total_sessions, remaining_sessions
  `) as ClientRow[];
  return rows[0] ? rowToClient(rows[0]) : null;
}

export async function getCheckIns() {
  const sql = db();
  const rows = (await sql`
    SELECT client_id, name, "timestamp", date::text AS date, manual_override, type, sessions_remaining
    FROM check_ins
    ORDER BY "timestamp" DESC, id ASC
  `) as CheckInRow[];
  return rows.map(rowToCheckIn);
}

export async function appendCheckIn(checkIn: CheckIn) {
  const sql = db();
  await sql`
    INSERT INTO check_ins (client_id, name, "timestamp", date, manual_override, type, sessions_remaining)
    VALUES (${checkIn.clientId}, ${checkIn.name}, ${checkIn.timestamp}, ${checkIn.date},
            ${checkIn.manualOverride}, ${checkIn.type}, ${checkIn.sessionsRemaining})
  `;
}

// Refreshes the per-row "sessions_remaining" audit column for a client's check-in
// history. It intentionally does NOT touch the client's live remaining_sessions
// balance — that is a delta-based counter (debited on check-in, credited on
// delete, editable by hand), not a value derived from total_sessions.
export async function refreshCheckInHistory(clientId: string) {
  const targetClient = await getClient(clientId);
  if (!targetClient) return null;

  const sql = db();
  await sql`
    WITH ordered AS (
      SELECT id,
             COUNT(*) FILTER (WHERE type = ANY(${SESSION_DEBIT_TYPES}))
               OVER (ORDER BY "timestamp" ASC, id ASC) AS used
      FROM check_ins
      WHERE client_id = ${clientId}
    )
    UPDATE check_ins c
    SET sessions_remaining = GREATEST(${targetClient.totalSessions}::int - ordered.used, 0)
    FROM ordered
    WHERE c.id = ordered.id
  `;

  return targetClient;
}

export async function deleteCheckIn(match: Pick<CheckIn, "clientId" | "timestamp" | "type" | "manualOverride">) {
  const sql = db();
  const rows = (await sql`
    DELETE FROM check_ins
    WHERE id = (
      SELECT id FROM check_ins
      WHERE client_id = ${match.clientId}
        AND "timestamp" = ${match.timestamp}::timestamptz
        AND type = ${match.type}
        AND manual_override = ${match.manualOverride}
      ORDER BY id ASC
      LIMIT 1
    )
    RETURNING client_id, name, "timestamp", date::text AS date, manual_override, type, sessions_remaining
  `) as CheckInRow[];

  if (!rows[0]) return null;
  const deleted = rowToCheckIn(rows[0]);

  // Credit the session back, mirroring how a check-in debits one. Cap at the
  // package size only when a real package is set (total_sessions > 0).
  if (SESSION_DEBIT_TYPES.includes(deleted.type)) {
    await sql`
      UPDATE clients
      SET remaining_sessions = CASE
        WHEN total_sessions > 0 THEN LEAST(remaining_sessions + 1, total_sessions)
        ELSE remaining_sessions + 1
      END
      WHERE client_id = ${match.clientId}
    `;
  }

  await refreshCheckInHistory(match.clientId);
  return deleted;
}

export async function deleteClientCheckIns(clientId: string) {
  const sql = db();
  const rows = await sql`DELETE FROM check_ins WHERE client_id = ${clientId} RETURNING id`;
  return rows.length;
}
