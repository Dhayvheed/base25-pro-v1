"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type PlayerOption={id:string;username:string;full_name:string;player_code:string};
type FighterOption={id:string;name:string;enabled:boolean;sort_order:number;slug?:string;tile_color?:string|null};
type Rating={player_id:string;all_time_elo:number;ranked_wins:number;ranked_losses:number};
type Step=1|2|3|4;
type Game={winnerId:string;roundOne:string;roundTwo:string};
type Props={players:PlayerOption[];onBack:()=>void};
const initials=(s:string)=>s.split(/\s+/).map(x=>x[0]).join("").slice(0,2).toUpperCase();

export default function KombatMatchRecorderPreview({players,onBack}:Props){
 const [step,setStep]=useState<Step>(1);
 const [fighters,setFighters]=useState<FighterOption[]>([]);
 const [ratings,setRatings]=useState<Record<string,Rating>>({});
 const [loadingRoster,setLoadingRoster]=useState(true);
 const [playerOne,setPlayerOne]=useState("");
 const [playerTwo,setPlayerTwo]=useState("");
 const [fighterOne,setFighterOne]=useState("");
 const [fighterTwo,setFighterTwo]=useState("");
 const [fighterFor,setFighterFor]=useState<1|2>(1);
 const [search,setSearch]=useState("");
 const [matchType,setMatchType]=useState<"ranked"|"casual">("ranked");
 const [format,setFormat]=useState<"bo3"|"bo5">("bo3");
 const [isSaturdayFinal,setIsSaturdayFinal]=useState(false);
 const [games,setGames]=useState<Game[]>([]);
 const [playerFor,setPlayerFor]=useState<1|2>(1);
 const [error,setError]=useState("");

 useEffect(()=>{let live=true;async function load(){
  if(!supabase){setLoadingRoster(false);return;}
  const [f,r]=await Promise.all([
   supabase.from("kombat_fighters").select("id,name,enabled,sort_order,slug,tile_color").eq("enabled",true).order("sort_order",{ascending:true}),
   supabase.from("kombat_ratings").select("player_id,all_time_elo,ranked_wins,ranked_losses")
  ]);
  if(!live)return;
  if(!f.error)setFighters((f.data||[]) as FighterOption[]);
  if(!r.error)setRatings(Object.fromEntries(((r.data||[]) as Rating[]).map(x=>[x.player_id,x])));
  setLoadingRoster(false);
 }void load();return()=>{live=false}},[]);

 const p1=players.find(p=>p.id===playerOne),p2=players.find(p=>p.id===playerTwo);
 const f1=fighters.find(f=>f.id===fighterOne),f2=fighters.find(f=>f.id===fighterTwo);
 const name=(id:string)=>players.find(p=>p.id===id)?.username||"Choose player";
 const elo=(id:string)=>ratings[id]?.all_time_elo??1000;
 const target=format==="bo3"?2:3, maxGames=target*2-1;
 const winsOne=games.filter(g=>g.winnerId===playerOne).length,winsTwo=games.filter(g=>g.winnerId===playerTwo).length;
 const seriesComplete=winsOne===target||winsTwo===target;
 const winnerId=winsOne>winsTwo?playerOne:playerTwo;
 const scoreText=`${winsOne}–${winsTwo}`;
 const selectedFighter=fighterFor===1?fighterOne:fighterTwo;
 const activePlayerId=playerFor===1?playerOne:playerTwo;
 const filteredPlayers=players.filter(p=>p.id!== (playerFor===1?playerTwo:playerOne) &&`${p.username} ${p.full_name} ${p.player_code}`.toLowerCase().includes(search.toLowerCase()));
 const filteredFighters=fighters.filter(f=>f.name.toLowerCase().includes(search.toLowerCase()));
 
 const updatePlayer=(side:1|2,id:string)=>{if(side===1){setPlayerOne(id);setFighterOne("");}else{setPlayerTwo(id);setFighterTwo("");}setGames([]);setError("");};
 const updateWinner=(index:number,id:string)=>{setGames(current=>{const next=current.slice(0,index);next[index]={winnerId:id,roundOne:current[index]?.roundOne||"",roundTwo:current[index]?.roundTwo||""};return next;});setError("");};
 const setRound=(index:number,key:"roundOne"|"roundTwo",value:string)=>setGames(current=>current.map((g,i)=>i===index?{...g,[key]:value}:g));
 const continueStep=()=>{setError("");if(step===1&&(!p1||!p2||playerOne===playerTwo)){setError("Choose two different players to continue.");return;}if(step===2&&(!f1||!f2)){setError("Choose one fighter for each player.");return;}if(step===3&&!seriesComplete){setError("Complete the series before reviewing.");return;}setStep((step+1) as Step);};
 const backStep=()=>{setError("");setStep((step===1?1:step-1) as Step);};
 const stepLabels=["PLAYERS","FIGHTERS","RESULT","REVIEW"];
 const fighterTile=(f?:FighterOption)=>f?<span className="kr-fighter-tile">{initials(f.name)}</span>:<span className="kr-fighter-empty">＋</span>;



 return <div className="kombat-recorder">
  <header className="kr-header"><button onClick={step===1?onBack:backStep}>←</button><h2>RECORD MATCH</h2><button aria-label="Close recorder" onClick={onBack}>×</button></header>
  <div className="kr-progress">{stepLabels.map((label,i)=><div key={label} className={step>=i+1?"done":""}><span>{i+1}</span> {label}</div>)}</div>
  <div className="kr-step-kicker">STEP {step} OF 4</div>
  {step===1&&<section>
   <h1>WHO PLAYED?</h1><p className="kr-intro">Pick two different players. Player 1 is gold, Player 2 is red.</p>
   <div className="kr-versus">
    <article className="p1"><label>PLAYER 1</label><b>{p1?.username||"Choose player"}</b><small>{p1? `ELO ${elo(playerOne).toLocaleString()}`:"Select a player below"}</small></article>
    <strong>VS</strong>
    <article className={"p2 "+(playerFor===2?"active":"")} onClick={()=>setPlayerFor(2)}><label>PLAYER 2</label><b>{p2?.username||"Choose player"}</b><small>{p2? `ELO ${elo(playerTwo).toLocaleString()}`:"Select a player below"}</small></article>
   </div>
   <div className="kr-search"><span>⌕</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={activePlayerId?"Search "+(playerFor===1?"player 1":"player 2")+" by name or ID":"Search player "+playerFor+" by name or ID"}/></div>
   <div className="kr-player-list">{filteredPlayers.map(p=><button key={p.id} onClick={()=>{updatePlayer(playerFor,p.id);setSearch("");if(playerFor===1&&!playerTwo)setPlayerFor(2);}}><span className="kr-avatar">{initials(p.username)}</span><span className="kr-player-name"><b>{p.username}</b><small>{p.player_code}</small></span><strong>{ratings[p.id]?.all_time_elo?.toLocaleString()||"NEW"}<small>ELO</small></strong></button>)}{filteredPlayers.length===0&&<p className="kr-empty">No matching players. A selected player is excluded from the opponent list.</p>}</div>
   <p className="kr-tip">A player with no Kombat rating gets one automatically after their first published ranked match.</p>
  </section>}
  {step===2&&<section>
   <h1>PICK EACH FIGHTER</h1><div className="kr-side-switch"><button className={fighterFor===1?"selected":""} onClick={()=>setFighterFor(1)}>1 · {p1?.username}</button><button className={fighterFor===2?"selected red":""} onClick={()=>setFighterFor(2)}>2 · {p2?.username}</button></div>
   <div className="kr-fighter-assigned"><article><small>PLAYER 1 · {p1?.username}</small>{fighterTile(f1)}<b>{f1?.name||"Choose fighter"}</b></article><article><small>PLAYER 2 · {p2?.username}</small>{fighterTile(f2)}<b>{f2?.name||"Choose fighter"}</b></article></div>
   <div className="kr-search"><span>⌕</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search fighters"/></div>
   {loadingRoster?<p className="kr-empty">Loading enabled Kombat fighters…</p>:<div className="kr-fighter-grid">{filteredFighters.map(f=><button key={f.id} className={(selectedFighter===f.id?"chosen ":"")+(fighterFor===1?"gold":"red")} onClick={()=>{fighterFor===1?setFighterOne(f.id):setFighterTwo(f.id);setSearch("");}}><span>{initials(f.name)}</span><b>{f.name}</b></button>)}</div>}
   {!loadingRoster&&!fighters.length&&<p className="kr-empty">No enabled fighters were returned from the Kombat roster. Add fighters before recording a match.</p>}
   <p className="kr-tip">One fighter per player for the entire match. Only enabled Kombat fighters are selectable.</p>
  </section>}
  {step===3&&<section>
   <h1>TYPE AND RESULT</h1>
   <label className="kr-label">MATCH TYPE</label><div className="kr-choice"><button className={matchType==="ranked"?"chosen":""} onClick={()=>{setMatchType("ranked");setError("");}}>RANKED<small>Affects Elo, weekly leaderboard and pot eligibility.</small></button><button className={matchType==="casual"?"chosen":""} onClick={()=>{setMatchType("casual");setIsSaturdayFinal(false);setError("");}}>CASUAL<small>History only. No Elo, no stats, no pot.</small></button></div>
   <label className="kr-label">FORMAT</label><div className="kr-format"><button className={format==="bo3"?"chosen":""} disabled={isSaturdayFinal} onClick={()=>{setFormat("bo3");setGames([]);}}>BEST OF 3</button><button className={format==="bo5"?"chosen":""} onClick={()=>{setFormat("bo5");setGames([]);}}>BEST OF 5</button></div>
   {matchType==="ranked"&&<label className="kr-final"><input type="checkbox" checked={isSaturdayFinal} onChange={e=>{const checked=e.target.checked;setIsSaturdayFinal(checked);if(checked){setMatchType("ranked");setFormat("bo5");setGames([]);}setError("");}}/> This is the Saturday final</label>}
   <div className="kr-match-players"><b>{p1?.username}</b><span>VS</span><b>{p2?.username}</b></div>
   <div className="kr-series-score"><span>SERIES SCORE</span><strong>{scoreText}</strong></div>
   {Array.from({length:Math.min(maxGames,games.length+1)},(_,i)=><div className="kr-game" key={i}><header><b>GAME {i+1}</b>{i===maxGames-1&&<small>DECIDER</small>}</header><div className="kr-winner-options"><button className={games[i]?.winnerId===playerOne?"gold":""} onClick={()=>updateWinner(i,playerOne)}>{p1?.username} won</button><button className={games[i]?.winnerId===playerTwo?"red":""} onClick={()=>updateWinner(i,playerTwo)}>{p2?.username} won</button></div><details><summary>Optional round score</summary><div><input aria-label="Player 1 round score" type="number" min="0" placeholder={p1?.username+" score"} value={games[i]?.roundOne||""} onChange={e=>setRound(i,"roundOne",e.target.value)}/><input aria-label="Player 2 round score" type="number" min="0" placeholder={p2?.username+" score"} value={games[i]?.roundTwo||""} onChange={e=>setRound(i,"roundTwo",e.target.value)}/></div></details></div>)}
   {seriesComplete&&<div className="kr-winner"><span>SERIES WINNER</span><b>{name(winnerId)}</b><strong>{scoreText}</strong></div>}
   <p className="kr-tip">The series ends as soon as a player reaches {target} game wins. A Best of 3 ends 2–0 or 2–1; Best of 5 ends when a player reaches 3.</p>
  </section>}
  {step===4&&<section>
   <h1>REVIEW AND PUBLISH</h1><p className="kr-intro">Check every detail. Publishing makes this match count.</p>
   <div className="kr-review-card"><div className="kr-review-tags"><span>{matchType.toUpperCase()}</span><span>{format.toUpperCase()}</span>{isSaturdayFinal&&<span>SATURDAY FINAL</span>}</div><div className="kr-review-versus"><article>{fighterTile(f1)}<b>{p1?.username}</b><small>{f1?.name}</small></article><strong>{scoreText}</strong><article>{fighterTile(f2)}<b>{p2?.username}</b><small>{f2?.name}</small></article></div></div>
   <div className="kr-review-card"><label>GAMES</label>{games.map((g,i)=><div className="kr-review-game" key={i}><span>GAME {i+1}</span><b>{name(g.winnerId)} won</b><strong>{g.roundOne||g.roundTwo?`${g.roundOne||"—"}–${g.roundTwo||"—"}`:"—"}</strong></div>)}</div>
   <div className="kr-review-card"><label>WHAT WILL CHANGE WHEN YOU PUBLISH</label><p>{matchType==="ranked"?"This match will be eligible for the Kombat rating and weekly competition calculations, subject to the verified publish rules.":"Casual match: history only. No rating, leaderboard or pot changes."}</p><p>Pot contribution: {matchType==="ranked"?"Subject to the configured Kombat rules.":"₦0"}</p></div>
   <div className="kr-warning">Publishing is not enabled yet. The secure Kombat publish operation and its database schema must be verified before this button can write official records.</div>
  </section>}
  {error&&<p className="kr-error">{error}</p>}
  <footer className="kr-footer">{step>1&&<button className="kr-back" onClick={backStep}>BACK</button>}{step<4?<button className="kr-continue" disabled={step===1?!(p1&&p2):step===2?!(f1&&f2):!seriesComplete} onClick={continueStep}>{step===3?"REVIEW MATCH":"CONTINUE"}</button>:<button className="kr-continue" disabled> PUBLISH MATCH · NOT CONNECTED</button>}</footer>
  <style jsx>{`
   .kombat-recorder{min-height:calc(100vh - 170px);padding:0 0 22px;color:#f5f0ed;font-family:inherit}.kr-header{height:58px;display:flex;align-items:center;gap:10px;border-bottom:1px solid #39262b}.kr-header h2{font:900 19px "Barlow Condensed",sans-serif;flex:1;margin:0}.kr-header button{width:40px;height:40px;border:1px solid #4b383b;background:#120f10;color:#fff;font-size:21px}.kr-progress{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:12px 0 18px}.kr-progress div{padding-top:8px;border-top:3px solid #30272a;color:#9d9294;font:800 8px monospace;letter-spacing:.06em;white-space:nowrap}.kr-progress div.done{border-color:#e7c84d;color:#f4d65b}.kr-progress span{font-size:9px}.kr-step-kicker{font:800 9px monospace;letter-spacing:.18em;color:#f05b58;margin-bottom:5px}.kombat-recorder h1{font:900 clamp(29px,8vw,38px)/1 "Barlow Condensed",sans-serif;letter-spacing:-.02em;margin:0 0 7px}.kr-intro{font-size:12px;color:#b8acad;line-height:1.5;margin:0 0 17px}.kr-versus{display:grid;grid-template-columns:1fr 24px 1fr;align-items:center;gap:6px;margin:18px 0}.kr-versus article{min-height:116px;cursor:pointer;padding:11px;border:1px solid #4c3b36;background:#151112;display:flex;flex-direction:column;justify-content:center;gap:7px}.kr-versus .p1{border-bottom:6px solid #e7c84d}.kr-versus article.active{outline:2px solid #e7c84d}.kr-versus .p2{border-bottom:6px solid #e83d39}.kr-versus article label{font:900 8px monospace;letter-spacing:.12em;padding:4px 6px;background:#e7c84d;color:#151112;width:max-content}.kr-versus .p2 label{background:#e83d39;color:white}.kr-versus article b{font:900 17px "Barlow Condensed",sans-serif;overflow-wrap:anywhere}.kr-versus article small{font:800 8px monospace;color:#b9aaac}.kr-versus>strong{text-align:center;color:#8d8184;font:900 12px "Barlow Condensed",sans-serif}.kr-search{display:flex;align-items:center;gap:10px;height:48px;border:1px solid #b74643;padding:0 13px;margin:13px 0}.kr-search span{font-size:22px;color:#aaa}.kr-search input{background:none;border:0;outline:none;color:#fff;width:100%;font-size:13px}.kr-player-list{border:1px solid #35292c;background:#120f10}.kr-player-list button{width:100%;display:flex;align-items:center;gap:10px;padding:11px;border:0;border-bottom:1px solid #33282a;background:none;color:#fff;text-align:left}.kr-avatar{width:36px;height:36px;display:grid;place-items:center;border:1px solid #514347;font:900 16px "Barlow Condensed",sans-serif}.kr-player-name{display:grid;gap:3px;flex:1}.kr-player-name b{font-size:13px}.kr-player-name small,.kr-player-list button>strong small{display:block;color:#a99b9e;font:8px monospace;letter-spacing:.1em}.kr-player-list button>strong{text-align:right;font:900 17px "Barlow Condensed",sans-serif}.kr-tip{padding:12px;background:#1a1710;border:1px solid #51452b;color:#d9c16e;font-size:11px;line-height:1.5;margin-top:13px}.kr-side-switch{display:grid;grid-template-columns:1fr 1fr;margin:14px 0 10px;border:1px solid #49363b}.kr-side-switch button{height:42px;border:0;background:#171214;color:#ddd;font:900 11px "Barlow Condensed",sans-serif}.kr-side-switch button.selected{background:#d8b83f;color:#17120a}.kr-side-switch button.selected.red{background:#e63834;color:white}.kr-fighter-assigned{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:13px}.kr-fighter-assigned article{display:grid;gap:5px;padding:10px;border:1px solid #49363b}.kr-fighter-assigned article small{font:8px monospace;color:#bbaeb1}.kr-fighter-tile{width:43px;height:43px;display:grid;place-items:center;background:linear-gradient(145deg,#b28a20,#33230a);font:900 18px "Barlow Condensed",sans-serif}.kr-fighter-assigned article:nth-child(2) .kr-fighter-tile,.kr-review-versus article:nth-child(2) .kr-fighter-tile{background:linear-gradient(145deg,#348bd0,#102b49)}.kr-fighter-empty{width:43px;height:43px;display:grid;place-items:center;border:1px dashed #6c5c60}.kr-fighter-assigned article b{font:900 12px "Barlow Condensed",sans-serif}.kr-fighter-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.kr-fighter-grid button{display:grid;gap:7px;padding:7px;text-align:left;background:#171214;border:1px solid #49363b;color:#fff}.kr-fighter-grid button>span{height:70px;display:grid;place-items:center;background:linear-gradient(145deg,#ad8421,#302107);font:900 26px "Barlow Condensed",sans-serif}.kr-fighter-grid button.red>span{background:linear-gradient(145deg,#398ac7,#12243d)}.kr-fighter-grid button.chosen{outline:2px solid #e7c84d}.kr-fighter-grid button b{font:900 11px "Barlow Condensed",sans-serif}.kr-label{display:block;margin:15px 0 7px;color:#bbaeb1;font:800 9px monospace;letter-spacing:.14em}.kr-choice,.kr-format{display:grid;grid-template-columns:1fr 1fr;gap:8px}.kr-choice button,.kr-format button{padding:12px;text-align:left;background:#171214;border:1px solid #443438;color:#fff;font:900 14px "Barlow Condensed",sans-serif}.kr-format button:disabled{opacity:.35;cursor:not-allowed}.kr-choice button.chosen,.kr-format button.chosen{border:2px solid #e43e39}.kr-choice small{display:block;color:#b7a9ac;font:10px/1.4 sans-serif;margin-top:6px}.kr-final{display:flex;align-items:center;gap:9px;margin:14px 0;padding:11px;border:1px solid #473a2b;background:#17140f;font-size:12px}.kr-final input{accent-color:#e7c84d}.kr-match-players{display:flex;justify-content:space-between;align-items:center;margin:16px 0;font:900 15px "Barlow Condensed",sans-serif}.kr-match-players span{color:#9e9294;font-size:10px}.kr-series-score{display:flex;align-items:center;justify-content:space-between;padding:12px;background:#17140f;border:1px solid #4a3d2a}.kr-series-score span,.kr-review-card>label{font:800 9px monospace;letter-spacing:.12em;color:#c9b56e}.kr-series-score strong{font:900 27px "Barlow Condensed",sans-serif}.kr-game{margin-top:10px;padding:11px;border:1px solid #423438;background:#141112}.kr-game header{display:flex;justify-content:space-between;margin-bottom:10px}.kr-game header b,.kr-game header small{font:800 9px monospace;letter-spacing:.1em}.kr-game header small{color:#e6ca5b}.kr-winner-options{display:grid;grid-template-columns:1fr 1fr;gap:7px}.kr-winner-options button{min-height:42px;background:#1a1517;border:1px solid #443438;color:#fff;font:900 12px "Barlow Condensed",sans-serif}.kr-winner-options button.gold{background:#d9b83f;color:#17120a}.kr-winner-options button.red{background:#e43b36;color:#fff}.kr-game details{margin-top:9px;color:#b7a9ac;font-size:10px}.kr-game details>div{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:8px}.kr-game input{min-width:0;padding:8px;background:#0e0c0d;border:1px solid #403337;color:#fff}.kr-winner{display:grid;grid-template-columns:1fr auto;padding:12px;margin-top:10px;border:1px solid #b08e32;background:#211b0e}.kr-winner span{font:800 9px monospace;color:#d9c16e}.kr-winner b{font-size:15px}.kr-winner strong{grid-column:2;grid-row:1/3;font:900 24px "Barlow Condensed",sans-serif}.kr-review-card{margin:12px 0;padding:12px;border:1px solid #453439;background:#151112}.kr-review-tags{display:flex;gap:6px}.kr-review-tags span{padding:4px 6px;background:#d93c36;font:800 8px monospace}.kr-review-versus{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;margin-top:14px;text-align:center}.kr-review-versus article{display:grid;justify-items:center;gap:5px}.kr-review-versus article b{font:900 14px "Barlow Condensed",sans-serif}.kr-review-versus article small{font:8px monospace;color:#bbaeb1}.kr-review-versus>strong{font:900 28px "Barlow Condensed",sans-serif}.kr-review-game{display:grid;grid-template-columns:55px 1fr auto;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid #352a2d;font-size:11px}.kr-review-game span{font:8px monospace;color:#b9aaac}.kr-review-game strong{font:900 12px "Barlow Condensed",sans-serif}.kr-review-card p{font-size:11px;line-height:1.5;color:#c5b8ba}.kr-warning{padding:12px;border:1px solid #755d30;background:#211b10;color:#e5ce7a;font-size:11px;line-height:1.5}.kr-error{padding:10px;background:#351416;border:1px solid #9c3c3a;color:#ffaaa5;font-size:11px}.kr-footer{position:sticky;bottom:82px;display:flex;gap:8px;padding:12px 0;background:linear-gradient(0deg,#0b090a 80%,transparent)}.kr-footer button{height:48px;font:900 13px "Barlow Condensed",sans-serif;letter-spacing:.08em}.kr-back{width:31%;background:#191416;border:1px solid #594247;color:#fff}.kr-continue{flex:1;background:#e63731;border:0;color:#fff}.kr-continue:disabled{opacity:.38}.kr-empty{padding:14px;color:#b9aaac;font-size:11px}.kr-published{padding:24px 12px;text-align:center;background:#100d0e;color:#fff}.kr-pub-head{font:900 22px "Barlow Condensed",sans-serif}.kr-check{margin:25px auto;width:85px;height:85px;display:grid;place-items:center;background:#e8c84b;color:#111;font-size:55px}.kr-published h2{font:900 34px "Barlow Condensed",sans-serif}.kr-published em{color:#e63834}.kr-published p{font-size:12px;color:#bbaeb1}.kr-published button{width:100%;padding:15px;background:#e63834;border:0;color:#fff;font-weight:900}
   @media(max-width:420px){.kr-progress div{font-size:7px}.kr-fighter-grid button>span{height:62px}.kr-versus article{padding:8px}.kr-versus article b{font-size:14px}}
  `}</style>
 </div>;
}
