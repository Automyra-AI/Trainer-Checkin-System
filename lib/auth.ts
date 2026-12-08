import { timingSafeEqual } from "crypto";
import { NextRequest } from "next/server";
import { getAdminById } from "./db";
import { SESSION_COOKIE, verifySession } from "./session";

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The signed-in admin for this request, or null. Checks the account still exists and is active. */
export async function getSessionAdmin(request: NextRequest) {
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return null;

  const admin = await getAdminById(session.sub);
  if (!admin || !admin.isActive || admin.sessionVersion !== session.ver) return null;
  return admin;
}

/**
 * Admin APIs accept either a logged-in dashboard session (cookie) or, for
 * scripts and integrations, the ADMIN_API_TOKEN as `x-admin-token` or a Bearer
 * token. With neither, the request is refused: nothing is open by default.
 */
export async function isAdminRequest(request: NextRequest) {
  const apiToken = process.env.ADMIN_API_TOKEN;
  if (apiToken) {
    const headerToken = request.headers.get("x-admin-token");
    const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if ((headerToken && safeEqual(headerToken, apiToken)) || (bearer && safeEqual(bearer, apiToken))) return true;
  }

  return Boolean(await getSessionAdmin(request));
}
