"use client";
import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import KombatPageShell from "@/components/kombat/KombatPageShell";
import {KombatCard} from "@/components/kombat/KombatUI";
import {supabase} from "@/lib/supabase";

type FinalMatch={id:string;player_one_id:string;player_two_id:string;winner_id:string;published_at:string;player_one_score:number;player_two_score:number};
type Player={id:string;username:string;photo_url:string|null};
export default function KombatHallOfFameClient(){
 const [finals,setFinals]=useState<FinalMatch[]>([]);
 const [players,setPlayers]=useState<Record<string,Player>>({});
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 useEffect(()=>{let active=true;async function load(){
  if(!supabase){setError("Database connection unavailable.");setLoading(false);return;}
  const {data,error}=await supabase.from("kombat_matches").select("id,player_one_id,player_two_id,winner_id,published_at,player_one_score,player_two_score").eq("is_saturday_final",true).eq("match_type","ranked").eq("status","published").not("published_at","is",null).is("voided_at",null).order("published_at",{ascending:false});
  if(!active)return;
  if(error){setError("Kombat final records could not be loaded.");setLoading(false);return;}
  const rows=(data||[]) as FinalMatch[];setFinals(rows);
  const ids=[...new Set(rows.flatMap(row=>[row.player_one_id,row.player_two_id]))];
  if(ids.length){const p=await supabase.from("players").select("id,username,photo_url").in("id",ids);if(active&&!p.error)setPlayers(Object.fromEntries(((p.data||[]) as Player[]).map(x=>[x.id,x])));}
  setLoading(false);
 }
 void load();return()=>{active=false}},[]);
 const champions=useMemo(()=>{const map=new Map<string,{player:Player|undefined;titles:number;latest:string}>();for(const match of finals){const row=map.get(match.winner_id)||{player:players[match.winner_id],titles:0,latest:match.published_at};row.player=players[match.winner_id]||row.player;row.titles++;if(match.published_at>row.latest)row.latest=match.published_at;map.set(match.winner_id,row);}return [...map.entries()].map(([id,row])=>({id,...row})).sort((a,b)=>b.titles-a.titles||b.latest.localeCompare(a.latest));},[finals,players]);
 const champion=finals[0];
 const label=(date:string)=>new Date(date).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
 return <KombatPageShell active="hall">
  <div className="kombat-hof-page">
   <header className="kombat-hof-intro"><div className="kombat-hof-eyebrow">MORTAL KOMBAT 11 · SATURDAY CHAMPIONS</div><h1>HALL OF <em>FAME</em></h1><p>Every published Saturday Final is recorded here. Titles are counted from official Kombat final results.</p></header>
   {loading?<KombatCard className="kombat-hof-empty">Loading official final records…</KombatCard>:error?<KombatCard className="kombat-hof-empty"><h2>Records unavailable</h2><p>{error}</p></KombatCard>:champion?<KombatCard className="kombat-hof-empty">
    <div className="kombat-hof-empty-mark" aria-hidden="true">♛</div><div className="kombat-hof-empty-kicker">LATEST KOMBAT CHAMPION</div><h2>{players[champion.winner_id]?.username||"BASE25 Champion"}</h2><p>Saturday Final · {label(champion.published_at)}</p><Link href={"/kombat/matches/"+champion.id} className="kombat-hof-empty-link">VIEW FINAL MATCH →</Link>
   </KombatCard>:<KombatCard className="kombat-hof-empty"><div className="kombat-hof-empty-mark" aria-hidden="true">♛</div><div className="kombat-hof-empty-kicker">THE FIRST CHAPTER</div><h2>No Kombat champion yet.</h2><p>The first published Saturday Final will crown one.</p><Link href="/kombat/leaderboard" className="kombat-hof-empty-link">VIEW KOMBAT LEADERBOARD →</Link></KombatCard>}
   <section className="kombat-hof-section"><div className="kombat-hof-section-kicker">MOST TITLES</div><h2>CHAMPION TABLE</h2>{champions.length?champions.map((row,index)=><div className="kombat-hof-record-row" key={row.id}><b>#{index+1} · {row.player?.username||"Player"}</b><strong>{row.titles} {row.titles===1?"TITLE":"TITLES"}</strong></div>):<div className="kombat-hof-section-empty">No official Saturday Final wins have been recorded yet.</div>}</section>
   <section className="kombat-hof-section"><div className="kombat-hof-section-kicker">TIMELINE</div><div className="kombat-hof-section-heading"><h2>EVERY CHAMPION</h2><span className="kombat-hof-steel-tag">NEWEST FIRST</span></div>{finals.length?finals.map(match=><Link href={"/kombat/matches/"+match.id} className="kombat-hof-record-row" key={match.id}><span><b>{players[match.winner_id]?.username||"Champion"}</b><small>{label(match.published_at)} · {match.player_one_score}–{match.player_two_score}</small></span><strong>VIEW FINAL →</strong></Link>):<div className="kombat-hof-section-empty">The timeline will populate when a Saturday Final is published.</div>}</section>
   <p className="kombat-hof-footer">Only published, ranked, non-voided Saturday Finals count. Casual matches and ordinary ranked matches never create a Hall of Fame title.</p>
  </div>
 </KombatPageShell>;
}
