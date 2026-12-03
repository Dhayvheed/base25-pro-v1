"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Target = { id: string; username: string; player_code: string; elo_rating: number; photo_url: string | null };

function NewDuelContent() {
  const params = useSearchParams();
  const targetId = params.get("target");
  const [target, setTarget] = useState<Target | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !targetId) {
        setError("No challenge target was selected. Return to the leaderboard and choose the player above you.");
        setLoading(false);
        return;
      }
      const { data, error: queryError } = await supabase.from("players").select("id,username,player_code,elo_rating,photo_url,designation,account_status").eq("id", targetId).maybeSingle();
      if (!active) return;
      if (queryError || !data || data.designation === "boardman" || data.designation === "house_ghost" || !["active","new"].includes(data.account_status)) {
        setError("This player cannot receive a challenge right now.");
      } else {
        setTarget(data as Target);
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [targetId]);

  return <main className="challenge-create">
    <header className="challenge-top"><Link href="/competition?leaderboard=full#weekly-leaderboard" aria-label="Back to leaderboard">←</Link><strong>{target ? "Challenge " + target.username : "New challenge"}</strong></header>
    <div className="challenge-kicker">BILLIARDS · OFFICIAL MATCH</div>
    <h1>Throw down the<br/><span>gauntlet</span></h1>
    {loading ? <div className="challenge-loading">Loading your challenge target…</div> : error ? <div className="challenge-error">{error}<Link href="/competition?leaderboard=full#weekly-leaderboard">Back to leaderboard</Link></div> : target && <section className="challenge-match-card">
      <div className="challenge-versus">
        <div><span className="challenge-ball">S</span><strong>You</strong><small>Your rank</small></div>
        <b className="challenge-cross">×</b>
        <div><span className="challenge-ball target-ball">{target.username.charAt(0).toUpperCase()}</span><strong>{target.username}</strong><small>{target.player_code}</small></div>
      </div>
      <div className="challenge-ratings"><div><small>{target.username.toUpperCase()} · PLAYER</small><strong>{Number(target.elo_rating||0).toLocaleString("en-NG")}</strong></div><div><small>CHALLENGE TARGET</small><strong>Ranked above you</strong></div></div>
    </section>}
    <section className="challenge-note"><b>Challenge setup</b><p>This page is now connected to the player you selected. Match scheduling, reply time, wager and message submission will be enabled once the challenge record supports saving those details. Nothing will be sent or created from this screen yet.</p></section>
    <Link className="challenge-back" href="/competition?leaderboard=full#weekly-leaderboard">Back to weekly leaderboard</Link>
    <style jsx>{`
      .challenge-create{width:min(100% - 24px,440px);margin:0 auto;padding:14px 0 110px;color:#f3f6ef;min-height:100vh}
      .challenge-top{display:flex;align-items:center;gap:12px;margin-bottom:20px}.challenge-top>a{display:grid;place-items:center;width:44px;height:44px;border:1px solid #26382b;border-radius:14px;background:#0d1510;color:#f4f6ef;text-decoration:none;font-size:24px}.challenge-top strong{font-size:17px;font-weight:900}
      .challenge-kicker{font:800 10px monospace;letter-spacing:.16em;color:#c5f36a}
      h1{margin:8px 0 17px;font-size:clamp(32px,8vw,40px);line-height:1.02;letter-spacing:-.055em;font-weight:950}h1 span{color:#c5f36a}
      .challenge-match-card{padding:17px;border:1px solid #294331;border-radius:20px;background:radial-gradient(ellipse at 85% 0%,#164525 0%,transparent 50%),linear-gradient(145deg,#0d1a11,#08100b)}
      .challenge-versus{display:grid;grid-template-columns:1fr 36px 1fr;align-items:center;text-align:center}.challenge-versus>div{display:grid;justify-items:center;gap:6px}.challenge-ball{display:grid;place-items:center;width:58px;height:58px;border:2px solid #c5f36a;border-radius:50%;color:#c5f36a;font-size:24px;font-weight:900}.target-ball{border-color:#e6c65b;color:#e6c65b}.challenge-versus strong{font-size:15px}.challenge-versus small{color:#9bad9b;font:9px monospace;text-transform:uppercase}.challenge-cross{color:#c5f36a;font-size:26px}
      .challenge-ratings{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:18px}.challenge-ratings>div{display:grid;gap:6px;padding:11px;border:1px solid #26372b;border-radius:12px;background:#0a120d}.challenge-ratings small{font:800 8px monospace;letter-spacing:.08em;color:#9bad9b}.challenge-ratings strong{font-size:20px;color:#f4f6ef}
      .challenge-note{margin-top:18px;padding:16px;border:1px solid #2a3c2e;border-radius:16px;background:#0d1510}.challenge-note b{color:#c5f36a;font:800 10px monospace;letter-spacing:.12em;text-transform:uppercase}.challenge-note p{margin:9px 0 0;color:#aab8aa;font-size:12px;line-height:1.6}
      .challenge-loading,.challenge-error{padding:18px;border:1px solid #2b4230;border-radius:14px;background:#0d1510;color:#aebcaf;font-size:13px}.challenge-error{display:grid;gap:12px;color:#f4c2b7}.challenge-error a{color:#c5f36a}.challenge-back{display:block;margin-top:18px;color:#c5f36a;text-align:center;font-size:12px;font-weight:800;text-decoration:none}
    `}</style>
  </main>;
}

export default function NewDuelPage() { return <Suspense fallback={<main className="challenge-create"><p>Loading challenge setup…</p></main>}><NewDuelContent /></Suspense>; }
