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
      if (ev.error) { setMessage(ev.error.message); return; }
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

  return (
    <>
      <SiteNavigation />
      <main className="min-h-screen bg-[#080b0d] px-4 pb-24 pt-24 text-[#f4f5f2] sm:px-6">
        <div className="mx-auto max-w-5xl">
          <div className="rounded-3xl border border-[#c7a45a]/25 bg-gradient-to-br from-[#181711] via-[#0d1012] to-[#080b0d] p-6 sm:p-9">
            <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#d7b96e]">BASE25 PRO · Official Competition</p>
            <div className="mt-4 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
              <div><h1 className="text-4xl font-black tracking-tight sm:text-5xl">Saturday<br/>Prediction Cup</h1><p className="mt-3 max-w-xl text-sm leading-6 text-white/60">Predict the five-player bracket. Eight questions. 100 points. Official match results settle the board.</p></div>
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4"><p className="text-xs uppercase tracking-widest text-white/45">Entry</p><p className="mt-1 text-2xl font-black">₦{activeEvent?.entry_fee_ngn.toLocaleString() || "500"}</p><p className="mt-1 text-xs text-white/50">Top 3 · 50 / 30 / 20</p></div>
            </div>
          </div>

          {activeEvent ? <section className="mt-6 grid gap-4 md:grid-cols-[1fr_auto]">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <p className="text-xs font-bold uppercase tracking-widest text-white/45">Current cup</p>
              <h2 className="mt-2 text-xl font-bold">{new Date(activeEvent.event_date + "T12:00:00").toLocaleDateString("en-NG",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</h2>
              <p className="mt-2 text-sm text-white/55">Prediction lock: {new Date(activeEvent.lock_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit"})} · Start: {new Date(activeEvent.starts_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit"})}</p>
              <p className="mt-2 text-xs font-semibold uppercase tracking-wider text-[#d7b96e]">{activeEvent.status === "settled" ? "Results settled" : activeEvent.status === "void" ? "Event voided" : lockPassed ? "Predictions locked" : "Predictions open"}</p>
            </div>
            {events.length > 1 && <select value={eventId} onChange={e=>setEventId(e.target.value)} className="rounded-xl border border-white/10 bg-[#101416] px-4 py-3 text-sm">{events.map(e=><option key={e.id} value={e.id}>{e.event_date} · {e.status}</option>)}</select>}
          </section> : <div className="mt-6 rounded-2xl border border-white/10 p-6 text-white/60">The next Prediction Cup has not been configured yet.</div>}

          {activeEvent && <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">Your entry</h2><span className="text-xs text-white/45">Paid entries are verified by BASE25 staff</span></div>
            {entry ? <p className="mt-3 text-sm text-[#d7b96e]">Entry activated · {entry.submitted_at ? "Predictions submitted" : "Predictions not submitted yet"}</p> : <div className="mt-4 flex flex-col gap-3 sm:flex-row"><input value={code} onChange={e=>setCode(e.target.value)} placeholder="Enter your one-time access code" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm outline-none focus:border-[#c7a45a]" /><button disabled={busy || !userId} onClick={redeem} className="rounded-xl bg-[#c7a45a] px-5 py-3 text-sm font-bold text-black disabled:opacity-50">{busy ? "Checking…" : "Redeem code"}</button></div>}
            {!userId && <p className="mt-3 text-xs text-white/45">Sign in with your linked BASE25 player account to redeem your code.</p>}
          </section>}

          {activeEvent && qualifiers.length > 0 && <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
            <h2 className="text-lg font-bold">Saturday bracket</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {games.map(g=><div key={g.game_key} className="rounded-xl border border-white/10 bg-black/20 p-4"><p className="text-xs font-bold uppercase tracking-widest text-[#d7b96e]">{gameLabels[g.game_key]}</p><p className="mt-2 text-sm font-semibold">{playerMap.get(g.player_one_id || "")?.username || "TBD"} <span className="text-white/35">vs</span> {playerMap.get(g.player_two_id || "")?.username || "TBD"}</p>{g.settled_at && <p className="mt-2 text-xs text-white/45">Final: {g.score_text} · Winner {playerMap.get(g.winner_id || "")?.username}</p>}</div>)}
            </div>
          </section>}

          {entry && activeEvent && <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[#d7b96e]">100-point challenge</p><h2 className="mt-2 text-xl font-bold">Make your predictions</h2></div><p className="text-xs text-white/45">Lock {new Date(activeEvent.lock_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit"})}</p></div>
            <div className="mt-5 space-y-4">
              {questions.map((q,index)=><div key={q.id} className="rounded-xl border border-white/10 bg-black/20 p-4">
                <div className="flex items-start justify-between gap-3"><p className="text-sm font-semibold"><span className="mr-2 text-[#d7b96e]">{String(index+1).padStart(2,"0")}</span>{q.prompt}</p><span className="shrink-0 text-xs font-bold text-[#d7b96e]">{q.voided ? "VOID" : q.points + " pts"}</span></div>
                <select disabled={q.voided || lockPassed || activeEvent.status !== "open"} value={answers[q.id] || ""} onChange={e=>setAnswers(prev=>({...prev,[q.id]:e.target.value}))} className="mt-3 w-full rounded-lg border border-white/10 bg-[#101416] px-3 py-3 text-sm disabled:opacity-60">
                  <option value="">Choose your prediction</option>
                  {q.answer_type==="winner" ? choicesFor(q).map(p=><option key={p.id} value={p.id}>{p.label}</option>) : scoreOptions.map(s=><option key={s} value={s}>{s}</option>)}
                </select>
              </div>)}
            </div>
            <button disabled={busy || lockPassed || activeEvent.status !== "open" || questions.length!==8} onClick={submit} className="mt-5 w-full rounded-xl bg-[#c7a45a] px-5 py-4 text-sm font-black uppercase tracking-widest text-black disabled:opacity-40">{busy ? "Saving…" : entry.submitted_at ? "Update predictions" : "Submit predictions"}</button>
          </section>}

<section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6"><p className="text-xs font-bold uppercase tracking-widest text-[#d7b96e]">Live standings</p><h2 className="mt-2 text-lg font-bold">Prediction leaderboard</h2><p className="mt-1 text-xs text-white/45">Scores are revealed after all official games settle.</p>{leaderboard.length===0 ? <p className="mt-4 text-sm text-white/40">No redeemed entries yet.</p> : <div className="mt-4 space-y-2">{leaderboard.map((row,i)=><div key={row.player_id} className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 px-4 py-3"><span className="text-sm font-semibold">{activeEvent?.status === "settled" ? "#" + (row.place || i+1) : "#" + (i+1)} · {row.username}</span><span className="text-sm font-black">{row.points === null ? (row.submitted ? "Submitted" : "Not submitted") : row.points + " pts"}</span></div>)}</div>}</section>
          {message && <p className="mt-5 rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm text-white/70">{message}</p>}
          <p className="mt-8 text-center text-xs leading-5 text-white/35">Predictions lock before the 8 PM tournament start. Prize payments are handled manually by BASE25 staff; the platform records results and payout status.</p>
        </div>
      </main>
    </>
  );
}
