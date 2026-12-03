"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type Period = "weekly" | "monthly" | "all_time";
type Row = { rank:number; player_id:string; username:string; total_xp:number; xp_events:number };

const periods:{key:Period;label:string}[]=[
 {key:"weekly",label:"This week"},
 {key:"monthly",label:"This month"},
 {key:"all_time",label:"All time"},
];

export default function ChallengesXPLeaderboardPage(){
 const [period,setPeriod]=useState<Period>("weekly");
 const [rows,setRows]=useState<Row[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");

 useEffect(()=>{
  let active=true;
  async function load(){
   if(!supabase){setError("Leaderboard is unavailable right now.");setLoading(false);return;}
   setLoading(true);setError("");
   const {data,error}=await supabase.rpc("get_challenges_xp_leaderboard",{p_period:period});
   if(!active)return;
   if(error){setRows([]);setError("Leaderboard is temporarily unavailable.");}
   else setRows((data||[]) as Row[]);
   setLoading(false);
  }
  void load();
  return()=>{active=false;};
 },[period]);

 return <main className="shell"><SiteNavigation/><section className="xp-board-page">
  <Link href="/challenges" className="xp-board-back">← Back to Challenges</Link>
  <header className="xp-board-hero"><small>CHALLENGES · XP RANKINGS</small><h1>XP <em>Leaderboard</em></h1><p>Every challenge counts. Ranked by XP earned across missions and achievements — not Elo.</p></header>
  <div className="xp-board-periods" role="group" aria-label="Leaderboard period">
   {periods.map(item=><button key={item.key} className={period===item.key?"active":""} onClick={()=>setPeriod(item.key)}>{item.label}</button>)}
  </div>
  <section className="xp-board-list">
   {loading?<div className="xp-board-empty">Loading XP rankings…</div>:error?<div className="xp-board-empty">{error}</div>:rows.length?rows.map(row=><article className="xp-board-row" key={row.player_id}>
    <span className="xp-board-rank">{row.rank===1?"♛":`#${row.rank}`}</span><div className="xp-board-player"><b>@{row.username}</b><small>{Number(row.xp_events).toLocaleString("en-NG")} XP events</small></div><strong>{Number(row.total_xp).toLocaleString("en-NG")} <small>XP</small></strong>
   </article>):<div className="xp-board-empty">No challenge XP has been earned for this period yet.</div>}
  </section>
 </section>
 <style jsx>{`
 .xp-board-page{max-width:760px;margin:0 auto;padding:18px 14px 42px;color:#f1f6ed}
 .xp-board-back{display:inline-block;color:#c5f36a;text-decoration:none;font-size:12px;font-weight:800;margin:4px 0 18px}
 .xp-board-hero{padding:22px 18px;border:1px solid #314533;border-radius:18px;background:linear-gradient(145deg,#17231a,#101812);margin-bottom:16px}
 .xp-board-hero small{font-size:10px;letter-spacing:.13em;color:#c5f36a;font-weight:900}
 .xp-board-hero h1{font-size:clamp(28px,7vw,42px);line-height:1.05;margin:12px 0;font-weight:950}
 .xp-board-hero h1 em{color:#c5f36a;font-style:normal}
 .xp-board-hero p{margin:0;color:#aebca9;font-size:13px;line-height:1.55}
 .xp-board-periods{display:flex;gap:7px;flex-wrap:wrap;margin:0 0 14px}
 .xp-board-periods button{border:1px solid #3a4e3b;border-radius:999px;background:#111b14;color:#b8c7b3;padding:9px 13px;font-size:11px;font-weight:800;cursor:pointer}
 .xp-board-periods button.active{background:#c5f36a;color:#17200f;border-color:#c5f36a}
 .xp-board-list{display:grid;gap:8px}
 .xp-board-row{display:grid;grid-template-columns:36px minmax(0,1fr) auto;align-items:center;gap:10px;padding:13px;border:1px solid #2b3c2e;border-radius:13px;background:#101a13}
 .xp-board-rank{font:900 13px monospace;color:#c5f36a;text-align:center}
 .xp-board-player{display:grid;gap:4px;min-width:0}
 .xp-board-player b{font-size:13px;overflow:hidden;text-overflow:ellipsis}
 .xp-board-player small{font-size:10px;color:#8e9d89}
 .xp-board-row>strong{font:900 14px monospace;text-align:right;white-space:nowrap}
 .xp-board-row>strong small{font-size:10px;color:#c5f36a}
 .xp-board-empty{padding:22px;text-align:center;color:#aebca9;border:1px dashed #314533;border-radius:13px;font-size:13px}
 `}</style>
 </main>;
}
