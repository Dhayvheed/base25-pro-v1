import { NextResponse, type NextRequest } from "next/server";

// Kombat admin access is verified by the protected admin page and its server-backed staff RPC.
// Keep middleware free of Supabase packages so it remains compatible with the Edge Runtime.
export function middleware(_request: NextRequest) {
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/kombat/:path*"],
};
