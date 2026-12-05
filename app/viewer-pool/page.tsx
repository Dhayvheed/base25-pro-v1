"use client";
import "./viewer-pool.css";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type MatchRow = {
  id: string;
  played_at: string;
  player_one_id: string;
  player_two_id: string;
  winner_id: string | null;
  one?: { username: string } | null;
  two?: { username: string } | null;
};
type Profile = { id: string; username?: string; player_code?: string };

const money = (v: number) => "₦" + Math.round(v).toLocaleString("en-NG");

export default function ViewerPoolPage() {
  const [authReady, setAuthReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [stakeText, setStakeText] = useState("500");
  const [demoStakes, setDemoStakes] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!supabase) { setAuthReady(true); setLoading(false); setError("BASE25 PRO data connection is unavailable."); return; }
    let active = true;
    const load = async () => {
      const { data: sessionData } = await supabase!.auth.getSession();
      if (!active) return;
      const user = sessionData.session?.user;
      setSignedIn(Boolean(user));
      if (user) {
        const { data: p, error: pe } = await supabase!.rpc("get_my_base25_player_profile");
        if (!active) return;
        const row = Array.isArray(p) ? p[0] : p;
        if (!pe && row?.id) setProfile(row as Profile);
      }
      setAuthReady(true);
      const { data, error: me } = await supabase!
        .from("matches")
        .select("id,played_at,player_one_id,player_two_id,winner_id,one:players!matches_player_one_id_fkey(username),two:players!matches_player_two_id_fkey(username)")
        .order("played_at", { ascending: false })
        .limit(5);
      if (!active) return;
      if (me) setError("Recent match data could not be loaded.");
      setMatches((data || []).map((m: any) => ({ ...m, one: Array.isArray(m.one) ? m.one[0] : m.one, two: Array.isArray(m.two) ? m.two[0] : m.two })) as MatchRow[]);
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, []);

  const profileUrl = useMemo(() => {
    if (typeof window === "undefined" || !profile?.player_code) return "";
    return window.location.origin + "/viewer-pool/profile/" + encodeURIComponent(profile.player_code);
  }, [profile?.player_code]);

  const choose = (playerId: string) => {
    setPicked(playerId);
    setNotice("");
  };
  const placeDemoStake = () => {
    const amount = Math.floor(Number(stakeText));
    if (!signedIn) { setNotice("Log in to join a Viewer Pool."); return; }
    if (!picked) { setNotice("Choose a player first."); return; }
    if (!Number.isFinite(amount) || amount < 100) { setNotice("Minimum demo stake is ₦100."); return; }
    setDemoStakes(prev => ({ ...prev, [picked]: (prev[picked] || 0) + amount }));
    setNotice("Preview stake added locally. It is not saved and no money moved.");
  };

  const latest = matches[0] || null;
  const sideA = latest?.player_one_id || "a";
  const sideB = latest?.player_two_id || "b";
  const poolA = 12000 + (demoStakes[sideA] || 0);
  const poolB = 8000 + (demoStakes[sideB] || 0);
  const total = poolA + poolB;
  const demoAmount = Math.floor(Number(stakeText) || 0);
  const selectedSideTotal = picked === sideA ? poolA : picked === sideB ? poolB : 0;
  const estimatedPayout = picked && demoAmount >= 100 && selectedSideTotal > 0 ? (demoAmount / (selectedSideTotal + demoAmount)) * (total + demoAmount) * 0.9 : 0;

  return <main className="shell redesign-shell viewer-pool-page">
    <SiteNavigation />
    <div className="vp-wrap">
      <div className="vp-kicker">BASE25 PRO · SPECTATOR FEATURE</div>
      <div className="vp-head">
        <div><h1>Viewer Pool</h1><p>Back a player. Watch the pool grow.</p></div>
        <span className="vp-demo-tag">PREVIEW</span>
      </div>
      <div className="vp-alert"><strong>Preview mode</strong><span>This is a UI preview only. Demo amounts are sample figures; stakes are not saved and no real money moves. Real wallet functions remain disabled.</span></div>

      <section className="vp-card vp-wallet">
        <div className="vp-card-head"><div><span className="vp-label">YOUR VIEWER PROFILE</span><h2>{authReady ? (signedIn ? profile?.username || "BASE25 member" : "Sign in to continue") : "Checking account…"}</h2></div><span className="vp-avatar">{profile?.username?.[0]?.toUpperCase() || "V"}</span></div>
        <div className="vp-wallet-grid">
          <div><small>Available balance</small><strong>—</strong><em>Wallet setup pending</em></div>
          <div><small>Your active stakes</small><strong>—</strong><em>Not connected yet</em></div>
        </div>
        {signedIn ? <div className="vp-profile-link"><span>Personal profile link</span><code>{profile?.player_code ? "/viewer-pool/profile/" + profile.player_code : "Player profile not linked"}</code><button type="button" onClick={() => { if(profileUrl) { void navigator.clipboard?.writeText(profileUrl); setNotice("Profile link copied."); } }}>Copy link</button></div> : <Link className="vp-primary" href="/login">Log in to your profile</Link>}
      </section>

      <section className="vp-card">
        <div className="vp-card-head"><div><span className="vp-label">MATCH POOL</span><h2>{latest ? "Latest official match" : "Waiting for a match"}</h2></div><span className="vp-status">{latest ? "DEMO POOL" : "NOT OPEN"}</span></div>
        {loading ? <p className="vp-muted">Loading official match data…</p> : latest ? <>
          <div className="vp-match-meta">Recorded {new Date(latest.played_at).toLocaleDateString("en-NG",{day:"numeric",month:"short",year:"numeric"})} · Sample pool only</div>
          <div className="vp-versus">
            <button type="button" className={"vp-player "+(picked===sideA?"selected":"")} onClick={()=>choose(sideA)}><span>{latest.one?.username || "Player 1"}</span><b>{money(poolA)}</b><small>sample pool · {picked===sideA?"Selected":"Tap to select"}</small></button>
            <span className="vp-vs">VS</span>
            <button type="button" className={"vp-player "+(picked===sideB?"selected":"")} onClick={()=>choose(sideB)}><span>{latest.two?.username || "Player 2"}</span><b>{money(poolB)}</b><small>sample pool · {picked===sideB?"Selected":"Tap to select"}</small></button>
          </div>
          <div className="vp-pool-bar"><i style={{width: (poolA/total*100)+"%"}}/><i style={{width:(poolB/total*100)+"%"}}/></div>
          <div className="vp-pool-labels"><span>{Math.round(poolA/total*100)}% backed</span><span>{Math.round(poolB/total*100)}% backed</span></div>
          <div className="vp-total"><small>Total sample pool</small><strong>{money(total)}</strong><span>Sample figures only · not live stakes</span></div>
        </> : <p className="vp-muted">No official matches found yet. Admin will open a pool before an upcoming match.</p>}
      </section>

      <section className="vp-card">
        <div className="vp-card-head"><div><span className="vp-label">PLACE YOUR STAKE</span><h2>Back your pick</h2></div></div>
        <p className="vp-muted">Choose a sample amount or enter your own. The payout estimate changes with the pool.</p>
        <div className="vp-amount-chips">{[100,500,1000,2000,5000].map(v=><button type="button" key={v} className={Number(stakeText)===v?"active":""} onClick={()=>setStakeText(String(v))}>{money(v)}</button>)}</div>
        <label className="vp-input-label" htmlFor="vp-stake">Amount (₦)</label><input id="vp-stake" type="number" min="100" step="100" value={stakeText} onChange={e=>setStakeText(e.target.value)}/>
        <div className="vp-estimate"><span>Estimated payout if your pick wins</span><strong>{picked && demoAmount >= 100 ? money(estimatedPayout) : "—"}</strong><small>Sample estimate only · assumes a 10% fee and no further stakes.</small></div>
        <button type="button" className="vp-primary" onClick={placeDemoStake}>Add preview stake</button>
        {notice&&<div className="vp-notice" role="status">{notice}</div>}
      </section>

      <section className="vp-card vp-rules"><h2>How it works</h2><ol><li>Admin opens a pool for an official match.</li><li>Viewers get a few minutes to back either player.</li><li>Admin locks the pool before play starts.</li><li>With backers on both sides, winners share the pool after the proposed 10% fee.</li><li>If only one side has backers, that side gets a full refund with no fee.</li><li>Voided match means full refund to everyone.</li></ol><p>Final rules, wallet funding and real-money activity remain subject to legal and payment review.</p></section>

      {error&&<p className="vp-error">{error}</p>}
      <section className="vp-card vp-recent"><div className="vp-card-head"><h2>Recent official matches</h2><Link href="/matches">History →</Link></div>{matches.slice(0,4).map(m=><div className="vp-recent-row" key={m.id}><span>{m.one?.username||"Player"} <b>vs</b> {m.two?.username||"Player"}</span><small>{new Date(m.played_at).toLocaleDateString("en-NG",{day:"numeric",month:"short"})}</small></div>)}</section>
    </div>
  </main>;
}
