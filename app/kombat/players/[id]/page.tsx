"use client";
import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
import KombatPageShell from "@/components/kombat/KombatPageShell";
import {supabase} from "@/lib/supabase";
type Player={id:string;username:string;photo_url:string|null};
type Rating={all_time_elo:number;ranked_wins:number;ranked_losses:number};
type Match={id:string;player_one_id:string;player_two_id:string;winner_id:string;match_type:string;status:string;published_at:string|null;player_one_elo_before:number|null;player_two_elo_before:number|null;player_one_elo_after:number|null;player_two_elo_after:number|null;};
type RatingHistory={id:string;match_id:string;rating_before:number;rating_change:number;rating_after:number;created_at:string};
export default function KombatPlayerProfilePage(){
 const params=useParams<{id:string}>();const id=params.id;
 const [player,setPlayer]=useState<Player|null>(null);const [rating,setRating]=useState<Rating|null>(null);
 const [matches,setMatches]=useState<Match[]>([]);const [history,setHistory]=useState<RatingHistory[]>([]);
 const [opponents,setOpponents]=useState<Record<string,{name:string;wins:number;losses:number}>>({});
 const [loading,setLoading]=useState(true);const [error,setError]=useState("");
 useEffect(()=>{let active=true;async function load(){
  if(!supabase){setLoading(false);setError("Database connection unavailable.");return;}
  const [p,r,m,h]=await Promise.all([
   supabase.from("players").select("id,username,photo_url").eq("id",id).maybeSingle(),
   supabase.from("kombat_ratings").select("all_time_elo,ranked_wins,ranked_losses").eq("player_id",id).maybeSingle(),
   supabase.from("kombat_matches").select("id,player_one_id,player_two_id,winner_id,match_type,status,published_at,player_one_elo_before,player_two_elo_before,player_one_elo_after,player_two_elo_after").or("player_one_id.eq."+id+",player_two_id.eq."+id).eq("status","published").not("published_at","is",null).is("voided_at",null).order("published_at",{ascending:false}).limit(30),
   supabase.from("kombat_rating_history").select("id,match_id,rating_before,rating_change,rating_after,created_at").eq("player_id",id).order("created_at",{ascending:false}).limit(20)
  ]);
  if(!active)return;
  if(p.error){setError(p.error.message);setLoading(false);return;}
  setPlayer(p.data as Player|null);
  setRating(r.data as Rating|null);
  const rows=(m.data||[]) as Match[];setMatches(rows);
  if(m.error)setError("Some match history could not be loaded.");
  if(h.error)setError("Some rating history could not be loaded.");
  setHistory((h.data||[]) as RatingHistory[]);
  const opponentIds=[...new Set(rows.map(row=>row.player_one_id===id?row.player_two_id:row.player_one_id))];
  const names=opponentIds.length?await supabase.from("players").select("id,username").in("id",opponentIds):{data:[],error:null};
  if(!active)return;
  const nameMap=Object.fromEntries((names.data||[]).map((x:any)=>[x.id,x.username]));
  const stats:Record<string,{name:string;wins:number;losses:number}>={};
  for(const row of rows){const opponent=row.player_one_id===id?row.player_two_id:row.player_one_id;stats[opponent]||={name:nameMap[opponent]||"Player",wins:0,losses:0};if(row.winner_id===id)stats[opponent].wins++;else stats[opponent].losses++;}
  setOpponents(stats);setLoading(false);
 }if(id)void load();return()=>{active=false}},[id]);
 const total=matches.length;
 const date=(v:string|null)=>v?new Date(v).toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}):"Date unavailable";
 if(loading)return <KombatPageShell active="players"><section className="kb-hero"><p>Loading fighter profile…</p></section></KombatPageShell>;
 return <KombatPageShell active="players">
  <section className="kb-hero"><div className="kb-eyebrow">PUBLIC KOMBAT PROFILE</div>{!player?<><h1>FIGHTER NOT FOUND</h1><p>{error||"This player profile is unavailable."}</p><Link href="/kombat/leaderboard">Back to leaderboard</Link></>:<div className="kb-profile-head"><span className="kb-avatar">{player.photo_url?<img src={player.photo_url} alt=""/>:player.username.slice(0,1).toUpperCase()}</span><div><h1>{player.username}</h1><p className="kb-muted">BASE25 KOMBAT competitor</p></div></div>}</section>
  {player&&<>
   <section className="kb-panel"><h2>KOMBAT RECORD</h2><div className="kb-stat-grid"><div className="kb-stat"><strong>—</strong><span>WEEKLY RATING · NOT AVAILABLE</span></div><div className="kb-stat"><strong>{rating?rating.all_time_elo.toLocaleString("en-NG"):"—"}</strong><span>ALL-TIME ELO</span></div><div className="kb-stat"><strong>{rating?rating.ranked_wins:"0"}</strong><span>WINS</span></div><div className="kb-stat"><strong>{rating?rating.ranked_losses:"0"}</strong><span>LOSSES</span></div></div></section>
   <section className="kb-panel"><h2>HEAD-TO-HEAD</h2>{Object.keys(opponents).length?Object.values(opponents).sort((a,b)=>(b.wins+b.losses)-(a.wins+a.losses)).map(row=><div className="kb-history-row" key={row.name}><b>{row.name}</b><span>{row.wins} W · {row.losses} L</span></div>):<div className="kb-empty">No published ranked matchups recorded yet.</div>}</section>
   <section className="kb-panel"><h2>RATING HISTORY</h2>{history.length?history.map(row=><div className="kb-history-row" key={row.id}><span>{date(row.created_at)}</span><b>{row.rating_before.toLocaleString("en-NG")} → {row.rating_after.toLocaleString("en-NG")}</b><strong className={row.rating_change>=0?"positive":"negative"}>{row.rating_change>0?"+":""}{row.rating_change}</strong></div>):<div className="kb-empty">No rating history recorded yet.</div>}</section>
   <section className="kb-panel"><h2>RECENT FIGHTS</h2>{matches.length?matches.slice(0,10).map(row=>{const won=row.winner_id===id;const eloBefore=row.player_one_id===id?row.player_one_elo_before:row.player_two_elo_before;const eloAfter=row.player_one_id===id?row.player_one_elo_after:row.player_two_elo_after;const change=eloBefore!=null&&eloAfter!=null?eloAfter-eloBefore:null;return <Link className="kb-history-row" href={"/kombat/matches/"+row.id} key={row.id}><span>{date(row.published_at)} · {won?"WIN":"LOSS"}</span><b>{row.match_type.toUpperCase()}</b><strong className={change===null?"":change>=0?"positive":"negative"}>{change===null?"—":(change>0?"+":"")+change+" ELO"}</strong></Link>}):<div className="kb-empty">No published Kombat matches recorded yet.</div>}</section>
  </>}
 </KombatPageShell>;
}
