"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

function decodeVapidKey(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export default function PushNotificationSettings() {
  const [supported, setSupported] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [homeScreenRequired, setHomeScreenRequired] = useState(false);

  useEffect(() => {
    const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    setHomeScreenRequired(isIOS && !standalone);
    const available = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setSupported(available);
    if (!available || !publicKey) return;

    let active = true;
    navigator.serviceWorker.register("/service-worker.js")
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => { if (active) setSubscribed(Boolean(subscription)); })
      .catch(() => { if (active) setMessage("Push notifications are not available in this browser."); });
    return () => { active = false; };
  }, []);

  async function enable() {
    if (!supabase || !publicKey || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) {
        setMessage("Log in with your linked BASE25 player account first.");
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setMessage(permission === "denied" ? "Notifications are blocked in your device settings." : "Allow notifications to enable push alerts.");
        return;
      }

      const registration = await navigator.serviceWorker.register("/service-worker.js");
      const ready = await navigator.serviceWorker.ready;
      const subscription = await ready.pushManager.getSubscription() ||
        await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(publicKey),
        });

      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(subscription),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not enable push notifications.");
      setSubscribed(true);
      setMessage("Push alerts are enabled on this device.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not enable push notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (!supabase || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        setSubscribed(false);
        return;
      }
      const response = await fetch("/api/push/unsubscribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not turn off push notifications.");
      await subscription.unsubscribe();
      setSubscribed(false);
      setMessage("Push alerts are turned off on this device.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not turn off push notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="push-settings" aria-label="Push notification settings">
      <div className="push-settings-copy">
        <h2>PHONE ALERTS</h2>
        <p>Get challenge updates even when BASE25 PRO is closed.</p>
        {homeScreenRequired && <p className="push-settings-note">On iPhone: use Safari’s Share menu and choose Add to Home Screen first. Open BASE25 PRO from that icon to enable alerts.</p>}
        {!supported && <p className="push-settings-note">This browser does not support web push notifications.</p>}
        {!publicKey && <p className="push-settings-note">Push notifications are being configured by BASE25.</p>}
        {message && <p className="push-settings-message" role="status">{message}</p>}
      </div>
      <button
        type="button"
        disabled={busy || !supported || !publicKey || homeScreenRequired}
        onClick={() => void (subscribed ? disable() : enable())}
      >
        {busy ? "Please wait…" : subscribed ? "Turn off alerts" : "Enable phone alerts"}
      </button>
      <style jsx>{`
        .push-settings{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px;margin:0 0 22px;border:1px solid #35483a;border-radius:18px;background:linear-gradient(120deg,#121f17,#0b100d)}
        .push-settings-copy{min-width:0}
        h2{margin:0 0 6px;color:#c5f36a;font:800 10px 'DM Mono',monospace;letter-spacing:.16em}
        p{margin:0;color:#c5cec4;font-size:12px;line-height:1.5}
        .push-settings-note,.push-settings-message{margin-top:8px;color:#e0c65a}
        button{flex-shrink:0;min-height:42px;padding:0 15px;border:1px solid #c5f36a;border-radius:12px;background:#c5f36a;color:#11170b;font-size:12px;font-weight:800}
        button:disabled{opacity:.45;cursor:not-allowed}
        @media(max-width:560px){.push-settings{align-items:flex-start;flex-direction:column}.push-settings button{width:100%}}
      `}</style>
    </section>
  );
}
