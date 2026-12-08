import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// The address clients use (trainer-checkin-system-green.vercel.app) belongs to a
// Vercel project that has no database settings. Requests to it are proxied to
// the deployment that does, while the browser stays on the -green address.
// No secrets are needed for this: the repo is public, so none may live in code.
const BACKEND_ORIGIN = "https://trainer-checkin-system.vercel.app";
const PROXIED_HOSTS = new Set(["trainer-checkin-system-green.vercel.app"]);
const PUBLIC_HOST_HEADER = "x-tc-public-host";

function hostOf(value: string | null) {
  return (value ?? "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
}

// The address the visitor actually sees. Taken from the proxy's header only when
// it names an allowlisted host, so a forged header can't redirect anyone off-site.
function publicOrigin(request: NextRequest) {
  for (const candidate of [request.headers.get(PUBLIC_HOST_HEADER), request.headers.get("x-forwarded-host")]) {
    const host = hostOf(candidate);
    if (PROXIED_HOSTS.has(host)) return `https://${host}`;
  }
  return request.nextUrl.origin;
}

export async function middleware(request: NextRequest) {
  const host = hostOf(request.headers.get("host"));
  const { pathname, search } = request.nextUrl;

  if (PROXIED_HOSTS.has(host)) {
    // Everything, build assets included: this project's own build may differ.
    const headers = new Headers(request.headers);
    headers.set(PUBLIC_HOST_HEADER, host);
    return NextResponse.rewrite(new URL(pathname + search, BACKEND_ORIGIN), { request: { headers } });
  }

  if (pathname === "/") return NextResponse.redirect(new URL("/dashboard", publicOrigin(request)));

  const isLogin = pathname === "/login" || pathname.startsWith("/login/");
  const isDashboard = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  if (!isLogin && !isDashboard) return NextResponse.next();

  // Page-level guard: send visitors without a valid session to /login.
  // API routes do their own (stricter, DB-backed) check via lib/auth.ts.
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value).catch(() => null);
  const origin = publicOrigin(request);

  if (isLogin) return session ? NextResponse.redirect(new URL("/dashboard", origin)) : NextResponse.next();
  if (!session) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("next", pathname + search);
    return NextResponse.redirect(loginUrl);
  }
  return NextResponse.next();
}

export const config = {
  // Every path, so all requests to a proxied host are caught.
  matcher: ["/:path*"]
};
