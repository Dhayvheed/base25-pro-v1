import { NextResponse } from "next/server";
import { getAuthenticatedPlayer } from "@/lib/push-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await getAuthenticatedPlayer(request);
  if ("error" in auth) {
    const authError = auth.error || "Authentication failed";
    const status = authError === "Unauthorized" ? 401 : authError.includes("missing") ? 503 : 403;
    return NextResponse.json({ error: authError }, { status });
  }

  let body: { endpoint?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (typeof body.endpoint !== "string" || !body.endpoint.startsWith("https://")) {
    return NextResponse.json({ error: "Invalid endpoint" }, { status: 400 });
  }

  const { error } = await auth.admin
    .from("push_subscriptions")
    .delete()
    .eq("player_id", auth.playerId)
    .eq("endpoint", body.endpoint);

  if (error) return NextResponse.json({ error: "Could not remove push subscription" }, { status: 500 });
  return NextResponse.json({ subscribed: false });
}
