"use client";
import "./viewer-pool-admin.css";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type Player = { id: string; username: string; player_code?: string; designation?: string };
type Pool = {
  id: string; player_one_id: string; player_two_id: string; state: string;
  opens_at: string; locks_at: string; scheduled_for: string; fee_bps: number;
  total_kobo: number; player_one_total_kobo: number; player_two_total_kobo: number; player_one_backers: number; player_two_backers: number;
  match_id: string | null; one?: { username: string } | null; two?: { username: string } | null;
};
type Match = { id: string; played_at: string; player_one_id: string; player_two_id: string; winner_id: string | null; one?: { username: string } | null; two?: { username: string } | null };
type StakeRequest = { id: string; pool_id: string; user_id: string; player_id: string; amount_kobo: number; payment_reference: string | null; status: string; created_at: string };
type Payout = { id: string; pool_id: string; user_id: string; stake_id: string; payout_type: string; amount_kobo: number; status: string; payment_reference: string | null; created_at: string };
type Audit = { id: string; pool_id: string | null; action: string; actor_user_id: string | null; details: any; created_at: string };
type BalanceRefund = { id: string; user_id: string; pool_id: string; amount_kobo: number; status: string; payment_reference: string | null; created_at: string };
const money = (k: number) => "₦" + Math.floor(Number(k || 0) / 100).toLocaleString("en-NG");
const localInput = (d: Date) => { const x = new Date(d.getTime()-d.getTimezoneOffset()*60000); return x.toISOString().slice(0,16); };

export default function ViewerPoolAdminPage() {
  const [ownerAccess,setOwnerAccess]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [players,setPlayers]=useState<Player[]>([]),[pools,setPools]=useState<Pool[]>([]),[matches,setMatches]=useState<Match[]>([]);
  const [requests,setRequests]=useState<StakeRequest[]>([]),[payouts,setPayouts]=useState<Payout[]>([]),[audit,setAudit]=useState<Audit[]>([]),[balanceRefunds,setBalanceRefunds]=useState<BalanceRefund[]>([]),[refundRefs,setRefundRefs]=useState<Record<string,string>>({});
  const [one,setOne]=useState(""),[two,setTwo]=useState(""),[scheduled,setScheduled]=useState(localInput(new Date(Date.now()+30*60000)));
  const [fee,setFee]=useState("10"),[matchForPool,setMatchForPool]=useState<Record<string,string>>({}),[voidReason,setVoidReason]=useState<Record<string,string>>({}),[paidRef,setPaidRef]=useState<Record<string,string>>({}),[rejectReason,setRejectReason]=useState<Record<string,string>>({});
  const [creditPool,setCreditPool]=useState(""),[creditAmount,setCreditAmount]=useState("1000"),[issuedCode,setIssuedCode]=useState("");

  const refresh=useCallback(async()=>{
    if(!supabase)return;
    const [poolRes,matchRes,requestRes,payoutRes,auditRes,refundRes]=await Promise.all([
      supabase.from("viewer_pools").select("id,player_one_id,player_two_id,state,opens_at,locks_at,scheduled_for,fee_bps,total_kobo,player_one_total_kobo,player_two_total_kobo,player_one_backers,player_two_backers,match_id,one:players!viewer_pools_player_one_id_fkey(username),two:players!viewer_pools_player_two_id_fkey(username)").order("created_at",{ascending:false}).limit(30),
      supabase.from("matches").select("id,played_at,player_one_id,player_two_id,winner_id,one:players!matches_player_one_id_fkey(username),two:players!matches_player_two_id_fkey(username)").order("played_at",{ascending:false}).limit(60),
      supabase.from("viewer_pool_stake_requests").select("id,pool_id,user_id,player_id,amount_kobo,payment_reference,status,created_at").eq("status","pending").order("created_at",{ascending:true}).limit(100),
      supabase.from("viewer_pool_payouts").select("id,pool_id,user_id,stake_id,payout_type,amount_kobo,status,payment_reference,created_at").order("created_at",{ascending:false}).limit(100),
      supabase.from("viewer_pool_audit").select("id,pool_id,action,actor_user_id,details,created_at").order("created_at",{ascending:false}).limit(50),
      supabase.from("viewer_pool_balance_refunds").select("id,user_id,pool_id,amount_kobo,status,payment_reference,created_at").order("created_at",{ascending:false}).limit(100),
    ]);
    const err=poolRes.error||matchRes.error||requestRes.error||payoutRes.error||auditRes.error||refundRes.error;
    if(err)setMessage("Some Viewer Pool records could not load. Confirm the development migration is applied and owner access is active.");
    setPools((poolRes.data||[]).map((p:any)=>({...p,one:Array.isArray(p.one)?p.one[0]:p.one,two:Array.isArray(p.two)?p.two[0]:p.two})));
    setMatches((matchRes.data||[]).map((m:any)=>({...m,one:Array.isArray(m.one)?m.one[0]:m.one,two:Array.isArray(m.two)?m.two[0]:m.two})));
    setRequests((requestRes.data||[]) as StakeRequest[]);
    setPayouts((payoutRes.data||[]) as Payout[]);
    setAudit((auditRes.data||[]) as Audit[]);
    setBalanceRefunds((refundRes.data||[]) as BalanceRefund[]);
  },[]);

  useEffect(()=>{
    if(!ownerAccess)return;
    const timer=window.setInterval(()=>void refresh(),15000);
    return()=>window.clearInterval(timer);
  },[ownerAccess,refresh]);

  useEffect(()=>{
    let active=true;
    async function init(){
      if(!supabase){setLoading(false);setMessage("Supabase is not configured.");return;}
      const {data:{session}}=await supabase.auth.getSession();
      if(!session){if(active){setLoading(false);setMessage("Log in with the BASE25 owner account.");}return;}
      const {data:access,error}=await supabase.rpc("get_my_staff_access");
      const row=Array.isArray(access)?access[0]:access;
      if(!active)return;
      if(error||!row?.is_active||row?.role!=="owner"){setLoading(false);setMessage("Active owner access required.");return;}
      setOwnerAccess(true);
      const {data:playerRows,error:playerError}=await supabase.rpc("admin_list_players");
      if(playerError)setMessage("Player list could not be loaded.");
      const regular=(playerRows||[]).filter((p:Player)=>!p.designation||p.designation==="regular");
      setPlayers(regular);setOne(regular[0]?.id||"");setTwo(regular[1]?.id||"");
      await refresh();if(active)setLoading(false);
    }
    void init();return()=>{active=false};
  },[refresh]);

  const call=async(name:string,args:Record<string,unknown>,success:string,confirmText?:string)=>{
    if(!supabase||busy)return;
    if(confirmText&&!window.confirm(confirmText))return;
    setBusy(true);setMessage("");
    const {error}=await supabase.rpc(name,args);
    if(error)setMessage(error.message);else{setMessage(success);await refresh();}
    setBusy(false);
  };
  const create=async()=>{
    if(!supabase||busy||!one||!two||one===two)return;
    const matchTime=new Date(scheduled);
    if(Number.isNaN(matchTime.getTime())){setMessage("Choose a valid match time.");return;}
    const lockTime=new Date(matchTime.getTime()-5*60000),openTime=new Date();
    if(lockTime<=openTime){setMessage("Schedule the match at least 6 minutes from now so viewers have a staking window.");return;}
    await call("viewer_pool_admin_open",{p_player_one_id:one,p_player_two_id:two,p_opens_at:openTime.toISOString(),p_locks_at:lockTime.toISOString(),p_scheduled_for:matchTime.toISOString(),p_fee_bps:Math.round(Number(fee)*100)},"Pool opened. Staff can now issue prepaid cash codes.");
  };
  const issueCashCode=async()=>{
    if(!supabase||busy||!creditPool)return;
    const amount=Number(creditAmount);
    if(!Number.isSafeInteger(amount)||amount<100||amount%100!==0){setMessage("Enter a cash amount of at least ₦100 in ₦100 steps.");return;}
    if(!window.confirm("Confirm you have received ₦"+amount.toLocaleString("en-NG")+" cash at BASE25 before issuing this code?"))return;
    setBusy(true);setMessage("");setIssuedCode("");
    const {data,error}=await supabase.rpc("viewer_pool_admin_issue_code",{p_pool_id:creditPool,p_amount_kobo:amount*100,p_expires_at:null});
    if(error)setMessage(error.message);else{const result=data as any;setIssuedCode(String(result?.code||""));setMessage("Access code issued. Show it to the customer now; it is only displayed once.");await refresh();}
    setBusy(false);
  };
  const attachAndSettle=async(pool:Pool)=>{
    const matchId=matchForPool[pool.id];if(!matchId){setMessage("Select the official match result first.");return;}
    if(!window.confirm("Settle this pool using the selected official match? Winner payouts/refunds will be recorded as pending manual payments."))return;
    if(!supabase||busy)return;setBusy(true);setMessage("");
    const attach=await supabase.rpc("viewer_pool_admin_attach_match",{p_pool_id:pool.id,p_match_id:matchId});
    if(attach.error){setMessage(attach.error.message);setBusy(false);return;}
    const settle=await supabase.rpc("viewer_pool_admin_settle",{p_pool_id:pool.id});
    if(settle.error)setMessage(settle.error.message);else setMessage("Pool settled. Manual winner payouts/refunds are now pending.");
    await refresh();setBusy(false);
  };
  const settleAttached=async(pool:Pool)=>{
    if(!pool.match_id){setMessage("Attach an official match first.");return;}
    if(!window.confirm("Settle this pool from its linked official match? Manual payout/refund records will be created."))return;
    if(!supabase||busy)return;setBusy(true);setMessage("");
    const settle=await supabase.rpc("viewer_pool_admin_settle",{p_pool_id:pool.id});
    if(settle.error)setMessage(settle.error.message);else setMessage("Pool settled. Manual winner payouts/refunds are now pending.");
    await refresh();setBusy(false);
  };
  const compatibleMatches=(pool:Pool)=>matches.filter(m=>((m.player_one_id===pool.player_one_id&&m.player_two_id===pool.player_two_id)||(m.player_one_id===pool.player_two_id&&m.player_two_id===pool.player_one_id)));
  const poolName=(id:string)=>{const p=pools.find(x=>x.id===id);return p?("@"+(p.one?.username||"Player")+" vs @"+(p.two?.username||"Player")):id.slice(0,8);};

  if(loading)return <main className="shell redesign-shell"><SiteNavigation/><div className="vp-admin"><p>Loading Viewer Pool admin…</p></div></main>;
  return <main className="shell redesign-shell"><SiteNavigation/><div className="vp-admin">
    <div className="vp-admin-top"><div><span>BASE25 PRO · OWNER DESK</span><h1>Viewer Pool Admin</h1><p>Record cash received and issue prepaid codes, lock the pool, settle from official results, then mark manual payouts paid.</p></div><Link href="/viewer-pool">Viewer Pool →</Link></div>
    {!ownerAccess?<div className="vp-admin-notice">Active owner access required. {message}</div>:<>
      <section className="vp-admin-card"><h2>Open a match pool</h2><p>Pool opens now and locks five minutes before the scheduled match. You can lock earlier.</p>
        <div className="vp-admin-form"><label>Player 1<select value={one} onChange={e=>setOne(e.target.value)}>{players.map(p=><option key={p.id} value={p.id}>@{p.username}</option>)}</select></label><label>Player 2<select value={two} onChange={e=>setTwo(e.target.value)}>{players.map(p=><option key={p.id} value={p.id}>@{p.username}</option>)}</select></label><label>Scheduled match time<input type="datetime-local" value={scheduled} onChange={e=>setScheduled(e.target.value)}/></label><label>House fee (%)<select value={fee} onChange={e=>setFee(e.target.value)}><option value="0">0%</option><option value="5">5%</option><option value="10">10%</option><option value="15">15%</option><option value="20">20%</option><option value="25">25%</option><option value="30">30%</option></select></label></div>
        <button type="button" className="vp-admin-primary" disabled={busy||!one||!two||one===two} onClick={()=>void create()}>{busy?"Working…":"Open Viewer Pool"}</button>
      </section>

      <section className="vp-admin-card"><h2>Issue prepaid cash code</h2><p>Receive the cash first. Then issue a one-time code for exactly that amount. The code credits a balance tied to the selected pool and expires at pool lock (or within 24 hours).</p><div className="vp-admin-form"><label>Open pool<select value={creditPool} onChange={e=>setCreditPool(e.target.value)}><option value="">Choose open pool</option>{pools.filter(p=>p.state==="open").map(p=><option key={p.id} value={p.id}>@{p.one?.username||"Player"} vs @{p.two?.username||"Player"}</option>)}</select></label><label>Cash received (₦)<input type="number" min="100" step="100" value={creditAmount} onChange={e=>setCreditAmount(e.target.value)}/></label></div><button type="button" className="vp-admin-primary" disabled={busy||!creditPool} onClick={()=>void issueCashCode()}>{busy?"Issuing…":"Confirm cash & issue code"}</button>{issuedCode&&<div className="vp-admin-notice"><strong>One-time access code</strong><p style={{fontSize:"1.25rem",letterSpacing:".08em",fontWeight:800}}>{issuedCode}</p><button type="button" onClick={()=>{void navigator.clipboard?.writeText(issuedCode);setMessage("Code copied. Share it with the customer securely.");}}>Copy code</button><p>Do not reuse this code. It is shown only once.</p></div>}</section>

      <section className="vp-admin-card"><h2>Legacy payment requests</h2><p>Manual pay-later requests are retired. Only cash codes issued after staff receives payment can add prepaid credit. New stakes are placed directly from the customer’s pool balance.</p></section>

      

      <section className="vp-admin-card"><div className="vp-admin-section-head"><h2>Pool management</h2><button type="button" onClick={()=>void refresh()}>Refresh</button></div>
        {pools.length===0?<p>No pools found.</p>:pools.map(pool=><article className="vp-admin-pool" key={pool.id}>
          <div className="vp-admin-pool-head"><strong>@{pool.one?.username||"Player"} <i>vs</i> @{pool.two?.username||"Player"}</strong><span className={"vp-admin-state "+pool.state}>{pool.state}</span></div>
          <div className="vp-admin-pool-stats"><span>Total <b>{money(pool.total_kobo)}</b></span><span>Side A <b>{money(pool.player_one_total_kobo)} · {pool.player_one_backers} backers</b></span><span>Side B <b>{money(pool.player_two_total_kobo)} · {pool.player_two_backers} backers</b></span></div>
          <p>Fee {Number(pool.fee_bps)/100}% · Scheduled {pool.scheduled_for?new Date(pool.scheduled_for).toLocaleString("en-NG"):"—"}</p>
          <div className="vp-admin-actions">
            {pool.state==="open"&&<button type="button" disabled={busy} onClick={()=>void call("viewer_pool_admin_lock",{p_pool_id:pool.id},"Pool locked. Pending requests cannot be confirmed.","Lock this pool now? Pending payment requests will be rejected.")}>Lock pool now</button>}
            {pool.state==="locked"&&!pool.match_id&&<><select value={matchForPool[pool.id]||""} onChange={e=>setMatchForPool(v=>({...v,[pool.id]:e.target.value}))}><option value="">Select official match result</option>{compatibleMatches(pool).map(m=><option key={m.id} value={m.id}>@{m.one?.username} vs @{m.two?.username} · {new Date(m.played_at).toLocaleDateString("en-NG")} · {m.winner_id?"winner recorded":"no winner / refund"}</option>)}</select><button type="button" disabled={busy||!matchForPool[pool.id]} onClick={()=>void attachAndSettle(pool)}>Attach result &amp; settle</button></>}
            {pool.state==="locked"&&pool.match_id&&<button type="button" disabled={busy} onClick={()=>void settleAttached(pool)}>Settle linked official match</button>}
            {(pool.state==="open"||pool.state==="locked")&&<><input placeholder="Reason for void/refund" value={voidReason[pool.id]||""} onChange={e=>setVoidReason(v=>({...v,[pool.id]:e.target.value}))}/><button type="button" className="danger" disabled={busy||(voidReason[pool.id]||"").trim().length<3} onClick={()=>void call("viewer_pool_admin_void",{p_pool_id:pool.id,p_reason:voidReason[pool.id]},"Pool voided. Refunds are pending manual payment.","Void this pool and create full refund records?")}>Void &amp; refund</button></>}
          </div>
        </article>)}
      </section>

      <section className="vp-admin-card"><h2>Payout ledger · manual payouts / refunds</h2>
        {payouts.length===0?<p>No payout or refund records yet.</p>:payouts.map(p=><article className="vp-admin-pool" key={p.id}>
          <div className="vp-admin-pool-head"><strong>{money(p.amount_kobo)} · {p.payout_type==="refund"?"Refund":"Winner payout"}</strong><span className={"vp-admin-state "+(p.status==="paid"?"settled":"locked")}>{p.status}</span></div>
          <p>{poolName(p.pool_id)} · Viewer {p.user_id.slice(0,8)} · Stake {p.stake_id.slice(0,8)}{p.payment_reference?" · Ref "+p.payment_reference:""}</p>
          {p.status==="pending"&&<div className="vp-admin-actions"><input placeholder="Transfer reference (optional)" value={paidRef[p.id]||""} onChange={e=>setPaidRef(v=>({...v,[p.id]:e.target.value}))}/><button type="button" disabled={busy} onClick={()=>void call("viewer_pool_admin_mark_paid",{p_payout_id:p.id,p_payment_reference:paidRef[p.id]||null},"Payout marked paid.","Confirm that you sent this transfer outside the app?")}>Mark paid</button></div>}
        </article>)}
      </section>

      <section className="vp-admin-card"><h2>Unused prepaid balance refunds</h2><p>When a pool is locked or settled, close any remaining pool credit and create manual refunds. Pay the customer cash/transfer, then mark it paid here.</p>
        {pools.filter(p=>["locked","settled","voided"].includes(p.state)).map(pool=><div className="vp-admin-pool" key={"balance-close-"+pool.id}><div className="vp-admin-pool-head"><strong>{poolName(pool.id)}</strong><span className={"vp-admin-state "+pool.state}>{pool.state}</span></div><button type="button" disabled={busy} onClick={()=>void call("viewer_pool_admin_create_unused_refunds",{p_pool_id:pool.id},"Unused balances closed and refund records created.","Close all remaining balances in this pool and create refunds? This cannot be undone.")}>Close balances &amp; create refunds</button></div>)}
        {balanceRefunds.length===0?<p>No unused-credit refunds yet.</p>:balanceRefunds.map(r=><article className="vp-admin-pool" key={r.id}><div className="vp-admin-pool-head"><strong>{money(r.amount_kobo)} · Unused credit refund</strong><span className={"vp-admin-state "+(r.status==="paid"?"settled":"locked")}>{r.status}</span></div><p>{poolName(r.pool_id)} · Viewer {r.user_id.slice(0,8)}{r.payment_reference?" · Ref "+r.payment_reference:""}</p>{r.status==="pending"&&<div className="vp-admin-actions"><input placeholder="Transfer reference (optional)" value={refundRefs[r.id]||""} onChange={e=>setRefundRefs(v=>({...v,[r.id]:e.target.value}))}/><button type="button" disabled={busy} onClick={()=>void call("viewer_pool_admin_mark_balance_refund_paid",{p_refund_id:r.id,p_payment_reference:refundRefs[r.id]||null},"Unused balance refund marked paid.","Confirm you refunded this unused balance outside the app?")}>Mark refund paid</button></div>}</article>)}
      </section>

      <section className="vp-admin-card"><h2>Audit history</h2>
        {audit.length===0?<p>No audit events yet.</p>:audit.map(a=><div className="vp-recent-row" key={a.id}><span>{a.action} · {a.pool_id?poolName(a.pool_id):"Pool"}<small> · {a.actor_user_id?.slice(0,8)||"system"}</small></span><small>{new Date(a.created_at).toLocaleString("en-NG")}</small></div>)}
      </section>
    </>}
    {message&&<div className="vp-admin-notice" role="status">{message}</div>}
    <p className="vp-admin-foot">Feature branch only · No production changes · Manual payment records only.</p>
  </div></main>;
}
