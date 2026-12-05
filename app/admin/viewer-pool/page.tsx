"use client";
import "./viewer-pool-admin.css";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type Player = { id: string; username: string; player_code?: string; designation?: string };
type Pool = { id: string; player_one_id: string; player_two_id: string; state: string; opens_at: string; locks_at: string; scheduled_for: string; total_kobo: number; player_one_total_kobo: number; player_two_total_kobo: number; match_id: string | null; one?: { username: string } | null; two?: { username: string } | null };
type Match = { id: string; played_at: string; player_one_id: string; player_two_id: string; winner_id: string | null; one?: { username: string } | null; two?: { username: string } | null };
const money = (k: number) => "₦" + Math.round(Number(k || 0) / 100).toLocaleString("en-NG");
const localInput = (d: Date) => { const x = new Date(d.getTime()-d.getTimezoneOffset()*60000); return x.toISOString().slice(0,16); };

export default function ViewerPoolAdminPage() {
  const [staff,setStaff]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [players,setPlayers]=useState<Player[]>([]),[pools,setPools]=useState<Pool[]>([]),[matches,setMatches]=useState<Match[]>([]);
  const [one,setOne]=useState(""),[two,setTwo]=useState(""),[scheduled,setScheduled]=useState(localInput(new Date(Date.now()+30*60000)));
  const [fee,setFee]=useState("10"),[matchForPool,setMatchForPool]=useState<Record<string,string>>({}),[voidReason,setVoidReason]=useState<Record<string,string>>({});
  const refresh=useCallback(async()=>{
    if(!supabase)return;
    const [{data:poolData,error:poolError},{data:matchData,error:matchError}] = await Promise.all([
      supabase.from("viewer_pools").select("id,player_one_id,player_two_id,state,opens_at,locks_at,scheduled_for,total_kobo,player_one_total_kobo,player_two_total_kobo,match_id,one:players!viewer_pools_player_one_id_fkey(username),two:players!viewer_pools_player_two_id_fkey(username)").order("created_at",{ascending:false}).limit(25),
      supabase.from("matches").select("id,played_at,player_one_id,player_two_id,winner_id,one:players!matches_player_one_id_fkey(username),two:players!matches_player_two_id_fkey(username)").order("played_at",{ascending:false}).limit(40)
    ]);
    if(poolError||matchError)setMessage("Could not refresh pool or match records. Apply the Viewer Pool migrations to the connected development database first.");
    setPools((poolData||[]).map((p:any)=>({...p,one:Array.isArray(p.one)?p.one[0]:p.one,two:Array.isArray(p.two)?p.two[0]:p.two})));
    setMatches((matchData||[]).map((m:any)=>({...m,one:Array.isArray(m.one)?m.one[0]:m.one,two:Array.isArray(m.two)?m.two[0]:m.two})));
  },[]);
  useEffect(()=>{
    let active=true;
    async function init(){
      if(!supabase){setLoading(false);setMessage("Supabase is not configured.");return;}
      const {data:{session}}=await supabase.auth.getSession();
      if(!session){if(active){setLoading(false);setMessage("Log in with an authorized BASE25 staff account.");}return;}
      const {data:access}=await supabase.rpc("get_my_staff_access");
      const row=Array.isArray(access)?access[0]:access;
      if(!active)return;
      if(!row?.is_active){setLoading(false);setMessage("Staff access required.");return;}
      setStaff(true);
      const {data:playerRows,error}=await supabase.rpc("admin_list_players");
      if(error)setMessage(error.message);
      const regular=(playerRows||[]).filter((p:Player)=>!p.designation||p.designation==="regular");
      setPlayers(regular);setOne(regular[0]?.id||"");setTwo(regular[1]?.id||"");
      await refresh();if(active)setLoading(false);
    }
    void init();return()=>{active=false};
  },[refresh]);
  const call=async(name:string,args:Record<string,unknown>,success:string)=>{
    if(!supabase||busy)return;setBusy(true);setMessage("");
    const {error}=await supabase.rpc(name,args);
    if(error)setMessage(error.message);else{setMessage(success);await refresh();}
    setBusy(false);
  };
  const create=async()=>{
    if(!supabase||busy||!one||!two||one===two)return;
    const matchTime=new Date(scheduled);
    if(Number.isNaN(matchTime.getTime())){setMessage("Choose a valid match time.");return;}
    const lockTime=new Date(matchTime.getTime()-5*60000);
    const openTime=new Date();
    if(lockTime<=openTime){setMessage("Schedule the match at least 6 minutes from now so the pool has a staking window.");return;}
    await call("viewer_pool_admin_open",{p_player_one_id:one,p_player_two_id:two,p_opens_at:openTime.toISOString(),p_locks_at:lockTime.toISOString(),p_scheduled_for:matchTime.toISOString(),p_fee_bps:Math.round(Number(fee)*100)},"Pool opened. Admin can lock it at any time before the scheduled start.");
  };
  const attachAndSettle=async(pool:Pool)=>{
    const matchId=matchForPool[pool.id];if(!matchId){setMessage("Select the official match result first.");return;}
    if(!supabase||busy)return;setBusy(true);setMessage("");
    const attach=await supabase.rpc("viewer_pool_admin_attach_match",{p_pool_id:pool.id,p_match_id:matchId});
    if(attach.error){setMessage(attach.error.message);setBusy(false);return;}
    const settle=await supabase.rpc("viewer_pool_admin_settle",{p_pool_id:pool.id});
    if(settle.error)setMessage(settle.error.message);else setMessage("Pool settled and ledger credits/refunds recorded.");
    await refresh();setBusy(false);
  };
  const compatibleMatches=(pool:Pool)=>matches.filter(m=>m.winner_id&&((m.player_one_id===pool.player_one_id&&m.player_two_id===pool.player_two_id)||(m.player_one_id===pool.player_two_id&&m.player_two_id===pool.player_one_id)));
  if(loading)return <main className="shell redesign-shell"><SiteNavigation/><div className="vp-admin"><p>Loading Viewer Pool admin…</p></div></main>;
  return <main className="shell redesign-shell"><SiteNavigation/><div className="vp-admin">
    <div className="vp-admin-top"><div><span>BASE25 PRO · STAFF</span><h1>Viewer Pool Admin</h1><p>Open a pool before a match, lock it before play, then settle from the official result.</p></div><Link href="/viewer-pool">Viewer preview →</Link></div>
    {!staff?<div className="vp-admin-notice">Staff access required. {message}</div>:<>
      <section className="vp-admin-card"><h2>Open a match pool</h2><p>Pool opens now and locks five minutes before the scheduled start. You can lock it earlier.</p>
        <div className="vp-admin-form"><label>Player 1<select value={one} onChange={e=>setOne(e.target.value)}>{players.map(p=><option key={p.id} value={p.id}>@{p.username}</option>)}</select></label><label>Player 2<select value={two} onChange={e=>setTwo(e.target.value)}>{players.map(p=><option key={p.id} value={p.id}>@{p.username}</option>)}</select></label><label>Scheduled match time<input type="datetime-local" value={scheduled} onChange={e=>setScheduled(e.target.value)}/></label><label>Proposed fee (%)<select value={fee} onChange={e=>setFee(e.target.value)}><option value="0">0%</option><option value="5">5%</option><option value="10">10%</option><option value="15">15%</option><option value="20">20%</option></select></label></div>
        <button type="button" className="vp-admin-primary" disabled={busy||!one||!two||one===two} onClick={create}>{busy?"Working…":"Open Viewer Pool"}</button>
      </section>
      <section className="vp-admin-card"><div className="vp-admin-section-head"><h2>Pool management</h2><button type="button" onClick={()=>void refresh()}>Refresh</button></div>
        {pools.length===0?<p>No pools found. Apply the Viewer Pool migrations to the development database.</p>:pools.map(pool=><article className="vp-admin-pool" key={pool.id}>
          <div className="vp-admin-pool-head"><strong>@{pool.one?.username||"Player"} <i>vs</i> @{pool.two?.username||"Player"}</strong><span className={"vp-admin-state "+pool.state}>{pool.state}</span></div>
          <div className="vp-admin-pool-stats"><span>Pool total <b>{money(pool.total_kobo)}</b></span><span>Side A <b>{money(pool.player_one_total_kobo)}</b></span><span>Side B <b>{money(pool.player_two_total_kobo)}</b></span></div>
          <p>Scheduled {pool.scheduled_for?new Date(pool.scheduled_for).toLocaleString("en-NG"):"—"}</p>
          <div className="vp-admin-actions">
            {pool.state==="open"&&<button type="button" disabled={busy} onClick={()=>void call("viewer_pool_admin_lock",{p_pool_id:pool.id},"Pool locked. No more stakes accepted.")}>Lock pool now</button>}
            {pool.state==="locked"&&!pool.match_id&&<><select value={matchForPool[pool.id]||""} onChange={e=>setMatchForPool(prev=>({...prev,[pool.id]:e.target.value}))}><option value="">Select official match result</option>{compatibleMatches(pool).map(m=><option key={m.id} value={m.id}>@{m.one?.username} vs @{m.two?.username} · {new Date(m.played_at).toLocaleDateString("en-NG")}</option>)}</select><button type="button" disabled={busy||!matchForPool[pool.id]} onClick={()=>void attachAndSettle(pool)}>Attach result &amp; settle</button></>}
            {(pool.state==="open"||pool.state==="locked")&&<><input placeholder="Reason for void/refund" value={voidReason[pool.id]||""} onChange={e=>setVoidReason(prev=>({...prev,[pool.id]:e.target.value}))}/><button type="button" className="danger" disabled={busy||(voidReason[pool.id]||"").trim().length<3} onClick={()=>void call("viewer_pool_admin_void",{p_pool_id:pool.id,p_reason:voidReason[pool.id]},"Pool voided; stakes refunded without fee.")}>Void &amp; refund</button></>}
          </div>
        </article>)}
      </section>
    </>}
    {message&&<div className="vp-admin-notice" role="status">{message}</div>}
    <p className="vp-admin-foot">Development branch only · No production changes · Real-money funding and withdrawal remain disabled until approval.</p>
  </div></main>;
}
