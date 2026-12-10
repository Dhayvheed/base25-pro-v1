"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type Player={id:string;username:string;player_code:string;elo_rating:number;photo_url:string|null;designation?:string|null;account_status?:string};
type Account={signedIn:boolean;authReady:boolean;profile:any;accountName:string};
type WeekRow={id:string;username:string;elo_rating:number;designation?:string|null;player_code?:string};
const REPLY_HOURS=[1,6,12,24];
const TIME_OPTIONS=Array.from({length:31},(_,i)=>17*60+i*30).filter(m=>m<=22*60);
const TZ="Africa/Lagos";
function dateKey(d:Date){const p=new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d);const v=(t:string)=>p.find(x=>x.type===t)?.value||"";return v("year")+"-"+v("month")+"-"+v("day");}
function fromDateKey(k:string,minutes:number){const hh=String(Math.floor(minutes/60)).padStart(2,"0"),mm=String(minutes%60).padStart(2,"0");return new Date(`${k}T${hh}:${mm}:00+01:00`);}
function formatDate(d:Date,opts:Intl.DateTimeFormatOptions){return new Intl.DateTimeFormat("en-NG",{timeZone:TZ,...opts}).format(d);}
function formatTime(minutes:number){const h=Math.floor(minutes/60),m=minutes%60;return (h%12||12)+":"+String(m).padStart(2,"0")+" "+(h>=12?"PM":"AM");}
function money(n:number){return "₦"+n.toLocaleString("en-NG");}
function NewDuelContent(){
 const router=useRouter();
 const params=useSearchParams(),targetId=params.get("target"),source=params.get("source")==="profile"?"profile":"standing";
 const [account,setAccount]=useState<Account>({signedIn:false,authReady:false,profile:null,accountName:""});
 const [target,setTarget]=useState<Player|null>(null),[targetWeek,setTargetWeek]=useState<WeekRow|null>(null),[ownWeek,setOwnWeek]=useState<WeekRow|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const [days,setDays]=useState<string[]>([]),[selectedDay,setSelectedDay]=useState(""),[selectedTime,setSelectedTime]=useState(18*60+30);
 const [replyHours,setReplyHours]=useState(24),[wager,setWager]=useState(false),[wagerAmount,setWagerAmount]=useState(""),[message,setMessage]=useState("");
 const [sending,setSending]=useState(false),[sendError,setSendError]=useState(""),[sentId,setSentId]=useState("");
 const today=dateKey(new Date());
 const dayOptions=useMemo(()=>{const [y,m,d]=today.split("-").map(Number);return Array.from({length:8},(_,i)=>{const utcDate=new Date(Date.UTC(y,m-1,d+i,12));const key=dateKey(utcDate);return {key,date:utcDate,label:i===0?"Today":i===1?"Tomorrow":formatDate(utcDate,{weekday:"short",day:"numeric",month:"short"})};});},[today]);
 const selectedDate=selectedDay?fromDateKey(selectedDay,selectedTime):null;
 const now=new Date();
 const proposedAt=selectedDate;
 const expiresAt=proposedAt?new Date(Math.min(now.getTime()+replyHours*3600000,proposedAt.getTime()-30*60000)):null;
 const canSchedule=!!proposedAt&&proposedAt.getTime()>=now.getTime()+30*60000&&!!expiresAt&&expiresAt.getTime()>now.getTime();
 const expiryText=expiresAt?formatDate(expiresAt,{weekday:"short",day:"numeric",month:"short"})+" · "+formatDate(expiresAt,{hour:"numeric",minute:"2-digit"}):"";
 const matchText=proposedAt?formatDate(proposedAt,{weekday:"short",day:"numeric",month:"short"})+" · "+formatDate(proposedAt,{hour:"numeric",minute:"2-digit"}):"";
 useEffect(()=>{setDays(dayOptions.map(x=>x.key));if(!selectedDay)setSelectedDay(dayOptions[2]?.key||dayOptions[0]?.key||today);},[today]);
 useEffect(()=>{
  if(!account.authReady)return;
  let active=true;
  async function load(){
   setLoading(true);setError("");
   if(!account.signedIn||!account.profile?.id){setError("Sign in with your BASE25 player account to challenge a player.");setLoading(false);return;}
   if(!supabase||!targetId){setError("No challenge target was selected. Return to the weekly leaderboard and choose the player above you.");setLoading(false);return;}
   const [{data:player,error:playerError},{data:week,error:weekError}]=await Promise.all([
    supabase.from("players").select("id,username,player_code,elo_rating,photo_url,designation,account_status").eq("id",targetId).maybeSingle(),
    supabase.rpc("get_period_leaderboard_with_designation",{p_period:"this_week"})
   ]);
   if(!active)return;
   if(playerError||!player||!["active","new"].includes(player.account_status||"")){setError("This player cannot receive a challenge right now.");setLoading(false);return;}
   if(source!=="profile"&&(weekError||!Array.isArray(week))){setError("Weekly rankings could not be loaded. Try again.");setLoading(false);return;}
   const ranked=Array.isArray(week)?week as WeekRow[]:[];
   const myIndex=ranked.findIndex(p=>p.id===account.profile.id),targetIndex=ranked.findIndex(p=>p.id===targetId);
   if(source==="profile"&&player.designation==="boardman"){setError("This player cannot receive challenges.");setLoading(false);return;}
   if(source==="standing"){
    const own=ranked[myIndex];const houseTopChallenge=myIndex===0&&(own?.designation==="boardman"||own?.designation==="house_ghost")&&targetIndex===1;
    if((myIndex<1&&!houseTopChallenge)||(targetIndex!==myIndex-1&&!houseTopChallenge)){setError("You can challenge the player directly above you. A house player at the top may challenge the player directly below.");setLoading(false);return;}
   }
   setTarget(player as Player);setOwnWeek(ranked[myIndex]||null);setTargetWeek(ranked[targetIndex]||null);setLoading(false);
  }
  void load();return()=>{active=false;};
 },[account.authReady,account.signedIn,account.profile?.id,targetId]);
 const submit=async()=>{
  setSendError("");
  if(!supabase||!account.signedIn||!target||!canSchedule)return;
  const amount=wager?Number(wagerAmount):null;
  if(wager&&(!Number.isInteger(amount)||Number(amount)<100)){setSendError("Enter a whole-number wager of at least ₦100, or turn the wager off.");return;}
  if(message.length>80){setSendError("Your message must be 80 characters or fewer.");return;}
  setSending(true);
  const {data,error:submitError}=await supabase.rpc(source==="profile"?"create_player_challenge_from_profile":"create_player_challenge",{
    p_opponent_player_id:target.id,
    p_scheduled_at:proposedAt?.toISOString(),
    p_reply_hours:replyHours,
    p_wager_amount:amount,
    p_message:message.trim()||null
  });
  if(submitError){setSendError(submitError.message||"We couldn't send this challenge. Please try again.");setSending(false);return;}
  const challengeId=typeof data==="string"?data:data?.id;
  if(!challengeId){
   setSendError("Challenge was created, but we couldn't open its status page. Check your Challenges page.");
   setSending(false);
   return;
  }
  router.push(`/duel/${challengeId}`);
 };
 const daysToShow=dayOptions;
 return <main className="challenge-page">
  <SiteNavigation onHomeAccountChange={setAccount}/>
  <div className="challenge-wrap">
   <header className="challenge-top"><Link href="/?leaderboard=full#weekly-leaderboard" aria-label="Back">←</Link><strong>{target?"Challenge "+target.username:"Challenge player"}</strong></header>
   <div className="challenge-kicker">BILLIARDS · OFFICIAL MATCH</div>
   <h1>Throw down the<br/><span>gauntlet</span></h1>
   {sentId&&<section className="challenge-next challenge-success"><span className="step-number done">✓</span><div><h2>Challenge sent</h2><p>{target?.username} has been notified. You’ll get an alert when they accept or decline.</p><Link href="/notifications">View notifications</Link><button type="button" onClick={()=>{setSentId("");setWager(false);setWagerAmount("");setMessage("");}}>Done</button></div></section>}\n   {loading?<div className="challenge-state">Loading challenge target…</div>:error?<div className="challenge-state challenge-error">{error}<Link href="/?leaderboard=full#weekly-leaderboard">Back to leaderboard</Link></div>:target&&<section className="challenge-match-card">
    <div className="challenge-versus">
     <div><span className="challenge-ball">{(account.profile?.username||account.accountName||"S").charAt(0).toUpperCase()}</span><strong>{account.profile?.username||account.accountName||"You"}</strong><small>YOU · RANK #{ownWeek?((Number(ownWeek.elo_rating)||0)>=0?"":""):"—"}</small></div>
     <div className="challenge-cross"><b>×</b><small>H2H 2-1</small></div>
     <div><span className="challenge-ball target-ball">{target.username.charAt(0).toUpperCase()}</span><strong>{target.username}</strong><small>YOUR TARGET · #{targetWeek?Number(targetWeek.elo_rating)>=0?"":"":"—"}</small></div>
    </div>
    <div className="challenge-ratings"><div><small>YOUR WEEKLY</small><strong>{Number(ownWeek?.elo_rating||0).toLocaleString("en-NG")}</strong></div><div className="challenge-gap"><small>GAP</small><strong>{Math.abs(Number(targetWeek?.elo_rating||0)-Number(ownWeek?.elo_rating||0))}</strong><span>{target.username} is ahead</span></div><div><small>{target.username.toUpperCase()} WEEKLY</small><strong>{Number(targetWeek?.elo_rating||0).toLocaleString("en-NG")}</strong></div></div>
   </section>}
   {target&&!loading&&!error&&<>
    <section className="challenge-section">
     <label className="challenge-label">WHEN DO YOU WANT TO PLAY?</label>
     <div className="chip-row day-row">{daysToShow.map((d,i)=><button type="button" key={d.key} className={"choice-chip "+(selectedDay===d.key?"selected":"")} onClick={()=>setSelectedDay(d.key)}>{d.label}</button>)}</div>
     <div className="chip-row time-row">{TIME_OPTIONS.map(m=><button type="button" key={m} className={"choice-chip "+(selectedTime===m?"selected":"")} onClick={()=>setSelectedTime(m)}>{formatTime(m)}</button>)}</div>
     <div className="challenge-match-meta"><div><span className="meta-icon">▣</span><strong>{matchText}</strong></div><div><span className="meta-icon">⌖</span><strong>At the base</strong></div></div>
    </section>
    <section className="challenge-section">
     <label className="challenge-label">HOW LONG DOES {target.username.toUpperCase()} HAVE TO REPLY?</label>
     <div className="chip-row reply-row">{REPLY_HOURS.map(h=><button type="button" key={h} className={"choice-chip "+(replyHours===h?"selected":"")} onClick={()=>setReplyHours(h)}>{h} {h===1?"hour":"hours"}</button>)}</div>
     <div className="challenge-expiry"><span className="expiry-icon">⏳</span><div><small>THE CHALLENGE EXPIRES</small><strong>{expiryText||"Choose a match time"}</strong><p>{replyHours} {replyHours===1?"hour":"hours"} from now · before the match time ✓</p></div></div>
    </section>
    <section className="challenge-section optional-section">
     <label className="challenge-label">OPTIONAL</label>
     <div className="optional-card">
      <div className="optional-row"><span className="optional-icon">₦</span><div className="optional-copy"><strong>Add a wager</strong><p>Both players must agree. Winner takes all.</p></div><button type="button" role="switch" aria-checked={wager} className={"toggle "+(wager?"on":"")} onClick={()=>setWager(!wager)}><span/></button></div>
      {wager&&<div className="wager-input"><span>₦</span><input inputMode="numeric" value={wagerAmount} onChange={e=>setWagerAmount(e.target.value.replace(/[^0-9]/g,""))} placeholder="Wager amount" aria-label="Wager amount"/></div>}
      <div className="optional-row message-head"><span className="optional-icon">▱</span><div className="optional-copy"><strong>Message to {target.username}</strong></div><small>{message.length} / 80</small></div>
      <textarea maxLength={80} value={message} onChange={e=>setMessage(e.target.value)} placeholder="Ready when you are?"/>
     </div>
    </section>
    <section className="challenge-next">
     <label className="challenge-label">WHAT HAPPENS NEXT</label>
     <div className="next-step"><span className="step-number done">✓</span><div><strong>{target.username} is notified straight away</strong><p>A pop-up the moment they open the app, plus an alert in their bell.</p></div></div>
     <div className="next-step"><span className="step-number current">2</span><div><strong>{target.username} accepts or declines</strong><p>They have until {expiryText||"the expiry time"}.</p></div></div>
     <div className="next-step"><span className="step-number">3</span><div><strong>You get the answer</strong><p>You get a pop-up and a bell alert, accepted or declined.</p></div></div>
    </section>
    {sendError&&<div className="challenge-submit-error" role="alert">{sendError}</div>}
    <button type="button" className="challenge-send" disabled={!canSchedule||sending} onClick={submit}><span>×</span>{sending?"Sending…":"Send challenge to "+target.username}</button>
    <p className="challenge-footnote">An expired or declined challenge can be sent again after 1 hour. You have 3 open challenges at a time.</p>
   </>}
  </div>
  <style jsx>{`
   .challenge-page{min-height:100vh;background:#070d0a;color:#f5f7f1;padding-bottom:100px}.challenge-wrap{width:min(100% - 24px,440px);margin:0 auto;padding:14px 0 36px}
   .challenge-top{display:flex;align-items:center;gap:12px;margin-bottom:15px}.challenge-top>a{display:grid;place-items:center;width:44px;height:44px;border:1px solid #26382b;border-radius:14px;background:#0d1510;color:#f4f6ef;text-decoration:none;font-size:24px}.challenge-top strong{font-size:17px;font-weight:900}
   .challenge-kicker{font:800 10px monospace;letter-spacing:.16em;color:#c5f36a}.challenge-wrap h1{margin:8px 0 17px;font-size:clamp(32px,8.5vw,40px);line-height:1.02;letter-spacing:-.055em;font-weight:950}.challenge-wrap h1 span{color:#c5f36a}
   .challenge-match-card{padding:16px;border:1px solid #294331;border-radius:20px;background:radial-gradient(ellipse at 85% 0%,#164525 0%,transparent 50%),linear-gradient(145deg,#0d1a11,#08100b);box-shadow:inset 0 1px #ffffff09}
   .challenge-versus{display:grid;grid-template-columns:1fr 40px 1fr;align-items:center;text-align:center}.challenge-versus>div{display:grid;justify-items:center;gap:5px;min-width:0}.challenge-ball{display:grid;place-items:center;width:58px;height:58px;border:2px solid #c5f36a;border-radius:50%;color:#c5f36a;font-size:24px;font-weight:900}.target-ball{border-color:#e6c65b;color:#e6c65b}.challenge-versus strong{font-size:15px;max-width:100%;overflow:hidden;text-overflow:ellipsis}.challenge-versus small{color:#9bad9b;font:9px monospace;text-transform:uppercase;white-space:nowrap}.challenge-cross{display:grid;justify-items:center;color:#c5f36a}.challenge-cross b{font-size:28px;line-height:1}.challenge-cross small{font:8px monospace;color:#9bad9b;margin-top:6px}
   .challenge-ratings{display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-top:17px}.challenge-ratings>div{display:grid;align-content:start;gap:5px;padding:10px 9px;border:1px solid #26372b;border-radius:12px;background:#0a120d;min-width:0}.challenge-ratings small{font:800 8px monospace;letter-spacing:.06em;color:#9bad9b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.challenge-ratings strong{font-size:20px;color:#f4f6ef;line-height:1.1}.challenge-ratings .challenge-gap strong{color:#c5f36a}.challenge-gap span{font-size:9px;color:#9bad9b;white-space:nowrap}
   .challenge-section{margin-top:22px}.challenge-label{display:block;color:#c5f36a;font:800 10px monospace;letter-spacing:.14em;margin:0 0 10px}.chip-row{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:0 0 2px}.chip-row::-webkit-scrollbar{display:none}.choice-chip{flex:0 0 auto;min-height:45px;padding:0 15px;border:1px solid #27352c;border-radius:999px;background:#0d1510;color:#eef1e9;font-size:13px;font-weight:700;white-space:nowrap}.choice-chip.selected{background:#c5f36a;border-color:#c5f36a;color:#11180d}.time-row{margin-top:8px}.time-row .choice-chip{min-width:76px}.challenge-match-meta{display:grid;grid-template-columns:1.25fr 1fr;gap:8px;margin-top:10px}.challenge-match-meta>div{display:flex;align-items:center;gap:8px;min-width:0;padding:13px 12px;border:1px solid #27352c;border-radius:12px;background:#0d1510}.challenge-match-meta strong{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.meta-icon{color:#c5f36a;font-size:17px}
   .reply-row .choice-chip{padding:0 14px}.challenge-expiry{display:flex;align-items:center;gap:12px;margin-top:12px;padding:14px;border:1px solid #27382c;border-radius:17px;background:#0d1510}.expiry-icon{display:grid;place-items:center;flex:0 0 46px;height:46px;border:1px solid #2c4231;border-radius:12px;color:#c5f36a;font-size:21px}.challenge-expiry>div{display:grid;gap:4px;min-width:0}.challenge-expiry small{font:800 8px monospace;letter-spacing:.12em;color:#9bad9b}.challenge-expiry strong{font-size:15px}.challenge-expiry p{margin:0;color:#aab7aa;font-size:10px}
   .optional-section{margin-top:21px}.optional-card{padding:16px;border:1px solid #27352c;border-radius:18px;background:#0d1510}.optional-row{display:flex;align-items:center;gap:10px}.optional-icon{display:grid;place-items:center;flex:0 0 23px;color:#c5f36a;font-size:20px}.optional-copy{flex:1;min-width:0}.optional-copy strong{display:block;font-size:13px}.optional-copy p{margin:3px 0 0;color:#aab7aa;font-size:11px;line-height:1.4}.toggle{flex:0 0 52px;height:30px;border:1px solid #29392e;border-radius:999px;background:#080e0a;padding:3px;text-align:left}.toggle span{display:block;width:22px;height:22px;border-radius:50%;background:#9aa69d;transition:transform .15s}.toggle.on{background:#c5f36a;border-color:#c5f36a}.toggle.on span{background:#10170d;transform:translateX(22px)}.wager-input{display:flex;align-items:center;gap:8px;margin:12px 0 0 32px;padding:10px 12px;border:1px solid #29392e;border-radius:12px;color:#c5f36a}.wager-input input{width:100%;border:0;outline:0;background:transparent;color:#f4f6ef;font:600 14px inherit}.message-head{margin-top:16px;padding-top:16px;border-top:1px solid #26352a}.message-head>small{color:#aab7aa;font:10px monospace}.optional-card textarea{display:block;width:100%;min-height:54px;resize:vertical;margin-top:12px;padding:14px;border:1px solid #2a3b30;border-radius:13px;background:#0b120d;color:#f4f6ef;font:13px inherit;outline:none}.optional-card textarea:focus,.wager-input:focus-within{border-color:#c5f36a}.optional-card textarea::placeholder{color:#7e8c81}
   .challenge-next{margin-top:20px;padding:16px;border:1px solid #27352c;border-radius:18px;background:#0d1510}.challenge-next>.challenge-label{color:#9bad9b;margin-bottom:16px}.next-step{display:grid;grid-template-columns:29px 1fr;gap:11px;margin-top:15px}.next-step:first-of-type{margin-top:0}.step-number{display:grid;place-items:center;width:28px;height:28px;border:1px solid #405044;border-radius:50%;color:#9bad9b;font-size:14px}.step-number.done{background:#c5f36a;border-color:#c5f36a;color:#10170d;font-weight:900}.step-number.current{border:2px solid #c5f36a;color:#c5f36a;box-shadow:0 0 0 3px #c5f36a22}.next-step strong{display:block;font-size:12px;line-height:1.4}.next-step p{margin:4px 0 0;color:#aab7aa;font-size:11px;line-height:1.45}
.challenge-success{display:flex;align-items:flex-start;gap:12px;border-color:#547a36}.challenge-success h2{margin:0;color:#c5f36a;font-size:18px}.challenge-success p{margin:8px 0;color:#aab7aa;font-size:12px;line-height:1.5}.challenge-success a{display:inline-block;margin:5px 12px 0 0;color:#c5f36a;font-size:12px;font-weight:800}.challenge-success button{margin-top:8px;padding:8px 14px;border:1px solid #354735;border-radius:10px;background:#101a12;color:#f4f6ef;font-weight:700}\n   .challenge-submit-error{margin-top:14px;padding:12px;border:1px solid #70443a;border-radius:12px;background:#21130f;color:#f2b9a9;font-size:11px;line-height:1.5}.challenge-send{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:58px;margin-top:16px;border:0;border-radius:14px;background:#c5f36a;color:#10170d;font-size:15px;font-weight:900}.challenge-send span{font-size:26px;font-weight:400;line-height:1}.challenge-send:disabled{opacity:.6}.challenge-footnote{margin:12px 8px 0;color:#aab7aa;text-align:center;font-size:10px;line-height:1.5}.challenge-state{padding:18px;border:1px solid #2b4230;border-radius:14px;background:#0d1510;color:#aebcaf;font-size:13px}.challenge-error{display:grid;gap:12px;color:#f4c2b7}.challenge-error a{color:#c5f36a}
   @media(max-width:360px){.challenge-wrap{width:calc(100% - 20px)}.choice-chip{padding:0 12px}.challenge-ratings strong{font-size:17px}.challenge-ratings>div{padding:9px 7px}.challenge-versus{grid-template-columns:1fr 32px 1fr}}
  `}</style>
 </main>;
}
export default function NewDuelPage(){return <Suspense fallback={<main className="challenge-page"><p>Loading challenge setup…</p></main>}><NewDuelContent/></Suspense>;}
