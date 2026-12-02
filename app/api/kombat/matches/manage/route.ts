import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

function clientFor(request: NextRequest) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !anonKey) return null;
  return createClient(url, anonKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function authorize(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return { response: NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 }) };
  }
  const supabase = clientFor(request);
  if (!supabase) return { response: NextResponse.json({ error: "Sign in to manage Kombat matches." }, { status: 401 }) };
  const token = (request.headers.get("authorization") || "").slice(7).trim();
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData.user) return { response: NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 }) };
  const { data: access, error: accessError } = await supabase.rpc("get_my_staff_access");
  const staff = Array.isArray(access) ? access[0] : null;
  if (accessError || !staff?.is_active || !["owner", "manager"].includes(staff.role)) {
    return { response: NextResponse.json({ error: "Only active Kombat owners and managers can manage matches." }, { status: 403 }) };
  }
  return { supabase };
}

export async function GET(request: NextRequest) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  const { data, error } = await auth.supabase
    .from("kombat_matches")
    .select("id,request_id,player_one_id,player_two_id,fighter_one_id,fighter_two_id,match_type,match_format,is_saturday_final,player_one_score,player_two_score,winner_id,status,played_at,published_at,voided_at,recorded_by,player_one_elo_before,player_two_elo_before,player_one_elo_after,player_two_elo_after,player_one_elo_change,player_two_elo_change,created_at,updated_at,games:kombat_match_games(id,game_number,winner_id,player_one_round_score,player_two_round_score)")
    .order("played_at", { ascending: false })
    .limit(500);
  if (error) return NextResponse.json({ error: "Kombat match history could not be loaded." }, { status: 500 });
  return NextResponse.json({ matches: data || [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  let body: { action?: string; match_id?: string; reason?: string; games?: { game_number:number; winner_id:string; player_one_round_score:number|null; player_two_round_score:number|null }[] };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!body.match_id || !["void", "delete", "edit"].includes(body.action || "") || typeof body.reason !== "string" || (body.action === "edit" && !Array.isArray(body.games))) {
    return NextResponse.json({ error: "Match action, match ID and reason are required." }, { status: 400 });
  }
  const { data, error } = body.action === "edit"
    ? await auth.supabase.rpc("admin_edit_kombat_match", {
        p_match_id: body.match_id,
        p_games: body.games,
        p_reason: body.reason,
      })
    : await auth.supabase.rpc("admin_manage_kombat_match", {
        p_action: body.action,
        p_match_id: body.match_id,
        p_reason: body.reason,
      });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : error.code === "22023" ? 400 : 500;
    return NextResponse.json({ error: error.message || "Kombat match action failed." }, { status });
  }
  return NextResponse.json({ result: data }, { headers: { "Cache-Control": "private, no-store" } });
}
