import { type NextRequest } from "next/server";
import { refreshKombatSession } from "@/lib/supabase/kombat-proxy";

export async function middleware(request: NextRequest) {
  return refreshKombatSession(request);
}

export const config = {
  matcher: ["/admin/kombat/:path*"],
};
