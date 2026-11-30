"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SiteNavigation from "@/components/SiteNavigation";

type PlayerOption = { id: string; username: string; player_code: string; elo_rating: number; designation: string; account_status: string };
type Challenge = {
  id: string;
  challenger_player_id: string;
  challenged_player_id: string;
  status: string;
  created_at: string;
  responded_at: string | null;
  accepted_at: string | null;
  expires_at: string;
  completed_at: string | null;
  official_match_id: string | null;
  challenger: { id: string; username: string; player_code: string } | null;
  challenged: { id: string; username: string; player_code: string } | null;
  official_match: { id: string; played_at: string; player_one_id: string; player_two_id: string; player_one_score: number; player_two_score: number; winner_id: string } | null;
};

const statusLabel: Record<string, string> = {
  pending: "Awaiting response", accepted: "Accepted", declined: "Declined",
  expired: "Expired", cancelled: "Cancelled", completed: "Completed"
};

function dateLabel(value?: string | null) {
  return value ? new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export default function ChallengesPage() {
  const [playerId, setPlayerId] = useState("");
  const [players, setPlayers] = useState<PlayerOption[]>([]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState<"all" | "incoming" | "outgoing">("all");

  const load = useCallback(async () => {
    if (!supabase) { setMessage("Challenges are unavailable right now."); setLoading(false); return; }
    const { data: mine, error: mineError } = await supabase.rpc("get_my_base25_player_profile");
    const own = Array.isArray(mine) ? mine[0] : mine;
    if (mineError || !own?.id) { setMessage("Log in with your linked BASE25 player account to use challenges."); setLoading(false); return; }
    setPlayerId(own.id);
    const opponentFromProfile = new URLSearchParams(window.location.search).get("opponent");
    if (opponentFromProfile && opponentFromProfile !== own.id) setSelected(opponentFromProfile);
    const [challengeResult, playerResult] = await Promise.all([
      supabase.from("player_challenges")
        .select("id,challenger_player_id,challenged_player_id,status,created_at,responded_at,accepted_at,expires_at,completed_at,official_match_id,challenger:players!player_challenges_challenger_player_id_fkey(id,username,player_code),challenged:players!player_challenges_challenged_player_id_fkey(id,username,player_code),official_match:matches!player_challenges_official_match_id_fkey(id,played_at,player_one_id,player_two_id,player_one_score,player_two_score,winner_id)")
        .order("created_at", { ascending: false }).limit(100),
      supabase.from("players").select("id,username,player_code,elo_rating,designation,account_status").in("account_status", ["active", "new"]).neq("designation", "boardman").order("username")
    ]);
    if (challengeResult.error) setMessage(challengeResult.error.message);
    else setChallenges((challengeResult.data || []) as unknown as Challenge[]);
    if (playerResult.error) setMessage(playerResult.error.message);
    else setPlayers(((playerResult.data || []) as PlayerOption[]).filter(p => p.id !== own.id));
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!supabase) { void load(); return; }
    let active = true;
    const refreshForSession = async () => {
      const { data: { session } } = await supabase!.auth.getSession();
      if (!active) return;
      if (!session?.user) {
        setPlayerId("");
        setChallenges([]);
        setPlayers([]);
        setMessage("Log in with your linked BASE25 player account to use challenges.");
        setLoading(false);
        return;
      }
      setLoading(true);
      await load();
    };
    void refreshForSession();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user) {
        setLoading(true);
        window.setTimeout(() => { if (active) void load(); }, 0);
      } else {
        setPlayerId("");
        setChallenges([]);
        setPlayers([]);
        setMessage("Log in with your linked BASE25 player account to use challenges.");
        setLoading(false);
      }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [load]);

  const visible = useMemo(() => challenges.filter(c =>
    filter === "all" || (filter === "incoming" ? c.challenged_player_id === playerId : c.challenger_player_id === playerId)
  ), [challenges, filter, playerId]);

  async function sendChallenge() {
    if (!supabase || !selected || busyId) return;
    setBusyId("send"); setMessage("");
    const { error } = await supabase.rpc("create_player_challenge", { p_opponent_player_id: selected });
    if (error) setMessage(error.message);
    else { setMessage("Challenge sent. Your opponent has 48 hours to respond."); setSelected(""); await load(); }
    setBusyId("");
  }

  async function respond(id: string, accept: boolean) {
    if (!supabase || busyId) return;
    setBusyId(id); setMessage("");
    const { error } = await supabase.rpc("respond_to_player_challenge", { p_challenge_id: id, p_accept: accept });
    if (error) setMessage(error.message);
    else setMessage(accept ? "Challenge accepted." : "Challenge declined.");
    await load(); setBusyId("");
  }

  async function cancel(id: string) {
    if (!supabase || busyId) return;
    setBusyId(id); setMessage("");
    const { error } = await supabase.rpc("cancel_player_challenge", { p_challenge_id: id });
    if (error) setMessage(error.message);
    else setMessage("Challenge cancelled.");
    await load(); setBusyId("");
  }

  if (loading) return <main className="shell"><SiteNavigation /><p style={{ padding: 24 }}>Loading challenges…</p></main>;

  return <main className="shell redesign-shell">
    <SiteNavigation />
    <section className="challenge-page">
      <header className="challenge-heading">
        <div><small>BASE25 PRO · PLAYER COMPETITION</small><h1>Player Challenges</h1><p>Challenge a player. Accept the call. Let the official match decide.</p></div>
        <Link href="/account">My account</Link>
      </header>

      {!playerId ? <div className="challenge-empty"><h2>Player account required</h2><p>{message || "Sign in with your linked BASE25 player account to send and manage challenges."}</p><Link href="/login">Player login →</Link></div> : <>
        <section className="challenge-compose">
          <div><small>MAKE YOUR MOVE</small><h2>Who do you want to challenge?</h2><p>Choose a BASE25 player. House profiles can appear here too; Boardman is excluded.</p></div>
          <div className="challenge-compose-controls">
            <select value={selected} onChange={e => setSelected(e.target.value)}>
              <option value="">Select opponent</option>
              {players.map(p => <option key={p.id} value={p.id}>@{p.username} · {p.player_code} · {Number(p.elo_rating || 1000).toLocaleString()} ELO</option>)}
            </select>
            <button type="button" onClick={sendChallenge} disabled={!selected || !!busyId}>{busyId === "send" ? "Sending…" : "Send challenge"}</button>
          </div>
          <small className="challenge-rule">A challenge expires after 48 hours if the opponent does not respond. Players must have a linked account to accept. No money or stakes are attached.</small>
        </section>

        <section className="challenge-history">
          <div className="challenge-history-head"><div><small>YOUR RECORD</small><h2>Challenge history</h2></div>
            <div className="challenge-filters">
              <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All</button>
              <button className={filter === "incoming" ? "active" : ""} onClick={() => setFilter("incoming")}>Received</button>
              <button className={filter === "outgoing" ? "active" : ""} onClick={() => setFilter("outgoing")}>Sent</button>
            </div>
          </div>
          {visible.length === 0 ? <div className="challenge-empty"><h3>No challenges yet</h3><p>Your sent and received challenges will appear here.</p></div> :
            <div className="challenge-list">{visible.map(c => {
              const incoming = c.challenged_player_id === playerId;
              const opponent = incoming ? c.challenger : c.challenged;
              const expired = c.status === "pending" && new Date(c.expires_at).getTime() <= Date.now();
              const state = expired ? "expired" : c.status;
              return <article className="challenge-item" key={c.id}>
                <div className="challenge-item-main">
                  <div className="challenge-player"><b>@{opponent?.username || "Player"}</b><span>{opponent?.player_code || "BASE25 player"} · {incoming ? "Challenged you" : "You challenged"}</span></div>
                  <span className={"challenge-status status-" + state}>{statusLabel[state] || state}</span>
                </div>
                <div className="challenge-meta"><span>Created {dateLabel(c.created_at)}</span>{c.accepted_at && <span>Accepted {dateLabel(c.accepted_at)}</span>}</div>
                {state === "pending" && incoming && <div className="challenge-actions"><button disabled={!!busyId} onClick={() => respond(c.id, true)}>{busyId === c.id ? "Saving…" : "Accept"}</button><button className="secondary" disabled={!!busyId} onClick={() => respond(c.id, false)}>Decline</button></div>}
                {state === "pending" && !incoming && <div className="challenge-actions"><button className="secondary" disabled={!!busyId} onClick={() => cancel(c.id)}>Cancel challenge</button></div>}
                {state === "accepted" && <p className="challenge-note">Both players have agreed. Play the match at BASE25 and ask an admin to record the official result.</p>}
                {state === "completed" && c.official_match_id && <div className="challenge-completed"><span>Official result · {c.official_match ? (c.official_match.winner_id === playerId ? "You won" : "You lost") + " · " + (c.official_match.player_one_id === playerId ? c.official_match.player_one_score + " – " + c.official_match.player_two_score : c.official_match.player_two_score + " – " + c.official_match.player_one_score) : "Recorded"} · {dateLabel(c.completed_at)}</span><Link href={"/matches/" + c.official_match_id}>View official match →</Link></div>}
                {state === "expired" && <p className="challenge-note">This challenge was not accepted within 48 hours.</p>}
              </article>;
            })}</div>
          }
        </section>
      </>}
      {message && <p className="challenge-message" role="status">{message}</p>}
    </section>
    <style jsx>{`
      .challenge-page{max-width:900px;margin:26px auto 110px;padding:0 15px;color:#f2f5ef}
      .challenge-heading{display:flex;justify-content:space-between;align-items:center;gap:18px;margin-bottom:22px}
      .challenge-heading small,.challenge-compose small,.challenge-history-head small{font:700 10px monospace;letter-spacing:.16em;color:#c5f36a}
      .challenge-heading h1{font-size:clamp(28px,5vw,42px);margin:7px 0}.challenge-heading p,.challenge-compose p{color:#aab7a4;margin:0;font-size:13px}
      .challenge-heading>a{color:#c5f36a;font-size:12px;white-space:nowrap}
      .challenge-compose,.challenge-history{border:1px solid #304b36;border-radius:17px;background:#0b1710;padding:20px;margin-bottom:16px}
      .challenge-compose h2,.challenge-history h2{font-size:21px;margin:7px 0}
      .challenge-compose-controls{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;margin-top:17px}
      .challenge-compose select{min-width:0;background:#07100b;border:1px solid #52664a;border-radius:10px;color:#f2f5ef;padding:13px;font-size:13px}
      .challenge-compose-controls button,.challenge-actions button{border:1px solid #c5f36a;border-radius:10px;background:#c5f36a;color:#11180e;font-weight:800;padding:12px 16px}
      button:disabled{opacity:.55}.challenge-rule{display:block;color:#879789;font-size:10px;margin-top:12px}
      .challenge-history-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}
      .challenge-filters{display:flex;gap:4px;padding:4px;border:1px solid #293b2e;border-radius:10px;background:#07100b}
      .challenge-filters button{border:0;background:transparent;color:#aab7a4;border-radius:7px;padding:8px 10px;font-size:11px}
      .challenge-filters button.active{background:#c5f36a;color:#10170e;font-weight:800}
      .challenge-empty{padding:24px 12px;text-align:center;border:1px dashed #354b38;border-radius:12px;color:#aab7a4}
      .challenge-empty h2,.challenge-empty h3{color:#f2f5ef;margin:0 0 7px}.challenge-empty p{font-size:12px;margin:0 0 10px}
      .challenge-empty a{color:#c5f36a;font-size:12px}
      .challenge-list{display:grid}.challenge-item{padding:15px 0;border-top:1px solid #25372b}
      .challenge-item-main{display:flex;justify-content:space-between;align-items:center;gap:12px}
      .challenge-player{display:grid;gap:5px;min-width:0}.challenge-player b{font-size:15px}.challenge-player span,.challenge-meta,.challenge-note{font-size:11px;color:#91a092}
      .challenge-status{font:700 9px monospace;letter-spacing:.04em;border:1px solid #43583e;border-radius:20px;padding:6px 9px;white-space:nowrap;color:#d5e0d1}
      .status-pending{color:#f0d36a;border-color:#78672e}.status-accepted,.status-completed{color:#c5f36a;border-color:#557b36}.status-declined,.status-expired,.status-cancelled{color:#a4aaa4}
      .challenge-meta{display:flex;flex-wrap:wrap;gap:14px;margin-top:9px}
      .challenge-actions{display:flex;gap:8px;margin-top:12px}.challenge-actions button{font-size:11px;padding:9px 14px}.challenge-actions button.secondary{background:transparent;color:#c5f36a}
      .challenge-note{margin:10px 0 0;line-height:1.5}
      .challenge-completed{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:10px;font-size:11px;color:#91a092}.challenge-completed a{color:#c5f36a}
      .challenge-message{padding:11px 14px;border:1px solid #3b5739;border-radius:10px;color:#c5f36a;font-size:12px}
      @media(max-width:560px){.challenge-page{margin-top:15px}.challenge-heading{align-items:flex-start}.challenge-compose,.challenge-history{padding:15px}.challenge-compose-controls{grid-template-columns:1fr}.challenge-compose-controls button{height:46px}.challenge-history-head{align-items:flex-start;flex-direction:column}.challenge-filters{width:100%}.challenge-filters button{flex:1}.challenge-item-main{align-items:flex-start}}
    `}</style>
  </main>;
}
