"use client";
import "./viewer-pool.css";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type Pool = {
  id: string;
  player_one_id: string;
  player_two_id: string;
  state: string;
  opens_at: string;
  locks_at: string;
  scheduled_for: string;
  fee_bps: number;
  total_kobo: number;
  player_one_total_kobo: number;
  player_two_total_kobo: number;
  player_one_backers: number;
  player_two_backers: number;
  one?: { username: string } | null;
  two?: { username: string } | null;
};
type StakeRequest = {
  id: string;
  stake_status?: string | null;
  stake_payout_kobo?: number | null;
  pool_id: string;
  player_id: string;
  amount_kobo: number;
  payment_reference: string | null;
  status: string;
  created_at: string;
  stake_id: string | null;
};
type Payout = {
  id: string;
  pool_id: string;
  stake_id: string;
  payout_type: "winnings" | "refund";
  amount_kobo: number;
  status: "pending" | "paid";
  payment_reference: string | null;
  created_at: string;
};
type Profile = { id: string; username?: string; player_code?: string };

const money = (kobo: number) => "₦" + Math.floor(Math.max(0, Number(kobo || 0)) / 100).toLocaleString("en-NG");
const feePercent = (bps: number) => (Number(bps || 0) / 100).toFixed(Number(bps || 0) % 100 === 0 ? 0 : 2) + "%";
const statusText: Record<string, string> = {
  pending: "Awaiting payment confirmation",
  confirmed: "Confirmed in pool",
  active: "Confirmed in pool",
  rejected: "Payment request rejected",
  won: "Won",
  lost: "Lost",
  refunded: "Refunded",
  paid: "Paid",
};

export default function ViewerPoolPage() {
  const [signedIn, setSignedIn] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pool, setPool] = useState<Pool | null>(null);
  const [requests, setRequests] = useState<StakeRequest[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState("");
  const [stakeText, setStakeText] = useState("500");
  const [redeemCode, setRedeemCode] = useState("");
  const [availableBalance, setAvailableBalance] = useState(0);
  const [requestKey, setRequestKey] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(async (initial = false) => {
    if (!supabase) {
      setError("BASE25 PRO data connection is unavailable.");
      setLoading(false);
      return;
    }
    const [{ data: sessionData }, { data: poolRows, error: poolError }] = await Promise.all([
      supabase.auth.getSession(),
      supabase.from("viewer_pools")
        .select("id,player_one_id,player_two_id,state,opens_at,locks_at,scheduled_for,fee_bps,total_kobo,player_one_total_kobo,player_two_total_kobo,player_one_backers,player_two_backers,one:players!viewer_pools_player_one_id_fkey(username),two:players!viewer_pools_player_two_id_fkey(username)")
        .in("state", ["open","locked"]).order("created_at", { ascending: false }).limit(1),
    ]);
    const user = sessionData.session?.user;
    setSignedIn(Boolean(user));
    const rawPool = poolRows?.[0] as any;
    const activePool: Pool | null = rawPool ? {
      ...rawPool,
      one: Array.isArray(rawPool.one) ? rawPool.one[0] : rawPool.one,
      two: Array.isArray(rawPool.two) ? rawPool.two[0] : rawPool.two,
    } : null;
    setPool(activePool);
    if (poolError) setError("Pool information could not be loaded. Please try again.");
    else setError("");

    if (user) {
      const [{ data: profileData }, { data: requestRows, error: requestHistoryError }, { data: payoutRows, error: payoutHistoryError }, { data: balanceRow }] = await Promise.all([
        supabase.rpc("get_my_base25_player_profile"),
        supabase.from("viewer_pool_stakes").select("id,pool_id,player_id,amount_kobo,status,created_at").order("created_at", { ascending: false }).limit(20),
        supabase.from("viewer_pool_payouts").select("id,pool_id,stake_id,payout_type,amount_kobo,status,payment_reference,created_at").order("created_at", { ascending: false }).limit(20),
        activePool ? supabase.from("viewer_pool_balances").select("balance_kobo").eq("pool_id", activePool.id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      if (requestHistoryError || payoutHistoryError) setError("Your stake and payout history could not be loaded.");
      const profileRow = Array.isArray(profileData) ? profileData[0] : profileData;
      if (profileRow?.id) setProfile(profileRow as Profile);
      const loadedRequests = (requestRows || []) as StakeRequest[];
      const confirmedStakeIds = loadedRequests.map(r => r.stake_id).filter((id): id is string => Boolean(id));
      if (confirmedStakeIds.length) {
        const { data: stakeRows } = await supabase.from("viewer_pool_stakes").select("id,status,payout_kobo").in("id", confirmedStakeIds);
        const stakeMap = new Map<string, any>((stakeRows || []).map((s: any) => [s.id, s] as [string, any]));
        loadedRequests.forEach(r => {
          const stake = r.stake_id ? stakeMap.get(r.stake_id) : null;
          if (stake) { r.stake_status = stake.status; r.stake_payout_kobo = stake.payout_kobo; }
        });
      }
      setRequests(loadedRequests);
      setPayouts((payoutRows || []) as Payout[]);
    } else {
      setProfile(null);
      setRequests([]);
      setPayouts([]);
    }
    if (initial) setLoading(false);
  }, []);

  useEffect(() => {
    void refresh(true);
    const refreshTimer = window.setInterval(() => void refresh(false), 15000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(refreshTimer);
      window.clearInterval(clockTimer);
    };
  }, [refresh]);

  const sideA = pool?.player_one_id || "";
  const sideB = pool?.player_two_id || "";
  const total = Number(pool?.total_kobo || 0);
  const poolA = Number(pool?.player_one_total_kobo || 0);
  const poolB = Number(pool?.player_two_total_kobo || 0);
  const pctA = total > 0 ? poolA / total * 100 : 50;
  const pctB = total > 0 ? poolB / total * 100 : 50;
  const amountNaira = Number(stakeText);
  const amountKobo = Number.isSafeInteger(amountNaira) && Number.isSafeInteger(amountNaira * 100) ? amountNaira * 100 : 0;
  const chosenTotal = picked === sideA ? poolA : picked === sideB ? poolB : 0;
  const feeBps = Number(pool?.fee_bps || 0);
  const estimate = (() => {
    if (!pool || !picked || amountKobo < 10000 || amountKobo % 10000 !== 0) return 0;
    const oppositeTotal = picked === sideA ? poolB : poolA;
    if (oppositeTotal === 0) return amountKobo; // one-sided pool refunds the stake in full
    const projectedTotal = total + amountKobo;
    const projectedWinning = chosenTotal + amountKobo;
    const net = projectedTotal - Math.floor(projectedTotal * feeBps / 10000);
    return Math.floor(amountKobo * net / projectedWinning);
  })();
  const ownMatch = Boolean(profile?.id && (profile.id === sideA || profile.id === sideB));
  const lockMs = pool ? new Date(pool.locks_at).getTime() : 0;
  const countdown = lockMs > now ? Math.max(0, Math.floor((lockMs - now) / 1000)) : 0;
  const countdownText = pool?.state === "locked" || countdown <= 0
    ? "Pool locked"
    : `${Math.floor(countdown / 3600)}h ${Math.floor(countdown % 3600 / 60)}m ${countdown % 60}s`;

  const redeemAccessCode = async () => {\n    if (!supabase || redeeming || !signedIn || !pool) return;\n    const cleanCode = redeemCode.trim().toUpperCase();\n    if (!cleanCode) { setNotice("Enter the access code issued by BASE25 staff."); return; }\n    setRedeeming(true); setNotice("");\n    const { data, error: redeemError } = await supabase.rpc("viewer_pool_redeem_code", { p_code: cleanCode });\n    if (redeemError) setNotice(redeemError.message || "Code could not be redeemed.");\n    else { setRedeemCode(""); setAvailableBalance(Number((data as any)?.balance_kobo || 0)); setNotice("Code redeemed. Your prepaid pool balance is ready."); await refresh(false); }\n    setRedeeming(false);\n  };\n\n  const requestStake = async () => {
    if (!supabase || busy) return;
    if (!signedIn) { setNotice("Log in to request a stake."); return; }
    if (!pool || !picked) { setNotice("Choose a player first."); return; }
    if (ownMatch) { setNotice("Players cannot stake on their own match."); return; }
    if (pool.state !== "open" || countdown <= 0) { setNotice("This pool is locked."); return; }
    if (!Number.isFinite(amountKobo) || amountKobo < 10000 || amountKobo % 10000 !== 0) {
      setNotice("Minimum stake is ₦100, in ₦100 steps."); return;
    }
    setBusy(true); setNotice("");
    const idempotencyKey = requestKey || crypto.randomUUID();
    if (!requestKey) setRequestKey(idempotencyKey);
    const { error: requestError } = await supabase.rpc("viewer_pool_request_stake", {
      p_pool_id: pool.id,
      p_player_id: picked,
      p_amount_kobo: amountKobo,
      p_payment_reference: paymentReference.trim() || null,
      p_request_key: idempotencyKey,
    });
    if (requestError) {
      const message = requestError.message || "";
      const safeMessages = [
        "Log in to request a stake",
        "Staff and owner accounts cannot stake",
        "Minimum stake is ₦100 and amounts must be in ₦100 steps",
        "Choose a player",
        "Your BASE25 player profile is not linked",
        "Pool is not open",
        "Staking window is closed",
        "Selected player is not in this pool",
        "Players cannot stake on their own match",
      ];
      const safe = safeMessages.find(item => message.includes(item));
      setNotice(safe || "Stake could not be placed. Please try again.");
    }
    else {
      setNotice("Stake request submitted. Pay BASE25 staff outside the app; your stake enters the pool after staff confirms payment.");
      setPaymentReference("");
      setRequestKey("");
      await refresh(false);
    }
    setBusy(false);
  };

  const myRequests = pool ? requests.filter(r => r.pool_id === pool.id) : requests;
  const myPayouts = pool ? payouts.filter(p => p.pool_id === pool.id) : payouts;

  return <main className="shell redesign-shell viewer-pool-page">
    <SiteNavigation />
    <div className="vp-wrap">
      <div className="vp-kicker">BASE25 PRO · SPECTATOR POOL</div>
      <div className="vp-head">
        <div><h1>Viewer Pool</h1><p>Back a player. Share the net pool if they win.</p></div>
        <span className="vp-status">{pool ? (pool.state === "open" && countdown > 0 ? "OPEN" : "LOCKED") : "NOT OPEN"}</span>
      </div>

      <section className="vp-card vp-wallet">
        <div className="vp-card-head"><div><span className="vp-label">YOUR VIEWER ACCOUNT</span><h2>{signedIn ? profile?.username || "BASE25 member" : "Sign in to participate"}</h2></div><span className="vp-avatar">{profile?.username?.[0]?.toUpperCase() || "V"}</span></div>\n        {signedIn && pool && <div className="vp-total"><small>AVAILABLE POOL BALANCE</small><strong>{money(availableBalance)}</strong><span>Credit is locked to this match pool.</span></div>}
        <p className="vp-muted">Stakes are requested and paid manually. No payment is processed inside this app.</p>
        {!signedIn && <Link className="vp-primary" href="/login">Log in</Link>}
      </section>

      {loading ? <section className="vp-card"><p className="vp-muted">Loading open pool…</p></section> : !pool ? <section className="vp-card"><h2>No pool available</h2><p className="vp-muted">No pool is open right now.</p></section> : <>
        <section className="vp-card">
          <div className="vp-card-head"><div><span className="vp-label">MATCH POOL</span><h2>{pool.one?.username || "Player 1"} vs {pool.two?.username || "Player 2"}</h2></div><span className="vp-status">{countdownText}</span></div>
          <div className="vp-match-meta">Match scheduled {new Date(pool.scheduled_for).toLocaleString("en-NG")} · Locks {new Date(pool.locks_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit"})}</div>
          <div className="vp-versus">
            <button type="button" className={"vp-player "+(picked===sideA?"selected":"")} onClick={()=>{setPicked(sideA);setRequestKey("");setNotice("");}} disabled={ownMatch}><span>{pool.one?.username || "Player 1"}</span><b>{money(poolA)}</b><small>{Number(pool.player_one_backers||0)} backers · {Math.round(pctA)}%</small></button>
            <span className="vp-vs">VS</span>
            <button type="button" className={"vp-player "+(picked===sideB?"selected":"")} onClick={()=>{setPicked(sideB);setRequestKey("");setNotice("");}} disabled={ownMatch}><span>{pool.two?.username || "Player 2"}</span><b>{money(poolB)}</b><small>{Number(pool.player_two_backers||0)} backers · {Math.round(pctB)}%</small></button>
          </div>
          <div className="vp-pool-bar"><i style={{width:pctA+"%"}}/><i style={{width:pctB+"%"}}/></div>
          <div className="vp-pool-labels"><span>{Math.round(pctA)}% on Player 1</span><span>{Math.round(pctB)}% on Player 2</span></div>
          <div className="vp-total"><small>Total confirmed pool</small><strong>{money(total)}</strong><span>House fee: {feePercent(feeBps)} · only confirmed payments count</span></div>
        </section>

        <section className="vp-card">
          <div className="vp-card-head"><div><span className="vp-label">REQUEST A STAKE</span><h2>Back your pick</h2></div></div>
          {ownMatch ? <p className="vp-muted">You are one of the players in this match. Players cannot stake on their own pool.</p> : <>
            <div className="vp-prepaid-code"><label className="vp-input-label" htmlFor="vp-access-code">BASE25 CASH ACCESS CODE</label><input id="vp-access-code" type="text" value={redeemCode} onChange={e=>setRedeemCode(e.target.value.toUpperCase())} placeholder="B25-XXXXXX"/><button type="button" className="vp-outline" disabled={redeeming||!redeemCode.trim()} onClick={()=>void redeemAccessCode()}>{redeeming?"Redeeming…":"Redeem code"}</button><small>Each code can be used once and credits only the amount paid at the counter.</small></div>\n            <p className="vp-muted">Choose a stake up to your available balance. Accepted stakes deduct balance immediately.</p>
            <div className="vp-amount-chips">{[100,500,1000,2000,5000].map(v=><button type="button" key={v} className={Number(stakeText)===v?"active":""} onClick={()=>{setStakeText(String(v));setRequestKey("");}}>{money(v*100)}</button>)}</div>
            <label className="vp-input-label" htmlFor="vp-stake">Amount (₦)</label><input id="vp-stake" type="number" min="100" step="100" value={stakeText} onChange={e=>{setStakeText(e.target.value);setRequestKey("");}}/>
            <div className="vp-total"><small>AVAILABLE BALANCE</small><strong>{money(availableBalance)}</strong></div>
            <div className="vp-estimate"><span>Estimated payout if your pick wins</span><strong>{picked && amountKobo >= 10000 ? money(estimate) : "—"}</strong><small>Estimate only. Uses current confirmed stakes and {feePercent(feeBps)} fee; later confirmed stakes can change it.</small></div>
            <button type="button" className="vp-primary" disabled={busy||pool.state!=="open"||countdown<=0||!picked||amountKobo>availableBalance} onClick={()=>void requestStake()}>{busy?"Placing…":"Place stake"}</button>
          </>}
          {notice&&<div className="vp-notice" role="status">{notice}</div>}
        </section>
      </>}

      <section className="vp-card vp-rules"><h2>How the pool is shared</h2><ol><li>Pay BASE25 staff cash and receive a prepaid access code for the amount paid.</li><li>Redeem the code once to add credit to this pool balance.</li><li>Accepted stakes deduct your pool balance immediately.</li><li>The pool locks before the match. No late stakes are accepted.</li><li>If both sides have backers, the house fee is deducted and winning backers share the net pool in proportion to their confirmed stakes.</li><li>If either side has no backers, or the pool is voided, confirmed stakes are refunded with no fee.</li><li>Winnings and refunds are paid manually by staff. The app only records payment status.</li></ol><p>There are no fixed odds. Payout estimates change as new payments are confirmed.</p></section>

      <section className="vp-card">
        <div className="vp-card-head"><h2>Your placed stakes</h2></div>
        {myRequests.length===0?<p className="vp-muted">You have no stake requests yet.</p>:myRequests.map(r=><div className="vp-recent-row" key={r.id}><span>{money(r.amount_kobo)} · {statusText[r.status]||r.status}<small>{new Date(r.created_at).toLocaleDateString("en-NG",{day:"numeric",month:"short"})}</small></div>)}
      </section>

      <section className="vp-card">
        <div className="vp-card-head"><h2>Your payouts and refunds</h2></div>
        {myPayouts.length===0?<p className="vp-muted">No payout or refund records yet.</p>:myPayouts.map(p=><div className="vp-recent-row" key={p.id}><span>{money(p.amount_kobo)} · {p.payout_type==="refund"?"Refund":"Winnings"} · {statusText[p.status]||p.status}</span><small>{new Date(p.created_at).toLocaleDateString("en-NG",{day:"numeric",month:"short"})}</small></div>)}
      </section>

      {error&&<p className="vp-error">{error}</p>}
      <p className="vp-muted">Real-money wagering is subject to legal and licensing approval. No payment provider is connected.</p>
    </div>
  </main>;
}
