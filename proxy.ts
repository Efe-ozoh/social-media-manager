import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

// Everything requires login except the login page, the login endpoint, the
// platform OAuth callbacks and the cron endpoint (SPEC section 12). A callback
// is protected by its own one-shot `state` cookie, and the browser arrives
// from the provider as a top-level navigation. The cron route is protected by
// its own CRON_SECRET check instead (lib/cron-auth.ts).
export const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/api/auth/linkedin/callback",
  "/api/auth/meta/callback",
  "/api/cron/dispatch",
  // PWA plumbing: the browser fetches these without a session and before the
  // user logs in. None of them contain private data.
  "/manifest.webmanifest",
  "/sw.js",
  "/offline",
  "/icons",
];

/** Paths that match only their own URL; a child path stays private. */
const EXACT_ONLY = new Set(["/manifest.webmanifest", "/sw.js", "/offline"]);

/** True when the path needs no session. Exported so the test drives it. */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => {
    if (pathname === path) return true;
    if (EXACT_ONLY.has(path)) return false;
    return pathname.startsWith(`${path}/`);
  });
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (await verifySessionToken(token)) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  const next = `${pathname}${search}`;
  if (pathname !== "/") loginUrl.searchParams.set("next", next);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    // Skip Next internals and static assets.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
