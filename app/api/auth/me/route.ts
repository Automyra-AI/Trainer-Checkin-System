import { NextRequest } from "next/server";
import { fail, ok, errorMessage } from "@/lib/api-response";
import { getSessionAdmin } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const admin = await getSessionAdmin(request);
    if (!admin) return fail("Unauthorized", 401);
    return ok("Signed in", { email: admin.email, name: admin.name });
  } catch (error) {
    return fail(errorMessage(error), 500);
  }
}
