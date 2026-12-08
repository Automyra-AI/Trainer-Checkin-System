import { ok } from "@/lib/api-response";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";

export async function POST() {
  const response = ok("Signed out", null);
  response.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return response;
}
