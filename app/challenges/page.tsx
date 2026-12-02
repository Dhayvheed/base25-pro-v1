"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type PlayerOption = { id:string; username:string; player_code:string|null; elo_rating:number; designation:string; account_status:string };
type Challenge = { id:string; challenger_player_id:string; challenged_player_id:string; status:string; created_at:string; accepted_at:string|null; expires_at:string; completed_at:string|null; official_match_id:string|null; challenger:any; challenged:any; official_match:any };
type Mission = { id:string; title:string; description:string; category:string; challenge_type:"daily"|"weekly"|"monthly"|"bounty"; condition_key:string; target_count:number; xp_reward:number; sort_order:number; starts_at:string|null; ends_at:string|null; period_key:string; assignment_status:string; assignment_reason:string|null };
type Progress = { challenge_id:string; progress_count:number; status:string; period_key:string; completed_at:string|null };
type Achievement = { id:string; name:string; description:string; category:string; icon:string; rarity:string; condition_key:string; unlock_threshold:number; is_repeatable:boolean; reward_xp:number; sort_order:number };
type Earned = { achievement_id:string; progress_count:number; unlocked_at:string|null };
type XPEvent = { id:string; event_type:string; source_label:string; xp_delta:number; created_at:string };
type XPLeaderboardRow = { rank:number; player_id:string; username:string; total_xp:number; xp_events:number };
type RivalMatch = { id:string; played_at:string; player_one_id:string; player_two_id:string; winner_id:string; player_one_score:number|null; player_two_score:number|null; venue:string|null; table_label:string|null; player_one_elo_before:number|null; player_two_elo_before:number|null; one:any; two:any };
type EvidenceSelection = {kind:"mission"|"achievement";item:Mission|Achievement};

const statusLabel:Record<string,string>={pending:"Awaiting response",accepted:"Accepted",declined:"Declined",expired:"Expired",cancelled:"Cancelled",completed:"Completed"};
const dateLabel=(value?:string|null)=>value?new Date(value).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"}):"—";
const getLagosDateKey=(date=new Date())=>{
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
 return `${values.year}-${values.month}-${values.day}`;
};
const getCurrentChallengePeriodKey=(kind:"daily"|"weekly"|"monthly")=>{
 const today=getLagosDateKey();
 if(kind==="daily")return `daily:${today}`;
 if(kind==="monthly")return `monthly:${today.slice(0,7)}-01`;
 const [year,month,day]=today.split("-").map(Number);
 const localDate=new Date(Date.UTC(year,month-1,day));
 const daysSinceSaturday=(localDate.getUTCDay()+1)%7;
 localDate.setUTCDate(localDate.getUTCDate()-daysSinceSaturday);
 return `weekly:${localDate.toISOString().slice(0,10)}`;
};
const getMissionEvidenceWindow=(mission:Mission)=>{
 if(mission.challenge_type==="bounty"){
  if(!mission.starts_at||!mission.ends_at)return null;
  const start=new Date(mission.starts_at),end=new Date(mission.ends_at);
  return Number.isNaN(start.getTime())||Number.isNaN(end.getTime())||end<=start?null:{start,end};
 }
 const expectedPrefix=mission.challenge_type==="daily"?"daily:":mission.challenge_type==="weekly"?"weekly:":"monthly:";
 if(!mission.period_key.startsWith(expectedPrefix))return null;
 const datePart=mission.period_key.slice(expectedPrefix.length);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(datePart))return null;
 const [year,month,day]=datePart.split("-").map(Number);
 const start=new Date(Date.UTC(year,month-1,day)-60*60*1000);
 if(Number.isNaN(start.getTime()))return null;
 const end=new Date(start.getTime()+(mission.challenge_type==="daily"?86400000:mission.challenge_type==="weekly"?604800000:Date.UTC(year,month,1)-Date.UTC(year,month-1,1)));
 return {start,end};
};
const tabs=["Overview","Player Challenges","Daily Missions","Weekly Missions","Monthly Challenge","Lifetime Challenges","Bounty Board","Rivalry Centre","Achievements","XP & Progress"] as const;
type Tab=typeof tabs[number];

export default function ChallengesPage(){
 const [playerId,setPlayerId]=useState("");
 const [username,setUsername]=useState("");
 const [players,setPlayers]=useState<PlayerOption[]>([]);
 const [challenges,setChallenges]=useState<Challenge[]>([]);
 const [missions,setMissions]=useState<Mission[]>([]);
 const [previewMissions,setPreviewMissions]=useState<Omit<Mission,"period_key"|"assignment_status"|"assignment_reason">[]>([]);
 const [previewAchievements,setPreviewAchievements]=useState<Achievement[]>([]);
 const [progress,setProgress]=useState<Progress[]>([]);
 const [assignments,setAssignments]=useState<{challenge_id:string;period_key:string;status:string;assignment_reason:string|null}[]>([]);
 const [achievements,setAchievements]=useState<Achievement[]>([]);
 const [earned,setEarned]=useState<Earned[]>([]);
 const [xpEvents,setXpEvents]=useState<XPEvent[]>([]);
 const [leaderboardPeriod,setLeaderboardPeriod]=useState<"weekly"|"monthly"|"all_time">("weekly");
 const [leaderboardRows,setLeaderboardRows]=useState<XPLeaderboardRow[]>([]);
 const [leaderboardLoading,setLeaderboardLoading]=useState(true);
 const [leaderboardError,setLeaderboardError]=useState("");
 const [rivalMatches,setRivalMatches]=useState<RivalMatch[]>([]);
 const [evidence,setEvidence]=useState<EvidenceSelection|null>(null);
 const [selected,setSelected]=useState("");
 const [loading,setLoading]=useState(true);
 const [busyId,setBusyId]=useState("");
 const [message,setMessage]=useState("");
 const [filter,setFilter]=useState<"all"|"incoming"|"outgoing">("all");
 const [tab,setTab]=useState<Tab>("Overview");

 const load=useCallback(async()=>{
  if(!supabase){setMessage("Challenges are unavailable right now.");setLoading(false);return;}
  const {data:mine,error:mineError}=await supabase.rpc("get_my_base25_player_profile");
  const own=Array.isArray(mine)?mine[0]:mine;
  if(mineError||!own?.id){setPlayerId("");setMessage("Log in with your linked BASE25 player account to see your personal progress.");setLoading(false);return;}
  setPlayerId(own.id);setUsername(own.username||"Player");
  await supabase.rpc("refresh_my_challenge_progress");
  const [challengeResult,playerResult,assignmentResult,definitionResult,progressResult,achievementResult,earnedResult,xpResult,rivalResult]=await Promise.all([
   supabase.from("player_challenges").select("id,challenger_player_id,challenged_player_id,status,created_at,accepted_at,expires_at,completed_at,official_match_id,challenger:players!player_challenges_challenger_player_id_fkey(id,username,player_code),challenged:players!player_challenges_challenged_player_id_fkey(id,username,player_code),official_match:matches!player_challenges_official_match_id_fkey(id,played_at,player_one_id,player_two_id,player_one_score,player_two_score,winner_id)").order("created_at",{ascending:false}).limit(100),
   supabase.from("players").select("id,username,player_code,elo_rating,designation,account_status").in("account_status",["active","new"]).neq("designation","boardman").order("username"),
   supabase.from("player_mission_assignments").select("challenge_id,period_key,status,assignment_reason").eq("player_id",own.id).in("status",["assigned","accepted","completed"]).order("assigned_at",{ascending:false}),
   supabase.from("challenge_definitions").select("id,title,description,category,challenge_type,condition_key,target_count,xp_reward,sort_order,starts_at,ends_at").eq("is_active",true),
   supabase.from("player_challenge_progress").select("challenge_id,progress_count,status,period_key,completed_at").eq("player_id",own.id),
   supabase.from("achievement_definitions").select("id,name,description,category,icon,rarity,condition_key,unlock_threshold,is_repeatable,reward_xp,sort_order").eq("is_active",true).order("sort_order"),
   supabase.from("player_achievements").select("achievement_id,progress_count,unlocked_at").eq("player_id",own.id),
   supabase.from("player_xp_events").select("id,event_type,source_label,xp_delta,created_at").eq("player_id",own.id).order("created_at",{ascending:false}),
   supabase.from("matches").select("id,played_at,player_one_id,player_two_id,winner_id,player_one_score,player_two_score,venue,table_label,player_one_elo_before,player_two_elo_before,one:players!matches_player_one_id_fkey(id,username,player_code,elo_rating,designation),two:players!matches_player_two_id_fkey(id,username,player_code,elo_rating,designation)").or(`player_one_id.eq.${own.id},player_two_id.eq.${own.id}`).order("played_at",{ascending:false}).limit(500)
  ]);
  if(challengeResult.error)setMessage(challengeResult.error.message);else setChallenges((challengeResult.data||[]) as unknown as Challenge[]);
  if(playerResult.error)setMessage(playerResult.error.message);else setPlayers(((playerResult.data||[]) as PlayerOption[]).filter(p=>p.id!==own.id));
  if(assignmentResult.error||definitionResult.error||progressResult.error||achievementResult.error||earnedResult.error||xpResult.error)setMessage("Some progress data could not be loaded. Refresh the page to try again.");
  const allAssignedRows=(assignmentResult.data||[]) as {challenge_id:string;period_key:string;status:string;assignment_reason:string|null}[];
  const definitionRows=(definitionResult.data||[]) as Omit<Mission,"period_key"|"assignment_status"|"assignment_reason">[];
  const definitionsById=new Map(definitionRows.map(d=>[d.id,d]));
  const currentDailyKey=getCurrentChallengePeriodKey("daily");
  const currentWeeklyKey=getCurrentChallengePeriodKey("weekly");
  const assignedRows=allAssignedRows.filter(a=>{
   const definition=definitionsById.get(a.challenge_id);
   if(!definition)return false;
   if(definition.challenge_type==="daily")return a.period_key===currentDailyKey;
   if(definition.challenge_type==="weekly")return a.period_key===currentWeeklyKey;
   if(definition.challenge_type==="monthly")return a.period_key===getCurrentChallengePeriodKey("monthly");
   if(definition.challenge_type==="bounty"){
    const now=Date.now();
    return (!definition.starts_at||new Date(definition.starts_at).getTime()<=now)&&(!definition.ends_at||new Date(definition.ends_at).getTime()>=now);
   }
   return false;
  });
  setAssignments(assignedRows);
  setMissions(definitionRows.filter(d=>assignedRows.some(a=>a.challenge_id===d.id)).flatMap(d=>assignedRows.filter(a=>a.challenge_id===d.id).map(a=>({...d,period_key:a.period_key,assignment_status:a.status,assignment_reason:a.assignment_reason}))));
  setProgress((progressResult.data||[]) as Progress[]);
  setAchievements((achievementResult.data||[]) as Achievement[]);setEarned((earnedResult.data||[]) as Earned[]);setXpEvents((xpResult.data||[]) as XPEvent[]);
  if(rivalResult.error)setMessage("Rivalry recommendations could not be loaded. Refresh to try again.");else setRivalMatches((rivalResult.data||[]) as unknown as RivalMatch[]);
  setLoading(false);
 },[]);

 useEffect(()=>{
  if(!supabase){void load();return;}
  let active=true;
  void Promise.all([supabase.from("challenge_definitions").select("id,title,description,category,challenge_type,target_count,xp_reward,sort_order").eq("is_active",true).order("sort_order"),supabase.from("achievement_definitions").select("id,name,description,category,icon,rarity,unlock_threshold,is_repeatable,reward_xp,sort_order").eq("is_active",true).order("sort_order")]).then(([m,a])=>{if(!active)return;setPreviewMissions((m.data||[]) as Omit<Mission,"period_key"|"assignment_status"|"assignment_reason">[]);setPreviewAchievements((a.data||[]) as Achievement[]);});
  const run=async()=>{const {data:{session}}=await supabase!.auth.getSession();if(!active)return;if(session?.user){setLoading(true);await load();}else{setPlayerId("");setChallenges([]);setMessage("Log in with your linked BASE25 player account to see your personal progress.");setLoading(false);}};
  void run();
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{if(!active)return;if(session?.user){setLoading(true);window.setTimeout(()=>{if(active)void load();},0);}else{setPlayerId("");setChallenges([]);setMessage("Log in with your linked BASE25 player account to see your personal progress.");setLoading(false);}});
  return()=>{active=false;subscription.unsubscribe();};
 },[load]);


 useEffect(()=>{
  let active=true;
  const fetchLeaderboard=async()=>{
   if(!supabase){if(active)setLeaderboardLoading(false);return;}
   setLeaderboardLoading(true);setLeaderboardError("");
   const {data,error}=await supabase.rpc("get_challenges_xp_leaderboard",{p_period:leaderboardPeriod});
   if(!active)return;
   if(error){setLeaderboardError("Leaderboard is temporarily unavailable.");setLeaderboardRows([]);}
   else setLeaderboardRows((data||[]) as XPLeaderboardRow[]);
   setLeaderboardLoading(false);
  };
  void fetchLeaderboard();
  return()=>{active=false;};
 },[leaderboardPeriod]);
 const recordMap=useMemo(()=>new Map(progress.map(x=>[`${x.challenge_id}:${x.period_key}`,x])),[progress]);
 const earnedMap=useMemo(()=>new Map(earned.map(x=>[x.achievement_id,x])),[earned]);
 const visibleChallenges=useMemo(()=>challenges.filter(c=>filter==="all"||(filter==="incoming"?c.challenged_player_id===playerId:c.challenger_player_id===playerId)),[challenges,filter,playerId]);
 const activeCount=assignments.filter(a=>a.status==="assigned"||a.status==="accepted").length;
 const completedCount=assignments.filter(a=>a.status==="completed").length;
 const unlockedCount=achievements.filter(a=>Boolean(earnedMap.get(a.id)?.unlocked_at)).length;
 const totalXP=xpEvents.reduce((sum,e)=>sum+Number(e.xp_delta||0),0);
 const rival=useMemo(()=>{
  const byOpponent=new Map<string,{player:any;played:number;wins:number;losses:number;last:string;eloGapTotal:number}>();
  for(const m of rivalMatches){const ownIsOne=m.player_one_id===playerId,opponent=ownIsOne?m.two:m.one;if(!opponent?.id)continue;
   const row=byOpponent.get(opponent.id)||{player:opponent,played:0,wins:0,losses:0,last:m.played_at,eloGapTotal:0};
   row.played++;if(m.winner_id===playerId)row.wins++;else row.losses++;
   row.eloGapTotal+=Math.abs(Number(ownIsOne?m.player_one_elo_before:m.player_two_elo_before)-Number(ownIsOne?m.player_two_elo_before:m.player_one_elo_before));
   if(new Date(m.played_at)>new Date(row.last))row.last=m.played_at;byOpponent.set(opponent.id,row);
  }
  const candidates=[...byOpponent.values()].filter(x=>x.played>=2);
  candidates.sort((a,b)=>{const score=(x:typeof a)=>x.played*3-Math.abs(x.wins-x.losses)*1.5-Math.min(100,x.eloGapTotal/Math.max(1,x.played))*.03;return score(b)-score(a);});
  return candidates[0]||null;
 },[rivalMatches,playerId]);
 const daily=missions.filter(m=>m.challenge_type==="daily");
 const weekly=missions.filter(m=>m.challenge_type==="weekly");
 const monthly=missions.filter(m=>m.challenge_type==="monthly");
 const bounties=missions.filter(m=>m.challenge_type==="bounty");

 async function sendChallenge(){if(!supabase||!selected||busyId)return;setBusyId("send");setMessage("");const {error}=await supabase.rpc("create_player_challenge",{p_opponent_player_id:selected});if(error)setMessage(error.message);else{setMessage("Challenge sent. Your opponent has 48 hours to respond.");setSelected("");await load();}setBusyId("");}
 async function respond(id:string,accept:boolean){if(!supabase||busyId)return;setBusyId(id);setMessage("");const {error}=await supabase.rpc("respond_to_player_challenge",{p_challenge_id:id,p_accept:accept});if(error)setMessage(error.message);else setMessage(accept?"Challenge accepted.":"Challenge declined.");await load();setBusyId("");}
 async function cancel(id:string){if(!supabase||busyId)return;setBusyId(id);setMessage("");const {error}=await supabase.rpc("cancel_player_challenge",{p_challenge_id:id});if(error)setMessage(error.message);else setMessage("Challenge cancelled.");await load();setBusyId("");}

 if(loading)return <main className="shell"><SiteNavigation/><p style={{padding:24}}>Loading BASE25 Challenges…</p></main>;

 const missionCards=(items:Mission[],empty:string,guest=false)=><div className="mission-grid">{items.length?items.map(m=>{const p=guest?undefined:recordMap.get(`${m.id}:${m.period_key}`);const count=p?.progress_count||0;const pct=Math.min(100,Math.round(count/Math.max(1,m.target_count)*100));const glyph=/win|rack/i.test(m.title)?"◎":/show|play|match/i.test(m.title)?"♜":/hot|streak/i.test(m.title)?"♨":"▦";return <article className={"mission-card "+(!guest?"interactive-card":"")} role={!guest?"button":undefined} tabIndex={!guest?0:undefined} onClick={!guest?()=>setEvidence({kind:"mission",item:m}):undefined} onKeyDown={!guest?(e)=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setEvidence({kind:"mission",item:m});}}:undefined} key={`${m.id}:${m.period_key||"preview"}`}><div className="mission-icon">{glyph}</div><div className="mission-content"><div className="mission-top"><h3>{m.title}</h3><span className="xp-pill">+{m.xp_reward} XP</span></div><p>{m.description}</p><div className="mission-progress"><div className="progress-track"><i style={{width:(guest?0:pct)+"%"}}/></div><span>{count} / {m.target_count}</span><b className={guest?"guest-status":p?.status==="completed"?"done":""}>{guest?"LOG IN":p?.status==="completed"?"COMPLETED":p?.status==="accepted"?"ACCEPTED":"IN PROGRESS"}</b></div></div></article>; }):<div className="empty">{empty}</div>}</div>;
 const missionPreview=(kind:"daily"|"weekly"|"monthly")=>previewMissions.filter(m=>m.challenge_type===kind).slice(0,3).map(m=>({...m,period_key:"preview",assignment_status:"assigned",assignment_reason:null} as Mission));

 return <main className="shell redesign-shell"><SiteNavigation/><section className="challenge-page">
  <header className="brand-hero"><div className="brand-kicker">CHALLENGES · BILLIARDS</div><h1>Level up your <em>game</em></h1></header>


  {!playerId?<><section className="guest-card"><small>CHALLENGES · BILLIARDS</small><h2>Missions and achievements</h2><p>Earn XP for every official match. Log in to track your progress.</p><Link href="/login" className="login-cta">Player login</Link><span>No login yet? Ask the admin at the base.</span></section>
   <section className="showcase-section"><div className="section-head"><div><small>TODAY · DAILY OBJECTIVES</small><h2>Daily missions</h2></div><button onClick={()=>setTab("Daily Missions")}>View all →</button></div>{missionCards(missionPreview("daily"),"No daily missions are published.",true)}</section>
   <section className="showcase-section"><div className="section-head"><div><small>LONG GAME · WEEKLY OBJECTIVES</small><h2>Weekly missions</h2></div><button onClick={()=>setTab("Weekly Missions")}>View all →</button></div>{missionCards(missionPreview("weekly"),"No weekly missions are published.",true)}</section>
   <section className="showcase-section"><div className="section-head"><div><small>MONTHLY TITLE OBJECTIVE</small><h2>Monthly challenge</h2></div><button onClick={()=>setTab("Monthly Challenge")}>View all →</button></div>{missionCards(missionPreview("monthly"),"No monthly challenge is published.",true)}</section>
   <section className="showcase-section"><div className="section-head"><div><small>{previewAchievements.length} TO EARN</small><h2>Achievements</h2></div><button onClick={()=>setTab("Achievements")}>View all →</button></div><div className="achievement-grid showcase-achievements">{previewAchievements.slice(0,4).map(a=><article className="achievement-card locked" key={a.id}><span>♙</span><div><b>{a.name}</b><small>{a.description}</small></div><small className="achievement-state">LOCKED</small></article>)}</div></section>
   <section className="how-card"><small>HOW IT WORKS</small><p>Missions and achievements count <b>official matches</b> recorded by an admin. XP is added automatically when a mission is completed. Daily missions reset every day, weekly missions reset every Saturday with the weekly snapshot.</p></section>
  </>:<>
   {tab==="Overview"&&<><section className="welcome"><div><small>PLAYER DASHBOARD</small><h2>Welcome back, @{username}</h2><p>Every official match moves your progress forward.</p><Link href="/competition">View leaderboard →</Link></div></section>
    <div className="stat-grid"><article><strong>{activeCount}</strong><span>Active objectives</span></article><article><strong>{completedCount}</strong><span>Completed objectives</span></article><article><strong>{unlockedCount}/{achievements.length}</strong><span>Achievements unlocked</span></article><article><strong>{totalXP.toLocaleString("en-NG")}</strong><span>Total XP earned</span></article></div>
    <section className="showcase-section"><div className="section-head"><div><small>TODAY · RESETS DAILY</small><h2>Daily missions</h2></div><button onClick={()=>setTab("Daily Missions")}>View all →</button></div>{missionCards(daily.slice(0,3),"No daily missions are available right now.")}</section>
    <section className="showcase-section"><div className="section-head"><div><small>LONG GAME · RESETS SATURDAY</small><h2>Weekly missions</h2></div><button onClick={()=>setTab("Weekly Missions")}>View all →</button></div>{missionCards(weekly.slice(0,3),"No weekly missions are available right now.")}</section>
    <section className="showcase-section"><div className="section-head"><div><small>MONTHLY TITLE OBJECTIVE</small><h2>Monthly challenge</h2></div><button onClick={()=>setTab("Monthly Challenge")}>View all →</button></div>{missionCards(monthly,"No monthly challenge is available right now.")}</section>
    <section className="showcase-section"><div className="section-head"><div><small>{unlockedCount} / {achievements.length} UNLOCKED</small><h2>Achievements</h2></div><button onClick={()=>setTab("Achievements")}>View all →</button></div><div className="achievement-grid showcase-achievements">{achievements.map(a=>{const e=earnedMap.get(a.id);const unlocked=Boolean(e?.unlocked_at);const count=e?.progress_count||0;const pct=Math.min(100,Math.round(count/Math.max(1,a.unlock_threshold)*100));return <article className={"achievement-card "+(unlocked?"earned":"locked")+" interactive-card"} role="button" tabIndex={0} onClick={()=>setEvidence({kind:"achievement",item:a})} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setEvidence({kind:"achievement",item:a});}}} key={a.id}><span>{unlocked?"◎":"♙"}</span><div><b>{a.name}</b><small>{unlocked?"UNLOCKED":a.description}</small>{!unlocked&&<div className="achievement-mini-progress"><i style={{width:pct+"%"}}/></div>}</div><small className="achievement-state">{unlocked?"UNLOCKED":count>0?count+" / "+a.unlock_threshold:"LOCKED"}</small></article>})}</div></section>
    {rival&&<section className="rival-card overview-rival"><div className="rival-kicker">RIVAL TO WATCH</div><h3>@{rival.player.username}</h3><p>{rival.played} meetings · {rival.wins} wins for you · {rival.losses} losses</p><button onClick={()=>setTab("Rivalry Centre")}>Open rivalry centre →</button></section>}
    <section className="how-card"><small>HOW IT WORKS</small><p>Missions and achievements count <b>official matches</b> recorded by an admin. XP is added automatically when a mission is completed. Daily missions reset every day, weekly missions reset every Saturday with the weekly snapshot.</p></section>
   </>}
   {tab!=="Overview"&&<><nav className="tabs"><button onClick={()=>setTab("Overview")}>← Overview</button>{tabs.filter(t=>t!=="Overview").map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</nav>
   {tab==="Player Challenges"&&<section className="panel compose"><div><small>MAKE YOUR MOVE</small><h2>Who do you want to challenge?</h2><p>Challenge a BASE25 player. Accepted challenges are settled only through an official admin-recorded match.</p></div><div className="compose-controls"><select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select opponent</option>{players.map(p=><option key={p.id} value={p.id}>@{p.username} · {p.player_code||"BASE25"} · {Number(p.elo_rating||1000).toLocaleString()} ELO</option>)}</select><button onClick={sendChallenge} disabled={!selected||!!busyId}>{busyId==="send"?"Sending…":"Send challenge"}</button></div><small className="muted">48-hour response window. No money or stakes. Boardman is excluded.</small></section>}
   {tab==="Daily Missions"&&<section className="showcase-section"><div className="section-head"><div><small>DAILY OBJECTIVES</small><h2>Daily missions</h2></div></div>{missionCards(daily,"No daily missions are published.")}</section>}
   {tab==="Weekly Missions"&&<section className="showcase-section"><div className="section-head"><div><small>SATURDAY–FRIDAY COMPETITION WEEK</small><h2>Weekly missions</h2></div></div>{missionCards(weekly,"No weekly missions are published.")}</section>}
   {tab==="Monthly Challenge"&&<section className="showcase-section"><div className="section-head"><div><small>CALENDAR MONTH · LONG-TERM OBJECTIVE</small><h2>Monthly challenge</h2></div></div>{missionCards(monthly,"No monthly challenge is published.")}</section>}
   {tab==="Lifetime Challenges"&&<section className="showcase-section"><div className="section-head"><div><small>PERMANENT PLAYER MILESTONES</small><h2>Lifetime challenges</h2></div><b>{unlockedCount}/{achievements.length} unlocked</b></div><p className="muted">These goals never reset. Every official Billiards match can move your long-term legacy forward.</p><div className="achievement-grid showcase-achievements">{achievements.map(a=>{const e=earnedMap.get(a.id);const unlocked=Boolean(e?.unlocked_at);const count=e?.progress_count||0;const pct=Math.min(100,Math.round(count/Math.max(1,a.unlock_threshold)*100));return <article className={"achievement-card "+(unlocked?"earned":"locked")+" interactive-card"} role="button" tabIndex={0} onClick={()=>setEvidence({kind:"achievement",item:a})} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setEvidence({kind:"achievement",item:a});}}} key={a.id}><span>{unlocked?"◎":"♙"}</span><div><b>{a.name}</b><small>{a.description}</small>{!unlocked&&<div className="achievement-mini-progress"><i style={{width:pct+"%"}}/></div>}</div><small className="achievement-state">{unlocked?"UNLOCKED":count+" / "+a.unlock_threshold}</small></article>})}</div></section>}
   {tab==="Rivalry Centre"&&<section className="panel"><div className="section-head"><div><small>HEAD-TO-HEAD INTELLIGENCE</small><h2>Your rivalry centre</h2></div></div>{rival?<><div className="rival-card"><div className="rival-kicker">YOUR CURRENT RIVAL</div><h3>@{rival.player.username}</h3><p>{rival.played} official meetings · You have {rival.wins} wins and {rival.losses} losses.</p><div className="rival-record"><span><b>{rival.wins}</b><small>YOUR WINS</small></span><span><b>{rival.losses}</b><small>THEIR WINS</small></span><span><b>{Math.round(rival.wins/Math.max(1,rival.played)*100)}%</b><small>WIN RATE</small></span></div><p className="rival-callout">The next objective is simple: get back to the table and take the next win.</p><button onClick={()=>{setSelected(rival.player.id);setTab("Player Challenges");}}>Challenge your rival</button></div><p className="muted">Rival is estimated from official head-to-head volume, balance of wins and losses, and rating gap. It updates as new Billiards matches are recorded.</p></>:<div className="empty">Play at least two official matches against another player to establish your first rivalry.</div>}</section>}
   {tab==="Bounty Board"&&<section className="panel"><div className="section-head"><div><small>SPECIAL OBJECTIVES</small><h2>Bounty Board</h2></div></div>{missionCards(bounties,"No active bounties.")}</section>}
   {tab==="Achievements"&&<section className="showcase-section"><div className="section-head"><div><small>PLAYER LEGACY</small><h2>Achievement collection</h2></div><b>{unlockedCount}/{achievements.length} unlocked</b></div><div className="achievement-grid showcase-achievements">{achievements.map(a=>{const e=earnedMap.get(a.id);const unlocked=Boolean(e?.unlocked_at);return <article className={"achievement-card "+(unlocked?"earned":"locked")+" interactive-card"} role="button" tabIndex={0} onClick={()=>setEvidence({kind:"achievement",item:a})} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setEvidence({kind:"achievement",item:a});}}} key={a.id}><span>{unlocked?"◎":"♙"}</span><div><b>{a.name}</b><small>{a.description}</small></div></article>})}</div></section>}

    <div className="xp-leaderboard">
     <div className="section-head"><div><small>CHALLENGES · ALL OBJECTIVES</small><h2>XP Leaderboard</h2></div><strong className="xp-total">TOP 100</strong></div>
     <p className="xp-leaderboard-intro">Your rank across daily, weekly, monthly missions and achievements. XP only — separate from Elo.</p>
     <div className="xp-periods" role="group" aria-label="Leaderboard period">
      {([{key:"weekly",label:"This week"},{key:"monthly",label:"This month"},{key:"all_time",label:"All time"}] as const).map(option=><button key={option.key} className={leaderboardPeriod===option.key?"active":""} onClick={()=>setLeaderboardPeriod(option.key)}>{option.label}</button>)}
     </div>
     {leaderboardLoading?<div className="empty">Loading XP rankings…</div>:leaderboardError?<div className="empty">{leaderboardError}</div>:leaderboardRows.length?<div className="xp-rank-list">
      {leaderboardRows.map(row=><article className={"xp-rank-row "+(row.player_id===playerId?"xp-rank-self":"")} key={row.player_id}>
       <span className="xp-rank-number">#{row.rank}</span><div className="xp-rank-player"><b>@{row.username}</b><small>{Number(row.xp_events).toLocaleString("en-NG")} XP events</small></div><strong>{Number(row.total_xp).toLocaleString("en-NG")} <small>XP</small></strong>
      </article>)}
     </div>:<div className="empty">No challenge XP has been earned for this period yet.</div>}
    </div>
    <div className="divider"></div>
   {tab==="XP & Progress"&&<section className="panel"><div className="section-head"><div><small>PLAYER PROGRESSION</small><h2>XP ledger</h2></div><strong className="xp-total">{totalXP.toLocaleString("en-NG")} XP</strong></div><p className="muted">XP is earned automatically from verified mission completions and achievement unlocks. It cannot be self-awarded.</p>{xpEvents.length?<div className="xp-list">{xpEvents.map(e=><article key={e.id}><div><b>{e.source_label}</b><small>{e.event_type.replaceAll("_"," ")} · {dateLabel(e.created_at)}</small></div><strong>+{e.xp_delta} XP</strong></article>)}</div>:<div className="empty">No XP earned yet.</div>}</section>}
   {tab==="Player Challenges"&&<section className="panel"><div className="section-head"><div><small>YOUR RECORD</small><h2>Challenge history</h2></div><div className="filters">{(["all","incoming","outgoing"] as const).map(x=><button key={x} className={filter===x?"active":""} onClick={()=>setFilter(x)}>{x==="all"?"All":x==="incoming"?"Received":"Sent"}</button>)}</div></div>{visibleChallenges.length?visibleChallenges.map(c=>{const incoming=c.challenged_player_id===playerId;const opponent=incoming?c.challenger:c.challenged;const expired=c.status==="pending"&&new Date(c.expires_at).getTime()<=Date.now();const state=expired?"expired":c.status;return <article className="challenge-row" key={c.id}><div className="challenge-row-main"><div><b>@{opponent?.username||"Player"}</b><small>{opponent?.player_code||"BASE25 player"} · {incoming?"Challenged you":"You challenged"}</small></div><span className={"status status-"+state}>{statusLabel[state]||state}</span></div><small className="muted">Created {dateLabel(c.created_at)}</small>{state==="pending"&&incoming&&<div className="actions"><button disabled={!!busyId} onClick={()=>respond(c.id,true)}>Accept</button><button className="secondary" disabled={!!busyId} onClick={()=>respond(c.id,false)}>Decline</button></div>}{state==="pending"&&!incoming&&<div className="actions"><button className="secondary" disabled={!!busyId} onClick={()=>cancel(c.id)}>Cancel challenge</button></div>}{state==="accepted"&&<p className="muted">Play at BASE25 and ask an admin to record the official result.</p>}{state==="completed"&&c.official_match_id&&<p className="muted">Official result recorded · <Link href={"/matches/"+c.official_match_id}>View match →</Link></p>}</article>; }):<div className="empty">No player challenges yet.</div>}</section>}
   </>}
  </>}

  {evidence&&playerId&&(()=>{const item=evidence.item;const isMission=evidence.kind==="mission";const mission=isMission?item as Mission:null;const achievement=!isMission?item as Achievement:null;
   const key=isMission?mission!.condition_key:achievement!.condition_key;
   const period=isMission?mission!.period_key:null;
   const missionWindow=mission?getMissionEvidenceWindow(mission!):null;
   const start=missionWindow?.start||null;
   const end=missionWindow?.end||null;
   let rows=rivalMatches.filter(m=>{if(mission&&(!start||!end||isNaN(start.getTime())||isNaN(end.getTime())||new Date(m.played_at)<start||new Date(m.played_at)>=end))return false;
    const opponentId=m.player_one_id===playerId?m.player_two_id:m.player_one_id;const opponent=m.player_one_id===playerId?m.two:m.one;
    if(key==="play_matches"||key==="matches_played")return true;
    if(key==="win_matches"||key==="match_wins")return m.winner_id===playerId;
    if(key==="beat_boardman"||key==="boardman_slayer_wins")return m.winner_id===playerId&&opponent?.designation==="boardman";
    if(key==="weekly_champions")return false;
    return false;
   });
   rows=rows.sort((a,b)=>new Date(b.played_at).getTime()-new Date(a.played_at).getTime());
   if(achievement&&key==="matches_played")rows=rows.slice(0,achievement.unlock_threshold);
   if(achievement&&key==="match_wins")rows=rows.slice(0,achievement.unlock_threshold);
   if(achievement&&key==="boardman_slayer_wins")rows=rows.slice(0,achievement.unlock_threshold);
   const heading=isMission?mission!.title:achievement!.name;
   const streakEvidenceUnsupported=key==="three_win_streak"||key==="win_streak";
   const exactUnsupported=streakEvidenceUnsupported||key==="weekly_champions"||(!["play_matches","matches_played","win_matches","match_wins","beat_boardman","boardman_slayer_wins"].includes(key));
   return <div className="evidence-backdrop" role="presentation" onClick={()=>setEvidence(null)}><section className="evidence-modal" role="dialog" aria-modal="true" aria-label={heading+" completion history"} onClick={e=>e.stopPropagation()}><div className="evidence-heading"><div><small>{isMission?"MISSION HISTORY":"ACHIEVEMENT PROOF"}</small><h2>{heading}</h2><p>{isMission?mission!.description:achievement!.description}</p></div><button onClick={()=>setEvidence(null)} aria-label="Close history">×</button></div>
   {exactUnsupported?<div className="empty">{streakEvidenceUnsupported?"A win streak must be proven by consecutive wins in the correct match order. The current achievement records store progress totals, not the exact match sequence, so we will not label ordinary wins as streak proof.":"This achievement is awarded from a separate championship record, not a single match condition. Its match-by-match proof is not currently exposed by the existing records."}</div>:rows.length?<><div className="evidence-summary">{rows.length} {rows.length===1?"match":"matches"} found in the official Billiards record{mission&&<span> · {dateLabel(start!.toISOString())} – {dateLabel(end!.toISOString())}</span>}</div><div className="evidence-list">{rows.map(m=>{const ownOne=m.player_one_id===playerId,opponent=ownOne?m.two:m.one,won=m.winner_id===playerId;return <Link href={"/matches/"+m.id} className="evidence-match" key={m.id}><div><b>{ownOne?"vs":"vs"} @{opponent?.username||"Unknown player"}</b><small>{dateLabel(m.played_at)}{m.venue?" · "+m.venue:""}{m.table_label?" · "+m.table_label:""}</small></div><strong className={won?"evidence-win":"evidence-loss"}>{m.player_one_score??"—"} – {m.player_two_score??"—"}<small>{won?"VICTORY":"DEFEAT"}</small></strong><span>View →</span></Link>})}</div></>:<div className="empty">{isMission?"No matching official games were found in this mission period.":"No matching official games were found for this achievement in the available match history."}</div>}
   <p className="evidence-footnote">Only official Billiards matches are shown. Each result opens its full match record, including rack details when recorded. The current achievement engine stores progress totals and unlock dates, not a permanent list of match IDs per badge, so achievement evidence is reconstructed from qualifying match history rather than claimed as an exact trigger audit.</p></section></div>;
  })()}
  {message&&playerId&&<p className="message" role="status">{message}</p>}
 </section>
 <style jsx>{`
 .challenge-page{max-width:480px;margin:0 auto 92px;padding:12px 16px 30px;color:#f2f5ef}.brand-hero{padding:10px 0 12px}.brand-kicker,.section-head small,.welcome small,.how-card>small,.guest-card>small{font:700 9px monospace;letter-spacing:.19em;color:#c5f36a}.brand-hero h1{font-size:clamp(29px,8vw,38px);line-height:1.02;letter-spacing:-.045em;margin:7px 0 0;font-weight:850}.brand-hero h1 em{font-style:normal;color:#c5f36a}.guest-card,.welcome{border:1px solid #294532;border-radius:19px;background:linear-gradient(145deg,#0d1b12,#101b14);padding:17px;margin-bottom:19px;box-shadow:inset 0 1px #ffffff08}.guest-card h2{font-size:22px;line-height:1.12;margin:7px 0 5px;letter-spacing:-.03em}.guest-card p,.welcome p{font-size:12px;line-height:1.5;color:#b2bcb1;margin:0 0 14px}.guest-card>span{display:block;text-align:center;font-size:10px;color:#96a296}.welcome{padding:16px;margin-bottom:10px}.welcome h2{font-size:20px;letter-spacing:-.03em;margin:5px 0}.welcome p{margin:0 0 8px}.stat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 20px}.stat-grid article{background:#101a14;border:1px solid #202f25;border-radius:16px;padding:12px 13px;min-height:67px}.stat-grid strong{display:block;font-size:25px;line-height:1;color:#c5f36a;letter-spacing:-.04em;margin-bottom:5px}.stat-grid article:nth-child(2) strong{color:#f4f5f1}.stat-grid article:nth-child(4) strong{color:#f4d64c}.stat-grid span{font-size:10px;color:#9ca99d}.showcase-section{margin:0 0 20px}.section-head{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin-bottom:10px}.section-head h2{font-size:21px;line-height:1.1;letter-spacing:-.035em;margin:4px 0 0}.section-head button{border:0;background:transparent;color:#c5f36a;font-size:11px;font-weight:700;white-space:nowrap;padding:5px 0}.evidence-backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:16px;background:#020704d9;backdrop-filter:blur(8px)}.evidence-modal{width:min(100%,560px);max-height:min(82vh,760px);overflow:auto;border:1px solid #536b3d;border-radius:18px;background:#0b1710;padding:17px;box-shadow:0 24px 80px #0009}.evidence-heading{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}.evidence-heading small{font:700 9px monospace;letter-spacing:.16em;color:#c5f36a}.evidence-heading h2{font-size:21px;margin:5px 0}.evidence-heading p{font-size:11px;line-height:1.4;color:#aeb9ab;margin:0}.evidence-heading button{flex:none;border:1px solid #43583e;border-radius:9px;background:#101e14;color:#dce8d5;font-size:22px;width:34px;height:34px}.evidence-summary{font:10px monospace;color:#c5f36a;margin:17px 0 9px}.evidence-list{display:grid;gap:7px}.evidence-win{color:#c5f36a}.evidence-loss{color:#ff8b7f}.evidence-footnote{font-size:9px;line-height:1.5;color:#9eaa9b;margin:13px 0 0}.achievement-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.achievement-card{position:relative;display:flex;align-items:center;gap:8px;min-height:66px;padding:9px;border:1px solid #202e24;border-radius:15px;background:#0e1812;min-width:0}.achievement-card>span{width:35px;height:35px;flex:0 0 35px;border:1px solid #8ebd4c;border-radius:50%;display:grid;place-items:center;color:#c5f36a;font-size:20px}.achievement-card.locked>span{border-color:#38463b;color:#627064}.achievement-card>div{min-width:0;flex:1;display:grid;gap:3px}.achievement-card b{font-size:10px;line-height:1.2;color:#c5f36a}.achievement-card small{font-size:8px;line-height:1.2;color:#a0aa9f}.achievement-card.locked b{color:#8b9b7d}.achievement-state{font:7px monospace!important;letter-spacing:.06em;text-align:right;max-width:45px}.achievement-mini-progress{height:3px;background:#27342b;border-radius:10px;overflow:hidden;margin-top:3px}.achievement-mini-progress i{display:block;height:100%;background:#c5f36a}.rival-card{padding:16px;border:1px solid #5b6537;border-radius:16px;background:linear-gradient(145deg,#172414,#0b1710);margin:12px 0}.rival-kicker{font:700 9px monospace;letter-spacing:.16em;color:#c5f36a}.rival-card h3{font-size:23px;margin:6px 0}.rival-card p{font-size:11px;line-height:1.45;color:#b4beb4;margin:5px 0 12px}.rival-record{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:12px 0}.rival-record span{display:grid;gap:3px;padding:10px 6px;border:1px solid #344633;border-radius:10px;text-align:center;background:#0b140d}.rival-record b{font-size:22px;color:#c5f36a}.rival-record small{font:8px monospace;color:#aab7a4}.rival-card .rival-callout{padding:10px;border-left:2px solid #c5f36a;background:#c5f36a0c}.rival-card button{border:0;border-radius:9px;padding:11px 13px;background:#c5f36a;color:#10170e;font-weight:800;font-size:10px}.overview-rival{margin:0 0 18px}.how-card{padding:15px;border:1px solid #202f25;border-radius:17px;background:#0e1711;margin:21px 0 30px}.how-card p{font-size:11px;line-height:1.55;color:#b4beb4;margin:9px 0 0}.how-card b{color:#f2f5ef}.tabs{display:flex;gap:6px;overflow-x:auto;padding:5px 0 12px;margin-bottom:12px}.tabs button,.filters button{white-space:nowrap;border:1px solid #304532;background:#0b1710;color:#aebba9;border-radius:9px;padding:9px 11px;font-size:10px;font-weight:700}.tabs button.active,.filters button.active{background:#c5f36a;color:#10170e}.panel{border:1px solid #304b36;border-radius:17px;background:#0b1710;padding:15px;margin-bottom:14px}.compose{display:grid;gap:14px}.compose p,.muted{color:#aab7a4;font-size:11px;line-height:1.5}.compose-controls{display:grid;grid-template-columns:1fr auto;gap:8px}.compose select{min-width:0;background:#07100b;border:1px solid #52664a;border-radius:10px;color:#f2f5ef;padding:12px;font-size:11px}.compose-controls button,.actions button{border:1px solid #c5f36a;border-radius:9px;background:#c5f36a;color:#11180e;font-weight:800;padding:10px 13px;font-size:10px}.actions{display:flex;gap:8px;margin-top:10px}.actions button.secondary{background:transparent;color:#c5f36a}.challenge-row{padding:13px 0;border-top:1px solid #25372b}.challenge-row-main{display:flex;justify-content:space-between;align-items:center;gap:10px}.challenge-row-main>div{display:grid;gap:4px}.challenge-row-main b{font-size:13px}.challenge-row-main small{font-size:9px;color:#91a092}.status{font:700 8px monospace;border:1px solid #43583e;border-radius:20px;padding:5px 8px}.status-pending{color:#f0d36a}.status-accepted,.status-completed{color:#c5f36a}.filters{display:flex;gap:5px}.xp-total{font-size:20px;color:#c5f36a}.xp-list article{display:flex;justify-content:space-between;padding:11px 0;border-top:1px solid #25372b}.xp-list b{font-size:11px}.xp-list small{display:block;font-size:9px;color:#91a092}.message{padding:10px;border:1px solid #3b5739;border-radius:10px;color:#c5f36a;font-size:11px}
 @media(min-width:700px){.challenge-page{max-width:760px;padding-top:24px}.stat-grid{grid-template-columns:repeat(4,minmax(0,1fr))}.achievement-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
 `}</style>
 <style jsx global>{`
.challenge-page .welcome a{font-size:11px;color:#c5f36a;text-decoration:none;font-weight:700}
.challenge-page .login-cta{display:flex;justify-content:center;align-items:center;background:#c5f36a;color:#10170e;border-radius:12px;padding:14px;font-size:13px;font-weight:800;text-decoration:none;margin:10px 0}
.challenge-page .empty{padding:20px;text-align:center;border:1px dashed #354b38;border-radius:12px;color:#aab7a4;font-size:11px}
.challenge-page .mission-grid{display:grid;grid-template-columns:1fr;gap:8px}
.challenge-page .mission-card{position:relative;display:flex;align-items:center;gap:12px;min-height:112px;padding:16px;border:1px solid #45613c;border-radius:18px;background:linear-gradient(145deg,#18291d 0%,#101d14 58%,#0d1811 100%);box-shadow:0 8px 22px #0005,inset 0 1px 0 #d7ff9a12;overflow:hidden}
.challenge-page .mission-card:before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:3px;border-radius:0 4px 4px 0;background:#c5f36a}
.challenge-page .mission-icon{width:44px;height:44px;flex:0 0 44px;border:1px solid #66834b;border-radius:12px;display:grid;place-items:center;background:#263b25;color:#d2fa82;font-size:24px}
.challenge-page .mission-content{position:relative;z-index:1;flex:1;min-width:0}
.challenge-page .mission-top{display:flex;align-items:center;justify-content:space-between;gap:7px}
.challenge-page .mission-top h3{color:#f4f8ef;font-size:14px;line-height:1.15;margin:0;font-weight:800}
.challenge-page .xp-pill{background:#f4d64c;color:#17170d;border-radius:30px;padding:5px 8px;font-size:10px;font-weight:900;white-space:nowrap}
.challenge-page .mission-card p{font-size:10px;color:#bdc9b9;line-height:1.35;margin:4px 0 10px}
.challenge-page .mission-progress{display:flex;align-items:center;gap:7px}
.challenge-page .mission-progress .progress-track{height:8px;flex:1;background:#344438;border:1px solid #50634d;border-radius:20px;overflow:hidden}
.challenge-page .mission-progress .progress-track i{display:block;height:100%;background:linear-gradient(90deg,#a8df50,#d5ff7d);box-shadow:0 0 10px #c5f36a66;border-radius:20px}
.challenge-page .mission-progress>span{font:10px monospace;color:#eff7e8;white-space:nowrap}
.challenge-page .mission-progress>b{font:8px monospace;letter-spacing:.1em;background:#1d3020;color:#d4f78b;border:1px solid #607c48;border-radius:20px;padding:4px 6px;white-space:nowrap}
.challenge-page .mission-progress>b.guest-status{color:#aab4aa;border-color:#354239}
.challenge-page .mission-progress>b.done{background:#c5f36a;color:#14200f;border-color:#c5f36a}
.challenge-page .interactive-card{cursor:pointer;transition:border-color .15s,transform .15s}
.challenge-page .interactive-card:hover{border-color:#9acb4e;transform:translateY(-1px)}
.challenge-page .mission-card.interactive-card:hover{border-color:#c5f36a;box-shadow:0 10px 26px #0007,0 0 0 1px #c5f36a30}
.challenge-page .interactive-card:focus-visible{outline:2px solid #c5f36a;outline-offset:2px}
.challenge-page .evidence-match{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:10px;padding:11px;border:1px solid #2c4030;border-radius:11px;background:#101c14;color:#f0f4ed;text-decoration:none}
.challenge-page .evidence-match>div{display:grid;gap:4px;min-width:0}
.challenge-page .evidence-match b{font-size:12px}
.challenge-page .evidence-match small{font-size:9px;color:#aab7a4}
.challenge-page .evidence-match>strong{font:800 14px monospace;text-align:center;white-space:nowrap}
.challenge-page .evidence-match>strong small{display:block;font:8px monospace;margin-top:3px}
.challenge-page .evidence-match>span{font-size:10px;color:#c5f36a;white-space:nowrap}
@media(min-width:700px){.challenge-page .mission-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.challenge-page .xp-leaderboard{margin:18px 0;padding:18px;border:1px solid #314533;border-radius:18px;background:linear-gradient(145deg,#17231a,#101812);box-shadow:0 12px 32px #0004}
.challenge-page .xp-leaderboard-intro{margin:0 0 14px;color:#aebca9;font-size:12px;line-height:1.5}
.challenge-page .xp-periods{display:flex;gap:7px;flex-wrap:wrap;margin:0 0 14px}
.challenge-page .xp-periods button{border:1px solid #3a4e3b;border-radius:999px;background:#111b14;color:#b8c7b3;padding:8px 12px;font-size:11px;font-weight:800;cursor:pointer}
.challenge-page .xp-periods button.active{background:#c5f36a;color:#17200f;border-color:#c5f36a}
.challenge-page .xp-rank-list{display:grid;gap:7px}
.challenge-page .xp-rank-row{display:grid;grid-template-columns:36px minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px 12px;border:1px solid #2b3c2e;border-radius:12px;background:#101a13;color:#f1f6ed}
.challenge-page .xp-rank-self{border-color:#9cc85a;background:#1b2b1b}
.challenge-page .xp-rank-number{font:900 12px monospace;color:#c5f36a}
.challenge-page .xp-rank-player{display:grid;gap:3px;min-width:0}
.challenge-page .xp-rank-player b{font-size:12px;overflow:hidden;text-overflow:ellipsis}
.challenge-page .xp-rank-player small{font-size:9px;color:#8e9d89}
.challenge-page .xp-rank-row>strong{font:900 13px monospace;text-align:right;white-space:nowrap}
.challenge-page .xp-rank-row>strong small{font-size:9px;color:#c5f36a}

`}</style>
 
 </main>;
}
