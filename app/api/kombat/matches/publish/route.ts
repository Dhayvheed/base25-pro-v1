import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

type PublishGame = {
  game_number: number;
  winner_id: string;
  player_one_round_score: number | null;
  player_two_round_score: number | null;
};

type PublishPayload = {
  request_id: string;
  player_one_id: string;
  player_two_id: string;
  fighter_one_id: string;
  fighter_two_id: string;
  match_type: "ranked" | "casual";
  match_format: "bo3" | "bo5";
  is_saturday_final: boolean;
  played_at?: string;
  games: PublishGame[];
};

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isScore(value: unknown): value is number | null {
  return value === null || (Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 99);
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 32_000) {
    return NextResponse.json({ error: "Match payload is too large." }, { status: 413 });
  }

  let body: PublishPayload;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (
    !isUuid(body?.request_id) ||
    !isUuid(body?.player_one_id) ||
    !isUuid(body?.player_two_id) ||
    !isUuid(body?.fighter_one_id) ||
    !isUuid(body?.fighter_two_id) ||
    body.player_one_id === body.player_two_id ||
    !["ranked", "casual"].includes(body.match_type) ||
    !["bo3", "bo5"].includes(body.match_format) ||
    typeof body.is_saturday_final !== "boolean" ||
    !Array.isArray(body.games) ||
    body.games.length > 5
  ) {
    return NextResponse.json({ error: "Match details are incomplete or invalid." }, { status: 400 });
  }

  if (body.is_saturday_final && (body.match_type !== "ranked" || body.match_format !== "bo5")) {
    return NextResponse.json({ error: "Saturday Final must be a ranked Best of 5." }, { status: 400 });
  }

  const gamesAreValid = body.games.every((game, index) =>
    game &&
    game.game_number === index + 1 &&
    isUuid(game.winner_id) &&
    [body.player_one_id, body.player_two_id].includes(game.winner_id) &&
    isScore(game.player_one_round_score) &&
    isScore(game.player_two_round_score)
  );

  if (!gamesAreValid) {
    return NextResponse.json({ error: "One or more game results are invalid." }, { status: 400 });
  }

  if (body.played_at && (Number.isNaN(Date.parse(body.played_at)) || Date.parse(body.played_at) > Date.now() + 5 * 60_000)) {
    return NextResponse.json({ error: "Played date is invalid or in the future." }, { status: 400 });
  }

  try {
    const authorization = request.headers.get("authorization") || "";
    const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!accessToken || !url || !anonKey) {
      return NextResponse.json({ error: "Sign in before publishing a Kombat match." }, { status: 401 });
    }
    const supabase = createClient(url, anonKey, {
      global: { headers: { Authorization: "Bearer " + accessToken } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(accessToken);
    if (userError || !userData.user) {
      return NextResponse.json({ error: "Sign in before publishing a Kombat match." }, { status: 401 });
    }

    const { data: access, error: accessError } = await supabase.rpc("get_my_staff_access");
    const staff = Array.isArray(access) ? access[0] : null;
    if (accessError || !staff?.is_active || !["owner", "manager", "attendant"].includes(staff.role)) {
      return NextResponse.json({ error: "You do not have permission to publish Kombat matches." }, { status: 403 });
    }

    const { data, error } = await supabase.rpc("publish_kombat_match", { p_payload: body });
    if (error) {
      const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500;
      return NextResponse.json({ error: error.message || "The match could not be published." }, { status });
    }

    return NextResponse.json({ result: data }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected publishing error.";
    return NextResponse.json({ error: message }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
