"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";
import KombatArenaHome from "@/components/KombatArenaHome";
import FCArena from "@/components/FCArena";
import { getBoardmanSlayerPlayerIds } from "@/components/WeeklyLeaderboardRows";
import { getBoardmanBonusData } from "@/lib/boardman-bonus";

type Player={id:string;player_code:string;username:string;photo_url:string|null;elo_rating:number;matches_played:number;wins:number;losses:number;win_percentage:number;designation?:"regular"|"house_ghost"|"boardman";second_chance?:boolean;hasBoardmanSlayerBadge?:boolean;boardmanBonusPoints?:number};
type Match={id:string;played_at:string;player_one_id:string;player_two_id:string;player_one_score:number;player_two_score:number;winner_id:string;one?:{id:string;username:string;designation?:string|null}|null;two?:{id:string;username:string;designation?:string|null}|null};
type Champion={id:string;week_start:string;week_end:string;player_id:string;prize_amount?:number|null;players?:{username:string;photo_url:string|null}|null};
type HomeAccount={signedIn:boolean;authReady:boolean;profile:any;accountName:string};
function money(v:number){return "₦"+Number(v||0).toLocaleString("en-NG");}
function Avatar({player}:{player:{username:string;photo_url?:string|null}}){return <span className="home-v2-avatar">{player.photo_url?<img src={player.photo_url} alt=""/>:player.username?.[0]?.toUpperCase()||"?"}</span>;}
function getLagosWeekStartDate(){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const part=(t:string)=>Number(parts.find(p=>p.type===t)?.value||0);const today=Date.UTC(part("year"),part("month")-1,part("day"));const weekday=new Date(today).getUTCDay();return new Date(today-((weekday+1)%7)*86400000).toISOString().slice(0,10);}
function CountValue({value,gold=false,loading=false}:{value:number;gold?:boolean;loading?:boolean}){const [shown,setShown]=useState(value);useEffect(()=>{const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;if(reduced){setShown(value);return;}let frame=0,start=0;const duration=1000;const tick=(now:number)=>{if(!start)start=now;const t=Math.min(1,(now-start)/duration);const eased=1-Math.pow(1-t,3);setShown(Math.round(value*eased));if(t<1)frame=requestAnimationFrame(tick);};setShown(0);frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);},[value]);return loading?<i className="home-total-skeleton" aria-label="Loading total"/>:<strong className={gold?"is-gold":""}>{gold?money(shown):shown.toLocaleString("en-NG")}</strong>;}
export default function Home(){
 const [account,setAccount]=useState<HomeAccount>({signedIn:false,authReady:false,profile:null,accountName:""});
 const [unreadNotifications,setUnreadNotifications]=useState(0);
 const [players,setPlayers]=useState<Player[]>([]),[weeklyPlayers,setWeeklyPlayers]=useState<Player[]>([]),[matches,setMatches]=useState<Match[]>([]);
 const [champion,setChampion]=useState<Champion|null>(null),[matchesSinceSaturday,setMatchesSinceSaturday]=useState(0),[potAmount,setPotAmount]=useState(0),[paidOut,setPaidOut]=useState(0),[allMatchCount,setAllMatchCount]=useState(0);
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[showAllWeekly,setShowAllWeekly]=useState(false),[selectedGame,setSelectedGame]=useState("billiards"),[bonusByMatch,setBonusByMatch]=useState<Map<string,number>>(new Map()); const [rivalRecords,setRivalRecords]=useState<Record<string,{wins:number;losses:number}>>({}),[rivalRecordsLoading,setRivalRecordsLoading]=useState(false);
 useEffect(()=>{
  if(!account.authReady||!account.signedIn||!account.profile?.id||!supabase){setUnreadNotifications(0);return;}
  let active=true;
  const loadUnread=async()=>{const {count,error}=await supabase!.from("notifications").select("id",{count:"exact",head:true}).eq("recipient_player_id",account.profile.id).is("read_at",null);if(active&&!error)setUnreadNotifications(count||0);};
  void loadUnread();const timer=setInterval(loadUnread,30000);return()=>{active=false;clearInterval(timer);};
 },[account.authReady,account.signedIn,account.profile?.id]);
 useEffect(()=>{const params=new URLSearchParams(window.location.search);const game=params.get("game");if(game==="fifa"||game==="mortal-kombat")setSelectedGame(game);},[]);
 const chooseGame=(game:string)=>{setSelectedGame(game);const url=new URL(window.location.href);if(game==="billiards")url.searchParams.delete("game");else url.searchParams.set("game",game);window.history.replaceState({}, "",url.toString());};
 const share=async()=>{const url=window.location.href;try{if(navigator.share)await navigator.share({title:"BASE25 PRO · Every match counts",url});else{await navigator.clipboard.writeText(url);}}catch{}};
 useEffect(()=>{let active=true;async function load(){if(!supabase){setError("Records are temporarily unavailable.");setLoading(false);return;}
 const [{data:p,error:pe},{data:w,error:we},{data:m,error:me},{data:c,error:ce},{count:matchCount,error:matchError},{data:financial,error:financialError}]=await Promise.all([
 supabase.from("player_public_leaderboard").select("*").order("elo_rating",{ascending:false}),
 supabase.rpc("get_period_leaderboard_with_designation",{p_period:"this_week"}),
 supabase.from("matches").select("id,played_at,player_one_id,player_two_id,player_one_score,player_two_score,winner_id,one:players!matches_player_one_id_fkey(id,username,designation),two:players!matches_player_two_id_fkey(id,username,designation)").order("played_at",{ascending:false}).limit(3),
 supabase.from("weekly_champions").select("id,week_start,week_end,player_id,prize_amount,players(username,photo_url)").order("week_start",{ascending:false}).limit(1),
 supabase.from("matches").select("id",{count:"exact",head:true}),
 supabase.rpc("get_homepage_financial_totals")
 ]);
 if(!active)return;if(pe||we||me||ce||matchError||financialError)setError("Some competition data could not be refreshed.");
 const [slayers,bonus]=await Promise.all([getBoardmanSlayerPlayerIds(supabase, true),getBoardmanBonusData(supabase)]);
 const ordered=((w||[]) as Player[]).map(x=>({...x,hasBoardmanSlayerBadge:slayers.has(x.id),boardmanBonusPoints:bonus.bonusByPlayerId.get(x.id)||0})).sort((a,b)=>((b.elo_rating+(b.boardmanBonusPoints||0))-(a.elo_rating+(a.boardmanBonusPoints||0))));
 setPlayers((p||[]) as Player[]);setWeeklyPlayers(ordered);setMatches(((m||[]) as any[]).map(row=>({...row,one:Array.isArray(row.one)?(row.one[0]||null):(row.one||null),two:Array.isArray(row.two)?(row.two[0]||null):(row.two||null)})) as Match[]);setChampion(((c||[]) as unknown as Champion[])[0]||null);setMatchesSinceSaturday(Number(financial?.[0]?.pot_contribution_count||0));setPotAmount(Number(financial?.[0]?.pot_total||0));setAllMatchCount(matchCount||0);setPaidOut(Number(financial?.[0]?.paid_out_total||0));setBonusByMatch(bonus.bonusByMatchId);setLoading(false);
 }load();const timer=setInterval(load,15000);return()=>{active=false;clearInterval(timer);};},[]);
 const totalMatches=allMatchCount||Math.round(players.reduce((n,p)=>n+p.matches_played,0)/2);
 const newest=matches[0]?.played_at;const lastMatchText=useMemo(()=>{if(!newest)return "";const mins=Math.max(0,Math.floor((Date.now()-new Date(newest).getTime())/60000));return mins<1?"just now":mins<60?mins+" min ago":Math.floor(mins/60)<24?Math.floor(mins/60)+" hr ago":Math.floor(mins/1440)+" days ago";},[newest]);
 const visiblePlayers=showAllWeekly?weeklyPlayers:weeklyPlayers.slice(0,7);
 const isBilliards=selectedGame==="billiards",gameName=selectedGame==="billiards"?"BILLIARDS":selectedGame==="fifa"?"FIFA":"MORTAL KOMBAT";
 const rows=visiblePlayers.map((p,index)=>({p,rank:p.designation==="boardman"||p.designation==="house_ghost"?null:weeklyPlayers.slice(0,index).filter(x=>!x.designation||x.designation==="regular").length+1}));
 const realWeeklyPlayers=weeklyPlayers.filter(p=>!p.designation||p.designation==="regular");
 const ownWeeklyIndex=account.profile?.id?realWeeklyPlayers.findIndex(p=>p.id===account.profile.id):-1;
 const standingPlayer=ownWeeklyIndex>=0?realWeeklyPlayers[ownWeeklyIndex]:null;
 const rivalTarget=ownWeeklyIndex>0?realWeeklyPlayers[ownWeeklyIndex-1]:null;
 const rivalChallenger=ownWeeklyIndex>=0&&ownWeeklyIndex<realWeeklyPlayers.length-1?realWeeklyPlayers[ownWeeklyIndex+1]:null;
 const playerRating=(p:Player)=>p.elo_rating+(p.boardmanBonusPoints||0);
 useEffect(()=>{
  const profileId=account.profile?.id;
  if(!profileId||!supabase){setRivalRecords({});setRivalRecordsLoading(false);return;}
  const rivals=[rivalTarget,rivalChallenger].filter((p):p is Player=>Boolean(p));
  if(!rivals.length){setRivalRecords({});setRivalRecordsLoading(false);return;}
  let active=true;setRivalRecordsLoading(true);
  const loadRecord=async(rivalId:string)=>{
   const pairFilter=`and(player_one_id.eq.${profileId},player_two_id.eq.${rivalId}),and(player_one_id.eq.${rivalId},player_two_id.eq.${profileId})`;
   const [{count:wins},{count:losses}]=await Promise.all([
    supabase!.from("matches").select("id",{count:"exact",head:true}).eq("winner_id",profileId).or(pairFilter),
    supabase!.from("matches").select("id",{count:"exact",head:true}).eq("winner_id",rivalId).or(pairFilter)
   ]);
   return [rivalId,{wins:wins||0,losses:losses||0}] as const;
  };
  Promise.all(rivals.map(p=>loadRecord(p.id))).then(entries=>{
   if(active)setRivalRecords(Object.fromEntries(entries));
  }).finally(()=>{if(active)setRivalRecordsLoading(false);});
  return()=>{active=false;};
 },[account.profile?.id,rivalTarget?.id,rivalChallenger?.id]);

 if(selectedGame==="mortal-kombat") return <KombatArenaHome account={account}/>;
 const realBefore=(index:number)=>weeklyPlayers.slice(0,index+1).filter(p=>!p.designation||p.designation==="regular").length;
 return <main className="shell redesign-shell home-v2 home-simple">
 <SiteNavigation onHomeAccountChange={setAccount}/>
 <header className="home-header">
  <Link href="/" className="home-header-brand"><span className="home-header-ball">8</span><strong>BASE25 <b>PRO</b></strong></Link>
  <div className="home-header-actions">{account.signedIn?<><Link href="/notifications" className={"home-header-bell" + (unreadNotifications>0?" has-unread":"")} aria-label={unreadNotifications>0?`Notifications, ${unreadNotifications} unread`:"Notifications"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></Link><Link href="/account" className="home-header-avatar" aria-label="My profile">{account.profile?.photo_url?<img src={account.profile.photo_url} alt=""/>:(account.profile?.username||account.accountName||"P").charAt(0).toUpperCase()}</Link></>:<Link href="/login" className="home-header-login">Log in</Link>}<button type="button" className="home-menu-button" aria-label="Open navigation menu" onClick={()=>window.dispatchEvent(new Event("base25:open-menu"))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button></div>
 </header>
 <div className="home-game-row"><div className="home-game-chips" role="group" aria-label="Choose game">{[["billiards","Billiards"],["fifa","FIFA"],["mortal-kombat","Mortal Kombat"]].map(([id,label])=><button key={id} type="button" className={selectedGame===id?"active":""} onClick={()=>chooseGame(id)}>{label}</button>)}</div><button type="button" className="home-share" onClick={share} aria-label="Share BASE25 PRO"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L7 8m5-5 5 5M5 13v7h14v-7"/></svg></button></div>
 {isBilliards&&(<section className="home-simple-totals"><div className="home-v2-eyebrow">SINCE LAUNCH · BILLIARDS</div><div className="home-simple-total-grid"><div><CountValue value={players.length} loading={loading}/><span>Players joined</span></div><div><CountValue value={totalMatches} loading={loading}/><span>Matches recorded</span></div><div><CountValue value={paidOut} gold loading={loading}/><span>Paid out</span></div></div>{newest&&<small className="home-last-match"><i/>Last match recorded {lastMatchText}</small>}</section> )}
 {isBilliards&&(<section className="home-v2-hero"><div className="home-v2-hero-copy"><h1>Every match<br/><span>counts.</span></h1><p>Your game. Your ranking. Your crown.</p><div className="home-v2-actions"><Link className="home-v2-primary" href="/competition?leaderboard=full#weekly-leaderboard">Leaderboard</Link><Link className="home-v2-secondary" href="/hall-of-fame">Hall of Fame</Link></div></div><div className="home-v2-ball-art" aria-hidden="true"><div className="home-v2-eight"><span>8</span></div></div></section> )}
 {isBilliards?<>
 <section className="home-v2-pot" aria-label="King's Pot"><div className="home-v2-pot-title">♛ THE KING'S POT</div><div className="home-v2-live"><i/> LIVE · {gameName}</div><div className="home-v2-pot-amount">{loading?<i className="home-total-skeleton"/>:money(potAmount)}</div><div className="home-v2-pot-meta">{loading?"Updating live pot…":matchesSinceSaturday.toLocaleString("en-NG")+" matches × ₦100 · resets Saturday"}</div><Link href="/how-it-works">How it works →</Link></section>
 
 {account.signedIn&&<section className="home-personal-card">
  <div className="home-v2-eyebrow">MY STANDING · THIS WEEK</div>
  <div className="home-personal-main"><Avatar player={{username:account.profile?.username||account.accountName||"Player",photo_url:account.profile?.photo_url}}/><div><strong>{account.profile?.username||account.accountName||"Player"}</strong><span>{ownWeeklyIndex>=0?"Rank #"+(ownWeeklyIndex+1):"Not ranked this week"}</span></div><b>{standingPlayer?playerRating(standingPlayer).toLocaleString("en-NG"):Number(account.profile?.elo_rating||0).toLocaleString("en-NG")}</b></div>
  <small>Weekly rating {standingPlayer?playerRating(standingPlayer).toLocaleString("en-NG"):Number(account.profile?.weeklyElo||0).toLocaleString("en-NG")} · All-time {Number(account.profile?.elo_rating||0).toLocaleString("en-NG")}</small>
  {!account.profile?.matches_played&&<p className="home-standing-note">Play your first ranked match to earn a standing.</p>}
  <div className="home-rival-watch">
   <div className="home-rival-watch-head"><strong>RIVAL WATCH</strong><span>REAL PLAYERS ONLY</span></div>
   {ownWeeklyIndex<0?<p className="home-standing-note">Record a ranked match this week to unlock your target and challenger.</p>:<>
    {ownWeeklyIndex===0&&<p className="home-standing-note">You’re #1. Defend your crown.</p>}
    {rivalTarget&&<Link href={"/players/"+rivalTarget.id} className="home-rival-row"><Avatar player={rivalTarget}/><span className="home-rival-copy"><small>YOUR TARGET</small><strong>{rivalTarget.username}</strong><em>{Math.max(0,playerRating(rivalTarget)-playerRating(standingPlayer!)).toLocaleString("en-NG")} Elo ahead</em></span><span className="home-rival-h2h">{rivalRecordsLoading?"…":(rivalRecords[rivalTarget.id]?.wins||0)+"W–"+(rivalRecords[rivalTarget.id]?.losses||0)+"L"}<small>H2H</small></span></Link>}
    {rivalChallenger&&<Link href={"/players/"+rivalChallenger.id} className="home-rival-row"><Avatar player={rivalChallenger}/><span className="home-rival-copy"><small>YOUR CHALLENGER</small><strong>{rivalChallenger.username}</strong><em>{Math.max(0,playerRating(standingPlayer!)-playerRating(rivalChallenger)).toLocaleString("en-NG")} Elo behind</em></span><span className="home-rival-h2h">{rivalRecordsLoading?"…":(rivalRecords[rivalChallenger.id]?.wins||0)+"W–"+(rivalRecords[rivalChallenger.id]?.losses||0)+"L"}<small>H2H</small></span></Link>}
    {!rivalTarget&&!rivalChallenger&&<p className="home-standing-note">You’re the only ranked player this week. The race is yours to start.</p>}
   </>}
  </div>
  <Link href="/account" className="home-standing-profile-link">View player profile →</Link>
 </section>}
 <section className="home-v2-weekly"><div className="home-v2-section-head"><div><div className="home-v2-eyebrow">THIS WEEK'S RACE</div><h2>Saturday Top 5</h2></div><span className="home-v2-live-pill">LIVE</span></div><p className="home-v2-subtitle">Top 5 real players qualify for the final. House players rank but can't qualify for finals or prizes.</p>
 {loading?<p className="home-v2-empty">Loading weekly standings…</p>:weeklyPlayers.length===0?<p className="home-v2-empty">No weekly rankings yet. Play a ranked match to appear here.</p>:<div className="home-v2-table"><div className="home-v2-columns"><span>RANK / PLAYER</span><span>W / L</span><span>RATING</span></div>{rows.map(({p,rank},index)=>{const house=p.designation==="boardman"||p.designation==="house_ghost";const qualifiedRank=realBefore(index);return <div key={p.id}><Link className={"home-v2-player-row "+(house?"is-house":"is-real")} href={"/players/"+p.id}><span className="home-v2-rank">{p.designation==="boardman"?"":p.designation==="house_ghost"?"👻":rank}</span><Avatar player={p}/><span className="home-v2-player-copy"><strong>{p.username}</strong><span className="home-simple-tags">{p.designation==="boardman"&&<i>BOARDMAN</i>}{p.designation==="house_ghost"&&<i>HOUSE GHOSTS</i>}{p.second_chance&&<i className="second-chance-tag">SECOND CHANCE</i>}{p.hasBoardmanSlayerBadge&&<em><svg viewBox="0 0 16 16"><path d="m4 20 12-12M14 4l6-2-2 6M3 17l4 4M5 15l4 4"/></svg> Boardman Slayer</em>}</span></span><span className="home-v2-record">{p.wins}W / {p.losses}L</span><b className="home-v2-rating">{(p.elo_rating+(p.boardmanBonusPoints||0)).toLocaleString("en-NG")}</b></Link>{(p.designation!=="boardman"&&p.designation!=="house_ghost")&&qualifiedRank===5&&<div className="home-qualify-cut">TOP 5 REAL PLAYERS QUALIFY</div>}</div>})}</div>}
 <button type="button" className="home-v2-full-link" onClick={()=>setShowAllWeekly(value=>!value)}>{showAllWeekly?"Show less ↑":"View full weekly leaderboard →"}</button></section>
 {!loading&&champion&&<section className="home-v2-champion"><div className="home-v2-champion-sun" aria-hidden="true"/><div className="home-v2-champion-copy"><div className="home-v2-eyebrow">LATEST CHAMPION</div><strong>{champion.players?.username||"Saturday Champion"}</strong><b>{money(champion.prize_amount||0)}</b></div><Link href="/hall-of-fame">Hall of Fame →</Link></section>}
 

 <section className="home-v2-matches"><div className="home-v2-section-head"><h2>Latest matches</h2></div>{loading?<p className="home-v2-empty">Loading latest matches…</p>:matches.length===0?<p className="home-v2-empty">Matches will appear here once recorded.</p>:<div className="home-simple-match-list">{matches.map(m=>{const winner=m.winner_id===m.player_one_id?m.one:m.two;const loser=m.winner_id===m.player_one_id?m.two:m.one;return <Link href={"/matches/"+m.id} key={m.id}><span><b>{winner?.username||"Player"} beat {loser?.username||"Player"}</b><small>{new Date(m.played_at).toLocaleDateString("en-NG",{day:"numeric",month:"short"})}{bonusByMatch.get(m.id)===10&&<em>+10 bonus</em>}</small></span><strong>{m.player_one_score} - {m.player_two_score}</strong></Link>})}</div>}<Link className="home-v2-all-matches" href="/matches">View all matches →</Link></section>
 </> : selectedGame==="fifa" ? <FCArena playerId={account.profile?.id||null}/> : <section className="home-game-empty"><div className="home-v2-eyebrow">{gameName} ARENA</div><h2>No {selectedGame==="fifa"?"FIFA":"Mortal Kombat"} matches yet.</h2><p>The first recorded match starts this leaderboard.</p><Link href="/how-it-works">How BASE25 PRO works →</Link></section>}
 {account.authReady&&!account.signedIn&&<section className="home-welcome"><div className="home-v2-eyebrow">WELCOME, PLAYER</div><h2>Log in to see your rank and rating.</h2><Link href="/login">Player login</Link><small>No login yet? Ask the admin at the base.</small></section>}
 <footer className="home-v2-footer"><strong>BASE25 PRO</strong><span>Built for competition. Powered by performance.</span></footer>
 </main>;
}
