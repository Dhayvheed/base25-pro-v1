"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type StatusNotice={id:string;notification_type:string;title:string;body:string;href:string|null;created_at:string;actor_player_id:string|null};
type MatchInfo={scheduled_at:string|null;message:string|null;wager_amount:number|null};
type NextTarget={player_id:string;username:string;weekly_rank:number;places_ahead:number};
const fmt=(value:string)=>new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(new Date(value));

export default function ChallengerStatusPrompt(){
 const [notice,setNotice]=useState<StatusNotice|null>(null);
 const [match,setMatch]=useState<MatchInfo|null>(null);
 const [busy,setBusy]=useState(false);
 const [nextTarget,setNextTarget]=useState<NextTarget|null>(null);
 const [cooldownUntil,setCooldownUntil]=useState<string|null>(null);
 const router=useRouter();

 const load=useCallback(async()=>{
  if(!supabase)return;
  const {data:{session}}=await supabase.auth.getSession();
  if(!session?.user){setNotice(null);setMatch(null);setNextTarget(null);setCooldownUntil(null);return;}
  const {data:profile,error:profileError}=await supabase.rpc("get_my_base25_player_profile");
  const own=Array.isArray(profile)?profile[0]:profile;
  if(profileError||!own?.id){setNotice(null);setMatch(null);return;}
  const {data,error}=await supabase.from("notifications")
   .select("id,notification_type,title,body,href,created_at,actor_player_id")
   .eq("recipient_player_id",own.id).is("read_at",null)
   .in("notification_type",["challenge_accepted","challenge_declined","challenge_expired"])
   .order("created_at",{ascending:false}).limit(1);
  if(error){console.error("Challenger status prompt notification lookup failed",error);return;}
  const row=(data||[])[0] as StatusNotice|undefined;
  setNotice(row||null);setMatch(null);setNextTarget(null);setCooldownUntil(null);
  if(!row)return;
  if(row.notification_type==="challenge_declined"||row.notification_type==="challenge_expired"){
   const {data:targetData,error:targetError}=await supabase.rpc("get_my_next_challenge_target",{p_declined_player_id:row.actor_player_id});
   if(targetError)console.error("Next challenge target lookup failed",targetError);
   const targetRow=Array.isArray(targetData)?targetData[0]:targetData;
   if(targetRow)setNextTarget(targetRow as NextTarget);
   if(row.actor_player_id){
    const {data:cooldownData}=await supabase.from("player_challenges").select("responded_at,created_at,status").eq("challenger_player_id",own.id).eq("challenged_player_id",row.actor_player_id).in("status",["declined","expired","cancelled"]).order("created_at",{ascending:false}).limit(1);
    const cd=(cooldownData||[])[0];
    const base=cd?.responded_at||cd?.created_at;
    if(base){const until=new Date(new Date(base).getTime()+60*60*1000);if(until.getTime()>Date.now())setCooldownUntil(until.toISOString());}
   }
  }
  const {data:matchData,error:matchError}=await supabase.rpc("get_my_challenge_status_match",{p_notification_id:row.id});
  if(matchError)console.error("Challenger status prompt match lookup failed",matchError);
  const matchRow=Array.isArray(matchData)?matchData[0]:matchData;
  if(matchRow)setMatch(matchRow as MatchInfo);
 },[]);

 useEffect(()=>{
  if(!supabase)return;
  let active=true;
  const run=()=>{if(active)void load();};
  run();
  const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{window.setTimeout(run,0);});
  const channel=supabase.channel("challenger-status-notifications")
   .on("postgres_changes",{event:"INSERT",schema:"public",table:"notifications"},run)
   .subscribe();
  return()=>{active=false;subscription.unsubscribe();void supabase!.removeChannel(channel);};
 },[load]);

 async function close(open:boolean){
  if(!supabase||!notice||busy)return;
  setBusy(true);
  const {error}=await supabase.from("notifications").update({read_at:new Date().toISOString()}).eq("id",notice.id).is("read_at",null);
  if(error){console.error("Could not mark challenge status notification read",error);setBusy(false);return;}
  const destination=notice.href||"/challenges";
  setNotice(null);setMatch(null);setNextTarget(null);setCooldownUntil(null);setBusy(false);
  if(open)router.push(destination);
 }

 if(!notice)return null;
 const accepted=notice.notification_type==="challenge_accepted";
 const expired=notice.notification_type==="challenge_expired";
 const status=accepted?"ACCEPTED":expired?"EXPIRED":"DECLINED";
 const symbol=accepted?"✓":"×";
 const declined=notice.notification_type==="challenge_declined";
 const declineReason=declined?(notice.body.match(/Decline reason:\\s*(.*)$/i)?.[1]||""): "";
 const declinedName=declined?notice.body.replace(/\\s*declined your challenge\\.?[\\s\\S]*$/i,"").trim():"";
 const displayBody=declined?"No match this time. You can challenge this player again in 1 hour.":notice.body;
 const cooldownText=cooldownUntil?new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",hour:"numeric",minute:"2-digit"}).format(new Date(cooldownUntil)):"";
 return <div className="challenger-status-overlay" role="dialog" aria-modal="true" aria-labelledby="challenger-status-title">
  <section className={"challenger-status-card "+(accepted?"accepted":"failed")}>
   <div className="challenger-status-top"><span>{status}</span><small>BILLIARDS CHALLENGE</small></div>
   <div className="challenger-status-symbol" aria-hidden="true">{symbol}</div>
   <h2 id="challenger-status-title">{accepted?"Challenge accepted!":expired?"Challenge expired":declinedName?declinedName+" declined":"Challenge declined"}</h2>
   <p className="challenger-status-sub">{displayBody}</p>
   {declineReason&&<div className="challenger-status-reason"><small>REASON</small><p>“{declineReason}”</p></div>}
   {nextTarget&&<div className="challenger-status-next"><small>NEXT TARGET</small><strong>@{nextTarget.username}</strong><span>{nextTarget.places_ahead} {nextTarget.places_ahead===1?"place":"places"} ahead</span></div>}
   {match?.scheduled_at&&<div className="challenger-status-match"><span aria-hidden="true">▣</span><div><strong>{fmt(match.scheduled_at)}</strong><small>At the base · official match</small></div></div>}
   {match?.message&&<p className="challenger-status-message">“{match.message}”</p>}
   {match?.wager_amount&&<p className="challenger-status-wager">WAGER · ₦{Number(match.wager_amount).toLocaleString("en-NG")}</p>}
   {declined?<button className="challenger-status-view" disabled={busy} onClick={()=>void close(false).then(()=>router.push("/challenges?tab=Player%20Challenges"+(nextTarget?"&target="+nextTarget.player_id:"")))}>Challenge another player</button>:<button className="challenger-status-view" disabled={busy} onClick={()=>void close(true)}>View challenge</button>}
   <button className="challenger-status-close" disabled={busy} onClick={()=>void close(false)}>Close</button>
  </section>
  <style jsx>{`
   .challenger-status-overlay{position:fixed;inset:0;z-index:10002;display:grid;place-items:center;padding:16px;background:rgba(2,7,4,.88);backdrop-filter:blur(9px);overflow:auto}
   .challenger-status-card{box-sizing:border-box;width:min(100%,540px);max-height:calc(100dvh - 32px);overflow:auto;border:1px solid #344239;border-radius:27px;background:linear-gradient(145deg,#142019,#0b120e);padding:26px;color:#f4f6ef;box-shadow:0 24px 90px #000b;text-align:center}
   .challenger-status-card.accepted{border-color:#62d58b}.challenger-status-card.failed{border-color:#e16c74}
   .challenger-status-top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:22px}
   .challenger-status-top span{border:1px solid #477e57;background:#183a26;color:#62d58b;border-radius:999px;padding:8px 12px;font:800 11px monospace}
   .failed .challenger-status-top span{border-color:#794449;background:#2a211f;color:#ef777c}
   .challenger-status-top small{color:#a5b0a6;font:700 11px monospace;letter-spacing:.1em}
   .challenger-status-symbol{width:92px;height:92px;margin:0 auto 20px;border:3px solid #62d58b;border-radius:50%;display:grid;place-items:center;color:#62d58b;font-size:54px;font-weight:400}
   .failed .challenger-status-symbol{border-color:#ef777c;color:#ef777c}
   h2{font-size:clamp(27px,6vw,36px);line-height:1.08;letter-spacing:-.04em;margin:0}
   .challenger-status-sub{font-size:15px;line-height:1.5;color:#c1cbc2;margin:12px 0 22px}
   .challenger-status-match{display:flex;align-items:center;gap:14px;text-align:left;border:1px solid #293a2e;background:#080f0b;border-radius:16px;padding:17px;margin:0 0 14px}
   .challenger-status-match>span{color:#c5f36a;font-size:24px}.challenger-status-match strong{display:block;font-size:17px}.challenger-status-match small{display:block;color:#a5b0a6;font-size:12px;margin-top:4px}
   .challenger-status-reason,.challenger-status-next{border:1px solid #293a2e;background:#080f0b;border-radius:15px;padding:15px;margin:12px 0;text-align:left}.challenger-status-reason small,.challenger-status-next small{display:block;color:#a5b0a6;font:700 10px monospace;letter-spacing:.1em}.challenger-status-reason p{margin:6px 0 0;color:#f0f2eb;font-size:15px}.challenger-status-next strong{display:block;color:#c5f36a;font-size:17px;margin-top:5px}.challenger-status-next span{color:#a5b0a6;font-size:13px}.challenger-status-message{color:#cbd3cb;font-size:13px}.challenger-status-wager{color:#d5b957;font:800 11px monospace}
   .challenger-status-view{width:100%;border:1px solid #c5f36a;background:#c5f36a;color:#071008;border-radius:15px;padding:17px 14px;font-size:16px;font-weight:900;margin-top:18px}
   .challenger-status-close{display:block;margin:14px auto 0;border:0;background:transparent;color:#c5ccc5;text-decoration:underline;font-size:14px;font-weight:700;padding:9px}
   button:disabled{opacity:.6}
  `}</style>
 </div>;
}
