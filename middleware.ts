import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// The live site. Old addresses below forward here, keeping the path and query,
// so QR codes already printed with an old address still check clients in.
const CANONICAL_HOST = "trainer-checkin-system.vercel.app";
const LEGACY_HOSTS = new Set(["trainer-checkin-system-green.vercel.app"]);

export async function middleware(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  if (LEGACY_HOSTS.has(host)) {
    const target = new URL(request.nextUrl.pathname + request.nextUrl.search, `https://${CANONICAL_HOST}`);
    // 308 keeps the method and body, so even a direct POST to /api/checkin is forwarded intact.
    return NextResponse.redirect(target, 308);
  }

  const { pathname, search } = request.nextUrl;
  const isLogin = pathname === "/login" || pathname.startsWith("/login/");
  const isDashboard = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  if (!isLogin && !isDashboard) return NextResponse.next();

  // Page-level guard: send visitors without a valid session to /login.
  // API routes do their own (stricter, DB-backed) check via lib/auth.ts.
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value).catch(() => null);

  if (isLogin) {
    if (session) return NextResponse.redirect(new URL("/dashboard", request.url));
    return NextResponse.next();
  }

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname + search);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Everything except Next.js build assets, so legacy-host requests are always caught.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"]
};
