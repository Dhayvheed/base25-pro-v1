"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import KombatMatchRecorderPreview from "@/components/KombatMatchRecorderPreview";

type Player = { id:string; username:string; full_name:string; player_code:string };
type Fighter = { id:string; name:string; enabled:boolean; sort_order?:number|null };
type Match = { id:string; player_one_id:string; player_two_id:string; fighter_one_id:string|null; fighter_two_id:string|null; player_one_score:number|null; player_two_score:number|null; match_type:string|null; published_at:string|null; played_at:string|null; created_at:string|null; voided_at:string|null; status?:string|null; match_format?:string|null; winner_id?:string|null; games?:any[] };
type Tab = "home"|"competition"|"record"|"players"|"me";
type Panel = "home"|"matches"|"fighters"|"settings"|"snapshots";
type PotMode = "live"|"fixed"|"soon";

export default function KombatAdminDesk({ email, role, onLogout }: { email:string; role:string; onLogout:()=>void }) {
  const [tab,setTab]=useState<Tab>("home");
  const [panel,setPanel]=useState<Panel>("home");
  const [players,setPlayers]=useState<Player[]>([]);
  const [fighters,setFighters]=useState<Fighter[]>([]);
  const [matches,setMatches]=useState<Match[]>([]);
  const [playerNames,setPlayerNames]=useState<Record<string,string>>({});
  const [fighterNames,setFighterNames]=useState<Record<string,string>>({});
  const [matchCount,setMatchCount]=useState<number|null>(null);
  const [rankedCount,setRankedCount]=useState<number|null>(null);
  const [rankedPlayers,setRankedPlayers]=useState<number|null>(null);
  const [loading,setLoading]=useState(true);
  const [dataError,setDataError]=useState("");
  const [potMode,setPotMode]=useState<PotMode>("live");
  const [fixedPrize,setFixedPrize]=useState("");
  const [potNotice,setPotNotice]=useState("");
  const [editingMatch,setEditingMatch]=useState<string|null>(null);
  const [matchSearch,setMatchSearch]=useState("");
  const [matchFilter,setMatchFilter]=useState("all");
  const [manageLoading,setManageLoading]=useState(false);
  const [manageError,setManageError]=useState("");
  const [manageNotice,setManageNotice]=useState("");
  const [busyMatch,setBusyMatch]=useState<string|null>(null);\n  const [editMatch,setEditMatch]=useState<Match|null>(null);\n  const [editGames,setEditGames]=useState<{game_number:number;winner_id:string;player_one_round_score:number|null;player_two_round_score:number|null}[]>([]);
  const isOwner=role==="owner";

  useEffect(()=>{if(typeof window!=="undefined"&&new URLSearchParams(window.location.search).get("section")==="match")setTab("record")},[]);
  useEffect(()=>{
    let alive=true;
    async function load(){
      if(!supabase){setLoading(false);setDataError("Database connection is unavailable.");return;}
      const [p,f,m,r]=await Promise.all([
        supabase.rpc("admin_list_players"),
        supabase.from("kombat_fighters").select("id,name,enabled,sort_order").order("sort_order",{ascending:true}),
        supabase.from("kombat_matches").select("id,player_one_id,player_two_id,fighter_one_id,fighter_two_id,player_one_score,player_two_score,match_type,published_at,played_at,created_at,voided_at").not("published_at","is",null).is("voided_at",null).order("published_at",{ascending:false}).limit(8),
        supabase.from("kombat_ratings").select("player_id,ranked_wins,ranked_losses")
      ]);
      if(!alive)return;
      if(!p.error)setPlayers((p.data||[]) as Player[]);
      if(f.error)setDataError("Kombat fighter roster could not be loaded.");else setFighters((f.data||[]) as Fighter[]);
      if(m.error){setDataError("Kombat match records could not be loaded.");setMatches([]);}else setMatches((m.data||[]) as Match[]);
      const ratingRows=(r.data||[]) as {player_id:string;ranked_wins:number;ranked_losses:number}[];
      setRankedPlayers(r.error?null:ratingRows.filter(x=>(x.ranked_wins||0)+(x.ranked_losses||0)>0).length);
      setRankedCount(r.error?null:ratingRows.reduce((n,x)=>n+(x.ranked_wins||0)+(x.ranked_losses||0),0));
      setMatchCount(m.error?null:(m.count??(m.data||[]).length));
      const ids=[...new Set((m.data||[]).flatMap((x:any)=>[x.player_one_id,x.player_two_id]).filter(Boolean))];
      const fids=[...new Set((m.data||[]).flatMap((x:any)=>[x.fighter_one_id,x.fighter_two_id]).filter(Boolean))];
      const [pn,fn]=await Promise.all([
        ids.length?supabase.from("players").select("id,username").in("id",ids):Promise.resolve({data:[],error:null}),
        fids.length?supabase.from("kombat_fighters").select("id,name").in("id",fids):Promise.resolve({data:[],error:null})
      ]);
      if(!alive)return;
      setPlayerNames(Object.fromEntries((pn.data||[]).map((x:any)=>[x.id,x.username])));
      setFighterNames(Object.fromEntries((fn.data||[]).map((x:any)=>[x.id,x.name])));
      setLoading(false);
    }
    void load();return()=>{alive=false};
  },[]);

  async function loadManageMatches(){
    if(!supabase){setManageError("Database connection is unavailable.");return;}
    setManageLoading(true);setManageError("");setManageNotice("");
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token){setManageError("Please sign in again.");return;}
      const response=await fetch("/api/kombat/matches/manage",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||"Match history could not be loaded.");
      const rows=(body.matches||[]) as Match[];
      setMatches(rows);
      const pids=[...new Set(rows.flatMap(m=>[m.player_one_id,m.player_two_id]).filter(Boolean))];
      const fids=[...new Set(rows.flatMap(m=>[m.fighter_one_id,m.fighter_two_id]).filter(Boolean))];
      const [pn,fn]=await Promise.all([
        pids.length?supabase.from("players").select("id,username").in("id",pids):Promise.resolve({data:[],error:null}),
        fids.length?supabase.from("kombat_fighters").select("id,name").in("id",fids):Promise.resolve({data:[],error:null})
      ]);
      if(pn.error)throw pn.error;
      if(fn.error)throw fn.error;
      setPlayerNames(Object.fromEntries((pn.data||[]).map((x:any)=>[x.id,x.username])));
      setFighterNames(Object.fromEntries((fn.data||[]).map((x:any)=>[x.id,x.name])));
    }catch(e){setManageError(e instanceof Error?e.message:"Unable to load Kombat match history.");}
    finally{setManageLoading(false);}
  }
  async function openEditMatch(match:Match){
    if(!supabase)return;
    setManageError("");setManageNotice("");
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token)throw new Error("Please sign in again.");
      const response=await fetch("/api/kombat/matches/manage",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
      const body=await response.json();if(!response.ok)throw new Error(body.error||"Match details could not be loaded.");
      const full=(body.matches||[]).find((m:Match)=>m.id===match.id) as Match|undefined;
      if(!full)throw new Error("Match was not found in the current history.");
      const games=(full.games||[]).sort((a:any,b:any)=>a.game_number-b.game_number).map((g:any)=>({game_number:g.game_number,winner_id:g.winner_id,player_one_round_score:g.player_one_round_score??null,player_two_round_score:g.player_two_round_score??null}));
      if(!games.length)throw new Error("No game-by-game results were found for this match.");
      setEditMatch(full);setEditGames(games);
    }catch(e){setManageError(e instanceof Error?e.message:"Could not open match editor.");}
  }
  async function saveEditedMatch(){
    if(!supabase||!editMatch)return;
    const reason=window.prompt("Reason for correcting this published match:");
    if(!reason||reason.trim().length<3){setManageNotice("Edit cancelled. Enter a reason of at least 3 characters.");return;}
    if(!window.confirm("Save corrected game results and rebuild Kombat ratings?"))return;
    setBusyMatch(editMatch.id);setManageError("");setManageNotice("");
    try{
      const {data:{session}}=await supabase.auth.getSession();if(!session?.access_token)throw new Error("Please sign in again.");
      const response=await fetch("/api/kombat/matches/manage",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({action:"edit",match_id:editMatch.id,reason:reason.trim(),games:editGames})});
      const body=await response.json();if(!response.ok)throw new Error(body.error||"Match correction failed.");
      setEditMatch(null);setManageNotice("Match corrected. Ranked ratings and history were rebuilt.");await loadManageMatches();
    }catch(e){setManageError(e instanceof Error?e.message:"Match correction failed.");}
    finally{setBusyMatch(null);}
  }
  async function manageMatch(action:"void"|"delete",match:Match){
    if(!supabase)return;
    const reason=window.prompt(action==="void"?"Reason for voiding this published match:":"Reason for permanently deleting this draft match:");
    if(!reason||reason.trim().length<3){setManageNotice("Action cancelled. Enter a reason of at least 3 characters.");return;}
    const label=pName(match.player_one_id)+" vs "+pName(match.player_two_id);
    if(action==="delete"&&!window.confirm("Permanently delete this unpublished match? "+label+" This cannot be undone."))return;
    if(action==="void"&&!window.confirm("Void this published match? Its ranked impact will be removed and ratings rebuilt. "+label))return;
    setBusyMatch(match.id);setManageError("");setManageNotice("");
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token)throw new Error("Please sign in again.");
      const response=await fetch("/api/kombat/matches/manage",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({action,match_id:match.id,reason:reason.trim()})});
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||"Match action failed.");
      setManageNotice(action==="void"?"Match voided. Ranked ratings and history were rebuilt.":"Draft match deleted.");
      await loadManageMatches();
    }catch(e){setManageError(e instanceof Error?e.message:"Match action failed.");}
    finally{setBusyMatch(null);}
  }
\n  const nav: {key:Tab;label:string;icon:string}[]=[
    {key:"home",label:"Home",icon:"⌂"},{key:"competition",label:"Competition",icon:"♜"},
    {key:"record",label:"Record",icon:"＋"},{key:"players",label:"Players",icon:"♧"},{key:"me",label:"Me",icon:"○"}
  ];
  const go=(next:Panel)=>{setPanel(next);setTab("home");};
  const fmt=(v:string|null)=>v?new Date(v).toLocaleDateString("en-GB",{day:"2-digit",month:"short"}).toUpperCase():"—";
  const pName=(id:string)=>playerNames[id]||players.find(p=>p.id===id)?.username||"Player";
  const score=(m:Match)=>`${m.player_one_score??"—"} – ${m.player_two_score??"—"}`;

  return <main className="shell kombat-admin-shell">
    <header className="ka-top">
      <Link href="/admin" className="ka-back">←</Link>
      <b>ADMIN DESK</b><span className="ka-owner">{role.toUpperCase()}</span>
    </header>
    <div className="ka-game-switch">
      <Link href="/admin">BILLIARDS</Link><span className="selected">KOMBAT</span><span className="unavailable" title="FIFA admin workspace is not part of this implementation">FIFA</span>
    </div>
    <div className="ka-content">
      {tab==="home"&&panel==="home"&&<section>
        <div className="ka-eyebrow">CONTROL ROOM · KOMBAT</div><h1>KOMBAT <em>DESK</em></h1>
        <button className="ka-primary" onClick={()=>setTab("record")}>＋ RECORD KOMBAT MATCH</button>
        <div className="ka-shortcuts"><button onClick={()=>go("fighters")}>MANAGE FIGHTERS</button><Link href="/kombat/hall-of-fame">CROWN SATURDAY CHAMPION</Link></div>

        <section className="ka-pot-card">
          <div className="ka-pot-head"><span>KOMBAT POT · THIS WEEK</span><b>LIVE</b></div>
          <div className="ka-pot-value">Not connected</div>
          <div className="ka-pot-foot"><span>{rankedCount===null?"—":rankedCount+" ranked games"} · contribution rules pending</span><strong>WEEKLY FINAL</strong></div>
        </section>

        <section className="ka-pot-settings">
          <div className="ka-pot-head"><span>KOMBAT POT MODE</span><b className="owner-only">OWNER ONLY</b></div>
          <p>Changes what everyone sees on the Kombat pages.</p>
          <div className="ka-segments">{(["live","fixed","soon"] as PotMode[]).map(v=><button key={v} disabled={!isOwner} className={potMode===v?"active":""} onClick={()=>setPotMode(v)}>{v.toUpperCase()}</button>)}</div>
          <small>Live: shows the money gathered from ranked matches. Fixed: shows a prize you set. Soon: shows “Coming soon”.</small>
          {potMode==="fixed"&&<label className="ka-prize">FIXED PRIZE (₦) · USED IN FIXED MODE<input value={fixedPrize} onChange={e=>setFixedPrize(e.target.value.replace(/[^0-9]/g,""))} placeholder="Enter fixed prize" inputMode="numeric" disabled={!isOwner}/></label>}
          <button className="ka-save-pot" disabled> SAVE POT MODE </button>
          <small className="ka-disabled-note">{isOwner?"Pot settings are display-only until the verified Kombat Pot settings table and owner-only save action are connected.":"Only the owner can change Kombat Pot mode."}</small>
        </section>

        <div className="ka-stats"><article><strong>{loading?"—":rankedPlayers??"—"}</strong><small>RANKED PLAYERS</small></article><article><strong>{loading?"—":rankedCount??"—"}</strong><small>RANKED MATCHES</small></article><article><strong>{loading?"—":matches.filter(m=>m.match_type==="casual").length}</strong><small>CASUAL*</small></article></div>
        <section className="ka-manage">
          <h2>MANAGE KOMBAT</h2>
          <button onClick={()=>go("matches")}><i>≡</i><span><b>Kombat matches</b><small>Find, edit or void results</small></span><em>›</em></button>
          <button onClick={()=>go("fighters")}><i>♧</i><span><b>Fighter roster</b><small>Add, hide and reorder fighters</small></span><em>›</em></button>
          <button onClick={()=>go("settings")}><i>⬡</i><span><b>Kombat settings</b><small>₦ per match, tier bands, final spots</small></span><label>OWNER ONLY</label><em>›</em></button>
          <button onClick={()=>go("snapshots")}><i>▦</i><span><b>Weekly snapshots</b><small>Frozen weeks and champions</small></span><em>›</em></button>
        </section>
        <section className="ka-recent">
          <header><h2>RECENT MATCHES</h2><button onClick={()=>go("matches")}>Manage all →</button></header>
          {loading?<p className="ka-empty">Loading published Kombat matches…</p>:matches.length===0?<p className="ka-empty">No published Kombat matches yet. Recent results will appear here after real matches are published.</p>:matches.slice(0,3).map(m=><article key={m.id}>
            <span className="ka-fighter-badge">{(fighterNames[m.fighter_one_id||""]||"MK").slice(0,2).toUpperCase()}</span>
            <div className="ka-match-copy"><b>{pName(m.player_one_id)} <small>vs</small> {pName(m.player_two_id)}</b><small>{fighterNames[m.fighter_one_id||""]||"Fighter"} · {fighterNames[m.fighter_two_id||""]||"Fighter"}</small><label className={m.match_type==="casual"?"casual":""}>{(m.match_type||"ranked").toUpperCase()}</label></div>
            <strong className="ka-score">{score(m)}</strong>
            <button className="ka-edit" title="Open match history" onClick={()=>{setEditingMatch(m.id);go("matches")}}>↗</button>
          </article>)}
          <p className="ka-note">*Casual count shown here is from the latest loaded match records. Open match management for the full history.</p>
          {dataError&&<p className="ka-error">{dataError}</p>}
        </section>
      </section>}

      {editMatch&&<div className="ka-edit-overlay"><section className="ka-edit-modal"><button className="ka-back-text" onClick={()=>setEditMatch(null)}>← CANCEL EDIT</button><div className="ka-eyebrow">ADMIN CORRECTION</div><h2>EDIT <em>RESULT</em></h2><p className="ka-muted">{pName(editMatch.player_one_id)} vs {pName(editMatch.player_two_id)} · {editMatch.match_format?.toUpperCase()}</p>{editGames.map((g,i)=><div className="ka-edit-game" key={g.game_number}><b>GAME {g.game_number}</b><select aria-label={"Game "+g.game_number+" winner"} value={g.winner_id} onChange={e=>setEditGames(prev=>prev.map((x,j)=>j===i?{...x,winner_id:e.target.value}:x))}><option value={editMatch.player_one_id}>{pName(editMatch.player_one_id)} won</option><option value={editMatch.player_two_id}>{pName(editMatch.player_two_id)} won</option></select><div><label>Score P1<input type="number" min="0" value={g.player_one_round_score??""} onChange={e=>setEditGames(prev=>prev.map((x,j)=>j===i?{...x,player_one_round_score:e.target.value===""?null:Number(e.target.value)}:x))}/></label><label>Score P2<input type="number" min="0" value={g.player_two_round_score??""} onChange={e=>setEditGames(prev=>prev.map((x,j)=>j===i?{...x,player_two_round_score:e.target.value===""?null:Number(e.target.value)}:x))}/></label></div></div>)}<button className="ka-primary" disabled={busyMatch===editMatch.id} onClick={()=>void saveEditedMatch()}>{busyMatch===editMatch.id?"SAVING…":"SAVE CORRECTION & REBUILD RATINGS"}</button></section></div>}{tab==="home"&&panel==="matches"&&<section><button className="ka-back-text" onClick={()=>setPanel("home")}>← KOMBAT DESK</button><div className="ka-eyebrow">KOMBAT ADMIN</div><h1>MATCH <em>MANAGEMENT</em></h1><p className="ka-muted">Search all Kombat records. Published matches are voided with an audit reason; only unpublished drafts can be permanently deleted. To correct a published result, void it and record the corrected match.</p><button className="ka-primary" onClick={()=>{setTab("record");setPanel("home")}}>＋ RECORD / CORRECT MATCH</button><div className="ka-match-tools"><input aria-label="Search matches" value={matchSearch} onChange={e=>setMatchSearch(e.target.value)} placeholder="Search player or match ID…"/><select aria-label="Filter match status" value={matchFilter} onChange={e=>setMatchFilter(e.target.value)}><option value="all">All records</option><option value="published">Published</option><option value="draft">Drafts</option><option value="voided">Voided</option></select><button onClick={()=>void loadManageMatches()} disabled={manageLoading}>{manageLoading?"Loading…":"Refresh"}</button></div>{manageError&&<p className="ka-error">{manageError}</p>}{manageNotice&&<p className="ka-notice">{manageNotice}</p>}{manageLoading?<p className="ka-empty">Loading full Kombat match history…</p>:(()=>{const filtered=matches.filter(m=>{const status=m.voided_at?"voided":m.status|| (m.published_at?"published":"draft");const q=matchSearch.trim().toLowerCase();const hay=[m.id,pName(m.player_one_id),pName(m.player_two_id),fighterNames[m.fighter_one_id||""],fighterNames[m.fighter_two_id||""]].join(" ").toLowerCase();return (matchFilter==="all"||status===matchFilter)&&(!q||hay.includes(q));});return filtered.length?filtered.map(m=>{const status=m.voided_at?"VOIDED":(m.status|| (m.published_at?"published":"draft")).toUpperCase();const published=!!m.published_at||m.status==="published";const voided=!!m.voided_at;const draft=!published;return <article className="ka-match-row ka-managed-match" key={m.id}><div><b>{pName(m.player_one_id)} vs {pName(m.player_two_id)}</b><small>{fmt(m.published_at||m.played_at||m.created_at)} · {(m.match_type||"ranked").toUpperCase()} · {m.match_format||"series"}</small><small className="ka-match-id">{m.id}</small><label className={voided?"voided":published?"published":"draft"}>{status}</label></div><strong>{score(m)}</strong><Link href={"/kombat/matches/"+m.id}>VIEW</Link><div className="ka-match-actions">{!voided&&published&&<><button disabled={busyMatch===m.id} onClick={()=>void openEditMatch(m)}>EDIT RESULT</button><button disabled={busyMatch===m.id} onClick={()=>void manageMatch("void",m)}>{busyMatch===m.id?"Working…":"VOID MATCH"}</button></>}{draft&&<button className="danger" disabled={busyMatch===m.id} onClick={()=>void manageMatch("delete",m)}>{busyMatch===m.id?"Working…":"DELETE DRAFT"}</button>}</div></article>}):<p className="ka-empty">No matches match this search or filter.</p>})()}</section>}
      {tab==="home"&&panel==="fighters"&&<section><button className="ka-back-text" onClick={()=>setPanel("home")}>← KOMBAT DESK</button><div className="ka-eyebrow">KOMBAT ROSTER</div><h1>MANAGE <em>FIGHTERS</em></h1><p className="ka-muted">Fighter records are loaded from the Kombat roster. Add, hide and reorder controls require a verified roster-management mutation.</p>{fighters.map(f=><article className="ka-fighter-row" key={f.id}><span>{f.name.slice(0,2).toUpperCase()}</span><b>{f.name}</b><small>{f.enabled?"ENABLED":"HIDDEN"}</small></article>)}{!loading&&!fighters.length&&<p className="ka-empty">No fighter records found.</p>}</section>}
      {tab==="home"&&panel==="settings"&&<section><button className="ka-back-text" onClick={()=>setPanel("home")}>← KOMBAT DESK</button><div className="ka-eyebrow">OWNER CONTROLS</div><h1>KOMBAT <em>SETTINGS</em></h1><p className="ka-muted">Settings shown here are reserved for the owner. The save workflow is not connected until the Kombat settings schema and server-side authorization are verified.</p><div className="ka-setting-line"><b>₦ per ranked match</b><small>Not connected</small></div><div className="ka-setting-line"><b>Rating tier bands</b><small>Not connected</small></div><div className="ka-setting-line"><b>Final spots</b><small>Not connected</small></div></section>}
      {tab==="home"&&panel==="snapshots"&&<section><button className="ka-back-text" onClick={()=>setPanel("home")}>← KOMBAT DESK</button><div className="ka-eyebrow">WEEKLY ARCHIVE</div><h1>WEEKLY <em>SNAPSHOTS</em></h1><p className="ka-muted">Frozen weekly rankings and champions will appear here once the Kombat snapshot table and finalization workflow are connected.</p><Link className="ka-nav-link" href="/kombat/leaderboard">View current Kombat leaderboard →</Link></section>}

      {tab==="competition"&&<section><div className="ka-eyebrow">KOMBAT COMPETITION</div><h1>COMPETITION</h1><div className="ka-manage"><Link href="/kombat/leaderboard">Leaderboard <em>›</em></Link><Link href="/kombat/characters">Character Arena <em>›</em></Link><Link href="/kombat/coming-soon/matches">Match History <em>›</em></Link><Link href="/kombat/rivalries">Rivalries <em>›</em></Link><Link href="/kombat/hall-of-fame">Hall of Fame <em>›</em></Link></div></section>}
      {tab==="record"&&<section><div className="ka-eyebrow">ADMIN ACTION · KOMBAT ONLY</div><KombatMatchRecorderPreview players={players} onBack={()=>{setTab("home");setPanel("home")}}/></section>}
      {tab==="players"&&<section><div className="ka-eyebrow">ROSTER DIRECTORY</div><h1>PLAYERS & <em>FIGHTERS</em></h1><h2>REGISTERED PLAYERS · {players.length}</h2><div className="ka-directory">{players.map(p=><article key={p.id}><b>@{p.username}</b><small>{p.full_name} · {p.player_code}</small></article>)}</div><h2>KOMBAT FIGHTER ROSTER · {fighters.length}</h2><div className="ka-directory">{fighters.map(f=><article key={f.id}><b>{f.name}</b><small>{f.enabled?"Enabled":"Hidden"}</small></article>)}</div></section>}
      {tab==="me"&&<section><div className="ka-eyebrow">ADMIN ACCOUNT</div><h1>YOUR <em>ACCESS</em></h1><div className="ka-account"><small>SIGNED IN AS</small><b>{email||"Staff account"}</b><small>PERMISSION</small><b>{role}</b></div><button className="ka-logout" onClick={onLogout}>Log out</button></section>}
    </div>
    <nav className="ka-bottom" aria-label="Kombat admin navigation">{nav.map(n=><button key={n.key} className={tab===n.key?"active "+(n.key==="record"?"record":""):""} onClick={()=>{setTab(n.key);if(n.key==="home")setPanel("home")}}><span>{n.icon}</span><small>{n.label}</small></button>)}</nav>
    <style jsx>{`
      .kombat-admin-shell{min-height:100vh;background:#0a090a;color:#f4f0e9;padding:0 0 100px;max-width:760px;margin:0 auto;border-left:1px solid #2a2525;border-right:1px solid #2a2525}
      .ka-top{height:62px;padding:0 16px;display:flex;align-items:center;gap:10px;border-bottom:1px solid #30272a;background:#100e0f}.ka-top>b{font:900 16px "Barlow Condensed",sans-serif}.ka-back{display:grid;place-items:center;width:38px;height:38px;border:1px solid #443537;color:#fff;text-decoration:none}.ka-owner{margin-left:auto;padding:4px 7px;border:1px solid #66542b;color:#f2d45b;font:800 8px monospace;letter-spacing:.15em}
      .ka-game-switch{display:grid;grid-template-columns:repeat(3,1fr);margin:12px 16px 17px;border:1px solid #443235;background:#110e0f}.ka-game-switch>*{display:grid;place-items:center;min-height:42px;color:#c9bfc0;text-decoration:none;font:900 12px "Barlow Condensed",sans-serif}.ka-game-switch .selected{background:#e5372e;color:#fff;clip-path:polygon(8px 0,100% 0,100% 100%,0 100%,0 8px)}.ka-game-switch .unavailable{opacity:.55}
      .ka-content{padding:0 16px 30px}.ka-eyebrow{font:900 9px monospace;letter-spacing:.16em;color:#ed6a61}.ka-content h1{font:italic 900 clamp(34px,9vw,42px)/.98 "Barlow Condensed",sans-serif;letter-spacing:-.03em;margin:8px 0 14px}.ka-content h1 em{font-style:italic;color:#f05a50}.ka-content h2{font:900 21px "Barlow Condensed",sans-serif;margin:0;color:#f4f0e9}.ka-muted{font-size:12px;line-height:1.55;color:#b8acad}
      .ka-primary{width:100%;min-height:54px;border:0;background:#e8332a;color:white;font:900 18px "Barlow Condensed",sans-serif;letter-spacing:.06em;clip-path:polygon(0 0,100% 0,100% 85%,calc(100% - 12px) 100%,0 100%);margin-bottom:9px}
      .ka-shortcuts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}.ka-shortcuts button,.ka-shortcuts a{min-height:46px;display:grid;place-items:center;padding:6px;text-align:center;text-decoration:none;background:#171213;border:1px solid #4b3b3e;color:#fff;font:900 11px "Barlow Condensed",sans-serif;letter-spacing:.06em}.ka-shortcuts a{border-color:#88702b;color:#f2d45b}
      .ka-pot-card,.ka-pot-settings,.ka-stats,.ka-manage,.ka-recent{margin-top:12px;border:1px solid #403236;background:linear-gradient(160deg,#171112,#100d0e);padding:12px;clip-path:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,12px 100%,0 calc(100% - 12px))}
      .ka-pot-head{display:flex;align-items:center;justify-content:space-between;font:500 9px monospace;letter-spacing:.13em;color:#d6c9cb}.ka-pot-head>b{background:#e5372e;color:#fff;padding:3px 6px;font-size:8px}.ka-pot-head .owner-only{background:transparent;border:1px solid #66542b;color:#d9c9a1}
      .ka-pot-value{margin:9px 0 2px;color:#e8c547;font:900 34px "Barlow Condensed",sans-serif}.ka-pot-foot{display:flex;justify-content:space-between;gap:8px;color:#c1b7b8;font-size:10px}.ka-pot-foot strong{font:800 8px monospace;letter-spacing:.1em;color:#e8c547}
      .ka-pot-settings p{font-size:11px;color:#b8acad;margin:8px 0}.ka-segments{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid #453639;padding:3px;gap:3px}.ka-segments button{height:36px;border:0;background:transparent;color:#d4c9ca;font:900 11px "Barlow Condensed",sans-serif}.ka-segments button.active{background:#e5372e;color:#fff}.ka-segments button:disabled{opacity:.5}
      .ka-pot-settings>small{display:block;margin:9px 0;color:#b8acad;font-size:10px;line-height:1.45}.ka-prize{display:grid;gap:7px;margin-top:13px;color:#8f8285;font:500 8px monospace;letter-spacing:.12em}.ka-prize input{height:42px;background:#151112;border:1px solid #49383c;color:#fff;padding:0 12px}.ka-save-pot{width:100%;height:42px;background:#211a1b;border:1px solid #514044;color:#fff;font:900 12px "Barlow Condensed",sans-serif}.ka-save-pot:disabled{opacity:.65}.ka-disabled-note{color:#d5a2a0!important}
      .ka-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;text-align:center}.ka-stats article{display:grid;gap:2px}.ka-stats strong{font:900 25px "Barlow Condensed",sans-serif;color:#fff}.ka-stats article:nth-child(3) strong{color:#e8c547}.ka-stats small{font:500 7px monospace;letter-spacing:.1em;color:#b8acad}
      .ka-manage{padding:0}.ka-manage h2{padding:12px;border-bottom:1px solid #3b2e31}.ka-manage>button,.ka-manage>a{width:100%;min-height:64px;display:flex;align-items:center;gap:10px;padding:9px 11px;border:0;border-bottom:1px solid #382d30;background:transparent;color:#fff;text-align:left;text-decoration:none}.ka-manage>button:last-child,.ka-manage>a:last-child{border-bottom:0}.ka-manage i{width:37px;height:37px;display:grid;place-items:center;border:1px solid #49383c;color:#f05a50;font-style:normal;font-size:17px}.ka-manage span{min-width:0;flex:1;display:grid;gap:3px}.ka-manage span b{font-size:12px}.ka-manage span small{color:#b8acad;font-size:10px}.ka-manage em{margin-left:auto;color:#fff;font-style:normal}.ka-manage label{font:700 7px monospace;color:#e8c547;border:1px solid #66542b;padding:4px}
      .ka-recent{padding:11px}.ka-recent header{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}.ka-recent header button{border:0;background:none;color:#f05a50;font-weight:800;font-size:10px}.ka-recent article{display:flex;align-items:center;gap:8px;min-height:66px;border-bottom:1px solid #35292c}.ka-fighter-badge,.ka-fighter-row>span{width:29px;height:29px;flex:none;display:grid;place-items:center;background:linear-gradient(135deg,#a77c1d,#33230b);color:white;font:900 13px "Barlow Condensed",sans-serif}.ka-match-copy{min-width:0;flex:1;display:grid;gap:3px}.ka-match-copy>b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}.ka-match-copy>b small{color:#b8acad;font-weight:400}.ka-match-copy>small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#9d9093;font:500 7px monospace;letter-spacing:.08em}.ka-match-copy label{width:max-content;background:#e5372e;color:#fff;padding:2px 5px;font:800 7px monospace}.ka-match-copy label.casual{background:#2d292a;color:#c8bfc0}.ka-score{font:900 17px "Barlow Condensed",sans-serif;white-space:nowrap}.ka-edit{width:30px;height:30px;border:1px solid #49383c;background:#151112;color:#fff}.ka-note,.ka-empty{font-size:10px;color:#b8acad;line-height:1.45}.ka-error{font-size:10px;color:#ff8b82}
      .ka-match-tools{display:grid;grid-template-columns:1fr 130px 70px;gap:7px;margin:12px 0}.ka-match-tools input,.ka-match-tools select{min-width:0;height:40px;background:#171213;border:1px solid #49383c;color:#fff;padding:0 8px;font-size:11px}.ka-match-tools button{border:1px solid #5c3c3f;background:#241719;color:#fff;font:800 10px monospace}.ka-notice{border:1px solid #4d663b;padding:10px;color:#c3e5ad;font-size:11px}.ka-match-id{font:8px monospace;overflow-wrap:anywhere}.ka-managed-match{flex-wrap:wrap}.ka-managed-match>div:first-child{flex:1 1 60%;min-width:0}.ka-managed-match label{font:700 8px monospace;letter-spacing:.1em}.ka-managed-match label.published{color:#a9d48c}.ka-managed-match label.voided{color:#e68a83}.ka-managed-match label.draft{color:#e7c65c}.ka-match-actions{flex:1 0 100%;display:flex;gap:8px}.ka-match-actions button{min-height:36px;padding:0 12px;border:1px solid #6a4648;background:#251719;color:#fff;font:800 10px monospace}.ka-match-actions button.danger{border-color:#9c3d37;background:#401c1a;color:#ffb0a9}.ka-match-actions button:disabled{opacity:.5}
      .ka-edit-overlay{position:fixed;inset:0;z-index:10000;background:#080606ed;display:grid;place-items:center;padding:18px;overflow:auto}.ka-edit-modal{width:min(100%,520px);max-height:90vh;overflow:auto;border:1px solid #684347;background:#120e0f;padding:18px}.ka-edit-modal h2{font-size:25px;margin:8px 0}.ka-edit-game{display:grid;gap:9px;padding:12px 0;border-bottom:1px solid #38282b}.ka-edit-game>div{display:grid;grid-template-columns:1fr 1fr;gap:8px}.ka-edit-game label{display:grid;gap:5px;color:#b8acad;font:800 9px monospace}.ka-edit-game input,.ka-edit-game select{min-width:0;width:100%;height:38px;background:#1a1415;color:#fff;border:1px solid #49383c;padding:7px}.ka-back-text{border:0;background:none;color:#f06b62;font:900 11px monospace;margin-bottom:20px;padding:0}.ka-match-row,.ka-fighter-row,.ka-setting-line,.ka-directory article{display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid #392d30}.ka-match-row>div{min-width:0;flex:1;display:grid;gap:4px}.ka-match-row small,.ka-directory small{color:#b8acad;font-size:10px}.ka-match-row>a,.ka-nav-link{color:#f06b62;text-decoration:none;font:800 10px monospace}.ka-fighter-row b,.ka-setting-line b,.ka-directory b{flex:1;font-size:12px}.ka-fighter-row small,.ka-setting-line small{font:700 8px monospace;color:#b8acad}.ka-setting-line{justify-content:space-between}.ka-directory{display:grid}.ka-directory article{display:grid;gap:4px}
      .ka-account{display:grid;gap:8px;padding:18px;border:1px solid #48383b;background:#151112;margin:20px 0}.ka-account small{font:800 8px monospace;color:#b99da2}.ka-account b{font-size:14px}.ka-logout{width:100%;padding:14px;background:transparent;border:1px solid #75413e;color:#ffaaa5}
      .ka-bottom{position:fixed;z-index:50;bottom:0;left:50%;transform:translateX(-50%);width:min(100%,760px);height:82px;display:grid;grid-template-columns:repeat(5,1fr);background:#100e0f;border-top:1px solid #33282a;padding:6px 7px max(8px,env(safe-area-inset-bottom))}.ka-bottom button{border:0;background:none;color:#a99c9f;display:grid;align-content:center;justify-items:center;gap:3px}.ka-bottom button span{font-size:24px;line-height:1}.ka-bottom button small{font-size:10px}.ka-bottom button.active{color:#f06b62}.ka-bottom button.active.record span{background:#e8322b;color:#fff;width:44px;height:44px;display:grid;place-items:center;clip-path:polygon(20% 0,100% 0,100% 80%,80% 100%,0 100%,0 20%);font-size:27px;margin-top:-20px}
      @media(min-width:760px){.ka-content{padding-left:22px;padding-right:22px}.ka-game-switch{margin-left:22px;margin-right:22px}}
    `}</style>
  </main>;
}
