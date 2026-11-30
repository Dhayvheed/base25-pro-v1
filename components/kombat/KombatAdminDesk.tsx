"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import KombatMatchRecorderPreview from "@/components/KombatMatchRecorderPreview";

type Player = { id:string; username:string; full_name:string; player_code:string };
type Fighter = { id:string; name:string; enabled:boolean };
type Tab = "home"|"competition"|"record"|"players"|"me";

export default function KombatAdminDesk({ email, role, onLogout }: { email:string; role:string; onLogout:()=>void }) {
  const [tab,setTab]=useState<Tab>("home");
  useEffect(()=>{if(typeof window!=="undefined"&&new URLSearchParams(window.location.search).get("section")==="match")setTab("record")},[]);
  const [players,setPlayers]=useState<Player[]>([]);
  const [fighters,setFighters]=useState<Fighter[]>([]);
  const [matchCount,setMatchCount]=useState<number|null>(null);
  const [rankedCount,setRankedCount]=useState<number|null>(null);
  const [loading,setLoading]=useState(true);
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    let alive=true;
    async function load(){
      if(!supabase){setLoading(false);return;}
      const [p,f,m,r]=await Promise.all([
        supabase.rpc("admin_list_players"),
        supabase.from("kombat_fighters").select("id,name,enabled").order("name"),
        supabase.from("kombat_matches").select("id",{count:"exact",head:true}).not("published_at","is",null).is("voided_at",null),
        supabase.from("kombat_ratings").select("player_id",{count:"exact",head:true}).or("ranked_wins.gt.0,ranked_losses.gt.0")
      ]);
      if(!alive)return;
      if(!p.error)setPlayers((p.data||[]) as Player[]);
      if(!f.error)setFighters((f.data||[]) as Fighter[]);
      setMatchCount(m.error?null:(m.count??0));
      setRankedCount(r.error?null:(r.count??0));
      setLoading(false);
    }
    load();
    return()=>{alive=false};
  },[]);
  const nav: {key:Tab;label:string;icon:string}[]=[
    {key:"home",label:"Home",icon:"⌂"},{key:"competition",label:"Competition",icon:"♜"},
    {key:"record",label:"Record",icon:"＋"},{key:"players",label:"Players",icon:"♧"},{key:"me",label:"Me",icon:"○"}
  ];
  return <main className="shell kombat-admin-shell">
    <header className="ka-top"><Link href="/?game=mortal-kombat" className="ka-brand"><span>8</span> BASE25 <b>PRO</b></Link><span className="ka-role">KOMBAT ADMIN · {role.toUpperCase()}</span><button onClick={onLogout}>Log out</button></header>
    <div className="ka-content">
      {tab==="home"&&<section>
        <div className="ka-eyebrow">MORTAL KOMBAT 11 · CONTROL ROOM</div><h1>KOMBAT <em>ADMIN</em></h1><p className="ka-muted">Manage the Kombat competition. This workspace does not use Billiards match or pot records.</p>
        <div className="ka-stats">
          <article><small>PUBLISHED MATCHES</small><strong>{loading?"—":matchCount===null?"Not connected":matchCount}</strong></article>
          <article><small>RANKED FIGHTERS</small><strong>{loading?"—":rankedCount===null?"Not connected":rankedCount}</strong></article>
          <article><small>ACTIVE ROSTER</small><strong>{loading?"—":fighters.length||"—"}</strong></article>
        </div>
        <div className="ka-actions"><button className="ka-primary" onClick={()=>setTab("record")}>＋ RECORD KOMBAT MATCH</button><button onClick={()=>setTab("competition")}>OPEN COMPETITION →</button></div>
        <h2>ADMIN TOOLS</h2>
        <div className="ka-links">
          <button onClick={()=>setTab("record")}><b>Record a fight</b><span>Enter players, fighters and series results →</span></button>
          <button onClick={()=>setTab("players")}><b>Player & fighter directory</b><span>View registered BASE25 players and Kombat roster →</span></button>
          <Link href="/kombat/leaderboard"><b>Competition leaderboard</b><span>View live Kombat rankings →</span></Link>
          <Link href="/kombat/coming-soon/matches"><b>Match history</b><span>Review published Kombat results →</span></Link>
          <Link href="/kombat/rivalries"><b>Rivalries</b><span>Explore ranked head-to-head records →</span></Link>
          <Link href="/kombat/hall-of-fame"><b>Hall of Fame</b><span>View Kombat champions →</span></Link>
        </div>
        {notice&&<p className="ka-notice">{notice}</p>}
      </section>}
      {tab==="competition"&&<section><div className="ka-eyebrow">KOMBAT COMPETITION</div><h1>COMPETITION</h1><p className="ka-muted">These destinations read Kombat competition pages only.</p><div className="ka-links">
        <Link href="/kombat/leaderboard"><b>Leaderboard</b><span>Weekly and all-time ratings →</span></Link>
        <Link href="/kombat/characters"><b>Character Arena</b><span>Fighter roster and performance →</span></Link>
        <Link href="/kombat/coming-soon/matches"><b>Match History</b><span>Published ranked and casual matches →</span></Link>
        <Link href="/kombat/rivalries"><b>Rivalries</b><span>Head-to-head rivalries →</span></Link>
        <Link href="/kombat/hall-of-fame"><b>Hall of Fame</b><span>Past champions →</span></Link>
      </div></section>}
      {tab==="record"&&<section><div className="ka-eyebrow">ADMIN ACTION · KOMBAT ONLY</div><KombatMatchRecorderPreview players={players} onBack={()=>setTab("home")}/></section>}
      {tab==="players"&&<section><div className="ka-eyebrow">ROSTER MANAGEMENT</div><h1>PLAYERS & <em>FIGHTERS</em></h1><p className="ka-muted">Player identities come from the BASE25 player registry. Kombat fighter records are loaded separately.</p>
        <h2>REGISTERED PLAYERS · {players.length}</h2><div className="ka-list">{players.map(p=><article key={p.id}><b>@{p.username}</b><span>{p.full_name} · {p.player_code}</span></article>)}{!loading&&!players.length&&<p className="ka-muted">No player records returned.</p>}</div>
        <h2>KOMBAT FIGHTER ROSTER · {fighters.length}</h2><div className="ka-list">{fighters.map(f=><article key={f.id}><b>{f.name}</b><span>{f.enabled?"Enabled":"Disabled"}</span></article>)}{!loading&&!fighters.length&&<p className="ka-muted">Fighter roster is not connected or contains no records.</p>}</div>
      </section>}
      {tab==="me"&&<section><div className="ka-eyebrow">ADMIN ACCOUNT</div><h1>YOUR <em>ACCESS</em></h1><div className="ka-account"><small>SIGNED IN AS</small><b>{email||"Staff account"}</b><small>PERMISSION</small><b>{role}</b></div><button className="ka-logout" onClick={onLogout}>Log out</button></section>}
    </div>
    <nav className="ka-bottom" aria-label="Kombat admin navigation">{nav.map(n=><button key={n.key} className={tab===n.key?"active "+(n.key==="record"?"record":""):""} onClick={()=>setTab(n.key)}><span>{n.icon}</span><small>{n.label}</small></button>)}</nav>
    <style jsx>{`
      .kombat-admin-shell{min-height:100vh;background:#0a090a;color:#f4f0e9;padding:0 0 94px;max-width:760px;margin:0 auto;border-left:1px solid #2a2525;border-right:1px solid #2a2525}
      .ka-top{height:68px;padding:0 18px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #30272a;background:#100e0f;gap:10px}
      .ka-brand{font-weight:950;letter-spacing:-.04em;color:#f6f2e9;text-decoration:none}.ka-brand span{display:inline-grid;place-items:center;width:27px;height:27px;border:2px solid #d8f17b;border-radius:50%;margin-right:7px;font-size:13px}.ka-brand b{background:#d8f17b;color:#111;padding:2px 5px;border-radius:5px}
      .ka-role{font:800 9px monospace;letter-spacing:.1em;color:#ee655c}.ka-top button,.ka-logout{background:transparent;border:1px solid #514044;color:#f4e8e8;border-radius:8px;padding:9px 11px;font-weight:800;font-size:11px}
      .ka-content{padding:25px 18px 30px}.ka-eyebrow{font:900 10px monospace;letter-spacing:.15em;color:#ed6a61}.ka-content h1{font-size:clamp(32px,8vw,48px);font-weight:1000;line-height:.98;letter-spacing:-.05em;margin:10px 0 12px}.ka-content h1 em{font-style:normal;color:#f05a50}.ka-content h2{font:900 11px monospace;letter-spacing:.13em;color:#e7c7c5;margin:26px 0 12px}.ka-muted{font-size:13px;line-height:1.55;color:#b8acad}
      .ka-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:23px 0}.ka-stats article{padding:14px 10px;border:1px solid #49343a;border-radius:10px;background:#151112;display:grid;gap:8px}.ka-stats small,.ka-account small{font:800 8px monospace;letter-spacing:.1em;color:#b99da2}.ka-stats strong{font-size:21px;color:#f2d45b}
      .ka-actions{display:grid;gap:9px}.ka-actions button{padding:15px;border:1px solid #704149;border-radius:9px;background:#1b1215;color:#f6eeee;font-weight:900}.ka-actions .ka-primary{background:#e8332a;color:#fff;border-color:#f34b42}
      .ka-links{display:grid;gap:9px}.ka-links a,.ka-links button{display:grid;gap:6px;text-align:left;text-decoration:none;color:#f2ece8;background:#151112;border:1px solid #3c3032;border-radius:10px;padding:15px}.ka-links b{font-size:14px}.ka-links span{font-size:11px;color:#bbaeb0}.ka-list{display:grid;gap:7px}.ka-list article{display:flex;justify-content:space-between;gap:12px;padding:12px;border-bottom:1px solid #302629}.ka-list article b{font-size:13px}.ka-list article span{font-size:11px;color:#b9aaac;text-align:right}.ka-account{display:grid;gap:8px;padding:18px;border:1px solid #48383b;border-radius:12px;background:#151112;margin:20px 0}.ka-account b{font-size:15px;margin-bottom:8px}.ka-logout{width:100%;padding:14px;color:#ffaaa5;border-color:#75413e}
      .ka-bottom{position:fixed;z-index:50;bottom:0;left:50%;transform:translateX(-50%);width:min(100%,760px);height:82px;display:grid;grid-template-columns:repeat(5,1fr);background:#100e0f;border-top:1px solid #33282a;padding:6px 7px max(8px,env(safe-area-inset-bottom));}.ka-bottom button{border:0;background:none;color:#a99c9f;display:grid;align-content:center;justify-items:center;gap:3px}.ka-bottom button span{font-size:24px;line-height:1}.ka-bottom button small{font-size:10px}.ka-bottom button.active{color:#f06b62}.ka-bottom button.record span{background:#e8322b;color:#fff;width:48px;height:48px;display:grid;place-items:center;clip-path:polygon(20% 0,100% 0,100% 80%,80% 100%,0 100%,0 20%);font-size:29px;margin-top:-23px}.ka-notice{color:#f3cf73;font-size:12px}
      @media(min-width:760px){.ka-content{padding:36px 28px}.ka-top{padding:0 28px}}
    `}</style>
  </main>;
}
