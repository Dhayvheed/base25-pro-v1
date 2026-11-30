"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type PlayerOption = { id: string; username: string; player_code: string; elo_rating: number; designation: string; account_status: string };
type Challenge = {
  id: string; challenger_player_id: string; challenged_player_id: string; status: string;
  created_at: string; responded_at: string | null; accepted_at: string | null; expires_at: string;
  completed_at: string | null; official_match_id: string | null;
  challenger: { id: string; username: string; player_code: string } | null;
  challenged: { id: string; username: string; player_code: string } | null;
  official_match: { id: string; played_at: string; player_one_id: string; player_two_id: string; player_one_score: number; player_two_score: number; winner_id: string } | null;
};
type Definition = { id: string; title: string; description: string; category: string; challenge_type: "daily"|"weekly"|"bounty"; condition_key: string; target_count: number; xp_reward: number; sort_order: number };
type Progress = { challenge_id: string; period_key: string; progress_count: number; status: string; completed_at: string | null };
type Achievement = { id: string; name: string; description: string; category: string; icon: string; rarity: string; unlock_threshold: number; reward_xp: number; sort_order: number };
type Earned = { achievement_id: string; progress_count: number; unlocked_at: string | null };
type XPEvent = { id: string; event_type: string; source_label: string; xp_delta: number; created_at: string };

const statusLabel: Record<string,string> = { pending:"Awaiting response",accepted:"Accepted",declined:"Declined",expired:"Expired",cancelled:"Cancelled",completed:"Completed" };
const tabs = ["Player Challenges","Daily Missions","Weekly Missions","Bounty Board","Achievements","XP & Progress"] as const;
type Tab = typeof tabs[number];
function dateLabel(value?: string|null) { return value ? new Date(value).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"}) : "—"; }

export default function ChallengesPage() {
  const [playerId,setPlayerId]=useState("");
  const [players,setPlayers]=useState<PlayerOption[]>([]);
  const [challenges,setChallenges]=useState<Challenge[]>([]);
  const [selected,setSelected]=useState("");
  const [loading,setLoading]=useState(true);
  const [busyId,setBusyId]=useState("");
  const [message,setMessage]=useState("");
  const [filter,setFilter]=useState<"all"|"incoming"|"outgoing">("all");
  const [tab,setTab]=useState<Tab>("Player Challenges");
  const [definitions,setDefinitions]=useState<Definition[]>([]);
  const [progressRows,setProgressRows]=useState<Progress[]>([]);
  const [achievements,setAchievements]=useState<Achievement[]>([]);
  const [earnedRows,setEarnedRows]=useState<Earned[]>([]);
  const [xpEvents,setXpEvents]=useState<XPEvent[]>([]);

  const load=useCallback(async()=>{
    if(!supabase){setMessage("Challenges are unavailable right now.");setLoading(false);return;}
    const {data:mine,error:mineError}=await supabase.rpc("get_my_base25_player_profile");
    const own=Array.isArray(mine)?mine[0]:mine;
    if(mineError||!own?.id){setPlayerId("");setMessage("Log in with your linked BASE25 player account to use your personal challenges and XP.");setLoading(false);return;}
    setPlayerId(own.id);
    const opponentFromProfile=typeof window!=="undefined"?new URLSearchParams(window.location.search).get("opponent"):null;
    if(opponentFromProfile&&opponentFromProfile!==own.id)setSelected(opponentFromProfile);
    await supabase.rpc("refresh_my_challenge_progress");
    const [challengeResult,playerResult,definitionResult,progressResult,achievementResult,earnedResult,xpResult]=await Promise.all([
      supabase.from("player_challenges").select("id,challenger_player_id,challenged_player_id,status,created_at,responded_at,accepted_at,expires_at,completed_at,official_match_id,challenger:players!player_challenges_challenger_player_id_fkey(id,username,player_code),challenged:players!player_challenges_challenged_player_id_fkey(id,username,player_code),official_match:matches!player_challenges_official_match_id_fkey(id,played_at,player_one_id,player_two_id,player_one_score,player_two_score,winner_id)").order("created_at",{ascending:false}).limit(100),
      supabase.from("players").select("id,username,player_code,elo_rating,designation,account_status").in("account_status",["active","new"]).neq("designation","boardman").order("username"),
      supabase.from("challenge_definitions").select("id,title,description,category,challenge_type,condition_key,target_count,xp_reward,sort_order").eq("is_active",true).order("sort_order"),
      supabase.from("player_challenge_progress").select("challenge_id,period_key,progress_count,status,completed_at").eq("player_id",own.id).order("updated_at",{ascending:false}),
      supabase.from("achievement_definitions").select("id,name,description,category,icon,rarity,unlock_threshold,reward_xp,sort_order").eq("is_active",true).order("sort_order"),
      supabase.from("player_achievements").select("achievement_id,progress_count,unlocked_at").eq("player_id",own.id),
      supabase.from("player_xp_events").select("id,event_type,source_label,xp_delta,created_at").eq("player_id",own.id).order("created_at",{ascending:false}).limit(50)
    ]);
    if(challengeResult.error)setMessage(challengeResult.error.message);else setChallenges((challengeResult.data||[]) as unknown as Challenge[]);
    if(playerResult.error)setMessage(playerResult.error.message);else setPlayers(((playerResult.data||[]) as PlayerOption[]).filter(p=>p.id!==own.id));
    if(definitionResult.error)setMessage(definitionResult.error.message);else setDefinitions((definitionResult.data||[]) as Definition[]);
    if(progressResult.error)setMessage(progressResult.error.message);else setProgressRows((progressResult.data||[]) as Progress[]);
    if(achievementResult.error)setMessage(achievementResult.error.message);else setAchievements((achievementResult.data||[]) as Achievement[]);
    if(earnedResult.error)setMessage(earnedResult.error.message);else setEarnedRows((earnedResult.data||[]) as Earned[]);
    if(xpResult.error)setMessage(xpResult.error.message);else setXpEvents((xpResult.data||[]) as XPEvent[]);
    setLoading(false);
  },[]);

  useEffect(()=>{
    if(!supabase){void load();return;}
    let active=true;
    const refreshForSession=async()=>{
      const {data:{session}}=await supabase!.auth.getSession();
      if(!active)return;
      if(!session?.user){setPlayerId("");setChallenges([]);setPlayers([]);setMessage("Log in with your linked BASE25 player account to use your personal challenges and XP.");setLoading(false);return;}
      setLoading(true);await load();
    };
    void refreshForSession();
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
      if(!active)return;
      if(session?.user){setLoading(true);window.setTimeout(()=>{if(active)void load();},0);}
      else{setPlayerId("");setChallenges([]);setPlayers([]);setMessage("Log in with your linked BASE25 player account to use your personal challenges and XP.");setLoading(false);}
    });
    return()=>{active=false;subscription.unsubscribe();};
  },[load]);

  const visible=useMemo(()=>challenges.filter(c=>filter==="all"||(filter==="incoming"?c.challenged_player_id===playerId:c.challenger_player_id===playerId)),[challenges,filter,playerId]);
  const progressByChallenge=useMemo(()=>new Map(progressRows.map(row=>[row.challenge_id,row])),[progressRows]);
  const earnedById=useMemo(()=>new Map(earnedRows.map(row=>[row.achievement_id,row])),[earnedRows]);
  const totalXP=xpEvents.reduce((sum,event)=>sum+event.xp_delta,0);
  const unlockedCount=achievements.filter(a=>Boolean(earnedById.get(a.id)?.unlocked_at)).length;
  const daily=definitions.filter(d=>d.challenge_type==="daily");
  const weekly=definitions.filter(d=>d.challenge_type==="weekly");
  const bounties=definitions.filter(d=>d.challenge_type==="bounty");

  async function sendChallenge(){
    if(!supabase||!selected||busyId)return;setBusyId("send");setMessage("");
    const {error}=await supabase.rpc("create_player_challenge",{p_opponent_player_id:selected});
    if(error)setMessage(error.message);else{setMessage("Challenge sent. Your opponent has 48 hours to respond.");setSelected("");await load();}
    setBusyId("");
  }
  async function respond(id:string,accept:boolean){
    if(!supabase||busyId)return;setBusyId(id);setMessage("");
    const {error}=await supabase.rpc("respond_to_player_challenge",{p_challenge_id:id,p_accept:accept});
    if(error)setMessage(error.message);else setMessage(accept?"Challenge accepted.":"Challenge declined.");
    await load();setBusyId("");
  }
  async function cancel(id:string){
    if(!supabase||busyId)return;setBusyId(id);setMessage("");
    const {error}=await supabase.rpc("cancel_player_challenge",{p_challenge_id:id});
    if(error)setMessage(error.message);else setMessage("Challenge cancelled.");
    await load();setBusyId("");
  }

  if(loading)return <main className="shell"><SiteNavigation/><p style={{padding:24}}>Loading Challenges &amp; Progress…</p></main>;

  const renderMission=(items:Definition[],empty:string)=>items.length?<div className="hub-grid">{items.map(item=>{
    const record=progressByChallenge.get(item.id);const count=record?.progress_count||0;const done=record?.status==="completed";const pct=Math.min(100,Math.round(count/item.target_count*100));
    return <article className={"hub-card "+(done?"is-done":"")} key={item.id}><div className="hub-card-top"><span className="hub-kicker">{item.challenge_type==="bounty"?"SPECIAL BOUNTY":item.challenge_type.toUpperCase()+" MISSION"}</span><b>{item.xp_reward} XP</b></div><h3>{item.title}</h3><p>{item.description}</p><div className="hub-progress-copy"><span>{done?"Completed":count+" / "+item.target_count+" progress"}</span><strong>{pct}%</strong></div><div className="hub-progress"><i style={{width:pct+"%"}}/></div><small>{done?"Reward recorded in your XP ledger":"Progress updates from official recorded matches"}</small></article>;
  })}</div>:<div className="hub-empty">{empty}</div>;

  return <main className="shell redesign-shell">
    <SiteNavigation/>
    <section className="challenge-page">
      <header className="challenge-heading"><div><small>BASE25 PRO · COMPETITION ENGINE</small><h1>Challenges &amp; Progress</h1><p>Compete, complete objectives, earn XP and build your BASE25 legacy.</p></div><Link href="/account">My account</Link></header>
      {playerId&&<div className="hub-overview"><div><span>YOUR XP</span><strong>{totalXP.toLocaleString("en-NG")}</strong></div><div><span>ACHIEVEMENTS</span><strong>{unlockedCount} <small>/ {achievements.length}</small></strong></div><div><span>ACTIVE MISSIONS</span><strong>{progressRows.filter(p=>p.status==="active").length}</strong></div><div><span>COMPLETED</span><strong>{progressRows.filter(p=>p.status==="completed").length}</strong></div></div>}
      <nav className="hub-tabs" aria-label="Challenges sections">{tabs.map(item=><button key={item} className={tab===item?"active":""} onClick={()=>setTab(item)} type="button">{item}</button>)}</nav>
      {!playerId?<div className="challenge-empty"><h2>Player account required</h2><p>{message||"Sign in with your linked BASE25 player account to view personal progress."}</p><Link href="/login">Player login →</Link></div>:<>
        {tab==="Player Challenges"&&<>
          <section className="challenge-compose"><div><small>MAKE YOUR MOVE</small><h2>Who do you want to challenge?</h2><p>Choose a BASE25 player. House profiles can appear here too; Boardman is excluded.</p></div><div className="challenge-compose-controls"><select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select opponent</option>{players.map(p=><option key={p.id} value={p.id}>@{p.username} · {p.player_code} · {Number(p.elo_rating||1000).toLocaleString()} ELO</option>)}</select><button type="button" onClick={sendChallenge} disabled={!selected||!!busyId}>{busyId==="send"?"Sending…":"Send challenge"}</button></div><small className="challenge-rule">Challenges expire after 48 hours if unanswered. The official admin-recorded match decides the result. No money or stakes are attached.</small></section>
          <section className="challenge-history"><div className="challenge-history-head"><div><small>DIRECT PLAYER MATCHUPS</small><h2>Challenge history</h2></div><div className="challenge-filters"><button className={filter==="all"?"active":""} onClick={()=>setFilter("all")}>All</button><button className={filter==="incoming"?"active":""} onClick={()=>setFilter("incoming")}>Received</button><button className={filter==="outgoing"?"active":""} onClick={()=>setFilter("outgoing")}>Sent</button></div></div>
            {visible.length===0?<div className="challenge-empty"><h3>No challenges yet</h3><p>Your sent and received challenges will appear here.</p></div>:<div className="challenge-list">{visible.map(c=>{const incoming=c.challenged_player_id===playerId;const opponent=incoming?c.challenger:c.challenged;const expired=c.status==="pending"&&new Date(c.expires_at).getTime()<=Date.now();const state=expired?"expired":c.status;return <article className="challenge-item" key={c.id}><div className="challenge-item-main"><div className="challenge-player"><b>@{opponent?.username||"Player"}</b><span>{opponent?.player_code||"BASE25 player"} · {incoming?"Challenged you":"You challenged"}</span></div><span className={"challenge-status status-"+state}>{statusLabel[state]||state}</span></div><div className="challenge-meta"><span>Created {dateLabel(c.created_at)}</span>{c.accepted_at&&<span>Accepted {dateLabel(c.accepted_at)}</span>}</div>{state==="pending"&&incoming&&<div className="challenge-actions"><button disabled={!!busyId} onClick={()=>respond(c.id,true)}>Accept</button><button className="secondary" disabled={!!busyId} onClick={()=>respond(c.id,false)}>Decline</button></div>}{state==="pending"&&!incoming&&<div className="challenge-actions"><button className="secondary" disabled={!!busyId} onClick={()=>cancel(c.id)}>Cancel challenge</button></div>}{state==="accepted"&&<p className="challenge-note">Both players have agreed. Play at BASE25 and ask an admin to record the official result.</p>}{state==="completed"&&c.official_match_id&&<div className="challenge-completed"><span>Official result · {c.official_match?(c.official_match.winner_id===playerId?"You won":"You lost")+" · "+(c.official_match.player_one_id===playerId?c.official_match.player_one_score+" – "+c.official_match.player_two_score:c.official_match.player_two_score+" – "+c.official_match.player_one_score):"Recorded"} · {dateLabel(c.completed_at)}</span><Link href={"/matches/"+c.official_match_id}>View official match →</Link></div>}{state==="expired"&&<p className="challenge-note">This challenge was not accepted within 48 hours.</p>}</article>;})}</div>}
          </section>
        </>}
        {tab==="Daily Missions"&&<section className="hub-section"><div className="hub-section-head"><div><small>RESET EVERY DAY · LAGOS TIME</small><h2>Daily Missions</h2><p>Small objectives that keep you active.</p></div></div>{renderMission(daily,"No daily missions are currently published.")}</section>}
        {tab==="Weekly Missions"&&<section className="hub-section"><div className="hub-section-head"><div><small>SATURDAY TO FRIDAY</small><h2>Weekly Missions</h2><p>Longer objectives across the BASE25 competition week.</p></div></div>{renderMission(weekly,"No weekly missions are currently published.")}</section>}
        {tab==="Bounty Board"&&<section className="hub-section"><div className="hub-section-head"><div><small>HIGHER-DIFFICULTY OBJECTIVES</small><h2>Bounty Board</h2><p>Special objectives with larger XP rewards.</p></div></div>{renderMission(bounties,"No active bounties at the moment.")}</section>}
        {tab==="Achievements"&&<section className="hub-section"><div className="hub-section-head"><div><small>YOUR COMPETITIVE LEGACY</small><h2>Achievement Collection</h2><p>Every achievement is calculated from official BASE25 records.</p></div><strong>{unlockedCount}/{achievements.length} unlocked</strong></div><div className="hub-grid">{achievements.map(a=>{const row=earnedById.get(a.id);const unlocked=Boolean(row?.unlocked_at);const count=row?.progress_count||0;const pct=Math.min(100,Math.round(count/a.unlock_threshold*100));return <article className={"hub-card achievement-card "+(unlocked?"is-done":"")} key={a.id}><div className="hub-card-top"><span className="achievement-icon">{a.icon}</span><b>{unlocked?a.rarity.toUpperCase():"LOCKED"}</b></div><h3>{a.name}</h3><p>{a.description}</p><div className="hub-progress-copy"><span>{unlocked?"Unlocked":count+" / "+a.unlock_threshold}</span><strong>{a.reward_xp} XP</strong></div>{!unlocked&&<div className="hub-progress"><i style={{width:pct+"%"}}/></div>}{unlocked&&<small>Unlocked {dateLabel(row?.unlocked_at)}</small>}</article>;})}</div></section>}
        {tab==="XP & Progress"&&<section className="hub-section"><div className="hub-section-head"><div><small>YOUR REWARD LEDGER</small><h2>XP &amp; Progress</h2><p>XP is awarded once for each verified mission completion or achievement unlock.</p></div><strong className="xp-total">{totalXP.toLocaleString("en-NG")} XP</strong></div><div className="xp-ledger">{xpEvents.length?xpEvents.map(event=><article key={event.id}><div><b>{event.source_label}</b><small>{event.event_type.replaceAll("_"," ")} · {dateLabel(event.created_at)}</small></div><strong>+{event.xp_delta} XP</strong></article>):<div className="hub-empty">No XP has been earned yet. Complete a mission or unlock an achievement to get started.</div>}</div></section>}
      </>}
      {message&&<p className="challenge-message" role="status">{message}</p>}
    </section>
    <style jsx>{`
      .challenge-page{max-width:1000px;margin:26px auto 110px;padding:0 15px;color:#f2f5ef}
      .challenge-heading{display:flex;justify-content:space-between;align-items:center;gap:18px;margin-bottom:20px}
      .challenge-heading small,.challenge-compose small,.challenge-history-head small,.hub-section-head small{font:700 10px monospace;letter-spacing:.16em;color:#c5f36a}
      .challenge-heading h1{font-size:clamp(28px,5vw,42px);margin:7px 0}.challenge-heading p,.challenge-compose p,.hub-section-head p{color:#aab7a4;margin:0;font-size:13px}
      .challenge-heading>a{color:#c5f36a;font-size:12px;white-space:nowrap}
      .hub-overview{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:18px 0}
      .hub-overview>div{padding:13px;border:1px solid #304b36;border-radius:13px;background:#0b1710;display:grid;gap:6px}
      .hub-overview span{font:700 9px monospace;letter-spacing:.1em;color:#8fa18f}.hub-overview strong{font-size:24px;color:#c5f36a}.hub-overview strong small{font-size:12px;color:#8fa18f}
      .hub-tabs{display:flex;gap:6px;overflow-x:auto;padding:4px 0 13px;margin-bottom:10px;scrollbar-width:thin}
      .hub-tabs button{white-space:nowrap;border:1px solid #304b36;background:#0b1710;color:#aab7a4;border-radius:10px;padding:10px 13px;font-size:11px;font-weight:800}
      .hub-tabs button.active{background:#c5f36a;border-color:#c5f36a;color:#10170e}
      .challenge-compose,.challenge-history,.hub-section{border:1px solid #304b36;border-radius:17px;background:#0b1710;padding:20px;margin-bottom:16px}
      .challenge-compose h2,.challenge-history h2,.hub-section-head h2{font-size:21px;margin:7px 0}
      .challenge-compose-controls{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;margin-top:17px}
      .challenge-compose select{min-width:0;background:#07100b;border:1px solid #52664a;border-radius:10px;color:#f2f5ef;padding:13px;font-size:13px}
      .challenge-compose-controls button,.challenge-actions button{border:1px solid #c5f36a;border-radius:10px;background:#c5f36a;color:#11180e;font-weight:800;padding:12px 16px}
      button:disabled{opacity:.55}.challenge-rule{display:block;color:#879789;font-size:10px;margin-top:12px}
      .challenge-history-head,.hub-section-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}
      .challenge-filters{display:flex;gap:4px;padding:4px;border:1px solid #293b2e;border-radius:10px;background:#07100b}
      .challenge-filters button{border:0;background:transparent;color:#aab7a4;border-radius:7px;padding:8px 10px;font-size:11px}
      .challenge-filters button.active{background:#c5f36a;color:#10170e;font-weight:800}
      .challenge-empty,.hub-empty{padding:24px 12px;text-align:center;border:1px dashed #354b38;border-radius:12px;color:#aab7a4;font-size:12px}
      .challenge-empty h2,.challenge-empty h3{color:#f2f5ef;margin:0 0 7px}.challenge-empty p{font-size:12px;margin:0 0 10px}.challenge-empty a{color:#c5f36a;font-size:12px}
      .challenge-list{display:grid}.challenge-item{padding:15px 0;border-top:1px solid #25372b}
      .challenge-item-main{display:flex;justify-content:space-between;align-items:center;gap:12px}
      .challenge-player{display:grid;gap:5px;min-width:0}.challenge-player b{font-size:15px}.challenge-player span,.challenge-meta,.challenge-note{font-size:11px;color:#91a092}
      .challenge-status{font:700 9px monospace;letter-spacing:.04em;border:1px solid #43583e;border-radius:20px;padding:6px 9px;white-space:nowrap;color:#d5e0d1}
      .status-pending{color:#f0d36a;border-color:#78672e}.status-accepted,.status-completed{color:#c5f36a;border-color:#557b36}.status-declined,.status-expired,.status-cancelled{color:#a4aaa4}
      .challenge-meta{display:flex;flex-wrap:wrap;gap:14px;margin-top:9px}.challenge-actions{display:flex;gap:8px;margin-top:12px}.challenge-actions button{font-size:11px;padding:9px 14px}.challenge-actions button.secondary{background:transparent;color:#c5f36a}
      .challenge-note{margin:10px 0 0;line-height:1.5}.challenge-completed{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:10px;font-size:11px;color:#91a092}.challenge-completed a{color:#c5f36a}
      .hub-section-head>strong{color:#c5f36a;font-size:13px;white-space:nowrap}.hub-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:11px}
      .hub-card{padding:16px;border:1px solid #2a382e;border-radius:15px;background:#0d1811;display:flex;flex-direction:column;min-height:190px}
      .hub-card.is-done{border-color:#58733d;background:linear-gradient(145deg,#172419,#0b130d)}
      .hub-card-top{display:flex;justify-content:space-between;align-items:center;gap:10px}.hub-card-top>b{font:800 10px monospace;color:#c5f36a}
      .hub-kicker{font:700 9px monospace;letter-spacing:.12em;color:#9aaa91}.hub-card h3{font-size:17px;margin:12px 0 5px}.hub-card p{font-size:12px;line-height:1.5;color:#aab7a4;margin:0 0 15px;flex:1}
      .hub-progress-copy{display:flex;justify-content:space-between;gap:8px;font-size:10px;color:#aab7a4;margin-bottom:7px}.hub-progress-copy strong{color:#c5f36a}
      .hub-progress{height:6px;background:#26372b;border-radius:20px;overflow:hidden}.hub-progress i{display:block;height:100%;background:#c5f36a;border-radius:20px}
      .hub-card>small{font-size:10px;color:#8c9b8d;margin-top:9px}.achievement-icon{font-size:27px}.achievement-card{min-height:205px}
      .xp-total{font-size:22px!important}.xp-ledger{display:grid}.xp-ledger article{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 2px;border-top:1px solid #26372b}
      .xp-ledger article>div{display:grid;gap:5px}.xp-ledger b{font-size:13px}.xp-ledger small{font-size:10px;color:#8c9b8d}.xp-ledger article>strong{color:#c5f36a;font-size:13px;white-space:nowrap}
      .challenge-message{padding:11px 14px;border:1px solid #3b5739;border-radius:10px;color:#c5f36a;font-size:12px}
      @media(max-width:620px){.challenge-page{margin-top:15px}.challenge-heading{align-items:flex-start}.challenge-compose,.challenge-history,.hub-section{padding:15px}.challenge-compose-controls{grid-template-columns:1fr}.challenge-compose-controls button{height:46px}.challenge-history-head{align-items:flex-start;flex-direction:column}.challenge-filters{width:100%}.challenge-filters button{flex:1}.hub-overview{grid-template-columns:repeat(2,minmax(0,1fr))}.hub-section-head{align-items:flex-start;flex-direction:column}.challenge-item-main{align-items:flex-start}}
    `}</style>
  </main>;
}
