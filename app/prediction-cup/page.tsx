"use client";

import { useEffect, useMemo, useState } from "react";
import SiteNavigation from "@/components/SiteNavigation";
import { supabase } from "@/lib/supabase";

type CupEvent = { id: string; event_date: string; starts_at: string; lock_at: string; status: string; entry_fee_ngn: number };
type CupQuestion = { id: string; question_key: string; game_key: string; prompt: string; answer_type: "winner" | "score"; points: number; correct_answer: string | null; voided: boolean };
type Player = { id: string; username: string; player_number: number };
type Qualifier = { rank_position: number; player_id: string };
type Entry = { id: string; submitted_at: string | null; redeemed_at: string | null };
type Game = { game_key: string; player_one_id: string | null; player_two_id: string | null; winner_id: string | null; score_text: string | null; settled_at: string | null };
type BoardRow = { player_id: string; username: string; player_number: number; submitted: boolean; points: number | null; place: number | null };

const scoreOptions = ["2-0", "2-1"];
const gameLabels: Record<string, string> = { play_in: "Play-In", semi_a: "Semi-Final A", semi_b: "Semi-Final B", final: "Grand Final" };

export default function PredictionCupPage() {
  const [events, setEvents] = useState<CupEvent[]>([]);
  const [eventId, setEventId] = useState("");
  const [questions, setQuestions] = useState<CupQuestion[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [qualifiers, setQualifiers] = useState<Qualifier[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [leaderboard, setLeaderboard] = useState<BoardRow[]>([]);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [userId, setUserId] = useState("");

  const activeEvent = events.find(e => e.id === eventId) || events[0] || null;
  const playerMap = useMemo(() => new Map(players.map(p => [p.id, p])), [players]);
  const qualifierMap = useMemo(() => new Map(qualifiers.map(q => [q.rank_position, q.player_id])), [qualifiers]);
  const lockPassed = activeEvent ? Date.now() >= new Date(activeEvent.lock_at).getTime() : true;

  useEffect(() => {
    if (!supabase) { setMessage("Supabase connection is not configured."); return; }
    let alive = true;
    async function load() {
      const [ev, pl, auth] = await Promise.all([
        supabase!.from("prediction_cup_events").select("id,event_date,starts_at,lock_at,status,entry_fee_ngn").order("event_date", { ascending: false }).limit(10),
        supabase!.from("players").select("id,username,player_number").order("player_number", { ascending: true }),
        supabase!.auth.getUser()
      ]);
      if (!alive) return;
      if (ev.error) { setMessage("The next Cup is being prepared. Please check back shortly."); return; }
      setEvents(ev.data || []);
      const chosen = (ev.data || []).find(e => e.status === "open") || (ev.data || [])[0];
      if (chosen) setEventId(chosen.id);
      setPlayers(pl.data || []);
      setUserId(auth.data.user?.id || "");
    }
    void load();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!supabase || !eventId) return;
    let alive = true;
    async function loadEvent() {
      const [q, quals, gs] = await Promise.all([
        supabase!.from("prediction_cup_questions").select("id,question_key,game_key,prompt,answer_type,points,correct_answer,voided").eq("event_id", eventId).order("created_at"),
        supabase!.from("prediction_cup_qualifiers").select("rank_position,player_id").eq("event_id", eventId).order("rank_position"),
        supabase!.from("prediction_cup_games").select("game_key,player_one_id,player_two_id,winner_id,score_text,settled_at").eq("event_id", eventId)
      ]);
      if (!alive) return;
      setQuestions(q.data || []);
      setQualifiers(quals.data || []);
      setGames(gs.data || []);
      const { data: board } = await supabase!.rpc("prediction_cup_get_leaderboard", { p_event_id: eventId });
      if (alive) setLeaderboard(board || []);
      if (userId) {
        const { data } = await supabase!.from("prediction_cup_entries").select("id,submitted_at,redeemed_at").eq("event_id", eventId).eq("user_id", userId).maybeSingle();
        if (alive) setEntry(data || null);
      } else setEntry(null);
    }
    void loadEvent();
    return () => { alive = false; };
  }, [eventId, userId]);

  useEffect(() => {
    if (!supabase || !entry) return;
    let alive = true;
    void supabase.from("prediction_cup_answers").select("question_id,answer").eq("entry_id", entry.id).then(({ data }) => {
      if (alive && data) setAnswers(Object.fromEntries(data.map(a => [a.question_id, a.answer])));
    });
    return () => { alive = false; };
  }, [entry?.id]);

  function choicesFor(question: CupQuestion) {
    const ranks = question.game_key === "play_in" ? [4, 5] : question.game_key === "semi_a" ? [1, 4, 5] : question.game_key === "semi_b" ? [2, 3] : [1, 2, 3, 4, 5];
    return ranks.map(rank => qualifierMap.get(rank)).filter((id): id is string => !!id).map(id => ({ id, label: playerMap.get(id)?.username || playerMap.get(id)?.player_number?.toString() || "Player" }));
  }

  async function redeem() {
    if (!supabase || !activeEvent || !code.trim()) return;
    setBusy(true); setMessage("");
    const { error } = await supabase.rpc("prediction_cup_redeem_code", { p_event_id: activeEvent.id, p_code: code.trim() });
    setBusy(false);
    if (error) { setMessage(error.message); return; }
    setCode(""); setMessage("Entry code accepted. Your prediction entry is active.");
    const { data } = await supabase.from("prediction_cup_entries").select("id,submitted_at,redeemed_at").eq("event_id", activeEvent.id).eq("user_id", userId).maybeSingle();
    setEntry(data || null);
  }

  async function submit() {
    if (!supabase || !activeEvent) return;
    const payload = questions.map(q => ({ question_key: q.question_key, answer: answers[q.id] || "" }));
    setBusy(true); setMessage("");
    const { error } = await supabase.rpc("prediction_cup_submit_answers", { p_event_id: activeEvent.id, p_answers: payload });
    setBusy(false);
    if (error) { setMessage(error.message); return; }
    setEntry(entry ? { ...entry, submitted_at: new Date().toISOString() } : entry);
    setMessage("Predictions saved. You can edit them until the lock time.");
  }

  const answeredCount = questions.filter(q => !q.voided && !!answers[q.id]).length;
  const liveQuestionCount = questions.filter(q => !q.voided).length || 8;
  const settled = activeEvent?.status === "settled";
  const playerName = (id: string | null) => id ? (playerMap.get(id)?.username || "Player") : "TBD";
  const game = (key: string) => games.find(g => g.game_key === key);

  return (
    <>
      <SiteNavigation />
      <main className="min-h-screen bg-[#07090b] px-3 pb-28 pt-20 text-[#f5f5f0] sm:px-6 sm:pt-24">
        <div className="mx-auto max-w-6xl">
          <header className="relative overflow-hidden rounded-[28px] border border-[#d6b66a]/25 bg-[radial-gradient(ellipse_at_top_right,rgba(214,182,106,.18),transparent_48%),linear-gradient(135deg,#191811,#101315_55%,#090b0d)] p-5 sm:p-8">
            <div className="absolute right-4 top-4 rounded-full border border-[#d6b66a]/30 bg-black/30 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-[#e0c77f]">Official · Saturday</div>
            <div className="max-w-3xl pt-8 sm:pt-2">
              <p className="text-[10px] font-black uppercase tracking-[.28em] text-[#d6b66a]">BASE25 PRO / Prediction Cup</p>
              <h1 className="mt-3 text-4xl font-black leading-[.98] tracking-tight sm:text-6xl">Call the bracket.<br/><span className="text-[#d6b66a]">Take the crown.</span></h1>
              <p className="mt-4 max-w-xl text-sm leading-6 text-white/60 sm:text-base">Predict Saturday’s official five-player tournament. Your picks score from recorded match results — no guesswork, no manual scoring.</p>
              <div className="mt-5 flex flex-wrap gap-2"><span className="rounded-full border border-white/10 bg-black/30 px-3 py-2 text-xs font-bold">8 picks</span><span className="rounded-full border border-white/10 bg-black/30 px-3 py-2 text-xs font-bold">100 points</span><span className="rounded-full border border-white/10 bg-black/30 px-3 py-2 text-xs font-bold">Top 3 paid</span></div>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:absolute sm:bottom-8 sm:right-8 sm:mt-0 sm:w-64">
              <div className="rounded-2xl border border-white/10 bg-black/35 p-4"><p className="text-[10px] font-bold uppercase tracking-widest text-white/45">Entry</p><p className="mt-1 text-2xl font-black text-[#e2c679]">₦{activeEvent?.entry_fee_ngn.toLocaleString() || "500"}</p></div>
              <div className="rounded-2xl border border-white/10 bg-black/35 p-4"><p className="text-[10px] font-bold uppercase tracking-widest text-white/45">Prize split</p><p className="mt-1 text-lg font-black">50 · 30 · 20</p></div>
            </div>
          </header>

          {activeEvent ? <section className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
            <div className="rounded-2xl border border-white/10 bg-[#111416] p-4 sm:p-5"><div className="flex items-center gap-2"><span className={"h-2 w-2 rounded-full "+(activeEvent.status==="open"&&!lockPassed?"bg-[#b9e36a]":"bg-[#d6b66a]")}></span><p className="text-xs font-black uppercase tracking-widest text-white/65">{settled?"Cup complete":activeEvent.status==="void"?"Cup cancelled":lockPassed?"Predictions locked":"Entries open"}</p></div><h2 className="mt-2 text-xl font-black sm:text-2xl">{new Date(activeEvent.event_date+"T12:00:00").toLocaleDateString("en-NG",{weekday:"long",day:"numeric",month:"long"})}</h2><p className="mt-1 text-xs text-white/45">Lock {new Date(activeEvent.lock_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit"})} · Start {new Date(activeEvent.starts_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit"})} Abuja time</p></div>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#111416] p-4 sm:min-w-52 sm:flex-col sm:items-start sm:justify-center"><div><p className="text-[10px] font-bold uppercase tracking-widest text-white/40">Your picks</p><p className="mt-1 text-2xl font-black">{answeredCount}<span className="text-sm text-white/35"> / {liveQuestionCount}</span></p></div><div className="h-2 w-full overflow-hidden rounded-full bg-white/10 sm:max-w-40"><div className="h-full rounded-full bg-[#d6b66a]" style={{width:(answeredCount/liveQuestionCount*100)+"%"}}/></div></div>
          </section> : <section className="mt-4 rounded-2xl border border-white/10 bg-[#111416] p-5 sm:p-7"><p className="text-[10px] font-black uppercase tracking-[.2em] text-[#d6b66a]">Next event</p><h2 className="mt-2 text-xl font-black">The next Cup is being prepared</h2><p className="mt-2 max-w-xl text-sm leading-6 text-white/50">Saturday’s event and qualifiers will appear here once the BASE25 team opens registration. Check back soon.</p></section>}

          {activeEvent && <section className="mt-4 rounded-2xl border border-white/10 bg-[#101315] p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-[#d6b66a]">The road to the final</p><h2 className="mt-1 text-xl font-black">Saturday bracket</h2></div><span className="rounded-full border border-white/10 px-3 py-1.5 text-[10px] font-bold text-white/45">5 players</span></div>
            {qualifiers.length===0?<div className="mt-4 rounded-xl border border-dashed border-white/15 p-5 text-sm text-white/45">The bracket appears when the five Saturday qualifiers are confirmed.</div>:<div className="mt-5 grid gap-3 md:grid-cols-3">
              <div className="space-y-3"><p className="text-[10px] font-black uppercase tracking-widest text-white/35">Opening round</p>
                <div className="rounded-xl border border-[#d6b66a]/20 bg-black/25 p-4"><p className="text-[10px] font-bold uppercase tracking-widest text-[#d6b66a]">Play-in · #4 vs #5</p><p className="mt-3 text-sm font-bold">{playerName(qualifierMap.get(4)||null)}</p><div className="my-2 border-t border-white/10"/><p className="text-sm font-bold">{playerName(qualifierMap.get(5)||null)}</p>{game("play_in")?.settled_at&&<p className="mt-3 text-xs text-white/45">Result {game("play_in")?.score_text}</p>}</div>
                <div className="rounded-xl border border-white/10 bg-black/20 p-4"><p className="text-[10px] font-bold uppercase tracking-widest text-white/40">Semi A · #1 vs winner</p><p className="mt-3 text-sm font-bold">{playerName(qualifierMap.get(1)||null)}</p><div className="my-2 border-t border-white/10"/><p className="text-sm font-bold">{game("play_in")?.settled_at?playerName(game("play_in")?.winner_id||null):"Play-in winner"}</p>{game("semi_a")?.settled_at&&<p className="mt-3 text-xs text-white/45">Result {game("semi_a")?.score_text}</p>}</div>
              </div>
              <div className="space-y-3"><p className="text-[10px] font-black uppercase tracking-widest text-white/35">Semi-final</p>
                <div className="rounded-xl border border-white/10 bg-black/20 p-4"><p className="text-[10px] font-bold uppercase tracking-widest text-[#d6b66a]">Semi B · #2 vs #3</p><p className="mt-3 text-sm font-bold">{playerName(qualifierMap.get(2)||null)}</p><div className="my-2 border-t border-white/10"/><p className="text-sm font-bold">{playerName(qualifierMap.get(3)||null)}</p>{game("semi_b")?.settled_at&&<p className="mt-3 text-xs text-white/45">Result {game("semi_b")?.score_text}</p>}</div>
                <div className="rounded-xl border border-white/10 bg-black/20 p-4"><p className="text-[10px] font-bold uppercase tracking-widest text-white/40">Grand Final</p><p className="mt-3 text-sm font-bold">{game("semi_a")?.settled_at?playerName(game("semi_a")?.winner_id||null):"Semi A winner"}</p><div className="my-2 border-t border-white/10"/><p className="text-sm font-bold">{game("semi_b")?.settled_at?playerName(game("semi_b")?.winner_id||null):"Semi B winner"}</p>{game("final")?.settled_at&&<p className="mt-3 text-xs text-white/45">Result {game("final")?.score_text}</p>}</div>
              </div>
              <div className="flex flex-col justify-between rounded-xl border border-[#d6b66a]/20 bg-[linear-gradient(160deg,rgba(214,182,106,.09),rgba(0,0,0,.18))] p-4"><div><p className="text-[10px] font-black uppercase tracking-widest text-[#d6b66a]">Champion’s stage</p><h3 className="mt-2 text-2xl font-black">The crown</h3><p className="mt-2 text-xs leading-5 text-white/45">Every official game moves the bracket forward. Your picks score when the result is confirmed.</p></div><div className="mt-6 rounded-lg border border-white/10 bg-black/25 p-3"><p className="text-[10px] uppercase tracking-widest text-white/40">Champion</p><p className="mt-1 text-sm font-black">{game("final")?.settled_at?playerName(game("final")?.winner_id||null):"Awaiting finalists"}</p></div></div>
            </div>}
          </section>}

          {activeEvent && <section className="mt-4 rounded-2xl border border-white/10 bg-[#101315] p-4 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-[#d6b66a]">Step 1 · Confirm your spot</p><h2 className="mt-1 text-xl font-black">Your entry</h2></div><span className="rounded-full border border-white/10 px-3 py-1.5 text-[10px] font-bold text-white/45">₦{activeEvent.entry_fee_ngn.toLocaleString()}</span></div>
            {entry?<div className="mt-4 flex items-center gap-3 rounded-xl border border-[#b9e36a]/20 bg-[#b9e36a]/[.06] p-4"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#b9e36a]/15 text-lg text-[#b9e36a]">✓</span><div><p className="text-sm font-bold text-[#b9e36a]">Entry confirmed</p><p className="mt-1 text-xs text-white/45">{entry.submitted_at?"Your predictions have been submitted.":"Your entry is active. Make your picks below."}</p></div></div>:<div className="mt-4"><p className="text-sm leading-6 text-white/50">Pay BASE25 staff and enter the private one-time code issued after payment verification.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><input value={code} onChange={e=>setCode(e.target.value)} placeholder="Your one-time entry code" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm outline-none focus:border-[#d6b66a]"/><button disabled={busy||!userId} onClick={redeem} className="rounded-xl bg-[#d6b66a] px-5 py-3 text-sm font-black text-black disabled:opacity-40">{busy?"Verifying…":"Unlock entry"}</button></div>{!userId&&<p className="mt-2 text-xs text-white/35">Sign in to your BASE25 player account to redeem a code.</p>}</div>}
          </section>}

          {entry&&activeEvent&&<section className="mt-4 rounded-2xl border border-white/10 bg-[#101315] p-4 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-[#d6b66a]">Step 2 · Make your calls</p><h2 className="mt-1 text-xl font-black">Your predictions</h2></div><p className="text-xs font-bold text-white/40">{answeredCount} / {liveQuestionCount} answered</p></div><div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[#d6b66a]" style={{width:(answeredCount/liveQuestionCount*100)+"%"}}/></div>
            {questions.length===0?<div className="mt-4 rounded-xl border border-dashed border-white/15 p-5 text-sm text-white/45">Questions are being prepared by the event admin.</div>:<div className="mt-4 grid gap-3 sm:grid-cols-2">{questions.map((q,index)=><div key={q.id} className="rounded-xl border border-white/10 bg-black/20 p-4"><div className="flex items-start justify-between gap-3"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#d6b66a]/10 text-[10px] font-black text-[#d6b66a]">{String(index+1).padStart(2,"0")}</span><span className="rounded-full bg-white/[.05] px-2 py-1 text-[10px] font-bold text-white/45">{q.voided?"VOID":q.points+" pts"}</span></div><p className="mt-3 min-h-10 text-sm font-bold leading-5">{q.prompt}</p><select disabled={q.voided||lockPassed||activeEvent.status!=="open"} value={answers[q.id]||""} onChange={e=>setAnswers(prev=>({...prev,[q.id]:e.target.value}))} className="mt-3 w-full rounded-lg border border-white/10 bg-[#111416] px-3 py-3 text-sm disabled:opacity-50"><option value="">Choose prediction</option>{q.answer_type==="winner"?choicesFor(q).map(p=><option key={p.id} value={p.id}>{p.label}</option>):scoreOptions.map(s=><option key={s} value={s}>{s}</option>)}</select></div>)}</div>}
            <button disabled={busy||lockPassed||activeEvent.status!=="open"||questions.length!==8||answeredCount!==questions.filter(q=>!q.voided).length} onClick={submit} className="mt-4 w-full rounded-xl bg-[#d6b66a] px-5 py-4 text-xs font-black uppercase tracking-[.18em] text-black disabled:opacity-35">{busy?"Saving picks…":lockPassed?"Predictions locked":entry.submitted_at?"Update predictions":"Lock in my predictions"}</button><p className="mt-3 text-center text-[10px] leading-5 text-white/35">Edit your picks until lock time. Scores stay hidden until the Cup is settled.</p>
          </section>}

          <section className="mt-4 rounded-2xl border border-white/10 bg-[#101315] p-4 sm:p-6"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-[#d6b66a]">The race</p><h2 className="mt-1 text-xl font-black">Prediction leaderboard</h2></div><span className="rounded-full border border-white/10 px-3 py-1.5 text-[10px] font-bold text-white/45">{settled?"Final results":"Scores hidden"}</span></div>
            {leaderboard.length===0?<div className="mt-4 rounded-xl border border-dashed border-white/15 p-5"><p className="text-sm font-bold">No entries on the board yet</p><p className="mt-1 text-xs leading-5 text-white/40">Redeem an entry and submit your picks to join the standings.</p></div>:<div className="mt-4 space-y-2">{leaderboard.map((row,i)=><div key={row.player_id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/20 p-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[.05] text-xs font-black text-[#d6b66a]">{settled?"#"+(row.place||i+1):String(i+1).padStart(2,"0")}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{row.username}</p><p className="mt-1 text-[10px] text-white/35">{row.submitted?"Prediction submitted":"Not submitted"}</p></div><p className="text-sm font-black">{row.points===null?(row.submitted?"Locked":"—"):row.points+" pts"}</p></div>)}</div>}
          </section>
          {message&&<p className="mt-4 rounded-xl border border-white/10 bg-[#15191b] p-4 text-sm text-white/65">{message}</p>}
          <p className="mt-5 text-center text-[10px] leading-5 text-white/30">BASE25 staff verify entry payments and pay prizes manually. The platform records predictions, results and payout status — it does not transfer money.</p>
        </div>
      </main>
    </>
  );
}
