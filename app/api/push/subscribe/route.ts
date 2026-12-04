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

  let subscription: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  try {
    subscription = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid subscription payload" }, { status: 400 });
  }

  if (
    typeof subscription.endpoint !== "string" ||
    !subscription.endpoint.startsWith("https://") ||
    typeof subscription.keys?.p256dh !== "string" ||
    typeof subscription.keys?.auth !== "string"
  ) {
    return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 });
  }

  const { error } = await auth.admin.from("push_subscriptions").upsert(
    {
      player_id: auth.playerId,
      endpoint: subscription.endpoint,
      subscription,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );

  if (error) return NextResponse.json({ error: "Could not save push subscription" }, { status: 500 });
  return NextResponse.json({ subscribed: true });
}
