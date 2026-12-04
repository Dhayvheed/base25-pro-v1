import { createClient } from "@supabase/supabase-js";

export async function getAuthenticatedPlayer(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !url || !anonKey || !serviceRoleKey) {
    return { error: "Authentication or server configuration missing" as const };
  }

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) return { error: "Unauthorized" as const };

  const { data: profile, error: profileError } = await userClient.rpc("get_my_base25_player_profile");
  const own = Array.isArray(profile) ? profile[0] : profile;
  if (profileError || !own?.id) return { error: "Linked BASE25 player profile required" as const };

  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { playerId: own.id as string, admin };
}
