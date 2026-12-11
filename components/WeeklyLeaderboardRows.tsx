"use client";

import Link from "next/link";

function projectedPrize(potAmount: number, rank: number) {
  const first = Math.floor(potAmount * 0.5);
  const second = Math.floor(potAmount * 0.3);
  return rank === 1 ? first : rank === 2 ? second : potAmount - first - second;
}

function money(value: number) {
  return "₦" + Number(value || 0).toLocaleString("en-NG");
}

export type WeeklyLeaderboardPlayer = {
  id: string;
  player_code: string;
  username: string;
  photo_url: string | null;
  elo_rating: number;
  wins: number;
  losses: number;
  designation?: "regular" | "house_ghost" | "boardman";
  second_chance?: boolean;
  hasBoardmanSlayerBadge?: boolean;
  boardmanBonusPoints?: number;
};

function DesignationBadge({ designation, variant }: { designation?: WeeklyLeaderboardPlayer["designation"]; variant: "home" | "competition" }) {
  const normalizedDesignation = String(designation || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (normalizedDesignation === "boardman") {
    return <span className="home-v2-designation-tag is-boardman">BOARDMAN 💀</span>;
  }
  if (normalizedDesignation === "house_ghost" || normalizedDesignation === "house_ghosts") {
    return <span className="home-v2-designation-tag">HOUSE GHOSTS 👻</span>;
  }
  return null;
}

function HomeRows({ players, potAmount }: { players: WeeklyLeaderboardPlayer[]; potAmount: number | null }) {
  const rankColors = ["#F2C230", "#2F5FD0", "#D9402F", "#7B3FA0", "#E8782A"];
  const orderedPlayers = [...players].sort((a, b) => Number(b.designation === "boardman") - Number(a.designation === "boardman"));
  return <>{orderedPlayers.map((player, index) => {
    const rank = player.designation === "boardman" || player.designation === "house_ghost" ? null : orderedPlayers.slice(0, index).filter((p) => p.designation !== "boardman" && p.designation !== "house_ghost").length + 1;
    const rankNumber = rank ?? 0;
    return <Link className={"home-v2-player-row " + (rank === 1 ? "is-first" : "")} href={"/players/" + player.id} key={player.id}>
      <span className={"home-v2-rank " + (rank === null ? "rank-boardman" : "rank-" + rankNumber)}>{rank === null ? <span className="home-v2-boardman-rank">{player.designation === "house_ghost" ? "👻" : "B"}</span> : <span className="home-v2-rank-ball" style={{ background: rankColors[rankNumber - 1] || "#52634b" }}><i>{rank}</i></span>}</span>
      <span className="home-v2-player">
        <span className="home-v2-avatar">{player.photo_url ? <img src={player.photo_url} alt="" /> : player.username?.[0]?.toUpperCase() || "?"}</span>
        <span className="home-v2-player-copy">
          <strong>{player.username}{rank === 1 && <span className="home-v2-player-crown" aria-label="First place">♛</span>}</strong>
          <DesignationBadge designation={player.designation} variant="home" />
          {player.second_chance && <span className="home-v2-designation-tag is-second-chance">SECOND CHANCE</span>}
          {player.hasBoardmanSlayerBadge && <span className="home-v2-designation-tag is-boardman-slayer">BOARDMAN SLAYER ⚔</span>}
          <small>{player.player_code}</small>
          {rank !== null && rank <= 3 && potAmount !== null && <small style={{ color: "#c8f169", fontSize: 10, fontWeight: 800 }}>Projected winnings · {money(projectedPrize(potAmount, rank))}</small>}
        </span>
      </span>
      <strong className="home-v2-record">{player.wins}W / {player.losses}L</strong>
      <strong className="home-v2-rating">{(Number(player.elo_rating || 0) + Number(player.boardmanBonusPoints || 0)).toLocaleString("en-NG")}</strong>
    </Link>;
  })}</>;
}

function CompetitionRows({ players, potAmount }: { players: WeeklyLeaderboardPlayer[]; potAmount: number | null }) {
  const orderedPlayers = [...players].sort((a, b) => Number(b.designation === "boardman") - Number(a.designation === "boardman"));
  return <>{orderedPlayers.map((player, index) => {
    const rank = player.designation === "boardman" || player.designation === "house_ghost" ? null : orderedPlayers.slice(0, index).filter((p) => p.designation !== "boardman" && p.designation !== "house_ghost").length + 1;
    const rankNumber = rank ?? 0;
    return <Link href={"/players/" + player.id} className={"competition-ref-player-row " + (rank === 1 ? "is-leader" : "")} key={player.id}
      style={{ display: "grid", gridTemplateColumns: "26px 34px minmax(0,1fr) 48px 46px", alignItems: "center", columnGap: 10, minHeight: 56, padding: "0 10px", border: rank === 1 ? "1px solid rgba(200,241,105,.55)" : "1px solid transparent", borderBottomColor: rank === 1 ? "rgba(200,241,105,.55)" : "#1f2a24", borderRadius: 14, background: rank === 1 ? "linear-gradient(90deg,rgba(200,241,105,.18),rgba(200,241,105,.04))" : "transparent", color: "#f4f5f2", textDecoration: "none", width: "100%", boxSizing: "border-box" }}>
      <span className={"competition-ref-rank " + (rank === null ? "rank-boardman" : "rank-" + rankNumber)} style={{ width: 26, height: 26, display: "grid", placeItems: "center", borderRadius: "50%", background: rank === null ? "transparent" : rank === 1 ? "#f2c230" : rank === 2 ? "#2f5fd0" : rank === 3 ? "#d9402f" : rank === 4 ? "#7b3fa0" : "#e8782a", color: "#111", fontSize: 10, fontWeight: 900, lineHeight: 1, flexShrink: 0, boxShadow: rank === null ? "none" : "inset -2px -2px 4px rgba(0,0,0,.35)" }}>{rank === null ? (player.designation === "house_ghost" ? "👻" : "B") : <b style={{ width: 16, height: 16, borderRadius: "50%", background: "#fff", display: "grid", placeItems: "center", color: "#111" }}>{rank}</b>}</span>
      <span className="competition-ref-avatar" style={{ width: 34, height: 34, flex: "0 0 34px", display: "grid", placeItems: "center", position: "relative", overflow: "visible", border: "2px solid #c8f169", borderRadius: "50%", background: "#17251b", color: "#c8f169", fontSize: 14, fontWeight: 900, lineHeight: 1 }}>
        {player.photo_url ? <img src={player.photo_url} alt="" style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} /> : player.username?.[0]?.toUpperCase() || "?"}
        {rank === 1 && <i aria-label="Weekly leader" style={{ position: "absolute", right: -7, top: -8, color: "#e8c547", fontSize: 14, fontStyle: "normal" }}>♛</i>}
      </span>
      <span className="competition-ref-player-name" style={{ minWidth: 0, display: "grid", gap: 4 }}>
        <strong style={{ display: "block", minWidth: 0, overflow: "visible", textOverflow: "clip", whiteSpace: "normal", overflowWrap: "break-word", lineHeight: 1.2, fontSize: 15, fontWeight: 600, color: "#f4f5f2" }}>
          {player.username}
        </strong>
        <DesignationBadge designation={player.designation} variant="competition" />
        {player.second_chance && <span className="home-v2-designation-tag is-second-chance">SECOND CHANCE</span>}
        {player.hasBoardmanSlayerBadge && <span className="home-v2-designation-tag is-boardman-slayer">BOARDMAN SLAYER ⚔</span>}
        <small style={{ display: "block", font: "10px 'JetBrains Mono',monospace", letterSpacing: 0, color: "#9aa69f" }}>{player.player_code}</small>
        {rank !== null && rank <= 3 && potAmount !== null && <small style={{ display: "block", color: "#c8f169", fontSize: 10, fontWeight: 800 }}>Projected winnings · {money(projectedPrize(potAmount, rank))}</small>}
      </span>
      <span className="competition-ref-record" style={{ display: "block", textAlign: "right", whiteSpace: "nowrap", fontSize: 12, color: "#d5dad6" }}>{player.wins}W / {player.losses}L</span>
      <strong className="competition-ref-rating" style={{ display: "block", textAlign: "right", whiteSpace: "nowrap", fontSize: 17, fontWeight: 800, color: "#c8f169", fontVariantNumeric: "tabular-nums" }}>{(Number(player.elo_rating || 0) + Number(player.boardmanBonusPoints || 0)).toLocaleString("en-NG")}</strong>
    </Link>;
  })}</>;
}

export async function getBoardmanSlayerWinCounts(client: any, currentWeekOnly = false): Promise<Map<string, number>> {
  const { data: boardmen, error: boardmenError } = await client
    .from("players")
    .select("id")
    .eq("designation", "boardman");

  if (boardmenError || !boardmen?.length) return new Map<string, number>();

  const boardmanIds = boardmen.map((player: { id: string }) => player.id).filter(Boolean);
  if (!boardmanIds.length) return new Map<string, number>();

  let query = client
    .from("matches")
    .select("player_one_id,player_two_id,winner_id,played_at")
    .or(`player_one_id.in.(${boardmanIds.join(",")}),player_two_id.in.(${boardmanIds.join(",")})`);

  if (currentWeekOnly) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const part = (type: string) => Number(parts.find((item) => item.type === type)?.value || 0);
    const today = Date.UTC(part("year"), part("month") - 1, part("day"));
    const weekday = new Date(today).getUTCDay();
    const weekStartDate = new Date(today - ((weekday + 1) % 7) * 86400000).toISOString().slice(0, 10);
    query = query.gte("played_at", `${weekStartDate}T00:00:00+01:00`);
  }

  const { data: matches, error: matchesError } = await query;
  if (matchesError || !matches?.length) return new Map<string, number>();

  const boardmanSet = new Set(boardmanIds);
  const counts = new Map<string, number>();
  for (const match of matches) {
    const oneIsBoardman = boardmanSet.has(match.player_one_id);
    const twoIsBoardman = boardmanSet.has(match.player_two_id);
    if (oneIsBoardman === twoIsBoardman) continue;

    const boardmanId = oneIsBoardman ? match.player_one_id : match.player_two_id;
    const opponentId = oneIsBoardman ? match.player_two_id : match.player_one_id;
    if (!match.winner_id || match.winner_id === boardmanId || match.winner_id !== opponentId) continue;

    counts.set(opponentId, (counts.get(opponentId) || 0) + 1);
  }
  return counts;
}

export async function getBoardmanSlayerPlayerIds(client: any, currentWeekOnly = false): Promise<Set<string>> {
  const counts = await getBoardmanSlayerWinCounts(client, currentWeekOnly);
  return new Set(counts.keys());
}

export default function WeeklyLeaderboardRows({ players, variant, potAmount = null }: { players: WeeklyLeaderboardPlayer[]; variant: "home" | "competition"; potAmount?: number | null }) {
  return variant === "home" ? <HomeRows players={players} potAmount={potAmount} /> : <CompetitionRows players={players} potAmount={potAmount} />;
}
