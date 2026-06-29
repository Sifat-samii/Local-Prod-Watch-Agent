import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC = ["/login", "/api/auth/login", "/api/events/ingest", "/api/sse"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();
  if (pathname.startsWith("/api/events/ingest")) return NextResponse.next();

  const session = req.cookies.get("pt_session");
  if (!session && !pathname.startsWith("/api/auth/login")) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (session) {
    try {
      const user = JSON.parse(session.value) as { role: string };
      if (pathname.startsWith("/admin") && user.role !== "admin") {
        return NextResponse.redirect(new URL("/shift-incharge/production", req.url));
      }
      if (pathname.startsWith("/shift-incharge") && user.role !== "shift_incharge") {
        return NextResponse.redirect(new URL("/admin/orders", req.url));
      }
    } catch {
      /* ignore */
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
