import { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, errorMessage } from "@/lib/api-response";
import { getAdminByEmail, recordFailedLogin, recordSuccessfulLogin } from "@/lib/db";
import { dummyPasswordHash, verifyPassword } from "@/lib/password";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/session";

export const runtime = "nodejs";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200),
  password: z.string().min(1, "Enter your password").max(200)
});

const INVALID = "Incorrect email or password";

export async function POST(request: NextRequest) {
  let parsed: z.infer<typeof loginSchema>;
  try {
    parsed = loginSchema.parse(await request.json());
  } catch (error) {
    if (error instanceof z.ZodError) return fail(error.issues[0]?.message ?? "Invalid request", 400);
    return fail("Invalid request", 400);
  }

  try {
    const admin = await getAdminByEmail(parsed.email);

    if (!admin || !admin.isActive) {
      // Same work as a real check, so timing doesn't reveal which emails exist.
      await verifyPassword(parsed.password, await dummyPasswordHash());
      return fail(INVALID, 401);
    }

    if (admin.lockedUntil && new Date(admin.lockedUntil) > new Date()) {
      const minutes = Math.ceil((new Date(admin.lockedUntil).getTime() - Date.now()) / 60000);
      return fail(`Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, 429);
    }

    if (!(await verifyPassword(parsed.password, admin.passwordHash))) {
      await recordFailedLogin(admin.id);
      return fail(INVALID, 401);
    }

    await recordSuccessfulLogin(admin.id);
    const token = await signSession({ sub: admin.id, email: admin.email, ver: admin.sessionVersion });
    const response = ok("Signed in", { email: admin.email, name: admin.name });
    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    return response;
  } catch (error) {
    console.error("Login failed", error);
    return fail(process.env.NODE_ENV === "production" ? "Unable to sign in right now" : errorMessage(error), 500);
  }
}
