import { NextResponse } from "next/server";
import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

type NotificationRecord = {
  id?: string;
  recipient_player_id?: string;
  notification_type?: string;
  title?: string;
  body?: string;
  href?: string;
};

export async function POST(request: Request) {
  const secret = process.env.BASE25_PUSH_WEBHOOK_SECRET;
  const supplied = request.headers.get("x-base25-push-secret");
  if (!secret || !supplied || supplied !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@base25.pro";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!publicKey || !privateKey || !supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Push service is not configured" }, { status: 503 });
  }

  let payload: { record?: NotificationRecord; type?: string; table?: string; schema?: string };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const record = payload.record;
  if (payload.type !== "INSERT" || payload.table !== "notifications" || !record?.recipient_player_id) {
    return NextResponse.json({ ignored: true }, { status: 202 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  webpush.setVapidDetails(subject, publicKey, privateKey);
  const { data: rows, error } = await admin
    .from("push_subscriptions")
    .select("id,subscription")
    .eq("player_id", record.recipient_player_id);

  if (error) {
    return NextResponse.json({ error: "Could not load push subscriptions" }, { status: 500 });
  }

  const href = typeof record.href === "string" && record.href.startsWith("/") ? record.href : "/notifications";
  const message = JSON.stringify({
    title: record.title || "BASE25 PRO",
    body: record.body || "You have a new BASE25 update.",
    url: href,
    tag: record.notification_type || "base25-update",
  });

  const outcomes = await Promise.all((rows || []).map(async (row) => {
    try {
      await webpush.sendNotification(row.subscription, message, { TTL: 60 });
      return { ok: true };
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await admin.from("push_subscriptions").delete().eq("id", row.id);
      }
      return { ok: false };
    }
  }));

  return NextResponse.json({
    sent: outcomes.filter((result) => result.ok).length,
    failed: outcomes.filter((result) => !result.ok).length,
  });
}
