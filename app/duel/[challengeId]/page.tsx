"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type Account={signedIn:boolean;authReady:boolean;profile:any;accountName:string};
type Challenge={id:string;challenger_player_id:string;challenged_player_id:string;status:string;created_at:string;expires_at:string;scheduled_at:string|null;reply_hours:number|null;wager_amount:number|null;message:string|null;responded_at:string|null};
type Player={id:string;username:string};
const TZ="Africa/Lagos";
function dateFormat(value:string|Date,opts:Intl.DateTimeFormatOptions){return new Intl.DateTimeFormat("en-NG",{timeZone:TZ,...opts}).format(new Date(value));}
function dateTime(value:string|Date){return dateFormat(value,{weekday:"short",day:"numeric",month:"short"})+" · "+dateFormat(value,{hour:"numeric",minute:"2-digit"});}
function countdown(ms:number){const sec=Math.max(0,Math.floor(ms/1000));const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=sec%60;return [h,m,s].map(n=>String(n).padStart(2,"0")).join(":");}
export default function ChallengeSentPage(){
 const params=useParams<{challengeId:string}>(),challengeId=params.challengeId;
 const [account,setAccount]=useState<Account>({signedIn:false,authReady:false,profile:null,accountName:""});
 const [challenge,setChallenge]=useState<Challenge|null>(null),[challenger,setChallenger]=useState<Player|null>(null),[opponent,setOpponent]=useState<Player|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[now,setNow]=useState(Date.now()),[cancelling,setCancelling]=useState(false),[cancelError,setCancelError]=useState("");
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(timer);},[]);
 useEffect(()=>{
  if(!account.authReady)return;
  let active=true;
  async function load(){
   setLoading(true);setError("");
   if(!account.signedIn||!account.profile?.id){setError("Sign in to view this challenge.");setLoading(false);return;}
   if(!supabase||!challengeId){setError("Challenge not found.");setLoading(false);return;}
   const {data:challengeRows,error:fetchError}=await supabase.rpc("get_player_challenge",{p_challenge_id:challengeId});
   if(!active)return;
   const data=Array.isArray(challengeRows)?challengeRows[0]:challengeRows;
   if(fetchError||!data){
    setError(fetchError?("Challenge load failed: "+fetchError.message):"We couldn't find this challenge for your account.");
    setLoading(false);return;
   }
   const row=data as Challenge;
   if(account.profile.id!==row.challenger_player_id&&account.profile.id!==row.challenged_player_id){setError("This challenge belongs to another player account.");setLoading(false);return;}
   setChallenge(row);
   const ids=[row.challenger_player_id,row.challenged_player_id];
   const {data:players}=await supabase.from("players").select("id,username").in("id",ids);
   if(!active)return;
   const all=(players||[]) as Player[];
   setChallenger(all.find(p=>p.id===row.challenger_player_id)||null);
   setOpponent(all.find(p=>p.id===row.challenged_player_id)||null);
   setLoading(false);
  }
  void load();return()=>{active=false;};
 },[account.authReady,account.signedIn,account.profile?.id,challengeId]);
 const isChallenger=!!challenge&&account.profile?.id===challenge.challenger_player_id;
 const isChallenged=!!challenge&&account.profile?.id===challenge.challenged_player_id;
 const canCancel=!!challenge&&(challenge.status==="accepted"?(isChallenger||isChallenged):(isChallenger&&challenge.status==="pending"&&remaining>0));
 const remaining=challenge?new Date(challenge.expires_at).getTime()-now:0;
 const effectiveStatus=challenge?.status==="pending"&&remaining<=0?"expired":challenge?.status;
 const statusLabel=useMemo(()=>({pending:"PENDING",accepted:"ACCEPTED",declined:"DECLINED",expired:"EXPIRED",cancelled:"CANCELLED",completed:"COMPLETED"} as Record<string,string>)[effectiveStatus||"pending"]||"PENDING",[effectiveStatus]);
 const cancel=async()=>{
  if(!supabase||!challenge||!(challenge.status==="pending"||challenge.status==="accepted"))return;
  setCancelling(true);setCancelError("");
  const {error:rpcError}=await supabase.rpc("cancel_player_challenge",{p_challenge_id:challenge.id});
  if(rpcError){setCancelError(rpcError.message||"Couldn't cancel this challenge.");setCancelling(false);return;}
  setChallenge({...challenge,status:"cancelled",responded_at:new Date().toISOString()});setCancelling(false);
 };
 const name=opponent?.username||"your opponent";
 return <main className="sent-page"><SiteNavigation onHomeAccountChange={setAccount}/><div className="sent-wrap">
  <header className="sent-top"><Link href="/challenges" aria-label="Back to challenges">←</Link><strong>Player challenge details</strong><span className={"sent-badge "+(effectiveStatus!=="pending"?"final":"")}>{statusLabel}</span></header>
  {loading?<div className="sent-loading">Loading challenge…</div>:error?<section className="sent-panel sent-error">{error}<Link href="/">Back to home</Link></section>:challenge&&<>
   <section className="sent-hero"><div className="sent-kicker">{effectiveStatus==="pending"?"WAITING FOR "+name.toUpperCase():"CHALLENGE "+statusLabel}</div><h1>{effectiveStatus==="pending"?"Challenge ":"Challenge "}<span>{effectiveStatus==="pending"?"sent":statusLabel.toLowerCase()}</span></h1><p>{effectiveStatus==="pending"?name+" has been notified. Check back by the time below.":effectiveStatus==="accepted"?"Your challenge was accepted. See you at the table.":effectiveStatus==="declined"?"Your opponent declined this challenge.":"This challenge is no longer awaiting a reply."}</p>
    {effectiveStatus==="pending"?<div className="sent-clock"><strong>{countdown(remaining)}</strong><small>LEFT TO REPLY</small></div>:<div className="sent-status-pill">{statusLabel}</div>}
   </section>
   <section className="sent-deadline"><small>{effectiveStatus==="pending"?"CHECK YOUR PHONE BY":"CHALLENGE STATUS"}</small><strong>{dateTime(challenge.expires_at)}</strong><p>{effectiveStatus==="pending"?"If "+name+" hasn't replied by then, the challenge expires.":"Reply deadline for this challenge."}</p></section>
   <section className="sent-panel"><label>THE MATCH</label><div className="sent-versus"><div><span className="sent-ball">{(challenger?.username||"S").charAt(0).toUpperCase()}</span><strong>{challenger?.username||"You"}</strong></div><b>×</b><div><strong>{opponent?.username||"Opponent"}</strong><span className="sent-ball opponent-ball">{(opponent?.username||"O").charAt(0).toUpperCase()}</span></div></div><div className="sent-match-time"><span>▣</span><div><strong>{challenge.scheduled_at?dateTime(challenge.scheduled_at):"Match time not set"}</strong><p>At the base · official match recorded by an admin</p></div></div>{challenge.wager_amount&&<div className="sent-wager">WAGER · ₦{Number(challenge.wager_amount).toLocaleString("en-NG")} <small>Both players must agree</small></div>}{challenge.message&&<p className="sent-message">“{challenge.message}”</p>}</section>
   <section className="sent-panel sent-timeline"><label>STATUS</label><div className="sent-step"><span className="done">✓</span><div><strong>Challenge sent</strong><p>{dateTime(challenge.created_at)}</p></div></div><div className="sent-step"><span className="done">✓</span><div><strong>{name} notified</strong><p>Pop-up and bell alert delivered</p></div></div><div className="sent-step"><span className={effectiveStatus==="pending"?"current":"done"}>{effectiveStatus==="pending"?"3":"✓"}</span><div><strong>{effectiveStatus==="pending"?"Waiting for "+name+" to reply":statusLabel[0]+statusLabel.slice(1).toLowerCase()}</strong><p>{effectiveStatus==="pending"?"Closes "+dateTime(challenge.expires_at):challenge.responded_at?dateTime(challenge.responded_at):"Reply deadline passed"}</p></div></div><div className="sent-step"><span className={effectiveStatus==="pending"?"future":"done"}>{effectiveStatus==="pending"?"4":"✓"}</span><div><strong>You'll see the answer here</strong><p>With a pop-up and a bell alert</p></div></div></section>
   <Link className="sent-home" href="/">Back to Home</Link>
   {canCancel&&<button className="sent-cancel" type="button" onClick={cancel} disabled={cancelling}>{cancelling?"Cancelling…":challenge.status==="accepted"?"Cancel accepted match":"Cancel this challenge"}</button>}{effectiveStatus==="cancelled"&&<p className="sent-cancel-error" role="status">This challenge was cancelled. The other player has been notified.</p>}
   {cancelError&&<p className="sent-cancel-error" role="alert">{cancelError}</p>}
  </>}
 </div><style jsx>{`
 .sent-page{min-height:100vh;background:#070d0a;color:#f4f6ef;padding-bottom:100px}.sent-wrap{width:min(100% - 24px,440px);margin:0 auto;padding:14px 0 36px}.sent-top{display:flex;align-items:center;gap:12px;margin-bottom:24px}.sent-top>a{display:grid;place-items:center;width:48px;height:48px;border:1px solid #29382e;border-radius:14px;background:#0d1510;color:#f4f6ef;text-decoration:none;font-size:24px}.sent-top strong{font-size:18px;font-weight:900;flex:1}.sent-badge{padding:6px 10px;border:1px solid #35513c;border-radius:999px;background:#122018;color:#a8c6ad;font:800 10px monospace}.sent-badge.final{color:#c5f36a;border-color:#4b6238}.sent-hero{text-align:center;padding:0 8px 22px}.sent-kicker{font:800 10px monospace;letter-spacing:.16em;color:#c5f36a;margin-bottom:8px}.sent-hero h1{margin:0;font-size:clamp(30px,8vw,38px);font-weight:950;letter-spacing:-.05em;line-height:1.08}.sent-hero h1 span{color:#c5f36a}.sent-hero p{max-width:320px;margin:9px auto 20px;color:#c1c9c0;font-size:14px;line-height:1.4}.sent-clock{display:grid;place-content:center;gap:6px;width:188px;height:188px;margin:0 auto;border:8px solid #c5f36a;border-radius:50%;box-shadow:0 0 0 1px #c5f36a22}.sent-clock strong{font:800 30px ui-monospace,monospace;letter-spacing:-.04em;white-space:nowrap}.sent-clock small{font:800 9px monospace;letter-spacing:.18em;color:#b9c7b9}.sent-status-pill{display:inline-block;padding:13px 24px;border:1px solid #42633c;border-radius:999px;color:#c5f36a;font:800 12px monospace;letter-spacing:.1em}.sent-deadline{margin:0 0 12px;padding:18px 14px;border:1px solid #3b6548;border-radius:19px;background:linear-gradient(145deg,#101c14,#0b130e);text-align:center}.sent-deadline small{display:block;color:#c5f36a;font:800 9px monospace;letter-spacing:.1em;margin-bottom:7px}.sent-deadline strong{display:block;font-size:24px;font-weight:900;letter-spacing:-.04em}.sent-deadline p{margin:6px 0 0;color:#aab7aa;font-size:12px}.sent-panel{margin-top:12px;padding:18px;border:1px solid #27352c;border-radius:19px;background:#0d1510}.sent-panel>label{display:block;color:#9bad9b;font:800 9px monospace;letter-spacing:.15em;margin-bottom:14px}.sent-versus{display:grid;grid-template-columns:1fr 28px 1fr;align-items:center;gap:8px}.sent-versus>div{display:flex;align-items:center;gap:9px;min-width:0}.sent-versus>div:last-child{justify-content:flex-end}.sent-versus strong{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sent-versus>b{color:#c5f36a;font-size:22px;text-align:center}.sent-ball{display:grid;place-items:center;flex:0 0 46px;height:46px;border:2px solid #c5f36a;border-radius:50%;color:#c5f36a;font-size:18px;font-weight:900}.opponent-ball{border-color:#e6c65b;color:#e6c65b}.sent-match-time{display:flex;gap:10px;align-items:center;margin-top:14px;padding-top:14px;border-top:1px solid #26352a}.sent-match-time>span{color:#c5f36a;font-size:19px}.sent-match-time strong{font-size:13px}.sent-match-time p{margin:3px 0 0;color:#aab7aa;font-size:11px;line-height:1.4}.sent-wager{margin-top:12px;padding:10px;border:1px solid #2c4030;border-radius:11px;color:#c5f36a;font-size:12px;font-weight:800}.sent-wager small{display:block;margin-top:3px;color:#9bad9b;font-size:10px;font-weight:500}.sent-message{margin:12px 0 0;color:#c5cfc4;font-size:12px;font-style:italic}.sent-timeline{padding:18px 16px 20px}.sent-step{display:grid;grid-template-columns:30px 1fr;gap:11px;margin-top:16px}.sent-step>span{display:grid;place-items:center;width:28px;height:28px;border:1px solid #435044;border-radius:50%;color:#9bad9b;font:12px monospace}.sent-step>span.done{background:#8cae52;border-color:#8cae52;color:#10170d;font-weight:900}.sent-step>span.current{border:2px solid #c5f36a;color:#c5f36a;box-shadow:0 0 0 3px #c5f36a22}.sent-step>span.future{opacity:.5}.sent-step strong{display:block;font-size:13px;line-height:1.35}.sent-step p{margin:3px 0 0;color:#aab7aa;font-size:11px;line-height:1.4}.sent-home{display:grid;place-items:center;min-height:56px;margin-top:16px;border-radius:14px;background:#c5f36a;color:#10170d;text-decoration:none;font-size:14px;font-weight:900}.sent-cancel{display:block;margin:24px auto 0;border:0;background:transparent;color:#e9827e;text-decoration:underline;font-size:13px;font-weight:800}.sent-cancel:disabled{opacity:.6}.sent-cancel-error{color:#f2b9a9;text-align:center;font-size:12px}.sent-loading,.sent-error{padding:20px;border:1px solid #29382e;border-radius:16px;color:#aab7aa}.sent-error{display:grid;gap:12px;color:#f2b9a9}.sent-error a{color:#c5f36a}
 @media(max-width:360px){.sent-deadline strong{font-size:21px}.sent-versus{gap:5px}.sent-versus strong{font-size:12px}.sent-ball{flex-basis:40px;height:40px}}
 `}</style></main>;
}
