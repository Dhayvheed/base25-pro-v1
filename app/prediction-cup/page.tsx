"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Option = { key: string; label: string };
type Question = { id: string; question_key: string; stage_key: string; question_type: string; title: string; points: number; options: Option[]; status: string; correct_option_key?: string | null };
type Cup = { id: string; title: string; event_date: string; entry_fee_ngn: number; paid_entries?: number; pool_ngn?: number; status: string; predictions_lock_at: string; match_start_at: string; questions: Question[] };
type BoardRow = { prediction_id: string; display_name: string; points: number; correct_count: number; rank: number };

export default function PredictionCupPage() {
  const [cup, setCup] = useState<Cup | null>(null);
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [predictionId, setPredictionId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [clockNow, setClockNow] = useState(Date.now());

  const loadEvent = useCallback(async () => {
    if (!supabase) { setMessage("BASE25 PRO is not connected."); return; }
    const { data, error } = await supabase.rpc("prediction_cup_public_event");
    if (error) { setMessage(error.message); return; }
    const event = data as Cup;
    if (!event?.id) { setCup(null); return; }
    setCup(event);
    const saved = window.sessionStorage.getItem("b25-prediction-cup:" + event.id);
    if (saved) setToken(saved);
  }, []);

  const loadBoard = useCallback(async (cupId: string) => {
    if (!supabase) return;
    const { data } = await supabase.rpc("prediction_cup_live_board", { p_cup_id: cupId });
    setBoard((data || []) as BoardRow[]);
  }, []);

  const loadMyAnswers = useCallback(async (cupId: string, sessionToken: string) => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("prediction_cup_my_answers", { p_cup_id: cupId, p_session_token: sessionToken });
    if (error) { setMessage(error.message); return; }
    setPredictionId(data.prediction_id || "");
    setDisplayName(data.display_name || "");
    const mapped: Record<string, string> = {};
    for (const a of (data.answers || [])) mapped[a.question_id] = a.option_key;
    setAnswers(mapped);
  }, []);

  useEffect(() => { void loadEvent(); }, [loadEvent]);\n  useEffect(()=>{const t=window.setInterval(()=>setClockNow(Date.now()),1000);return()=>window.clearInterval(t);},[]);
  useEffect(() => {
    if (!cup?.id) return;
    void loadBoard(cup.id);
    const id = window.setInterval(() => { void loadBoard(cup.id); void loadEvent(); }, 8000);
    return () => window.clearInterval(id);
  }, [cup?.id, loadBoard, loadEvent]);
  useEffect(() => {
    if (cup?.id && token) void loadMyAnswers(cup.id, token);
  }, [cup?.id, token, loadMyAnswers]);

  async function redeem(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !cup) return;
    setBusy(true); setMessage("");
    const { data, error } = await supabase.rpc("prediction_cup_redeem_code", { p_cup_id: cup.id, p_access_code: code.trim() });
    if (error) setMessage(error.message);
    else {
      window.sessionStorage.setItem("b25-prediction-cup:" + cup.id, data.session_token);
      setToken(data.session_token); setPredictionId(data.prediction_id); setDisplayName(data.display_name);
      setCode(""); setMessage("You're in. Your Prediction ID is " + data.prediction_id + ".");
    }
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !cup || !token) return;
    const unanswered = cup.questions.filter(q => q.status === "open" && !answers[q.id]);
    if (unanswered.length) { setMessage("Answer every open question before submitting."); return; }
    setBusy(true); setMessage("");
    const payload = cup.questions.filter(q => q.status === "open").map(q => ({ question_id: q.id, option_key: answers[q.id] }));
    const { data, error } = await supabase.rpc("prediction_cup_submit_answers", { p_cup_id: cup.id, p_session_token: token, p_answers: payload });
    if (error) setMessage(error.message);
    else setMessage("Predictions saved. " + data + " answers recorded.");
    setBusy(false);
    await loadBoard(cup.id);
  }

  const locked = !cup || cup.status !== "registration_open" || clockNow >= new Date(cup.predictions_lock_at).getTime();

  return (
    <main className="shell prediction-shell">
      <header className="topbar"><Link className="brand" href="/">BASE<span>25</span> PRO</Link><Link href="/">Competition board</Link></header>
      <section className="hero prediction-hero">
        <div className="eyebrow">OFFICIAL SATURDAY COMPETITION</div>
        <h1>Prediction<br/><span>Cup.</span></h1>
        <p>Predict the Saturday bracket. Earn points as matches are recorded. Climb the live leaderboard.</p>
        <div className="prediction-meta"><span>₦500 entry</span><span>8 PM start</span><span>Best of 3</span>{cup&&<span>{cup.paid_entries||0} entries · ₦{Number(cup.pool_ngn||0).toLocaleString()} pool</span>}</div>
      </section>
      {message && <div className="notice" role="status">{message}</div>}
      {!cup ? <section className="admin-card"><h2>No active Prediction Cup</h2><p className="muted">BASE25 staff will open registration before Saturday's matches.</p></section> : <>
        <section className="admin-card prediction-access">
          <div className="eyebrow">{cup.status.replace(/_/g," ").toUpperCase()}</div>
          <h2>{cup.title}</h2>
          <p className="muted">Predictions lock {new Date(cup.predictions_lock_at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}. Matches start {new Date(cup.match_start_at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}.</p>
          {!token ? <form className="form" onSubmit={redeem}>
            <label>Saturday access code<input required autoCapitalize="characters" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} placeholder="Enter the code given by BASE25 staff"/></label>
            <button disabled={busy || locked}>{busy ? "Checking..." : "Enter Prediction Cup"}</button>
            <p className="muted">Only registered players with confirmed ₦500 entry can access predictions.</p>
          </form> : <div className="prediction-id"><span className="eyebrow">YOUR PREDICTION ID</span><strong>{predictionId || "Loading..."}</strong><span>{displayName}</span></div>}
        </section>
        {token && <section className="section prediction-questions">
          <div className="section-head"><div><div className="eyebrow">01 / YOUR PICKS</div><h2>Prediction card<span>.</span></h2></div><span className="muted">{Object.keys(answers).length}/{cup.questions.length} answered</span></div>
          <form className="form" onSubmit={submit}>
            {cup.questions.map((q,index)=><article className="prediction-question admin-card" key={q.id}>
              <div className="prediction-question-head"><span className="eyebrow">QUESTION {index+1} · {q.points} PTS</span><span className={"prediction-state "+q.status}>{q.status}</span></div>
              <h3>{q.title}</h3>
              <div className="prediction-options">{q.options.map(o=><label className={"prediction-option "+(answers[q.id]===o.key?"selected":"")} key={o.key}>
                <input type="radio" name={q.id} value={o.key} disabled={q.status!=="open" || locked} checked={answers[q.id]===o.key} onChange={()=>setAnswers(prev=>({...prev,[q.id]:o.key}))}/>
                <span>{o.label}</span>
              </label>)}</div>
              {q.status==="settled" && <p className="prediction-correct">Correct answer: {q.options.find(o=>o.key===q.correct_option_key)?.label || q.correct_option_key}</p>}
              {q.status==="voided" && <p className="muted">This question was cancelled. No points were awarded.</p>}
            </article>)}
            <button disabled={busy || locked || cup.status!=="registration_open"}>{busy?"Saving...":"Save my predictions"}</button>
            {locked && <p className="muted">Predictions are locked. Your submitted answers cannot be changed.</p>}
          </form>
        </section>}
      </>}
      <section className="section prediction-leaderboard">
        <div className="section-head"><div><div className="eyebrow">02 / LIVE RANKINGS</div><h2>Predictor leaderboard<span>.</span></h2></div><span className="prediction-live">LIVE UPDATES</span></div>
        <div className="table-wrap"><table><thead><tr><th>RANK</th><th>PREDICTOR</th><th>POINTS</th><th>CORRECT</th></tr></thead><tbody>
          {board.map(row=><tr key={row.prediction_id}><td>{row.rank}</td><td><b>{row.display_name}</b><small>{row.prediction_id}</small></td><td className="rating">{row.points}</td><td>{row.correct_count}</td></tr>)}
          {!board.length && <tr><td colSpan={4}>No registered predictors yet.</td></tr>}
        </tbody></table></div>
        <p className="muted">The leaderboard refreshes automatically after recorded matches settle predictions.</p>
      </section>
      <footer><b>BASE25 PRO</b><span>Official Prediction Cup</span><Link href="/">Back to BASE25 ↗</Link></footer>
      <style jsx>{`
        .prediction-meta{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}.prediction-meta span{border:1px solid var(--line,#333);border-radius:999px;padding:8px 12px;font-size:12px}
        .prediction-id{display:grid;gap:5px;margin-top:18px;padding:16px;border-radius:14px;background:rgba(180,220,110,.08)}.prediction-id strong{font-size:26px;letter-spacing:1px}.prediction-id span:last-child{color:var(--muted,#999)}
        .prediction-question-head{display:flex;justify-content:space-between;gap:10px;align-items:center}.prediction-state{font-size:11px;text-transform:uppercase}.prediction-state.settled{color:#9bd66b}.prediction-state.voided{color:#aaa}
        .prediction-options{display:grid;gap:8px;margin-top:16px}.prediction-option{display:flex;align-items:center;gap:10px;border:1px solid var(--line,#333);border-radius:10px;padding:12px;cursor:pointer}.prediction-option.selected{border-color:#b7df75;background:rgba(183,223,117,.08)}.prediction-option input{accent-color:#b7df75}
        .prediction-correct{color:#9bd66b;font-size:13px}.prediction-live{font-size:11px;color:#9bd66b;letter-spacing:1px}
      `}</style>
    </main>
  );
}
