"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Player = { id: string; username: string; player_number: number; account_status: string; designation: string | null };
type CupEvent = { id: string; event_date: string; starts_at: string; lock_at: string; status: string };
type Payout = { id: string; place: number; amount_ngn: number; status: string; entry_id: string };
type CupQuestion = { id: string; question_key: string; prompt: string; points: number; voided: boolean };
type MatchRecord = { id: string; played_at: string; player_one_id: string; player_two_id: string; player_one_score: number; player_two_score: number; winner_id: string | null };
type Access = { is_active?: boolean; role?: string };

function nextSaturday() {
  const d = new Date();
  const days = (6 - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

export default function PredictionCupAdminPage() {
  const [status,setStatus]=useState<"loading"|"denied"|"ready"|"error">("loading");
  const [players,setPlayers]=useState<Player[]>([]);
  const [events,setEvents]=useState<CupEvent[]>([]);
  const [eventId,setEventId]=useState("");
  const [qualifiers,setQualifiers]=useState(["","","","",""]);
  const [eventDate,setEventDate]=useState(nextSaturday());
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [entryPlayer,setEntryPlayer]=useState("");
  const [paymentRef,setPaymentRef]=useState("");
  const [accessCode,setAccessCode]=useState("");
  const [gameKey,setGameKey]=useState("play_in");
  const [matchId,setMatchId]=useState("");
  const [payouts,setPayouts]=useState<Payout[]>([]);
  const [cupQuestions,setCupQuestions]=useState<CupQuestion[]>([]);\n  const [recentMatches,setRecentMatches]=useState<MatchRecord[]>([]);
  const [role,setRole]=useState("");

  const playerMap=useMemo(()=>new Map(players.map(p=>[p.id,p])),[players]);
  const activePlayers=players.filter(p=>["active","new"].includes(p.account_status)&&p.designation!=="boardman");

  async function reload() {
    if(!supabase)return;
    const [ev,pl]=await Promise.all([
      supabase.from("prediction_cup_events").select("id,event_date,starts_at,lock_at,status").order("event_date",{ascending:false}).limit(20),
      supabase.from("players").select("id,username,player_number,account_status,designation").order("player_number",{ascending:true})
    ]);
    if(ev.error){setNotice(ev.error.message);return;}
    setEvents(ev.data||[]);setPlayers(pl.data||[]);
    const selected=eventId||(ev.data||[])[0]?.id;
    if(selected){setEventId(selected);const pay=await supabase.from("prediction_cup_payouts").select("id,place,amount_ngn,status,entry_id").eq("event_id",selected).order("place");setPayouts(pay.data||[]);}
  }

  useEffect(()=>{
    if(!supabase){setStatus("error");return;}
    let alive=true;
    async function verify(){
      const {data:session,error:sessionError}=await supabase!.auth.getSession();
      if(sessionError){if(alive)setStatus("error");return;}
      if(!session.session?.user){if(alive)setStatus("denied");return;}
      const {data,error}=await supabase!.rpc("get_my_staff_access");
      if(error){if(alive)setStatus("error");return;}
      const access=(Array.isArray(data)?data[0]:data) as Access|null;
      if(!access?.is_active||access.role!=="owner"){if(alive)setStatus("denied");return;}
      if(alive){setRole(access.role||"attendant");setStatus("ready");}
    }
    void verify();
    return()=>{alive=false;};
  },[]);

  useEffect(()=>{if(status==="ready"){void reload();if(supabase)void supabase.from("matches").select("id,played_at,player_one_id,player_two_id,player_one_score,player_two_score,winner_id").order("played_at",{ascending:false}).limit(100).then(({data})=>setRecentMatches(data||[]));}},[status]);
  useEffect(()=>{if(!supabase||!eventId)return;void supabase.from("prediction_cup_questions").select("id,question_key,prompt,points,voided").eq("event_id",eventId).order("created_at").then(({data})=>setCupQuestions(data||[]));void supabase.from("prediction_cup_payouts").select("id,place,amount_ngn,status,entry_id").eq("event_id",eventId).order("place").then(({data})=>setPayouts(data||[]));},[eventId]);

  async function createEvent(){
    if(!supabase)return;
    if(qualifiers.some(x=>!x)||new Set(qualifiers).size!==5){setNotice("Select five different players in Saturday ranking order.");return;}
    setBusy(true);setNotice("");
    const lockAt=new Date(`${eventDate}T19:50:00+01:00`).toISOString();
    const startsAt=new Date(`${eventDate}T20:00:00+01:00`).toISOString();
    const {data,error}=await supabase.rpc("prediction_cup_admin_create_event",{p_event_date:eventDate,p_lock_at:lockAt,p_starts_at:startsAt,p_qualifier_ids:qualifiers});
    setBusy(false);
    if(error){setNotice(error.message);return;}
    setEventId(data);setNotice("Saturday Prediction Cup created. Entry codes can now be issued.");await reload();
  }

  async function verifyPayment(){
    if(!supabase||!eventId||!entryPlayer)return;
    setBusy(true);setNotice("");setAccessCode("");
    const {data,error}=await supabase.rpc("prediction_cup_admin_verify_entry",{p_event_id:eventId,p_player_id:entryPlayer,p_payment_reference:paymentRef||null});
    setBusy(false);
    if(error){setNotice(error.message);return;}
    setAccessCode(String(data));setNotice("Payment recorded. Copy this one-time code and send it privately to the paid player.");setPaymentRef("");
    await reload();
  }

  async function settleGame(){
    if(!supabase||!eventId||!matchId.trim())return;
    setBusy(true);setNotice("");
    const {error}=await supabase.rpc("prediction_cup_admin_settle_game",{p_event_id:eventId,p_game_key:gameKey,p_match_id:matchId.trim()});
    setBusy(false);
    if(error){setNotice(error.message);return;}
    setNotice(`${gameKey.replace("_"," ")} result settled from the official match record.`);setMatchId("");await reload();
  }

  async function voidQuestion(id:string){if(!supabase)return;setBusy(true);const {error}=await supabase.rpc("prediction_cup_admin_void_question",{p_question_id:id});setBusy(false);setNotice(error?error.message:"Question voided. Its points will not count.");if(!error)await reload();}

  async function voidEvent(){if(!supabase||!eventId)return;if(!window.confirm("Void this Prediction Cup event? Pending payouts will be voided."))return;setBusy(true);const {error}=await supabase.rpc("prediction_cup_admin_void_event",{p_event_id:eventId});setBusy(false);setNotice(error?error.message:"Event voided.");if(!error)await reload();}

  async function markPaid(id:string){
    if(!supabase)return;
    setBusy(true);const {error}=await supabase.rpc("prediction_cup_admin_mark_payout_paid",{p_payout_id:id});setBusy(false);
    setNotice(error?error.message:"Payout marked paid. This records payment; it does not transfer funds.");if(!error)await reload();
  }

  if(status!=="ready")return <main className="min-h-screen bg-[#080b0d] p-6 pt-20 text-white"><div className="mx-auto max-w-xl rounded-2xl border border-white/10 p-6"><Link href="/admin" className="text-sm text-[#d7b96e]">← Admin login</Link><h1 className="mt-6 text-2xl font-black">{status==="loading"?"VERIFYING STAFF ACCESS":status==="denied"?"ACCESS REQUIRED":"CONNECTION ERROR"}</h1><p className="mt-3 text-sm text-white/55">This workspace requires the BASE25 owner account because it handles paid entries and prize records.</p></div></main>;

  return <main className="min-h-screen bg-[#080b0d] px-4 pb-20 pt-16 text-[#f4f5f2] sm:px-6">
    <div className="mx-auto max-w-5xl">
      <header className="flex items-center justify-between gap-4 border-b border-white/10 pb-5"><div><Link href="/admin" className="text-xs font-bold uppercase tracking-widest text-[#d7b96e]">← BASE25 Admin</Link><h1 className="mt-2 text-3xl font-black">Prediction Cup Desk</h1><p className="mt-1 text-xs text-white/40">Staff verified · {role}</p></div><Link href="/prediction-cup" className="rounded-xl border border-white/10 px-4 py-3 text-xs font-bold">Player view ↗</Link></header>

      <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
        <h2 className="text-lg font-bold">Create Saturday event</h2><p className="mt-1 text-sm text-white/50">Choose the actual Saturday qualifiers in leaderboard rank order. Predictions lock at 7:50 PM and the tournament starts at 8 PM Abuja time.</p>
        <label className="mt-4 block text-xs font-bold uppercase tracking-wider text-white/45">Saturday date</label><input type="date" value={eventDate} onChange={e=>setEventDate(e.target.value)} className="mt-2 rounded-xl border border-white/10 bg-[#101416] px-4 py-3 text-sm"/>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {qualifiers.map((id,i)=><label key={i} className="block"><span className="mb-2 block text-xs font-bold uppercase tracking-wider text-white/45">Rank #{i+1}</span><select value={id} onChange={e=>setQualifiers(prev=>prev.map((v,j)=>j===i?e.target.value:v))} className="w-full rounded-xl border border-white/10 bg-[#101416] px-3 py-3 text-sm"><option value="">Choose player</option>{activePlayers.filter(p=>!qualifiers.includes(p.id)||p.id===id).map(p=><option key={p.id} value={p.id}>#{p.player_number} · {p.username}</option>)}</select></label>)}
        </div>
        <button disabled={busy} onClick={createEvent} className="mt-5 rounded-xl bg-[#c7a45a] px-5 py-3 text-sm font-black text-black disabled:opacity-50">{busy?"Working…":"Create event + 8 questions"}</button>
      </section>

      <section className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
        <h2 className="text-lg font-bold">Selected event</h2>
        <select value={eventId} onChange={e=>setEventId(e.target.value)} className="mt-3 w-full rounded-xl border border-white/10 bg-[#101416] px-3 py-3 text-sm"><option value="">Select event</option>{events.map(e=><option key={e.id} value={e.id}>{e.event_date} · {e.status} · {e.id.slice(0,8)}</option>)}</select>
        {eventId&&<><p className="mt-2 break-all text-xs text-white/40">Event ID: {eventId}</p><button disabled={busy||events.find(e=>e.id===eventId)?.status==="settled"||events.find(e=>e.id===eventId)?.status==="void"} onClick={voidEvent} className="mt-3 rounded-lg border border-red-400/30 px-3 py-2 text-xs font-bold text-red-300 disabled:opacity-40">Void selected event</button></>}
      </section>

      <section className="mt-5 grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"><h2 className="text-lg font-bold">Verify paid entry</h2><p className="mt-1 text-sm text-white/50">Record ₦500 payment and issue one code for the selected player.</p><select value={entryPlayer} onChange={e=>setEntryPlayer(e.target.value)} className="mt-4 w-full rounded-xl border border-white/10 bg-[#101416] px-3 py-3 text-sm"><option value="">Choose paid player</option>{activePlayers.map(p=><option key={p.id} value={p.id}>#{p.player_number} · {p.username}</option>)}</select><input value={paymentRef} onChange={e=>setPaymentRef(e.target.value)} placeholder="Payment reference (optional)" className="mt-3 w-full rounded-xl border border-white/10 bg-[#101416] px-3 py-3 text-sm"/><button disabled={busy||!eventId||!entryPlayer} onClick={verifyPayment} className="mt-3 w-full rounded-xl bg-[#c7a45a] px-4 py-3 text-sm font-black text-black disabled:opacity-40">Verify payment + generate code</button>{accessCode&&<div className="mt-4 rounded-xl border border-[#c7a45a]/30 bg-black/30 p-4"><p className="text-xs text-[#d7b96e]">One-time access code · send privately</p><p className="mt-2 break-all font-mono text-lg font-black tracking-widest">{accessCode}</p><button onClick={()=>navigator.clipboard?.writeText(accessCode)} className="mt-3 rounded-lg border border-white/15 px-3 py-2 text-xs font-bold">Copy code</button></div>}</div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"><h2 className="text-lg font-bold">Settle official game</h2><p className="mt-1 text-sm text-white/50">Record the match in the normal BASE25 match recorder first. Then select it from the recent official match list.</p><select value={gameKey} onChange={e=>setGameKey(e.target.value)} className="mt-4 w-full rounded-xl border border-white/10 bg-[#101416] px-3 py-3 text-sm"><option value="play_in">Play-In</option><option value="semi_a">Semi-Final A</option><option value="semi_b">Semi-Final B</option><option value="final">Grand Final</option></select><select value={matchId} onChange={e=>setMatchId(e.target.value)} className="mt-3 w-full rounded-xl border border-white/10 bg-[#101416] px-3 py-3 text-sm"><option value="">Choose recorded match</option>{recentMatches.map(m=><option key={m.id} value={m.id}>{new Date(m.played_at).toLocaleString("en-NG")} · {playerMap.get(m.player_one_id)?.username||"Player"} {m.player_one_score}-{m.player_two_score} {playerMap.get(m.player_two_id)?.username||"Player"} · {m.id.slice(0,8)}</option>)}</select><button disabled={busy||!eventId||!matchId.trim()} onClick={settleGame} className="mt-3 w-full rounded-xl bg-[#c7a45a] px-4 py-3 text-sm font-black text-black disabled:opacity-40">Settle from official result</button></div>
      </section>

      <section className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6"><h2 className="text-lg font-bold">Prize payout ledger</h2><p className="mt-1 text-sm text-white/50">50% / 30% / 20% distribution. Mark only after the transfer is actually sent.</p>{payouts.length===0?<p className="mt-4 text-sm text-white/40">Payouts appear after all four official games are settled.</p>:<div className="mt-4 space-y-3">{payouts.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-4"><div><p className="font-bold">Place #{p.place} · ₦{p.amount_ngn.toLocaleString()}</p><p className="mt-1 text-xs text-white/40">{p.status} · entry {p.entry_id.slice(0,8)}</p></div>{p.status==="pending"&&<button disabled={busy} onClick={()=>markPaid(p.id)} className="rounded-lg border border-[#c7a45a]/40 px-3 py-2 text-xs font-bold text-[#d7b96e]">Mark paid</button>}</div>)}</div>}</section>
      <section className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5"><h2 className="text-lg font-bold">Question controls</h2><p className="mt-1 text-sm text-white/50">Void a question if it becomes invalid. It will be excluded from scoring.</p>{cupQuestions.length===0?<p className="mt-3 text-sm text-white/40">Create/select an event to manage its questions.</p>:<div className="mt-4 space-y-2">{cupQuestions.map(q=><div key={q.id} className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3"><div><p className="text-sm font-semibold">{q.prompt}</p><p className="mt-1 text-xs text-white/40">{q.question_key} · {q.points} pts · {q.voided?"voided":"active"}</p></div>{!q.voided&&<button disabled={busy} onClick={()=>voidQuestion(q.id)} className="shrink-0 rounded-lg border border-red-400/30 px-3 py-2 text-xs font-bold text-red-300">Void</button>}</div>)}</div>}</section>
      {notice&&<p className="mt-5 rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm text-white/70">{notice}</p>}
    </div>
  </main>;
}
