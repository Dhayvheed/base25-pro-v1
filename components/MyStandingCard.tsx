"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import styles from "./MyStandingCard.module.css";

type StandingPlayer = {
  id: string;
  username: string;
  photo_url?: string | null;
  elo_rating: number;
  designation?: "regular" | "house_ghost" | "boardman" | string | null;
  boardmanBonusPoints?: number;
};
type Props = {
  playerId: string;
  username: string;
  photoUrl?: string | null;
  allTimeRating: number;
  weeklyPlayers: StandingPlayer[];
};
type RecordLine = { wins: number; losses: number; loaded: boolean };

const isReal = (p: StandingPlayer) => p.designation !== "boardman" && p.designation !== "house_ghost";
const rating = (p: StandingPlayer) => Number(p.elo_rating || 0) + Number(p.boardmanBonusPoints || 0);
const number = (v: number) => v.toLocaleString("en-NG");

export default function MyStandingCard({ playerId, username, photoUrl, allTimeRating, weeklyPlayers }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [previousRank, setPreviousRank] = useState<number | null>(null);
  const [records, setRecords] = useState<Record<string, RecordLine>>({});
  const [historyReady, setHistoryReady] = useState(false);
  const [challengeBusy, setChallengeBusy] = useState(false);
  const [challengeSentTo, setChallengeSentTo] = useState<string | null>(null);
  const [challengeMessage, setChallengeMessage] = useState("");

  const realPlayers = useMemo(() => weeklyPlayers.filter(isReal), [weeklyPlayers]);
  const rank = realPlayers.findIndex((p) => p.id === playerId) + 1;
  const current = rank > 0 ? realPlayers[rank - 1] : null;
  const target = rank > 1 ? realPlayers[rank - 2] : null;
  const challenger = rank > 0 && rank < realPlayers.length ? realPlayers[rank] : null;
  const weeklyRating = current ? rating(current) : null;
  const topFiveCut = realPlayers.length >= 5 ? rating(realPlayers[4]) : null;
  const gapToTopFive = weeklyRating !== null && topFiveCut !== null ? topFiveCut - weeklyRating : null;
  const movement = previousRank !== null && rank > 0 ? previousRank - rank : null;
  const challengerGap = current && challenger ? weeklyRating! - rating(challenger) : null;
  const closeChallenge = challengerGap !== null && challengerGap <= 15;

  useEffect(() => {
    let active = true;
    setPreviousRank(null);
    setHistoryReady(false);
    if (!supabase || !playerId) return () => { active = false; };
    const loadSnapshot = async () => {
      const { data: archives, error: archiveError } = await supabase!
        .from("weekly_leaderboard_archives")
        .select("id,snapshot_at")
        .order("snapshot_at", { ascending: false })
        .limit(1);
      if (archiveError || !archives?.[0]) {
        if (active) setHistoryReady(true);
        return;
      }
      const { data: entries, error } = await supabase!
        .from("weekly_leaderboard_archive_entries")
        .select("player_id,rank,player:players!inner(designation)")
        .eq("archive_id", archives[0].id)
        .order("rank", { ascending: true });
      if (!active) return;
      if (error || !entries) {
        setHistoryReady(true);
        return;
      }
      const priorReal = entries.filter((entry: any) => {
        const p = Array.isArray(entry.player) ? entry.player[0] : entry.player;
        return p && p.designation !== "boardman" && p.designation !== "house_ghost";
      });
      const prior = priorReal.findIndex((entry: any) => entry.player_id === playerId);
      setPreviousRank(prior >= 0 ? prior + 1 : null);
      setHistoryReady(true);
    };
    void loadSnapshot();
    return () => { active = false; };
  }, [playerId]);

  useEffect(() => {
    let active = true;
    const rivals = [target, challenger].filter((p): p is StandingPlayer => Boolean(p));
    if (!supabase || !playerId || rivals.length === 0) {
      setRecords({});
      return () => { active = false; };
    }
    const loadRecords = async () => {
      const results = await Promise.all(rivals.map(async (rival) => {
        const pair = `and(player_one_id.eq.${playerId},player_two_id.eq.${rival.id}),and(player_one_id.eq.${rival.id},player_two_id.eq.${playerId})`;
        const { data, error } = await supabase!
          .from("matches")
          .select("winner_id")
          .or(pair);
        if (error || !data) return [rival.id, { wins: 0, losses: 0, loaded: false }] as const;
        return [rival.id, {
          wins: data.filter((m: any) => m.winner_id === playerId).length,
          losses: data.filter((m: any) => m.winner_id === rival.id).length,
          loaded: true,
        }] as const;
      }));
      if (active) setRecords(Object.fromEntries(results));
    };
    void loadRecords();
    return () => { active = false; };
  }, [playerId, target?.id, challenger?.id]);

  const recordText = (id: string) => {
    const record = records[id];
    return !record?.loaded ? "H2H —" : `H2H ${record.wins}–${record.losses}`;
  };

  const movementLabel = !historyReady || movement === null
    ? "— movement unavailable"
    : movement > 0 ? `↑ ${movement} ${movement === 1 ? "place" : "places"} this week`
    : movement < 0 ? `↓ ${Math.abs(movement)} ${Math.abs(movement) === 1 ? "place" : "places"} this week`
    : "— no change";
  const movementTone = movement === null || movement === 0 ? styles.neutral : movement > 0 ? styles.up : styles.down;

  const playerAvatar = (p: StandingPlayer) => (
    <span className={styles.rivalAvatar}>
      {p.photo_url ? <img src={p.photo_url} alt="" /> : (p.username?.[0] || "?").toUpperCase()}
    </span>
  );

  const rival = (p: StandingPlayer, kind: "target" | "challenger") => {
    const isChallengerClose = kind === "challenger" && challengerGap !== null && challengerGap <= 15;
    const gap = kind === "target" ? rating(p) - (weeklyRating || 0) : (weeklyRating || 0) - rating(p);
    return (
      <Link href={`/players/${p.id}`} className={`${styles.rival} ${isChallengerClose ? styles.rivalClose : ""}`}>
        <span className={styles.rivalHeading}>{kind === "target" ? "↑ TARGET" : isChallengerClose ? "↓ CLOSING IN" : "↓ CHALLENGER"}</span>
        <span className={styles.rivalMain}>{playerAvatar(p)}<strong>{p.username}</strong></span>
        <span className={styles.rivalMeta}>{number(Math.max(0, gap))} points {kind === "target" ? "ahead of you" : "behind you"} · {recordText(p.id)}</span>
      </Link>
    );
  };

  return (
    <section className={styles.card} aria-label="My Standing">
      <button type="button" className={styles.toggle} onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
        <span>MY STANDING · THIS WEEK</span>
        <svg className={expanded ? styles.chevronOpen : ""} viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div className={styles.summary}>
        <div className={styles.rankBox}><strong>{rank > 0 ? rank : "—"}</strong><span>RANK</span></div>
        <div className={styles.identity}>
          <div className={styles.username}>{username}</div>
          <span className={`${styles.movement} ${movementTone}`}>{movementLabel}</span>
        </div>
        <div className={styles.ratingBlock}>
          <strong>{weeklyRating !== null ? number(weeklyRating) : "—"}</strong>
          <span>WEEKLY RATING</span>
          <small>{number(allTimeRating)} all-time</small>
        </div>
      </div>

      {rank === 0 ? (
        <p className={styles.unranked}>Unranked this week. Play your first official match to earn a rating and see your rivals.</p>
      ) : (
        <div className={styles.rivals}>
          {target ? rival(target, "target") : (
            <div className={`${styles.rival} ${styles.leader}`}><span className={styles.rivalHeading}>♛ LEADER</span><strong>Top of the table</strong><span className={styles.rivalMeta}>{challenger ? `Keep it up · ${number(Math.max(0, weeklyRating! - rating(challenger)))} clear` : "You're leading the race"}</span></div>
          )}
          {challenger ? rival(challenger, "challenger") : (
            <div className={styles.rival}><span className={styles.rivalHeading}>↓ CHALLENGER</span><strong>No challenger yet</strong><span className={styles.rivalMeta}>You’re the only ranked player</span></div>
          )}
        </div>
      )}

      {expanded && rank > 0 && (
        <div className={styles.expanded}>
          <div className={styles.topFive}>
            <span>TOP 5 CUT · {realPlayers.length >= 5 ? "5TH PLACE" : "NOT SET"}</span>
            {gapToTopFive === null ? <strong>Need 5 ranked players</strong> : gapToTopFive > 0 ? <strong>{number(gapToTopFive)} points between you and dropping out of the Top 5</strong> : <strong>Top 5 secured · {number(Math.abs(gapToTopFive))} points above the cutoff</strong>}
          </div>
          {target ? (
            <div className={styles.challengeAction}>
              <button
                type="button"
                className={styles.calculator}
                disabled={challengeBusy || challengeSentTo === target.id}
                onClick={async () => {
                  if (!supabase || !target || challengeBusy || challengeSentTo === target.id) return;
                  setChallengeBusy(true);
                  setChallengeMessage("");
                  const pair = `and(challenger_player_id.eq.${playerId},challenged_player_id.eq.${target.id}),and(challenger_player_id.eq.${target.id},challenged_player_id.eq.${playerId})`;
                  const { data: existing, error: checkError } = await supabase
                    .from("player_challenges")
                    .select("id,status")
                    .or(pair)
                    .in("status", ["pending", "accepted"])
                    .limit(1);
                  if (checkError) {
                    setChallengeMessage("Could not check existing challenges. Try again.");
                    setChallengeBusy(false);
                    return;
                  }
                  if (existing?.length) {
                    setChallengeSentTo(target.id);
                    setChallengeMessage(existing[0].status === "accepted"
                      ? `Your challenge with ${target.username} is already accepted.`
                      : `You already challenged ${target.username}. Waiting for a response.`);
                    setChallengeBusy(false);
                    return;
                  }
                  const { error } = await supabase.rpc("create_player_challenge", { p_opponent_player_id: target.id });
                  if (error) {
                    setChallengeMessage(error.message || "Challenge could not be sent. Try again.");
                  } else {
                    setChallengeSentTo(target.id);
                    setChallengeMessage(`Challenge sent to ${target.username}. They have 48 hours to respond.`);
                  }
                  setChallengeBusy(false);
                }}
              >
                {challengeBusy ? "Sending challenge…" : challengeSentTo === target.id ? "Challenge sent" : `Challenge ${target.username}`}
                <span>→</span>
              </button>
              {challengeMessage && <p className={styles.challengeMessage} role="status">{challengeMessage}</p>}
            </div>
          ) : (
            <div className={styles.calculator}>You’re the leader — defend your rank</div>
          )}
        </div>
      )}
    </section>
  );
}
