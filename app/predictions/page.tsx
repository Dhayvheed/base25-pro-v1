"use client";
/**
 * BASE25 PRO: /predictions
 * Two sections on one page:
 *   1. Weekly League (your existing feature). Logic, queries and RPC names are unchanged; the look is redesigned and errors are friendly.
 *   2. Match Pool (new): viewers back one of two players with a code-funded balance. Staff get a desk inside the same tab.
 * Money is handled in KOBO (100 kobo = 1 naira). The database enforces every rule; this page only displays and calls it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import SiteNavigation from "@/components/SiteNavigation";
import { supabase } from "@/lib/supabase";

/* ===================== types ===================== */
type Opt = { value: string; label: string };
type Q = { id: string; week_id: string; question_key: string; prompt: string; options: Opt[]; points: number; opens_at: string; closes_at: string; correct_option: string | null; status: string; sort_order: number };
type Pick = { question_id: string; selected_option: string; points_locked: number; points_awarded: number };
type Side = "a" | "b";
type PoolStatus = "draft" | "open" | "locked" | "settled" | "cancelled";
type PoolState = {
  viewer: { nickname: string; ticket_no: number; credit_kobo: number; staked_kobo: number; balance_kobo: number };
  match: { id: string; title: string; status: PoolStatus; player_a: string; player_b: string; fee_percent: number; min_stake_kobo: number; winner: Side | null };
  pools: { a_kobo: number; b_kobo: number; total_kobo: number; a_voters: number; b_voters: number };
  my: { side: Side | null; staked_kobo: number; stakes_kobo: number[]; if_win_kobo: number | null; result: "won" | "lost" | "refunded" | null; payout_kobo: number | null; cash_due_kobo: number | null; collected: boolean };
};
type Ticket = { code_id: string; ticket_no: number; holder_label: string | null; code_status: string; redeemed: boolean; nickname: string | null; credit_kobo: number; staked_kobo: number; balance_kobo: number; side: Side | null; if_wins_kobo: number | null; payout_kobo: number | null; result: string | null; cash_due_kobo: number | null; paid_at: string | null };
type Overview = {
  match: { id: string; title: string; status: PoolStatus; player_a: string; player_b: string; fee_percent: number; winner: Side | null; total_pool_kobo: number | null; fee_kobo: number | null; paid_out_kobo: number | null; dust_kobo: number | null; unstaked_kobo: number | null };
  pools: { a_kobo: number; b_kobo: number; total_kobo: number; a_voters: number; b_voters: number };
  codes: { active: number; revoked: number; redeemed: number; credit_kobo: number; active_credit_kobo: number; revoked_refund_due_kobo: number; revoked_refunded_kobo: number; unstaked_now_kobo: number };
  exposure: { if_a_wins: { fee_kobo: number; max_payout_kobo: number }; if_b_wins: { fee_kobo: number; max_payout_kobo: number } };
  tickets: Ticket[];
};
type MatchRow = { id: string; title: string; player_a: string; player_b: string; status: PoolStatus; fee_percent: number; a_kobo: number; b_kobo: number };
type NewCode = { ticket_no: number; code: string; credit_kobo: number; holder_label: string | null };
type ConfirmState = null | { title: string; body: string; word?: string; danger?: boolean; run: () => Promise<void> };
type PendingCodeIssue = { matchId: string; requestId: string; amount: number; count: number; labels: string };

/* ===================== weekly league constants (unchanged) ===================== */
const defaults = [
  ["champion", "Who will win Saturday’s final?", 100],
  ["weekly_number_one", "Who will finish #1 on the weekly leaderboard?", 50],
  ["top_five_qualifier", "Who will qualify for the Saturday Top 5 final?", 50],
  ["most_wins", "Who will record the most wins this week?", 50],
  ["elo_improvement", "Who will make the biggest ELO improvement this week?", 50],
] as const;
const dateStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const sat = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 1) % 7)); return x; };
const stamp = (d: Date, h: number, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x.toISOString(); };

/* ===================== helpers ===================== */
const naira = (k: number) => "\u20A6" + Math.round(k / 100).toLocaleString("en-NG");
const nairaExact = (k: number) => "\u20A6" + (k / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const GENERIC = "Something went wrong. Please try again.";

/** Players never see raw database or technical errors. Known situations get a clear sentence; everything else a generic one. */
function niceError(message?: string | null): string {
  if (!message) return GENERIC;
  const m = message.toLowerCase();
  if (/row-level security|permission denied|not authori|forbidden|jwt/.test(m)) return "You don\u2019t have permission to do that.";
  if (/closed|locked|deadline|expired/.test(m)) return "This is closed. Picks can no longer be changed.";
  if (/already/.test(m)) return "You have already done this.";
  if (/duplicate key|unique/.test(m)) return "That already exists.";
  if (/log ?in|not authenticated|session/.test(m)) return "Please log in to continue.";
  if (/network|fetch|failed to/.test(m)) return "We couldn\u2019t reach BASE25 right now. Please check your connection.";
  return GENERIC;
}
/** Admin RPCs raise short, plain sentences on purpose. Show those; hide anything technical. */
function adminError(message?: string | null): string {
  if (!message) return GENERIC;
  if (/only a base25 administrator/i.test(message)) return "Your account needs admin permission for the Match Pool.";
  if (/violates|relation|column|syntax|function|schema|permission denied|constraint/i.test(message) || message.length > 140) return GENERIC;
  return message;
}
const POOL_ERRORS: Record<string, string> = {
  invalid_code: "That code was not recognised. Check it and try again.",
  code_revoked: "This code is no longer active. Please see BASE25 staff.",
  too_many_attempts: "Too many attempts. Please wait a few minutes and try again.",
  not_open: "This pool has not opened yet. Please wait for BASE25 staff.",
  pool_closed: "The pool is locked. You can no longer stake.",
  invalid_side: "Choose a player first.",
  invalid_amount: "Enter a whole naira amount.",
  insufficient_balance: "That is more than your balance.",
  side_locked: "Your earlier stake is on the other player. Extra stakes go on the same player.",
  below_minimum: "Minimum stake is \u20A6500, or use your whole remaining balance.",
  network: "We couldn\u2019t reach BASE25 right now. Please try again.",
};

/** Live estimate of what a staker collects if their side wins. The database settles the exact figure. */
function payoutEstimate(stakes: number[], sidePool: number, otherPool: number, feeBps: number): number {
  if (sidePool <= 0 || stakes.length === 0) return 0;
  if (otherPool <= 0) return stakes.reduce((sum, stake) => sum + stake, 0);
  const denominator = BigInt(sidePool), losingPool = BigInt(otherPool);
  const fee = losingPool * BigInt(feeBps) / BigInt(10000), netLosingPool = losingPool - fee;
  const payout = stakes.reduce((sum, stake) => {
    const amount = BigInt(stake);
    return sum + amount + (amount * netLosingPool / denominator);
  }, BigInt(0));
  return Number(payout);
}
function timeLeft(iso: string, now: number): string {
  const s = Math.floor((Date.parse(iso) - now) / 1000);
  if (s <= 0) return "Closed";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h ${m}m left` : `${m}m ${s % 60}s left`;
}

/* ===================== small UI pieces ===================== */
const card = "rounded-2xl border border-white/10 bg-[#111619]";
const gold = "text-[#c7a45a]";
const btnGold = "rounded-xl bg-gradient-to-b from-[#e3c77f] to-[#c7a45a] px-5 py-3 text-sm font-black text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40";
const btnGhost = "rounded-xl border border-white/15 px-5 py-3 text-sm font-bold text-white/80 transition hover:border-[#c7a45a]/50 disabled:opacity-40";
const inputCls = "w-full rounded-xl border border-white/10 bg-[#080b0d] px-4 py-3 text-sm text-white outline-none focus:border-[#c7a45a]/60";

function Chip({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "green" | "gold" | "amber" | "red" }) {
  const t = { plain: "border-white/15 text-white/55", green: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300", gold: "border-[#c7a45a]/40 bg-[#c7a45a]/10 text-[#e3c77f]", amber: "border-amber-400/40 bg-amber-400/10 text-amber-300", red: "border-red-400/40 bg-red-400/10 text-red-300" }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${t}`}>{children}</span>;
}
function Notice({ tone, children }: { tone: "info" | "ok" | "warn" | "err"; children: React.ReactNode }) {
  const t = { info: "border-[#c7a45a]/30 bg-[#c7a45a]/10 text-[#ecd9a8]", ok: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200", warn: "border-amber-400/30 bg-amber-400/10 text-amber-200", err: "border-red-400/30 bg-red-400/10 text-red-200" }[tone];
  return <div role="status" className={`rounded-xl border p-4 text-sm leading-6 ${t}`}>{children}</div>;
}
function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return <div className="rounded-xl border border-white/10 bg-[#0c1013] p-3"><div className="text-[10px] font-bold uppercase tracking-wider text-white/40">{label}</div><b className="mt-1 block text-xl text-[#e3c77f]">{value}</b>{sub && <small className="text-xs text-white/40">{sub}</small>}</div>;
}
function ConfirmModal({ c, onClose }: { c: NonNullable<ConfirmState>; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" role="dialog" aria-modal="true">
      <div className={`w-full max-w-md rounded-2xl border bg-[#12171a] p-6 ${c.danger ? "border-red-400/40" : "border-[#c7a45a]/40"}`}>
        <h2 className="text-xl font-extrabold">{c.title}</h2>
        <p className="mt-2 text-sm leading-6 text-white/65">{c.body}</p>
        {c.word && <input className={`${inputCls} mt-4 text-center font-mono tracking-widest`} value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} placeholder={`Type ${c.word} to confirm`} autoComplete="off" />}
        <div className="mt-5 flex gap-3">
          <button className={btnGold} disabled={busy || (Boolean(c.word) && typed !== c.word)} onClick={async () => { setBusy(true); await c.run(); setBusy(false); onClose(); }}>{busy ? "Working\u2026" : "Confirm"}</button>
          <button className={btnGhost} disabled={busy} onClick={onClose}>Back</button>
        </div>
      </div>
    </div>
  );
}

/* ===================== PAGE ===================== */
export default function PredictionsPage() {
  const [tab, setTab] = useState<"league" | "pool">("league");
  const [week, setWeek] = useState<any>(null), [qs, setQs] = useState<Q[]>([]), [picks, setPicks] = useState<Record<string, Pick>>({});
  const [players, setPlayers] = useState<any[]>([]), [board, setBoard] = useState<any[]>([]), [profile, setProfile] = useState<any>(null), [user, setUser] = useState<any>(null);
  const [staff, setStaff] = useState(false), [poolStaff, setPoolStaff] = useState(false), [busy, setBusy] = useState(""), [msg, setMsg] = useState(""), [loading, setLoading] = useState(true), [now, setNow] = useState(Date.now());
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [confirm, setConfirm] = useState<ConfirmState>(null);

  /* ---- league data: same queries as before ---- */
  const refresh = useCallback(async () => {
    if (!supabase) { setMsg("BASE25 PRO data connection is unavailable."); setLoading(false); return; }
    const [{ data: s }, { data: st }, { data: pa }, { data: pr }, { data: wl }, { data: wr }] = await Promise.all([
      supabase.auth.getSession(),
      supabase.rpc("get_my_staff_access"),
      supabase.rpc("pool_admin_can_access"),
      supabase.rpc("get_my_base25_player_profile"),
      supabase.rpc("get_period_leaderboard_with_designation", { p_period: "this_week" }),
      supabase.from("prediction_weeks").select("id,week_start,week_end,status").gte("week_start", dateStr(sat())).order("week_start", { ascending: false }).limit(1),
    ]);
    const u = s.session?.user || null; setUser(u);
    const sr = Array.isArray(st) ? st[0] : st; setStaff(Boolean(sr?.is_active)); setPoolStaff(Boolean(pa));
    const p = Array.isArray(pr) ? pr[0] : pr; setProfile(p || null);
    setPlayers(((wl || []) as any[]).filter((x) => !x.designation || x.designation === "regular"));
    const w = (wr || [])[0] || null; setWeek(w);
    if (w) {
      const [{ data: q }, { data: pk }] = await Promise.all([
        supabase.from("prediction_questions").select("*").eq("week_id", w.id).order("sort_order"),
        u ? supabase.from("prediction_picks").select("question_id,selected_option,points_locked,points_awarded").eq("auth_user_id", u.id) : Promise.resolve({ data: [] as any[] }),
      ]);
      setQs((q || []) as Q[]);
      const m: Record<string, Pick> = {}; (pk || []).forEach((x: Pick) => (m[x.question_id] = x)); setPicks(m);
    } else { setQs([]); setPicks({}); }
    const { data: lb } = await supabase.from("prediction_leaderboard_public").select("player_id,player_name,total_points,correct_picks,picks_made").order("total_points", { ascending: false }).limit(50);
    setBoard(lb || []); setLoading(false);
  }, []);
  useEffect(() => { void refresh(); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [refresh]);

  /* ---- league actions: same calls as before, friendlier messages ---- */
  const createWeek = async () => {
    if (!supabase || !staff || busy) return;
    if (players.length < 2) { setMsg("The weekly player list is not ready yet."); return; }
    setBusy("seed"); setMsg("");
    const s = sat(), f = new Date(s); f.setDate(f.getDate() + 6); const su = new Date(s); su.setDate(su.getDate() + 1);
    const { data: w, error } = await supabase.from("prediction_weeks").insert({ week_start: dateStr(s), week_end: dateStr(f), status: "open" }).select("id,week_start,week_end,status").single();
    if (error || !w) { console.error(error); setMsg(niceError(error?.message) === GENERIC ? "Could not open the prediction week. Please try again." : niceError(error?.message)); setBusy(""); return; }
    const options = players.map((p) => ({ value: p.id, label: p.username }));
    const rows = defaults.map((q, i) => ({ week_id: w.id, question_key: q[0], prompt: q[1], points: q[2], options, opens_at: stamp(s, 0), closes_at: i === 0 ? stamp(su, 12) : stamp(f, 23, 59), status: "open", sort_order: i }));
    const { error: e } = await supabase.from("prediction_questions").insert(rows);
    if (e) { console.error(e); await supabase.from("prediction_weeks").delete().eq("id", w.id); setMsg("Could not create the questions. Please try again."); }
    else { setMsg("Five weekly questions are live. Points lock when players submit."); await refresh(); }
    setBusy("");
  };
  const submit = async (q: Q, value: string) => {
    if (!supabase || !user) { setMsg("Log in to submit predictions."); return; }
    if (!profile?.id) { setMsg("Your login is not linked to a BASE25 player profile yet. Please see BASE25 staff."); return; }
    setBusy(q.id); setMsg("");
    const { data, error } = await supabase.rpc("predictions_submit_pick", { p_question_id: q.id, p_selected_option: value, p_player_id: profile.id, p_player_name: profile.username || user.user_metadata?.username || "BASE25 Player" });
    if (error) { console.error(error); setMsg(niceError(error.message)); }
    else { const r = Array.isArray(data) ? data[0] : data; setMsg(`Pick locked. ${Number(r?.points_locked || 0)} points secured.`); await refresh(); }
    setBusy("");
  };
  const settle = async (q: Q) => {
    if (!supabase || !staff || busy) return;
    const answer = (answers[q.id] || []).filter(Boolean).join("|"); if (!answer) return;
    setBusy(q.id);
    const { error } = await supabase.from("prediction_questions").update({ correct_option: answer, status: "settled" }).eq("id", q.id);
    if (error) console.error(error);
    setMsg(error ? niceError(error.message) : "Result set. Correct picks have been scored automatically.");
    await refresh(); setBusy("");
  };
  const lock = async (q: Q) => {
    if (!supabase || !staff || busy) return;
    setBusy(q.id);
    const { error } = await supabase.from("prediction_questions").update({ status: "locked" }).eq("id", q.id);
    if (error) console.error(error);
    setMsg(error ? niceError(error.message) : "Picks locked."); await refresh(); setBusy("");
  };
  const status = (q: Q) => (q.status === "settled" ? "SETTLED" : q.status === "locked" || now >= Date.parse(q.closes_at) ? "LOCKED" : now < Date.parse(q.opens_at) ? "COMING UP" : "OPEN");
  const toggleAnswer = (qid: string, v: string) => setAnswers((a) => { const cur = a[qid] || []; return { ...a, [qid]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] }; });

  const maxPoints = qs.reduce((t, q) => t + Number(q.points || 0), 0);
  const made = qs.filter((q) => picks[q.id]).length;

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(199,164,90,0.12),_transparent_40%),#080b0d] pb-28 text-[#f4f5f2]">
      <SiteNavigation />
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        {/* ---------- hero ---------- */}
        <section className="grid gap-5 rounded-3xl border border-white/10 bg-white/[.035] p-5 shadow-2xl shadow-black/30 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <div className={`inline-flex items-center gap-2 rounded-full border border-[#c7a45a]/25 bg-[#c7a45a]/10 px-3 py-1 text-[10px] font-black uppercase tracking-[.22em] ${gold}`}>BASE25 PRO <span className="text-white/30">/</span> Predictions</div>
            <h1 className="mt-5 text-3xl font-black leading-tight sm:text-5xl">Call the game.<br /><span className={gold}>Own the leaderboard.</span></h1>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-white/60 sm:text-base">Predict real competition outcomes. Pick the weekly calls, or back a player in a live match pool.</p>
          </div>
          <div className="min-w-[220px] rounded-2xl border border-[#c7a45a]/25 bg-[#080b0d]/70 p-4">
            <div className={`text-[10px] font-black uppercase tracking-[.2em] ${gold}`}>This week</div>
            <b className="mt-2 block text-lg">{week ? `${week.week_start} \u2014 ${week.week_end}` : "League not open"}</b>
            <div className="mt-2 text-xs text-white/45">Sunday to Friday, Saturday final</div>
            <div className="mt-3"><Chip tone={week ? "green" : "plain"}>{week ? "Week active" : "Awaiting staff"}</Chip></div>
          </div>
        </section>

        {/* ---------- tabs ---------- */}
        <nav className="mt-6 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-[#0c1013] p-1.5" aria-label="Prediction sections">
          {([["league", "Weekly League"], ["pool", "Match Pool"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`rounded-xl px-4 py-3 text-sm font-black transition ${tab === k ? "bg-gradient-to-b from-[#e3c77f] to-[#c7a45a] text-black" : "text-white/60 hover:text-white"}`}>{label}</button>
          ))}
        </nav>

        {tab === "league" && (
          <>
            {!user && <div className="mt-5"><Notice tone="info">Log in to lock picks and join the Prediction League.</Notice></div>}
            {msg && <div className="mt-5"><Notice tone="info">{msg}</Notice></div>}
            {staff && !week && (
              <section className={`${card} mt-6 border-[#c7a45a]/25 p-5`}>
                <b>Admin setup</b>
                <p className="mt-2 text-sm text-white/60">Create this week&rsquo;s five questions using the real weekly players.</p>
                <button disabled={busy === "seed" || loading} onClick={createWeek} className={`${btnGold} mt-4`}>{busy === "seed" ? "Creating\u2026" : "Create weekly questions"}</button>
              </section>
            )}

            <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <section className="space-y-4">
                {week && qs.length > 0 && (
                  <div className={`${card} p-4`}>
                    <div className="flex items-center justify-between text-sm"><b>Your progress</b><span className={`font-black ${gold}`}>{made} / {qs.length} picked</span></div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-[#8f7019] to-[#e3c77f] transition-all" style={{ width: `${qs.length ? (made / qs.length) * 100 : 0}%` }} /></div>
                    <div className="mt-3 grid grid-cols-3 gap-2"><Stat label="Questions" value={qs.length} /><Stat label="Max points" value={maxPoints} /><Stat label="Locked in" value={made} /></div>
                  </div>
                )}

                {loading ? (
                  <div className={`${card} p-6 text-white/50`}>Loading predictions&hellip;</div>
                ) : !week ? (
                  <div className="relative overflow-hidden rounded-3xl border border-[#c7a45a]/25 bg-gradient-to-br from-[#171b1d] via-[#101416] to-[#080b0d] p-6 shadow-xl shadow-black/20 sm:p-8">
                    <div className={`text-[10px] font-black uppercase tracking-[.22em] ${gold}`}>League status</div>
                    <div className="mt-4 flex items-start gap-4">
                      <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#c7a45a]/25 bg-[#c7a45a]/10 text-xl ${gold}`}>&#9678;</div>
                      <div><h2 className="text-2xl font-black sm:text-3xl">Your next call starts here.</h2><p className="mt-2 max-w-xl text-sm leading-6 text-white/60">Staff has not opened this week&rsquo;s Prediction League yet. Once the questions go live, choose your calls and compete for the top spot.</p></div>
                    </div>
                    <div className="mt-6 grid grid-cols-3 gap-2 border-t border-white/[.08] pt-5">
                      {[["05", "Questions"], ["10%", "Minimum points"], ["01", "Champion"]].map(([a, b]) => <div key={b}><b className="block text-xl text-white">{a}</b><span className="text-[10px] uppercase tracking-wider text-white/40">{b}</span></div>)}
                    </div>
                  </div>
                ) : qs.length === 0 ? (
                  <div className={`${card} p-6 text-white/50`}>No questions are set for this week yet.</div>
                ) : (
                  qs.map((q, i) => {
                    const pick = picks[q.id], s = status(q), locked = s !== "OPEN";
                    return (
                      <article key={q.id} className={`${card} overflow-hidden`}>
                        <div className="flex items-center justify-between gap-3 border-b border-white/[.07] px-5 py-3.5">
                          <small className="font-black tracking-widest text-white/35">QUESTION {String(i + 1).padStart(2, "0")}</small>
                          <div className="flex items-center gap-2">
                            {s === "OPEN" && <span className="text-xs text-white/45">{timeLeft(q.closes_at, now)}</span>}
                            <Chip tone={s === "OPEN" ? "green" : s === "SETTLED" ? "gold" : "plain"}>{s}</Chip>
                          </div>
                        </div>
                        <div className="p-5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <h2 className="text-xl font-extrabold leading-snug sm:text-2xl">{q.prompt}</h2>
                            <strong className={`text-right text-xl ${gold}`}>{pick ? pick.points_locked : q.points} pts<small className="block text-[10px] text-white/35">{pick ? "LOCKED" : "MAX"}</small></strong>
                          </div>
                          {q.status === "settled" && q.correct_option && (
                            <p className="mt-3 text-sm text-white/55">Correct: <b className="text-white">{q.correct_option.split("|").map((v) => q.options.find((o) => o.value === v)?.label || v).join(", ")}</b>
                              {pick && <span> &middot; {q.correct_option.split("|").includes(pick.selected_option) ? "You earned " + pick.points_awarded + " points" : "Incorrect pick"}</span>}</p>
                          )}
                          {!pick && !locked && (
                            <div className="mt-5 grid gap-2 sm:grid-cols-2">
                              {q.options.map((o) => <button key={o.value} disabled={Boolean(busy)} onClick={() => void submit(q, o.value)} className="rounded-xl border border-white/10 bg-white/[.04] px-4 py-3 text-left text-sm font-bold transition hover:border-[#c7a45a]/60 hover:bg-[#c7a45a]/[.06] disabled:opacity-40">{o.label}</button>)}
                            </div>
                          )}
                          {pick && (
                            <div className="mt-4 rounded-xl border border-[#c7a45a]/25 bg-[#c7a45a]/[.07] p-4">
                              <small className={`text-[10px] font-bold uppercase tracking-widest ${gold}`}>Your locked pick</small>
                              <b className="mt-1 block text-lg">{q.options.find((o) => o.value === pick.selected_option)?.label || pick.selected_option}</b>
                              {q.status !== "settled" && <small className="text-white/45">{pick.points_locked} points secured</small>}
                            </div>
                          )}
                          {!pick && locked && s !== "COMING UP" && <p className="mt-4 text-sm text-white/45">You did not make a pick for this question.</p>}
                          {!locked && <p className="mt-3 text-xs text-white/35">Points decay from base to a 10% floor until close. The value is locked when you submit.</p>}

                          {staff && q.status !== "settled" && (
                            <div className="mt-5 border-t border-white/[.07] pt-4">
                              <div className="text-[10px] font-black uppercase tracking-widest text-white/40">Staff: set the correct outcome(s)</div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {q.options.map((o) => {
                                  const on = (answers[q.id] || []).includes(o.value);
                                  return <label key={o.value} className={`cursor-pointer rounded-lg border px-3 py-2 text-xs font-bold ${on ? "border-[#c7a45a] bg-[#c7a45a]/15 text-[#ecd9a8]" : "border-white/10 text-white/60"}`}><input type="checkbox" className="sr-only" checked={on} onChange={() => toggleAnswer(q.id, o.value)} />{o.label}</label>;
                                })}
                              </div>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button disabled={Boolean(busy) || !(answers[q.id] || []).length} onClick={() => setConfirm({ title: "Settle this question?", body: "This sets the correct outcome and scores every pick. It cannot be undone.", word: "SETTLE", danger: true, run: () => settle(q) })} className={btnGold}>Settle</button>
                                {q.status === "open" && <button disabled={Boolean(busy)} onClick={() => setConfirm({ title: "Lock picks now?", body: "Nobody will be able to submit a pick for this question after this.", run: () => lock(q) })} className={btnGhost}>Lock picks</button>}
                              </div>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
              </section>

              {/* ---------- standings ---------- */}
              <aside className={`${card} h-fit p-5`}>
                <small className={`font-black uppercase tracking-widest ${gold}`}>Prediction standings</small>
                <h2 className="mt-2 text-2xl font-black">Call sheet</h2>
                <p className="mt-2 text-xs text-white/45">Points from settled questions. Ties count as correct.</p>
                <div className="mt-5 space-y-2">
                  {board.length ? board.map((r, i) => (
                    <div key={String(r.player_id) + i} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${i === 0 ? "border-[#c7a45a]/50 bg-[#c7a45a]/10" : "border-white/[.06]"}`}>
                      <span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-black ${i === 0 ? "bg-[#c7a45a] text-black" : i === 1 ? "bg-white/70 text-black" : i === 2 ? "bg-[#a8703a] text-black" : "bg-white/10 text-white/50"}`}>{i + 1}</span>
                      <b className="min-w-0 flex-1 truncate text-sm">{r.player_name}</b>
                      <div className="text-right"><strong className={`block text-sm ${gold}`}>{Number(r.total_points || 0).toLocaleString("en-NG")}</strong><small className="text-[10px] text-white/35">{Number(r.correct_picks || 0)}/{Number(r.picks_made || 0)} right</small></div>
                    </div>
                  )) : <p className="text-sm text-white/40">No scored picks yet. The first settled question puts someone on the board.</p>}
                </div>
              </aside>
            </div>
            <p className="mt-8 rounded-xl border border-white/[.07] p-4 text-xs leading-5 text-white/40">Points start at the question&rsquo;s base and decrease linearly to 10% by its deadline. The server calculates and locks the value at submission. Staff confirms outcomes; correct picks are scored automatically. Prediction points are separate from billiards ELO.</p>
          </>
        )}

        {tab === "pool" && <MatchPool staff={poolStaff} players={players} setConfirm={setConfirm} />}
      </div>
      {confirm && <ConfirmModal c={confirm} onClose={() => setConfirm(null)} />}
    </main>
  );
}

/* ===================== MATCH POOL ===================== */
const CODE_KEY = "b25.pool.code";

function MatchPool({ staff, players, setConfirm }: { staff: boolean; players: any[]; setConfirm: (c: ConfirmState) => void }) {
  const [view, setView] = useState<"viewer" | "desk">("viewer");
  return (
    <section className="mt-6">
      {staff && (
        <div className="mb-5 flex gap-2">
          {([["viewer", "Viewer page"], ["desk", "Staff desk"]] as const).map(([k, l]) => <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className={`${view === k ? "border-[#c7a45a] bg-[#c7a45a]/15 text-[#ecd9a8]" : "border-white/10 text-white/55"} rounded-full border px-4 py-2 text-xs font-black uppercase tracking-wider`}>{l}</button>)}
        </div>
      )}
      {view === "viewer" || !staff ? <ViewerPool /> : <StaffDesk players={players} setConfirm={setConfirm} />}
    </section>
  );
}

/* ---------- viewer ---------- */
function ViewerPool() {
  const [code, setCode] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [st, setSt] = useState<PoolState | null>(null);
  const [err, setErr] = useState(""), [ok, setOk] = useState(""), [busy, setBusy] = useState(false);
  const [side, setSide] = useState<Side | null>(null);
  const [amount, setAmount] = useState("");
  const [sure, setSure] = useState(false);

  const call = useCallback(async (fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; error?: string; state?: PoolState }> => {
    const sb: any = supabase; if (!sb) return { ok: false, error: "network" };
    const { data, error } = await sb.rpc(fn, args);
    if (error || !data) { console.error(error); return { ok: false, error: "network" }; }
    return data;
  }, []);
  const refresh = useCallback(async (c: string) => {
    const r = await call("pool_viewer_state", { p_code: c });
    if (r.ok && r.state) { setSt(r.state); return; }
    if (r.error === "invalid_code" || r.error === "code_revoked") { localStorage.removeItem(CODE_KEY); setSaved(null); setSt(null); setErr(POOL_ERRORS[r.error]); }
  }, [call]);

  useEffect(() => { const c = localStorage.getItem(CODE_KEY); if (c) { setSaved(c); void refresh(c); } }, [refresh]);
  useEffect(() => { if (!saved) return; const t = setInterval(() => void refresh(saved), 4000); return () => clearInterval(t); }, [saved, refresh]);   // live pools and live payout

  async function enter(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await call("pool_viewer_enter", { p_code: code });
    setBusy(false);
    if (!r.ok || !r.state) return setErr(POOL_ERRORS[r.error || "network"] || POOL_ERRORS.network);
    localStorage.setItem(CODE_KEY, code); setSaved(code); setSt(r.state);
  }
  function leave() { localStorage.removeItem(CODE_KEY); setSaved(null); setSt(null); setCode(""); setAmount(""); setSide(null); setOk(""); }

  /* ----- not signed in with a code ----- */
  if (!st) {
    return (
      <form onSubmit={enter} className={`${card} mx-auto max-w-md p-6`}>
        <Chip tone="gold">Match Pool</Chip>
        <h2 className="mt-3 text-3xl font-black">Back your player</h2>
        <p className="mt-2 text-sm leading-6 text-white/60">Pay BASE25 staff first. They give you a code worth the amount you paid. Enter it to stake from your balance.</p>
        <input className={`${inputCls} mt-5 h-14 text-center font-mono text-xl tracking-[.18em]`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXXX-XXXXX" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
        {err && <p className="mt-3 text-sm text-red-300">{err}</p>}
        <button className={`${btnGold} mt-4 w-full`} disabled={busy || code.trim().length < 6}>{busy ? "Checking\u2026" : "Enter"}</button>
        <p className="mt-4 text-xs text-white/40">18+ only. Payments and payouts are made in cash with BASE25 staff.</p>
      </form>
    );
  }

  /* ----- derived values ----- */
  const m = st.match, p = st.pools, my = st.my, v = st.viewer;
  const names = { a: m.player_a, b: m.player_b } as const;
  const feeBps = Math.round(m.fee_percent * 100);
  const open = m.status === "open";
  const lockedSide: Side | null = my.side;
  const chosen: Side | null = lockedSide ?? side;
  const amtN = Number(amount), amtKobo = Math.round(amtN * 100);
  let amtErr = "";
  if (amount !== "") {
    if (!Number.isFinite(amtN) || amtN <= 0 || !Number.isInteger(amtN)) amtErr = "Enter a whole naira amount.";
    else if (amtKobo > v.balance_kobo) amtErr = `You only have ${naira(v.balance_kobo)} left.`;
    else if (amtKobo < m.min_stake_kobo && amtKobo !== v.balance_kobo) amtErr = `Minimum stake is ${naira(m.min_stake_kobo)}, or use your whole balance of ${naira(v.balance_kobo)}.`;
  }
  const amountOk = amount !== "" && !amtErr;
  const sidePool = (s: Side) => (s === "a" ? p.a_kobo : p.b_kobo), otherPool = (s: Side) => (s === "a" ? p.b_kobo : p.a_kobo);
  const preview = chosen && amountOk ? payoutEstimate([...(my.stakes_kobo || []), amtKobo], sidePool(chosen) + amtKobo, otherPool(chosen), feeBps) : 0;
  const totalAfter = (lockedSide === chosen ? my.staked_kobo : 0) + amtKobo;
  const share = (k: number) => (p.total_kobo ? Math.round((k / p.total_kobo) * 100) : 50);

  async function stake() {
    if (!saved || !chosen || !amountOk) return;
    setBusy(true); setErr(""); setOk("");
    const r = await call("pool_viewer_place", { p_code: saved, p_side: chosen, p_amount_kobo: amtKobo });
    setBusy(false); setSure(false);
    if (!r.ok || !r.state) { setErr(POOL_ERRORS[r.error || "network"] || POOL_ERRORS.network); void refresh(saved); return; }
    setSt(r.state); setAmount(""); setOk(`${naira(amtKobo)} staked on ${names[chosen]}. You have ${naira(r.state.viewer.balance_kobo)} left.`);
  }

  return (
    <div className="space-y-4">
      {/* balance */}
      <div className={`${card} border-[#c7a45a]/30 p-5`}>
        <div className="flex items-start justify-between gap-3">
          <div><div className="text-[10px] font-black uppercase tracking-widest text-white/40">{v.nickname} &middot; Ticket #{v.ticket_no}</div><div className="mt-1 text-sm text-white/55">Your balance</div></div>
          <button className="text-xs font-bold text-[#c7a45a] underline" onClick={leave}>Leave</button>
        </div>
        <div className="mt-1 text-4xl font-black text-[#e3c77f]">{nairaExact(v.balance_kobo)}</div>
        <div className="mt-3 grid grid-cols-3 gap-2"><Stat label="Paid in" value={naira(v.credit_kobo)} /><Stat label="Staked" value={naira(v.staked_kobo)} /><Stat label="Left" value={naira(v.balance_kobo)} /></div>
      </div>

      {/* match */}
      <div className={`${card} p-5`}>
        <div className="flex items-center justify-between gap-3">
          <Chip tone={open ? "green" : m.status === "settled" ? "gold" : m.status === "cancelled" ? "red" : "amber"}>{open ? "Pool open" : m.status === "locked" ? "Pool locked" : m.status === "settled" ? "Final result" : m.status === "cancelled" ? "Cancelled" : "Opening soon"}</Chip>
          <span className="text-xs text-white/45">Updates live</span>
        </div>
        <h2 className="mt-3 text-2xl font-black">{m.title}</h2>
        <div className="mt-4 flex items-center justify-between gap-2 text-lg font-extrabold"><span>{m.player_a}</span><span className="text-xs text-white/40">VS</span><span className="text-right">{m.player_b}</span></div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-gradient-to-r from-[#8f7019] to-[#e3c77f]" style={{ width: `${share(p.a_kobo)}%` }} /></div>
        <p className="mt-3 text-xs leading-5 text-white/45">Total pool {naira(p.total_kobo)} &middot; House fee <b className="text-white/70">{m.fee_percent}%</b> of the losing pool &middot; Losing stakes are shared among the winners. Total payouts never exceed the pool.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {(["a", "b"] as const).map((s) => {
          const mine = lockedSide === s, blocked = lockedSide !== null && lockedSide !== s, picked = chosen === s;
          const voters = s === "a" ? p.a_voters : p.b_voters;
          return (
            <button key={s} type="button" disabled={!open || blocked} onClick={() => setSide(s)} aria-pressed={picked}
              className={`${card} p-5 text-left transition ${picked || mine ? "border-[#c7a45a] bg-[#c7a45a]/[.07] ring-1 ring-[#c7a45a]/40" : ""} ${m.winner === s ? "border-emerald-400/60" : ""} ${blocked ? "opacity-50" : "hover:border-[#c7a45a]/50"}`}>
              <small className="text-[10px] font-black uppercase tracking-widest text-white/40">{mine ? "Your player" : `Player ${s.toUpperCase()}`}</small>
              <h3 className="mt-1 text-xl font-black">{names[s]}</h3>
              <div className="mt-2 text-3xl font-black text-[#e3c77f]">{naira(sidePool(s))}</div>
              <p className="mt-1 text-sm text-white/55">{voters} {voters === 1 ? "backer" : "backers"} &middot; {share(sidePool(s))}% of pool</p>
              {blocked && <p className="mt-2 text-xs text-white/40">You backed {names[lockedSide as Side]}.</p>}
            </button>
          );
        })}
      </div>

      {/* position + live payout */}
      {my.side && (
        <div className={`${card} border-[#c7a45a]/30 p-5`}>
          <div className="text-[10px] font-black uppercase tracking-widest text-white/40">Your position</div>
          <p className="mt-1 text-sm text-white/70">You have <b className="text-white">{naira(my.staked_kobo)}</b> on <b className="text-white">{names[my.side]}</b>.</p>
          {m.status !== "settled" && m.status !== "cancelled" && my.if_win_kobo !== null && (
            <div className="mt-3 rounded-xl border border-[#c7a45a]/30 bg-[#c7a45a]/10 p-4">
              <div className="text-xs text-white/55">If {names[my.side]} wins you collect</div>
              <div className="text-3xl font-black text-[#e3c77f]">{nairaExact(my.if_win_kobo)}</div>
              <div className="text-xs text-white/55">Profit {nairaExact(Math.max(0, my.if_win_kobo - my.staked_kobo))}. This changes as other people stake.</div>
            </div>
          )}
        </div>
      )}

      {/* stake form */}
      {open && v.balance_kobo > 0 && (
        <form className={`${card} p-5`} onSubmit={(e) => { e.preventDefault(); if (chosen && amountOk) setSure(true); }}>
          <h3 className="text-lg font-black">{my.side ? "Add to your stake" : "Place your stake"}</h3>
          <p className="mt-1 text-sm text-white/55">{chosen ? <>Backing <b className="text-white">{names[chosen]}</b>.</> : "Choose a player above."} You can stake part of your balance now and the rest later.</p>
          <label className="mt-4 block text-xs font-bold text-white/55" htmlFor="stake-amt">Amount to stake (naira)</label>
          <div className="mt-1 flex gap-2">
            <input id="stake-amt" inputMode="numeric" className={`${inputCls} text-lg font-bold`} placeholder="e.g. 1000" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))} aria-invalid={Boolean(amtErr)} />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {[500, 1000, 2000].filter((n) => n * 100 <= v.balance_kobo).map((n) => <button key={n} type="button" className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-white/75 hover:border-[#c7a45a]/60" onClick={() => setAmount(String(n))}>{naira(n * 100)}</button>)}
            <button type="button" className="rounded-lg border border-[#c7a45a]/50 px-3 py-1.5 text-xs font-bold text-[#e3c77f]" onClick={() => setAmount(String(Math.floor(v.balance_kobo / 100)))}>All {naira(v.balance_kobo)}</button>
          </div>
          {amtErr && <p className="mt-2 text-sm text-red-300">{amtErr}</p>}
          {chosen && amountOk && (
            <div className="mt-4 rounded-xl border border-[#c7a45a]/30 bg-[#c7a45a]/10 p-4" aria-live="polite">
              <div className="text-xs text-white/55">If {names[chosen]} wins you would collect about</div>
              <div className="text-3xl font-black text-[#e3c77f]">{nairaExact(preview)}</div>
              <div className="text-xs text-white/55">On a total stake of {naira(totalAfter)}. Profit about {nairaExact(Math.max(0, preview - totalAfter))}. Live: it moves as others stake.</div>
            </div>
          )}
          <button className={`${btnGold} mt-4 w-full`} disabled={busy || !chosen || !amountOk}>{chosen && amountOk ? `Stake ${naira(amtKobo)} on ${names[chosen]}` : "Stake"}</button>
        </form>
      )}
      {open && v.balance_kobo === 0 && <Notice tone="info">You have staked your whole balance. You can watch the pool update live.</Notice>}
      {ok && <Notice tone="ok">{ok}</Notice>}
      {err && <Notice tone="err">{err}</Notice>}

      {/* state messages */}
      {m.status === "draft" && <Notice tone="info">This pool has not opened yet. Staff will open it shortly.</Notice>}
      {m.status === "locked" && <Notice tone="warn"><b>The pool is locked.</b> Staking is closed and your profile is view-only. The result appears here once BASE25 publishes it.</Notice>}
      {m.status === "settled" && (
        <Notice tone={my.result === "won" || my.result === "refunded" ? "ok" : "info"}>
          <b>{names[m.winner as Side]} won.</b>{" "}
          {my.side && my.result === "won" && <>You won <b>{nairaExact(my.payout_kobo || 0)}</b>.</>}
          {my.side && my.result === "lost" && <>Your pick lost this time.</>}
          {my.side && my.result === "refunded" && <>Your stakes are being returned.</>}
          {!my.side && <>You did not stake in this match.</>}
          {my.cash_due_kobo !== null && my.cash_due_kobo > 0 && <div className="mt-2">Collect <b>{nairaExact(my.cash_due_kobo)}</b> in cash from BASE25 staff{v.balance_kobo > 0 ? ` (includes your unused balance of ${nairaExact(v.balance_kobo)})` : ""}. {my.collected ? "Already collected." : ""}</div>}
        </Notice>
      )}
      {m.status === "cancelled" && <Notice tone="warn"><b>This match was cancelled.</b> Collect {nairaExact(my.cash_due_kobo ?? v.credit_kobo)} in cash from BASE25 staff.</Notice>}
      <p className="pb-4 text-center text-xs leading-5 text-white/40">The house fee is shown as a percentage of the losing pool. Payouts and refunds are made in cash by BASE25 staff. 18+ only. Play responsibly.</p>

      {sure && chosen && amountOk && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-[#c7a45a]/40 bg-[#12171a] p-6">
            <h2 className="text-xl font-extrabold">Stake {naira(amtKobo)} on {names[chosen]}?</h2>
            <p className="mt-2 text-sm leading-6 text-white/65">If {names[chosen]} wins you collect about <b className="text-[#e3c77f]">{nairaExact(preview)}</b>. The figure moves as others stake. Staked money cannot be taken back. Your remaining balance will be {naira(v.balance_kobo - amtKobo)}.</p>
            <div className="mt-5 flex gap-3"><button className={btnGold} disabled={busy} onClick={stake}>{busy ? "Saving\u2026" : "Confirm stake"}</button><button className={btnGhost} disabled={busy} onClick={() => setSure(false)}>Back</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- staff desk ---------- */
function StaffDesk({ players, setConfirm }: { players: any[]; setConfirm: (c: ConfirmState) => void }) {
  const sb: any = supabase;
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [ov, setOv] = useState<Overview | null>(null);
  const [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const [fresh, setFresh] = useState<NewCode[] | null>(null);
  const [ovError, setOvError] = useState(""), [ovUpdatedAt, setOvUpdatedAt] = useState<number | null>(null);
  const [pendingIssue, setPendingIssue] = useState<PendingCodeIssue | null>(null), [issueBusy, setIssueBusy] = useState(false);
  const issueLock = useRef(false);
  // create match using official player records only
  const [title, setTitle] = useState(""), [aId, setAId] = useState(""), [bId, setBId] = useState(""), [fee, setFee] = useState(10);
  // issue codes
  const [paid, setPaid] = useState(""), [count, setCount] = useState(1), [labels, setLabels] = useState("");

  const loadList = useCallback(async () => {
    if (!sb) return;
    const { data, error } = await sb.rpc("pool_admin_list_matches");
    if (error) { console.error(error); setErr(adminError(error.message)); return; }
    setMatches((data || []) as MatchRow[]);
  }, [sb]);
  const loadOv = useCallback(async (id: string) => {
    if (!sb) return;
    const { data, error } = await sb.rpc("pool_admin_overview", { p_match: id });
    if (error || !data) { console.error(error); setOvError("The latest admin figures could not be loaded. The figures shown may be stale."); return; }
    setOv(data as Overview); setOvError(""); setOvUpdatedAt(Date.now());
  }, [sb]);
  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => { if (!sel) return; void loadOv(sel); const t = setInterval(() => void loadOv(sel), 5000); return () => clearInterval(t); }, [sel, loadOv]);
  useEffect(() => {
    if (!sel) return;
    const raw = localStorage.getItem("b25.pool.issue.pending");
    if (!raw) return;
    try {
      const pending = JSON.parse(raw) as PendingCodeIssue;
      if (pending.matchId === sel) {
        setPendingIssue(pending); setPaid(String(pending.amount)); setCount(pending.count); setLabels(pending.labels);
        setErr("A code batch is awaiting confirmation. Retry the same batch; do not create a new one.");
      } else {
        setErr("A code batch for another match is still unresolved. Select that match and recover it before issuing more codes.");
      }
    } catch { localStorage.removeItem("b25.pool.issue.pending"); }
  }, [sel]);

  async function act(fn: string, args: Record<string, unknown>, done: string): Promise<boolean> {
    setErr(""); setMsg("");
    const { error } = await sb.rpc(fn, args);
    if (error) { console.error(error); setErr(adminError(error.message)); return false; }
    setMsg(done); if (sel) void loadOv(sel); void loadList(); return true;
  }
  const selectedA = players.find((p) => p.id === aId);
  const selectedB = players.find((p) => p.id === bId);
  async function createMatch(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setMsg("");
    if (!selectedA || !selectedB) return setErr("Choose both players from the official BASE25 player list.");
    if (selectedA.id === selectedB.id) return setErr("Choose two different players.");
    const { data, error } = await sb.rpc("pool_admin_create_match", { p_title: title, p_a_name: selectedA.username, p_b_name: selectedB.username, p_a_id: selectedA.id, p_b_id: selectedB.id, p_fee_bps: Math.round(fee * 100), p_min_stake_kobo: 50000 });
    if (error) { console.error(error); return setErr(adminError(error.message)); }
    setMsg("Match created and linked to the official player records. Open the pool when you are ready."); setTitle(""); setAId(""); setBId(""); await loadList(); setOv(null); setSel(data as string);
  }
  async function issue(e: React.FormEvent) {
    e.preventDefault(); if (!ov || issueLock.current) return; setErr(""); setMsg("");
    const amount = Number(paid);
    let storedPending: PendingCodeIssue | null = null;
    const rawPending = localStorage.getItem("b25.pool.issue.pending");
    if (rawPending) { try { storedPending = JSON.parse(rawPending) as PendingCodeIssue; } catch { localStorage.removeItem("b25.pool.issue.pending"); } }
    if (storedPending && storedPending.matchId !== ov.match.id) return setErr("A code batch for another match is unresolved. Recover it before issuing another batch.");
    const existingPending = pendingIssue?.matchId === ov.match.id ? pendingIssue : storedPending;
    if (!existingPending && (!Number.isInteger(amount) || amount < 500)) return setErr("Enter the cash received first, in whole naira (minimum ₦500).");
    const request: PendingCodeIssue = existingPending || {
      matchId: ov.match.id, requestId: crypto.randomUUID(), amount, count, labels,
    };
    if (!existingPending) { setPendingIssue(request); localStorage.setItem("b25.pool.issue.pending", JSON.stringify(request)); }
    issueLock.current = true; setIssueBusy(true);
    const finish = (codes: NewCode[], recovered: boolean) => {
      setFresh(codes); setPendingIssue(null); localStorage.removeItem("b25.pool.issue.pending");
      setLabels(""); setPaid(""); setCount(1);
      setMsg(recovered ? "Code batch recovered safely. No duplicate codes were created." : "Codes issued. Keep this list until every code is handed to the correct cash payer.");
      void loadOv(ov.match.id);
    };
    try {
      const { data: recovered, error: recoveryError } = await sb.rpc("pool_admin_recover_code_batch", { p_request_id: request.requestId });
      if (!recoveryError && recovered) { finish(recovered as NewCode[], true); return; }
      const { data, error } = await sb.rpc("pool_admin_generate_codes_idempotent", {
        p_match: request.matchId, p_count: request.count, p_credit_kobo: request.amount * 100,
        p_labels: request.labels.split("\n").map((s) => s.trim()), p_request_id: request.requestId,
      });
      if (error || !data) {
        console.error(error);
        const message = error?.message || "";
        setErr(/configure|encryption secret/i.test(message) ? adminError(message) : "We could not confirm code delivery. Retry this same batch to recover it safely; do not start another batch.");
        return;
      }
      finish(data as NewCode[], false);
    } catch (issueError) {
      console.error(issueError);
      setErr("We could not reach BASE25 to confirm code delivery. Retry this same batch; it uses the same request ID and cannot create a duplicate.");
    } finally { issueLock.current = false; setIssueBusy(false); }
  }

    const m = ov?.match;
  return (
    <div className="space-y-4">
      {msg && <Notice tone="ok">{msg}</Notice>}
      {err && <Notice tone="err">{err}</Notice>}

      <form onSubmit={createMatch} className={`${card} p-5`}>
        <h2 className="text-xl font-black">Publish a match</h2>
        <p className="mt-1 text-sm text-white/55">These two players appear on the viewer page. They only play; they do not take part in the pool.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-white/55">Title<input className={`${inputCls} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Saturday main event" required minLength={3} /></label>
          <label className="text-xs font-bold text-white/55">House fee (% of the losing pool)<input className={`${inputCls} mt-1`} type="number" min={0} max={30} step={0.5} value={fee} onChange={(e) => setFee(Number(e.target.value))} /></label>
          <label className="text-xs font-bold text-white/55">Player A<select className={`${inputCls} mt-1`} value={aId} onChange={(e) => setAId(e.target.value)} required><option value="">Select official player</option>{players.map((p) => <option key={p.id} value={p.id}>{p.username}</option>)}</select></label>
          <label className="text-xs font-bold text-white/55">Player B<select className={`${inputCls} mt-1`} value={bId} onChange={(e) => setBId(e.target.value)} required><option value="">Select official player</option>{players.map((p) => <option key={p.id} value={p.id}>{p.username}</option>)}</select></label>
        </div>
        <button className={`${btnGold} mt-4`} disabled={!selectedA || !selectedB || selectedA.id === selectedB.id}>Create match</button>
      </form>

      <section className={`${card} p-5`}>
        <h2 className="text-xl font-black">Matches</h2>
        {matches.length === 0 && <p className="mt-2 text-sm text-white/45">No matches yet.</p>}
        <div className="mt-3 space-y-2">
          {matches.map((x) => (
            <button key={x.id} onClick={() => { setSel(x.id); setOv(null); setOvError(""); setOvUpdatedAt(null); setFresh(null); setPendingIssue(null); }} className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left ${sel === x.id ? "border-[#c7a45a]" : "border-white/10"}`}>
              <span><b className="block">{x.title}</b><small className="text-white/45">{x.player_a} vs {x.player_b}</small></span>
              <span className="flex items-center gap-3"><Chip tone={x.status === "open" ? "green" : x.status === "settled" ? "gold" : "plain"}>{x.status}</Chip><b className={gold}>{naira(x.a_kobo + x.b_kobo)}</b></span>
            </button>
          ))}
        </div>
      </section>

      {ovError && !ov && <Notice tone="err">{ovError} No current admin figures are available for this match.</Notice>}
      {ov && m && (
        <>
          <section className={`${card} p-5`}>
            {ovError && <div className="mb-4"><Notice tone="err">{ovError} {ovUpdatedAt ? `Last successful refresh: ${new Date(ovUpdatedAt).toLocaleTimeString("en-NG")}.` : "No successful refresh yet."}</Notice></div>}
            <div className="flex flex-wrap items-center justify-between gap-3"><div><Chip tone={m.status === "open" ? "green" : m.status === "settled" ? "gold" : "plain"}>{m.status}</Chip><h2 className="mt-2 text-2xl font-black">{m.title}</h2><p className="text-sm text-white/50">{m.player_a} vs {m.player_b} &middot; fee {m.fee_percent}% of the losing pool</p></div></div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              <Stat label={m.player_a} value={naira(ov.pools.a_kobo)} sub={`${ov.pools.a_voters} backers`} />
              <Stat label={m.player_b} value={naira(ov.pools.b_kobo)} sub={`${ov.pools.b_voters} backers`} />
              <Stat label="Total staked" value={naira(ov.pools.total_kobo)} sub="in the pool" />
              <Stat label="Gross cash received" value={naira(ov.codes.credit_kobo)} sub="all issued codes" />
              <Stat label="Active code credit" value={naira(ov.codes.active_credit_kobo)} sub={`${naira(ov.codes.unstaked_now_kobo)} still unstaked`} />
              <Stat label="Revoked refunds due" value={naira(ov.codes.revoked_refund_due_kobo)} sub={`${naira(ov.codes.revoked_refunded_kobo)} already returned`} />
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <Notice tone="info">If <b>{m.player_a}</b> wins: pay winners at most <b>{nairaExact(ov.exposure.if_a_wins.max_payout_kobo)}</b>, fee <b>{nairaExact(ov.exposure.if_a_wins.fee_kobo)}</b></Notice>
              <Notice tone="info">If <b>{m.player_b}</b> wins: pay winners at most <b>{nairaExact(ov.exposure.if_b_wins.max_payout_kobo)}</b>, fee <b>{nairaExact(ov.exposure.if_b_wins.fee_kobo)}</b></Notice>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {m.status === "draft" && <button className={btnGold} onClick={() => setConfirm({ title: "Open the pool?", body: "Viewers with a code will be able to stake.", run: async () => { await act("pool_admin_open", { p_match: m.id }, "Pool opened."); } })}>Open pool</button>}
              {m.status === "open" && <button className={btnGold} onClick={() => setConfirm({ title: "Lock the pool?", body: "Nobody can stake after this and every profile becomes view-only. This cannot be undone.", word: "LOCK", danger: true, run: async () => { await act("pool_admin_lock", { p_match: m.id }, "Pool locked. All viewers are now view-only."); } })}>Lock pool</button>}
              {m.status === "locked" && (["a", "b"] as Side[]).map((s) => (
                <button key={s} className={btnGold} onClick={() => setConfirm({ title: `Publish ${s === "a" ? m.player_a : m.player_b} as the winner?`, body: "This calculates every payout and cannot be undone.", word: "PUBLISH", danger: true, run: async () => { await act("pool_admin_publish_winner", { p_match: m.id, p_winner: s }, "Winner published. Payouts are calculated."); } })}>Winner: {s === "a" ? m.player_a : m.player_b}</button>
              ))}
              {["draft", "open", "locked"].includes(m.status) && <button className={btnGhost} onClick={() => setConfirm({ title: "Cancel and refund everyone?", body: "Every stake and balance is marked for refund in cash. This cannot be undone.", word: "CANCEL", danger: true, run: async () => { await act("pool_admin_cancel", { p_match: m.id, p_reason: "Cancelled by admin" }, "Match cancelled. Return each ticket in cash."); } })}>Cancel and refund</button>}
            </div>
            {m.status === "settled" && <div className="mt-4"><Notice tone="ok">Settled. Staked {naira(m.total_pool_kobo || 0)}: winners paid {nairaExact(m.paid_out_kobo || 0)}, fee {nairaExact(m.fee_kobo || 0)}, rounding left {m.dust_kobo || 0} kobo. Unused balances to return: {nairaExact(m.unstaked_kobo || 0)}.</Notice></div>}
          </section>

          {["draft", "open"].includes(m.status) && (
            <form onSubmit={issue} className={`${card} p-5`}>
              <h2 className="text-xl font-black">Issue access codes</h2>
              <p className="mt-1 text-sm text-white/55">Enter the cash you received first. Each code is worth exactly that amount, and the viewer can never stake more than it.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-bold text-white/55">Cash received per code (naira)<input className={`${inputCls} mt-1 text-lg font-bold`} inputMode="numeric" value={paid} disabled={Boolean(pendingIssue) || issueBusy} onChange={(e) => setPaid(e.target.value.replace(/[^0-9]/g, ""))} placeholder="e.g. 2000" required /></label>
                <label className="text-xs font-bold text-white/55">How many codes<input className={`${inputCls} mt-1`} type="number" min={1} max={100} value={count} disabled={Boolean(pendingIssue) || issueBusy} onChange={(e) => setCount(Number(e.target.value))} /></label>
              </div>
              <label className="mt-3 block text-xs font-bold text-white/55">Who is it for? One name per line (optional, only staff see this)<textarea className={`${inputCls} mt-1`} rows={3} value={labels} disabled={Boolean(pendingIssue) || issueBusy} onChange={(e) => setLabels(e.target.value)} /></label>
              <button className={`${btnGold} mt-4`} disabled={!paid || issueBusy || (!pendingIssue && (!Number.isInteger(Number(paid)) || Number(paid) < 500))}>{issueBusy ? "Issuing / recovering…" : pendingIssue ? `Retry / recover same batch (${pendingIssue.count} code${pendingIssue.count === 1 ? "" : "s"})` : `Generate ${count} code${count === 1 ? "" : "s"} worth ${paid ? naira(Number(paid) * 100) : "₦?"} each`}</button>
              {pendingIssue && <p className="mt-2 text-xs text-amber-200">This request is locked to its original amount and labels. Retrying uses the same request ID, so it cannot issue a second batch.</p>}
            </form>
          )}
          {fresh && (
            <section className={`${card} border-[#c7a45a]/40 p-5`}>
              <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-black">New codes (shown once)</h2><button className={btnGhost} onClick={() => navigator.clipboard.writeText(fresh.map((c) => `#${c.ticket_no} ${c.code} ${naira(c.credit_kobo)} ${c.holder_label ?? ""}`).join("\n"))}>Copy all</button></div>
              <p className="mt-1 text-sm text-white/55">Write each code on a slip. Hand it over only after the cash is received. Do not give codes to the two players in this match.</p>
              <div className="mt-3 divide-y divide-white/10">{fresh.map((c) => <div className="flex items-center gap-4 py-2.5" key={c.ticket_no}><b className="w-10">#{c.ticket_no}</b><code className="font-mono text-lg tracking-widest text-[#e3c77f]">{c.code}</code><span className="font-bold">{naira(c.credit_kobo)}</span><span className="text-sm text-white/45">{c.holder_label ?? ""}</span></div>)}</div>
            </section>
          )}

          <section className={`${card} p-5`}>
            <h2 className="text-xl font-black">Tickets, balances and potential winners</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-[10px] uppercase tracking-wider text-white/40"><tr>{["#", "Holder", "Used", "Backed", "Paid in", "Staked", "Left", m.status === "settled" || m.status === "cancelled" ? "Cash due" : "Wins if right", ""].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
                <tbody>
                  {ov.tickets.map((t) => (
                    <tr key={t.code_id} className={`border-t border-white/10 ${t.code_status === "revoked" ? "opacity-40" : ""}`}>
                      <td className="px-2 py-2.5">{t.ticket_no}</td>
                      <td className="px-2 py-2.5">{t.holder_label ?? "-"}{t.nickname && <small className="block text-white/35">{t.nickname}</small>}</td>
                      <td className="px-2 py-2.5">{t.redeemed ? "Yes" : "No"}</td>
                      <td className="px-2 py-2.5">{t.side ? (t.side === "a" ? m.player_a : m.player_b) : "-"}</td>
                      <td className="px-2 py-2.5">{naira(t.credit_kobo)}</td>
                      <td className="px-2 py-2.5">{naira(t.staked_kobo)}</td>
                      <td className="px-2 py-2.5">{naira(t.balance_kobo)}</td>
                      <td className="px-2 py-2.5 font-bold text-[#e3c77f]">{t.code_status === "revoked" || m.status === "settled" || m.status === "cancelled" ? (t.cash_due_kobo ? nairaExact(t.cash_due_kobo) : "-") : t.if_wins_kobo ? nairaExact(t.if_wins_kobo) : "-"}</td>
                      <td className="px-2 py-2.5">
                        {(t.code_status === "revoked" || m.status === "settled" || m.status === "cancelled") && (t.cash_due_kobo || 0) > 0 && (t.paid_at ? <Chip tone="green">Paid / refunded</Chip> : <button className={`${btnGold} !px-3 !py-1.5 !text-xs`} onClick={() => setConfirm({ title: `Hand over ${nairaExact(t.cash_due_kobo || 0)}?`, body: `Ticket #${t.ticket_no}. Only confirm once the cash has been handed over.`, run: async () => { await act("pool_admin_mark_paid", { p_code_id: t.code_id }, "Marked as paid."); } })}>Mark paid</button>)}
                        {["draft", "open"].includes(m.status) && !t.side && t.code_status === "active" && <button className="text-xs font-bold text-red-300 underline" onClick={() => setConfirm({ title: `Revoke ticket #${t.ticket_no}?`, body: "The code stops working. Its cash must be returned.", run: async () => { await act("pool_admin_revoke_code", { p_code_id: t.code_id }, "Code revoked."); } })}>Revoke</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {ov.tickets.length === 0 && <p className="py-4 text-sm text-white/45">No codes yet.</p>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}