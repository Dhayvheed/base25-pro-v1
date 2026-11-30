"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type PlayerOption = { id:string; username:string; player_code:string|null; elo_rating:number; designation:string; account_status:string };
type Challenge = { id:string; challenger_player_id:string; challenged_player_id:string; status:string; created_at:string; accepted_at:string|null; expires_at:string; completed_at:string|null; official_match_id:string|null; challenger:any; challenged:any; official_match:any };
type Mission = { id:string; title:string; description:string; category:string; challenge_type:"daily"|"weekly"|"bounty"; target_count:number; xp_reward:number; sort_order:number; period_key:string; assignment_status:string; assignment_reason:string|null };
type Progress = { challenge_id:string; progress_count:number; status:string; period_key:string; completed_at:string|null };
type Achievement = { id:string; name:string; description:string; category:string; icon:string; rarity:string; unlock_threshold:number; is_repeatable:boolean; reward_xp:number; sort_order:number };
type Earned = { achievement_id:string; progress_count:number; unlocked_at:string|null };
type XPEvent = { id:string; event_type:string; source_label:string; xp_delta:number; created_at:string };

const statusLabel:Record<string,string>={pending:"Awaiting response",accepted:"Accepted",declined:"Declined",expired:"Expired",cancelled:"Cancelled",completed:"Completed"};
const dateLabel=(value?:string|null)=>value?new Date(value).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"}):"—";
const tabs=["Overview","Player Challenges","Daily Missions","Weekly Missions","Bounty Board","Achievements","XP & Progress"] as const;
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
  const [challengeResult,playerResult,assignmentResult,definitionResult,progressResult,achievementResult,earnedResult,xpResult]=await Promise.all([
   supabase.from("player_challenges").select("id,challenger_player_id,challenged_player_id,status,created_at,accepted_at,expires_at,completed_at,official_match_id,challenger:players!player_challenges_challenger_player_id_fkey(id,username,player_code),challenged:players!player_challenges_challenged_player_id_fkey(id,username,player_code),official_match:matches!player_challenges_official_match_id_fkey(id,played_at,player_one_id,player_two_id,player_one_score,player_two_score,winner_id)").order("created_at",{ascending:false}).limit(100),
   supabase.from("players").select("id,username,player_code,elo_rating,designation,account_status").in("account_status",["active","new"]).neq("designation","boardman").order("username"),
   supabase.from("player_mission_assignments").select("challenge_id,period_key,status,assignment_reason").eq("player_id",own.id).in("status",["assigned","accepted","completed"]).order("assigned_at",{ascending:false}),
   supabase.from("challenge_definitions").select("id,title,description,category,challenge_type,target_count,xp_reward,sort_order").eq("is_active",true),
   supabase.from("player_challenge_progress").select("challenge_id,progress_count,status,period_key,completed_at").eq("player_id",own.id),
   supabase.from("achievement_definitions").select("id,name,description,category,icon,rarity,unlock_threshold,is_repeatable,reward_xp,sort_order").eq("is_active",true).order("sort_order"),
   supabase.from("player_achievements").select("achievement_id,progress_count,unlocked_at").eq("player_id",own.id),
   supabase.from("player_xp_events").select("id,event_type,source_label,xp_delta,created_at").eq("player_id",own.id).order("created_at",{ascending:false})
  ]);
  if(challengeResult.error)setMessage(challengeResult.error.message);else setChallenges((challengeResult.data||[]) as unknown as Challenge[]);
  if(playerResult.error)setMessage(playerResult.error.message);else setPlayers(((playerResult.data||[]) as PlayerOption[]).filter(p=>p.id!==own.id));
  if(assignmentResult.error||definitionResult.error||progressResult.error||achievementResult.error||earnedResult.error||xpResult.error)setMessage("Some progress data could not be loaded. Refresh the page to try again.");
  const assignedRows=(assignmentResult.data||[]) as {challenge_id:string;period_key:string;status:string;assignment_reason:string|null}[];
  setAssignments(assignedRows);
  const definitionRows=(definitionResult.data||[]) as Omit<Mission,"period_key"|"assignment_status"|"assignment_reason">[];
  const assignedIds=new Set(assignedRows.map(a=>a.challenge_id));
  setMissions(definitionRows.filter(d=>assignedIds.has(d.id)).flatMap(d=>assignedRows.filter(a=>a.challenge_id===d.id).map(a=>({...d,period_key:a.period_key,assignment_status:a.status,assignment_reason:a.assignment_reason}))));
  setProgress((progressResult.data||[]) as Progress[]);
  setAchievements((achievementResult.data||[]) as Achievement[]);setEarned((earnedResult.data||[]) as Earned[]);setXpEvents((xpResult.data||[]) as XPEvent[]);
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

 const recordMap=useMemo(()=>new Map(progress.map(x=>[`${x.challenge_id}:${x.period_key}`,x])),[progress]);
 const earnedMap=useMemo(()=>new Map(earned.map(x=>[x.achievement_id,x])),[earned]);
 const visibleChallenges=useMemo(()=>challenges.filter(c=>filter==="all"||(filter==="incoming"?c.challenged_player_id===playerId:c.challenger_player_id===playerId)),[challenges,filter,playerId]);
 const activeCount=assignments.filter(a=>a.status==="assigned"||a.status==="accepted").length;
 const completedCount=assignments.filter(a=>a.status==="completed").length;
 const unlockedCount=achievements.filter(a=>Boolean(earnedMap.get(a.id)?.unlocked_at)).length;
 const totalXP=xpEvents.reduce((sum,e)=>sum+Number(e.xp_delta||0),0);
 const daily=missions.filter(m=>m.challenge_type==="daily");
 const weekly=missions.filter(m=>m.challenge_type==="weekly");
 const bounties=missions.filter(m=>m.challenge_type==="bounty");

 async function sendChallenge(){if(!supabase||!selected||busyId)return;setBusyId("send");setMessage("");const {error}=await supabase.rpc("create_player_challenge",{p_opponent_player_id:selected});if(error)setMessage(error.message);else{setMessage("Challenge sent. Your opponent has 48 hours to respond.");setSelected("");await load();}setBusyId("");}
 async function respond(id:string,accept:boolean){if(!supabase||busyId)return;setBusyId(id);setMessage("");const {error}=await supabase.rpc("respond_to_player_challenge",{p_challenge_id:id,p_accept:accept});if(error)setMessage(error.message);else setMessage(accept?"Challenge accepted.":"Challenge declined.");await load();setBusyId("");}
 async function cancel(id:string){if(!supabase||busyId)return;setBusyId(id);setMessage("");const {error}=await supabase.rpc("cancel_player_challenge",{p_challenge_id:id});if(error)setMessage(error.message);else setMessage("Challenge cancelled.");await load();setBusyId("");}

 if(loading)return <main className="shell"><SiteNavigation/><p style={{padding:24}}>Loading BASE25 Challenges…</p></main>;

 const missionCards=(items:Mission[],empty:string,guest=false)=><div className="mission-grid">{items.length?items.map(m=>{const p=guest?undefined:recordMap.get(`${m.id}:${m.period_key}`);const count=p?.progress_count||0;const target=Math.max(1,m.target_count);const pct=Math.min(100,Math.round(count/target*100));const done=!guest&&p?.status==="completed";const icon=/win|rack/i.test(m.title)?"trophy":/streak|hot/i.test(m.title)?"flame":/day|regular/i.test(m.title)?"calendar":"target";return <article className={"mission-card"+(done?" mission-done":"")} key={`${m.id}:${m.period_key||"preview"}`}><div className="mission-icon" aria-hidden="true">{icon==="trophy"?<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v7a5 5 0 0 1-10 0V4Z"/><path d="M7 6H3v3a4 4 0 0 0 4 4M17 6h4v3a4 4 0 0 1-4 4"/></svg>:icon==="flame"?<svg viewBox="0 0 24 24"><path d="M12 22c4.4 0 7-3 7-7 0-3-2-5-4-7-.2 2-1.2 3-2 3-1-3-2-5-4-7 0 4-4 7-4 12 0 3.5 2.8 6 7 6Z"/><path d="M10 17c0-1.5 1-2.5 2-3.5 1 1 2 2 2 3.5a2 2 0 0 1-4 0Z"/></svg>:icon==="calendar"?<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>:<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/></svg>}</div><div className="mission-content"><div className="mission-top"><h3>{m.title}</h3>{done?<span className="earned-xp">+{m.xp_reward} XP earned</span>:<span className="xp-pill">+{m.xp_reward} XP</span>}</div><p>{m.description}</p><div className="mission-progress"><div className="progress-track" role="progressbar" aria-label={`${m.title}: ${count} of ${target}`} aria-valuenow={guest?0:count} aria-valuemin={0} aria-valuemax={target}><i style={{width:(guest?0:pct)+"%"}}/></div><span className="progress-count">{guest?0:count} / {target}</span><b className={guest?"guest-status":done?"done":""}>{guest?"LOG IN":done?"DONE":p?.status==="accepted"?"ACCEPTED":"IN PROGRESS"}</b></div></div></article>; }):<div className="empty">{empty}</div>}</div>;
 const missionPreview=(kind:"daily"|"weekly")=>previewMissions.filter(m=>m.challenge_type===kind).map(m=>({...m,period_key:"preview",assignment_status:"assigned",assignment_reason:null} as Mission));
 const orderedAchievements=(list:Achievement[])=>[...list].sort((a,b)=>{const ea=earnedMap.get(a.id),eb=earnedMap.get(b.id);const ua=Boolean(ea?.unlocked_at),ub=Boolean(eb?.unlocked_at);if(ua!==ub)return ua?-1:1;const pa=(ea?.progress_count||0)/Math.max(1,a.unlock_threshold),pb=(eb?.progress_count||0)/Math.max(1,b.unlock_threshold);return pb-pa;});


 return <main className="shell redesign-shell"><SiteNavigation/><section className="challenge-page">
  <header className="brand-hero"><div className="brand-kicker">CHALLENGES · BILLIARDS</div><h1>Level up your <em>game</em></h1></header>
  {!playerId?<><section className="guest-card"><small>CHALLENGES · BILLIARDS</small><h2>Missions and achievements</h2><p>Earn XP for every official match. Log in to track your progress.</p><Link href="/login" className="login-cta">Player login</Link><span>No login yet? Ask the admin at the base.</span></section>
   <section className="showcase-section"><div className="section-head"><div><small>TODAY · DAILY OBJECTIVES</small><h2>Daily missions</h2></div><button onClick={()=>setTab("Daily Missions")}>View all →</button></div>{missionCards(missionPreview("daily"),"No daily missions are published.",true)}</section>
   <section className="showcase-section"><div className="section-head"><div><small>LONG GAME · WEEKLY OBJECTIVES</small><h2>Weekly missions</h2></div><button onClick={()=>setTab("Weekly Missions")}>View all →</button></div>{missionCards(missionPreview("weekly"),"No weekly missions are published.",true)}</section>
   <section className="showcase-section"><div className="section-head"><div><small>{previewAchievements.length} TO EARN</small><h2>Achievements</h2></div><button onClick={()=>setTab("Achievements")}>View all →</button></div><div className="achievement-grid showcase-achievements">{previewAchievements.slice(0,4).map(a=><article className="achievement-card locked" key={a.id}><span>♙</span><div><b>{a.name}</b><small>{a.description}</small></div><small className="achievement-state">LOCKED</small></article>)}</div></section>
   <section className="how-card"><small>HOW IT WORKS</small><p>Missions and achievements count <b>official matches</b> recorded by an admin. XP is added automatically when a mission is completed. Daily missions reset every day, weekly missions reset every Saturday with the weekly snapshot.</p></section>
  </>:<>
   {tab==="Overview"&&<><section className="welcome"><div><small>PLAYER DASHBOARD</small><h2>Welcome back, @{username}</h2><p>Every official match moves your progress forward.</p><Link href="/competition">View leaderboard →</Link></div></section>
    <div className="stat-grid"><article><strong>{activeCount}</strong><span>Active objectives</span></article><article><strong>{completedCount}</strong><span>Completed objectives</span></article><article><strong>{unlockedCount}/{achievements.length}</strong><span>Achievements unlocked</span></article><article><strong>{totalXP.toLocaleString("en-NG")}</strong><span>Total XP earned</span></article></div>
    <section className="showcase-section"><div className="section-head"><div><small>TODAY · RESETS DAILY</small><h2>Daily missions</h2></div><button onClick={()=>setTab("Daily Missions")}>View all →</button></div>{missionCards(daily,"No daily missions are available right now.")}</section>
    <section className="showcase-section"><div className="section-head"><div><small>LONG GAME · RESETS SATURDAY</small><h2>Weekly missions</h2></div><button onClick={()=>setTab("Weekly Missions")}>View all →</button></div>{missionCards(weekly,"No weekly missions are available right now.")}</section>
    <section className="showcase-section"><div className="section-head"><div><small>{unlockedCount} / {achievements.length} UNLOCKED</small><h2>Achievements</h2></div><button onClick={()=>setTab("Achievements")}>View all →</button></div><div className="achievement-grid showcase-achievements">{achievements.map(a=>{const e=earnedMap.get(a.id);const unlocked=Boolean(e?.unlocked_at);const count=e?.progress_count||0;const pct=Math.min(100,Math.round(count/Math.max(1,a.unlock_threshold)*100));return <article className={"achievement-card "+(unlocked?"earned":"locked")} key={a.id}><span>{unlocked?"◎":"♙"}</span><div><b>{a.name}</b><small>{unlocked?"UNLOCKED":a.description}</small>{!unlocked&&<div className="achievement-mini-progress"><i style={{width:pct+"%"}}/></div>}</div><small className="achievement-state">{unlocked?"UNLOCKED":count>0?count+" / "+a.unlock_threshold:"LOCKED"}</small></article>})}</div></section>
    <section className="how-card"><small>HOW IT WORKS</small><p>Missions and achievements count <b>official matches</b> recorded by an admin. XP is added automatically when a mission is completed. Daily missions reset every day, weekly missions reset every Saturday with the weekly snapshot.</p></section>
   </>}
   {tab!=="Overview"&&<><nav className="tabs"><button onClick={()=>setTab("Overview")}>← Overview</button>{tabs.filter(t=>t!=="Overview").map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</nav>
   {tab==="Player Challenges"&&<section className="panel compose"><div><small>MAKE YOUR MOVE</small><h2>Who do you want to challenge?</h2><p>Challenge a BASE25 player. Accepted challenges are settled only through an official admin-recorded match.</p></div><div className="compose-controls"><select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select opponent</option>{players.map(p=><option key={p.id} value={p.id}>@{p.username} · {p.player_code||"BASE25"} · {Number(p.elo_rating||1000).toLocaleString()} ELO</option>)}</select><button onClick={sendChallenge} disabled={!selected||!!busyId}>{busyId==="send"?"Sending…":"Send challenge"}</button></div><small className="muted">48-hour response window. No money or stakes. Boardman is excluded.</small></section>}
   {tab==="Daily Missions"&&<section className="showcase-section"><div className="section-head"><div><small>DAILY OBJECTIVES</small><h2>Daily missions</h2></div></div>{missionCards(daily,"No daily missions are published.")}</section>}
   {tab==="Weekly Missions"&&<section className="showcase-section"><div className="section-head"><div><small>SATURDAY–FRIDAY COMPETITION WEEK</small><h2>Weekly missions</h2></div></div>{missionCards(weekly,"No weekly missions are published.")}</section>}
   {tab==="Bounty Board"&&<section className="panel"><div className="section-head"><div><small>SPECIAL OBJECTIVES</small><h2>Bounty Board</h2></div></div>{missionCards(bounties,"No active bounties.")}</section>}
   {tab==="Achievements"&&<section className="showcase-section"><div className="section-head"><div><small>PLAYER LEGACY</small><h2>Achievement collection</h2></div><b>{unlockedCount}/{achievements.length} unlocked</b></div><div className="achievement-grid showcase-achievements">{achievements.map(a=>{const e=earnedMap.get(a.id);const unlocked=Boolean(e?.unlocked_at);return <article className={"achievement-card "+(unlocked?"earned":"locked")} key={a.id}><span>{unlocked?"◎":"♙"}</span><div><b>{a.name}</b><small>{a.description}</small></div></article>})}</div></section>}
   {tab==="XP & Progress"&&<section className="panel"><div className="section-head"><div><small>PLAYER PROGRESSION</small><h2>XP ledger</h2></div><strong className="xp-total">{totalXP.toLocaleString("en-NG")} XP</strong></div><p className="muted">XP is earned automatically from verified mission completions and achievement unlocks. It cannot be self-awarded.</p>{xpEvents.length?<div className="xp-list">{xpEvents.map(e=><article key={e.id}><div><b>{e.source_label}</b><small>{e.event_type.replaceAll("_"," ")} · {dateLabel(e.created_at)}</small></div><strong>+{e.xp_delta} XP</strong></article>)}</div>:<div className="empty">No XP earned yet.</div>}</section>}
   {tab==="Player Challenges"&&<section className="panel"><div className="section-head"><div><small>YOUR RECORD</small><h2>Challenge history</h2></div><div className="filters">{(["all","incoming","outgoing"] as const).map(x=><button key={x} className={filter===x?"active":""} onClick={()=>setFilter(x)}>{x==="all"?"All":x==="incoming"?"Received":"Sent"}</button>)}</div></div>{visibleChallenges.length?visibleChallenges.map(c=>{const incoming=c.challenged_player_id===playerId;const opponent=incoming?c.challenger:c.challenged;const expired=c.status==="pending"&&new Date(c.expires_at).getTime()<=Date.now();const state=expired?"expired":c.status;return <article className="challenge-row" key={c.id}><div className="challenge-row-main"><div><b>@{opponent?.username||"Player"}</b><small>{opponent?.player_code||"BASE25 player"} · {incoming?"Challenged you":"You challenged"}</small></div><span className={"status status-"+state}>{statusLabel[state]||state}</span></div><small className="muted">Created {dateLabel(c.created_at)}</small>{state==="pending"&&incoming&&<div className="actions"><button disabled={!!busyId} onClick={()=>respond(c.id,true)}>Accept</button><button className="secondary" disabled={!!busyId} onClick={()=>respond(c.id,false)}>Decline</button></div>}{state==="pending"&&!incoming&&<div className="actions"><button className="secondary" disabled={!!busyId} onClick={()=>cancel(c.id)}>Cancel challenge</button></div>}{state==="accepted"&&<p className="muted">Play at BASE25 and ask an admin to record the official result.</p>}{state==="completed"&&c.official_match_id&&<p className="muted">Official result recorded · <Link href={"/matches/"+c.official_match_id}>View match →</Link></p>}</article>; }):<div className="empty">No player challenges yet.</div>}</section>}
   </>}
  </>}
  {message&&playerId&&<p className="message" role="status">{message}</p>}
 </section>
 <style jsx>{`
 .challenge-page{width:100%;max-width:480px;margin:0 auto;padding:14px 16px calc(92px + env(safe-area-inset-bottom));color:#F4F5F2}
 .brand-hero{padding:12px 0 16px}.brand-kicker,.section-head small,.welcome small,.how-card>small,.guest-card>small{font:700 10px 'DM Mono',monospace;letter-spacing:1.5px;color:#C8F169}
 .brand-hero h1{font-size:36px;line-height:1.05;letter-spacing:-1.5px;margin:8px 0 0;font-weight:800}.brand-hero h1 em{font-style:normal;color:#C8F169}
 .guest-card,.welcome{border:1px solid #24402F;border-radius:19px;background:linear-gradient(145deg,#112018,#0E1511);padding:18px;margin-bottom:12px;box-shadow:inset 0 1px #ffffff08}
 .guest-card h2{font-size:23px;line-height:1.12;margin:8px 0 6px;letter-spacing:-.5px}.guest-card p,.welcome p{font-size:13px;line-height:1.45;color:#D5DAD6;margin:0 0 12px}
 .login-cta{min-height:50px;display:flex;justify-content:center;align-items:center;background:#C8F169;color:#0A0E0C;border-radius:13px;padding:12px;font-size:14px;font-weight:800;text-decoration:none;margin:12px 0}.guest-card>span{display:block;text-align:center;font-size:11px;color:#B4BEB8}
 .welcome{padding:18px;margin-bottom:10px}.welcome h2{font-size:24px;letter-spacing:-.6px;margin:7px 0}.welcome p{margin:0 0 6px}.welcome a{min-height:44px;display:inline-flex;align-items:center;font-size:12px;color:#C8F169;text-decoration:none;font-weight:800}
 .stat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0 0 23px}.stat-grid article{background:#101512;border:1px solid #1F2A24;border-radius:18px;padding:13px 14px;min-height:77px}.stat-grid strong{display:block;font-size:30px;line-height:1;color:#C8F169;letter-spacing:-.8px;margin-bottom:6px;font-variant-numeric:tabular-nums}.stat-grid article:nth-child(2) strong{color:#F4F5F2}.stat-grid article:nth-child(4) strong{color:#F5D547}.stat-grid span{font-size:12px;color:#B4BEB8}
 .showcase-section{margin:0 0 24px}.section-head{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin-bottom:12px}.section-head h2{font-size:24px;line-height:1.1;letter-spacing:-.6px;margin:5px 0 0;font-weight:800}.section-head button{min-height:44px;border:0;background:transparent;color:#C8F169;font-size:12px;font-weight:800;white-space:nowrap;padding:0 2px}
 .mission-grid{display:grid;grid-template-columns:1fr;gap:10px}.mission-card{display:flex;align-items:flex-start;gap:12px;min-height:0;padding:14px;border:1px solid #1F2A24;border-radius:19px;background:#101512}.mission-card.mission-done{border-color:#7B9F48;background:linear-gradient(145deg,#121c14,#101512)}
 .mission-icon{width:44px;height:44px;flex:0 0 44px;border:1px solid #24402F;border-radius:12px;background:#0F1A13;display:grid;place-items:center;color:#C8F169;font-size:0}.mission-icon svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
 .mission-content{flex:1;min-width:0}.mission-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}.mission-top h3{font-size:17px;line-height:1.2;margin:1px 0 0;font-weight:800;overflow-wrap:anywhere}.xp-pill{background:#F5D547;color:#17170D;border-radius:30px;padding:5px 9px;font-size:12px;font-weight:800;white-space:nowrap;flex:none}.earned-xp{color:#C8F169;font-size:11px;font-weight:800;text-align:right}
 .mission-card p{font-size:13px;color:#B4BEB8;line-height:1.4;margin:5px 0 13px}.mission-progress{display:flex;align-items:center;gap:8px}.progress-track{height:8px;flex:1;background:#1F2A24;border-radius:30px;overflow:hidden;min-width:30px}.progress-track i{display:block;height:100%;background:#C8F169;border-radius:30px;transition:width .2s}.progress-count{font:11px 'DM Mono',monospace;color:#D5DAD6;white-space:nowrap;font-variant-numeric:tabular-nums}.mission-progress>b{font:9px 'DM Mono',monospace;letter-spacing:1px;color:#C8F169;border:1px solid #57723C;border-radius:30px;padding:5px 8px;white-space:nowrap}.mission-progress>b.guest-status{color:#B4BEB8;border-color:#526057}.mission-progress>b.done{background:#C8F169;color:#0A0E0C;border-color:#C8F169}
 .achievement-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.achievement-card{position:relative;min-width:0;min-height:126px;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:7px;padding:12px 6px 9px;border:1px solid #1F2A24;border-radius:16px;background:#101512;text-align:center;cursor:pointer;color:#F4F5F2}.achievement-card>span{width:44px;height:44px;flex:0 0 44px;border:2px solid #C8F169;border-radius:50%;display:grid;place-items:center;color:#C8F169;font-size:0}.achievement-card>span svg{width:21px;height:21px;stroke:currentColor;stroke-width:2;fill:none;stroke-linecap:round;stroke-linejoin:round}.achievement-card>div{min-width:0;display:grid;gap:4px}.achievement-card b{font-size:12px;line-height:1.2;color:#F4F5F2;overflow-wrap:anywhere}.achievement-card small{font:9px 'DM Mono',monospace;letter-spacing:.6px;color:#B4BEB8;line-height:1.25}.achievement-card.locked{opacity:.55}.achievement-card.locked>span{border-color:#657168;color:#9AA69F}.achievement-card.earned{opacity:1;border-color:#354D37}.achievement-card.earned b{color:#C8F169}.achievement-card.next-up{opacity:1;background:#0F1A13;border-color:#2F6B45}.achievement-card.next-up .achievement-state{color:#C8F169}.achievement-card:focus-visible{outline:2px solid #C8F169;outline-offset:3px}.achievement-state{font:9px 'DM Mono',monospace!important;letter-spacing:.5px;text-align:center;max-width:100%;color:#B4BEB8}.achievement-mini-progress{height:4px;background:#27342B;border-radius:10px;overflow:hidden;margin-top:2px}.achievement-mini-progress i{display:block;height:100%;background:#C8F169}
 .how-card{padding:16px;border:1px solid #1F2A24;border-radius:18px;background:#101512;margin:22px 0 30px}.how-card p{font-size:13px;line-height:1.55;color:#D5DAD6;margin:10px 0 0}.how-card b{color:#F4F5F2}
 .tabs{display:flex;gap:6px;overflow-x:auto;padding:5px 0 12px;margin-bottom:12px}.tabs button,.filters button{min-height:44px;white-space:nowrap;border:1px solid #304532;background:#0b1710;color:#B4BEB8;border-radius:9px;padding:9px 11px;font-size:10px;font-weight:700}.tabs button.active,.filters button.active{background:#C8F169;color:#0A0E0C}
 .panel{border:1px solid #1F2A24;border-radius:18px;background:#101512;padding:15px;margin-bottom:14px}.compose{display:grid;gap:14px}.compose p,.muted{color:#B4BEB8;font-size:12px;line-height:1.5}.compose-controls{display:grid;grid-template-columns:1fr auto;gap:8px}.compose select{min-width:0;background:#07100B;border:1px solid #52664A;border-radius:10px;color:#F4F5F2;padding:12px;font-size:12px}.compose-controls button,.actions button{min-height:44px;border:1px solid #C8F169;border-radius:9px;background:#C8F169;color:#0A0E0C;font-weight:800;padding:10px 13px;font-size:11px}.actions{display:flex;gap:8px;margin-top:10px}.actions button.secondary{background:transparent;color:#C8F169}
 .challenge-row{padding:13px 0;border-top:1px solid #25372B}.challenge-row-main{display:flex;justify-content:space-between;align-items:center;gap:10px}.challenge-row-main>div{display:grid;gap:4px}.challenge-row-main b{font-size:14px}.challenge-row-main small{font-size:10px;color:#B4BEB8}.status{font:700 9px 'DM Mono',monospace;border:1px solid #43583E;border-radius:20px;padding:6px 9px}.status-pending{color:#F5D547}.status-accepted,.status-completed{color:#C8F169}.filters{display:flex;gap:5px}.xp-total{font-size:20px;color:#F5D547}.xp-list article{display:flex;justify-content:space-between;padding:11px 0;border-top:1px solid #25372B}.xp-list b{font-size:12px}.xp-list small{display:block;font-size:10px;color:#B4BEB8}.empty{padding:22px;text-align:center;border:1px dashed #354B38;border-radius:12px;color:#B4BEB8;font-size:12px}.message{padding:11px;border:1px solid #3B5739;border-radius:10px;color:#C8F169;font-size:12px}
 @media(min-width:700px){.challenge-page{max-width:760px;padding-top:24px}.stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.mission-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.achievement-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
 @media(max-width:380px){.challenge-page{padding-left:12px;padding-right:12px}.mission-card{gap:9px;padding:12px}.mission-progress{gap:6px}.mission-progress>b{font-size:8px;padding:4px 6px}.achievement-grid{gap:7px}.achievement-card{padding-left:4px;padding-right:4px}}
 @media(prefers-reduced-motion:reduce){.progress-track i{transition:none}}
 `}</style>
 </main>;
}
