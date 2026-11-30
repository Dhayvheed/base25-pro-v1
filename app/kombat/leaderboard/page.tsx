"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Rating = {
  player_id: string;
  all_time_elo: number;
  highest_elo: number;
  ranked_matches: number;
  ranked_wins: number;
  ranked_losses: number;
};
type Player = { id: string; username: string | null; photo_url?: string | null };
type Match = {
  id: string;
  player_one_id: string;
  player_two_id: string;
  winner_id: string | null;
  player_one_score: number | null;
  player_two_score: number | null;
  match_format: string | null;
  published_at: string;
};
type BoardRow = Rating & { player: Player | null };

const panel: React.CSSProperties = {
  background: "linear-gradient(145deg,#171717,#101010)",
  border: "1px solid #292929",
  borderRadius: 16,
  padding: 18,
};
const gold = "#e8b84b";
const muted: React.CSSProperties = { color: "#969696" };
const number = (value: number) => Number(value || 0).toLocaleString("en-NG");
const dateLabel = (value: string) => new Date(value).toLocaleString("en-NG", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

export default function KombatLeaderboardPage() {
  const [rows, setRows] = useState<BoardRow[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [players, setPlayers] = useState<Map<string, Player>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) {
      setError("Kombat data is unavailable because the database connection is not configured.");
      setLoading(false);
      return;
    }

    const [ratingResult, matchResult] = await Promise.all([
      supabase
        .from("kombat_ratings")
        .select("player_id,all_time_elo,highest_elo,ranked_matches,ranked_wins,ranked_losses")
        .gt("ranked_matches", 0)
        .order("all_time_elo", { ascending: false })
        .order("ranked_matches", { ascending: false }),
      supabase
        .from("kombat_matches")
        .select("id,player_one_id,player_two_id,winner_id,player_one_score,player_two_score,match_format,published_at")
        .eq("match_type", "ranked")
        .eq("status", "published")
        .not("published_at", "is", null)
        .is("voided_at", null)
        .order("published_at", { ascending: false })
        .limit(8),
    ]);

    if (ratingResult.error || matchResult.error) {
      setError(
        ratingResult.error?.message ||
        matchResult.error?.message ||
        "Kombat standings could not be loaded."
      );
      setLoading(false);
      return;
    }

    const ratingRows = (ratingResult.data || []) as Rating[];
    const matchRows = (matchResult.data || []) as Match[];
    const ids = [...new Set([
      ...ratingRows.map((row) => row.player_id),
      ...matchRows.flatMap((row) => [row.player_one_id, row.player_two_id]),
    ])];

    let playerMap = new Map<string, Player>();
    if (ids.length) {
      const playerResult = await supabase
        .from("players")
        .select("id,username,photo_url")
        .in("id", ids);
      if (!playerResult.error) {
        playerMap = new Map(
          ((playerResult.data || []) as Player[]).map((player) => [player.id, player])
        );
      }
    }

    setPlayers(playerMap);
    setRows(ratingRows.map((row) => ({ ...row, player: playerMap.get(row.player_id) || null })));
    setMatches(matchRows);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (!active) return;
      await load();
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    const channel = supabase?.channel("kombat-leaderboard-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "kombat_matches" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "kombat_ratings" }, refresh)
      .subscribe();
    return () => {
      active = false;
      window.clearInterval(timer);
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [load]);

  const playerName = (id: string) => players.get(id)?.username || "BASE25 Player";

  return (
    <main style={{ minHeight: "100vh", background: "#090909", color: "#f5f5f5", padding: "22px 16px 56px", fontFamily: "Arial,sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 760, margin: "0 auto", display: "grid", gap: 16 }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Link href="/" style={{ color: "#f5f5f5", textDecoration: "none", fontWeight: 900, letterSpacing: 1 }}>BASE25 <span style={{ color: gold }}>PRO</span></Link>
          <Link href="/kombat" style={{ color: "#aaa", textDecoration: "none", fontSize: 13 }}>Kombat Arena</Link>
        </header>

        <section style={{ ...panel, padding: 24, background: "radial-gradient(circle at 85% 15%,#4a2515 0,#1b1110 34%,#111 72%)", borderColor: "#54351f" }}>
          <div style={{ color: gold, fontSize: 10, fontWeight: 800, letterSpacing: 2 }}>MORTAL KOMBAT 11 · BASE25 PRO</div>
          <h1 style={{ fontSize: "clamp(34px,8vw,52px)", lineHeight: 1, margin: "13px 0 8px", letterSpacing: -1 }}>KOMBAT <span style={{ color: gold }}>LEADERBOARD</span></h1>
          <p style={{ ...muted, margin: 0, fontSize: 13, lineHeight: 1.6 }}>Ranked by lifetime Kombat ELO. Only published, non-voided ranked matches count.</p>
          <div style={{ display: "flex", gap: 9, marginTop: 20, flexWrap: "wrap" }}>
            <span style={{ background: gold, color: "#17120a", borderRadius: 8, padding: "10px 13px", fontWeight: 800, fontSize: 12 }}>ALL-TIME RANKINGS</span>
          </div>
        </section>

        <section style={panel}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 12, marginBottom: 12 }}>
            <div><div style={{ color: gold, fontSize: 10, letterSpacing: 1.6, fontWeight: 800 }}>THE RANKINGS</div><h2 style={{ margin: "5px 0 0", fontSize: 23 }}>King of the Arena</h2></div>
            <span style={{ ...muted, fontSize: 11 }}>LIVE · 15s refresh</span>
          </div>
          {loading ? <p style={muted}>Loading Kombat standings…</p> : error ? <p role="alert" style={{ color: "#ffb1a8", fontSize: 13 }}>{error}</p> : rows.length ? rows.map((row, index) => (
            <div key={row.player_id} style={{ display: "grid", gridTemplateColumns: "34px minmax(0,1fr) auto", gap: 12, alignItems: "center", padding: "14px 0", borderTop: "1px solid #292929" }}>
              <strong style={{ color: index === 0 ? gold : "#888" }}>#{index + 1}</strong>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.player?.username || "BASE25 Player"}</strong>
                <span style={{ ...muted, display: "block", fontSize: 11, marginTop: 4 }}>{row.ranked_wins}W · {row.ranked_losses}L · {row.ranked_matches} ranked matches</span>
              </div>
              <strong style={{ color: gold, fontSize: 18, fontVariantNumeric: "tabular-nums" }}>{number(row.all_time_elo)}</strong>
            </div>
          )) : <p style={muted}>No ranked Kombat results have been published yet.</p>}
        </section>

        <section style={panel}>
          <div style={{ color: gold, fontSize: 10, letterSpacing: 1.6, fontWeight: 800, marginBottom: 8 }}>RECENT RANKED RESULTS</div>
          <h2 style={{ margin: "0 0 12px", fontSize: 21 }}>Latest battles</h2>
          {loading ? <p style={muted}>Loading matches…</p> : matches.length ? matches.map((match) => (
            <div key={match.id} style={{ borderTop: "1px solid #292929", padding: "13px 0", display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 10, alignItems: "center" }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ fontSize: 13, display: "block" }}>{playerName(match.player_one_id)} vs {playerName(match.player_two_id)}</strong>
                <span style={{ ...muted, fontSize: 10, display: "block", marginTop: 5 }}>{(match.match_format || "Ranked").toUpperCase()} · {dateLabel(match.published_at)}</span>
              </div>
              <strong style={{ color: gold, fontSize: 11, textAlign: "right" }}>{match.winner_id ? playerName(match.winner_id) + " WON" : "PUBLISHED"}</strong>
            </div>
          )) : !error && <p style={muted}>No published ranked battles yet.</p>}
        </section>
        <footer style={{ ...muted, textAlign: "center", fontSize: 10 }}>KOMBAT RATINGS ARE SEPARATE FROM BILLIARDS AND FIFA</footer>
      </div>
    </main>
  );
}
