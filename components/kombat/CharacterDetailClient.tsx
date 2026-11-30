"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import KombatPageShell from "@/components/kombat/KombatPageShell";
import { FighterTile, KombatCard, KombatTag } from "@/components/kombat/KombatUI";

type Fighter = { id: string; name: string; slug: string; tile_color: string | null; image_url: string | null };
type Match = { id: string; player_one_id: string; player_two_id: string; fighter_one_id: string; fighter_two_id: string; winner_id: string; player_one_score: number; player_two_score: number; match_format: string; match_type: string; published_at: string; };
type Player = { id: string; username: string };

export default function CharacterDetailClient({ slug }: { slug: string }) {
  const [fighter, setFighter] = useState<Fighter | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [players, setPlayers] = useState<Record<string, string>>({});
  const [opponents, setOpponents] = useState<Record<string, { name: string; matches: number; wins: number }>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) { setError("Kombat records are unavailable."); setLoading(false); return; }
      const { data: fighterRow, error: fighterError } = await supabase.from("kombat_fighters").select("id,name,slug,tile_color,image_url").eq("slug", slug).maybeSingle();
      if (!active) return;
      if (fighterError || !fighterRow) { setError(fighterError?.message || "Fighter not found."); setLoading(false); return; }
      const { data: matchRows, error: matchError } = await supabase.from("kombat_matches")
        .select("id,player_one_id,player_two_id,fighter_one_id,fighter_two_id,winner_id,player_one_score,player_two_score,match_format,match_type,published_at")
        .eq("match_type", "ranked").not("published_at", "is", null).is("voided_at", null)
        .or("fighter_one_id.eq." + fighterRow.id + ",fighter_two_id.eq." + fighterRow.id)
        .order("published_at", { ascending: false });
      if (!active) return;
      if (matchError) { setError(matchError.message); setLoading(false); return; }
      const rows = (matchRows || []) as Match[];
      const ids = [...new Set(rows.flatMap(row => [row.player_one_id, row.player_two_id]))];
      const fighterIds = [...new Set(rows.flatMap(row => [row.fighter_one_id, row.fighter_two_id]).filter(id => id !== fighterRow.id))];
      const [playerResult, opponentResult] = await Promise.all([
        ids.length ? supabase.from("players").select("id,username").in("id", ids) : Promise.resolve({ data: [], error: null }),
        fighterIds.length ? supabase.from("kombat_fighters").select("id,name").in("id", fighterIds) : Promise.resolve({ data: [], error: null })
      ]);
      if (!active) return;
      const names = Object.fromEntries(((playerResult.data || []) as Player[]).map(player => [player.id, player.username]));
      const opponentNames = Object.fromEntries(((opponentResult.data || []) as {id:string;name:string}[]).map(row => [row.id, row.name]));
      const stats: Record<string, {name:string;matches:number;wins:number}> = {};
      for (const row of rows) {
        const opponentId = row.fighter_one_id === fighterRow.id ? row.fighter_two_id : row.fighter_one_id;
        const key = opponentId || "unknown";
        stats[key] ||= { name: opponentNames[key] || "Unknown fighter", matches: 0, wins: 0 };
        stats[key].matches++;
        const selectedPlayerWon = row.fighter_one_id === fighterRow.id
          ? row.winner_id === row.player_one_id
          : row.winner_id === row.player_two_id;
        if (selectedPlayerWon) stats[key].wins++;
      }
      setFighter(fighterRow as Fighter);
      setMatches(rows);
      setPlayers(names);
      setOpponents(stats);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [slug]);

  const wins = matches.filter(row => row.fighter_one_id === fighter?.id ? row.winner_id === row.player_one_id : row.winner_id === row.player_two_id).length;
  const losses = matches.length - wins;
  const rate = matches.length ? Math.round(wins / matches.length * 100) : null;

  if (loading) return <KombatPageShell active="characters" title="CHARACTER"><div className="kombat-detail-content"><KombatCard>Loading verified fighter records…</KombatCard></div></KombatPageShell>;
  if (error || !fighter) return <KombatPageShell active="characters" title="CHARACTER"><div className="kombat-detail-content"><KombatCard><strong>FIGHTER DATA UNAVAILABLE</strong><p>{error || "No matching fighter was found."}</p><Link href="/kombat/characters">Back to Character Arena</Link></KombatCard></div></KombatPageShell>;

  return <KombatPageShell active="characters" title="CHARACTER">
    <div className="kombat-detail-content">
      <KombatCard className="kombat-detail-hero">
        <div className="kombat-detail-art-row"><div className="kombat-detail-hero-tile"><FighterTile slug={fighter.slug} name={fighter.name} imageSrc={fighter.image_url || undefined}/><KombatTag tone="new">BASE25 FIGHTER</KombatTag></div></div>
        <div className="kombat-detail-identity"><div><small>OFFICIAL BASE25 KOMBAT RECORDS</small><h1>{fighter.name}</h1></div></div>
        <div className="kombat-detail-stats">
          <div><small>WIN RATE</small><b className="gold">{rate === null ? "—" : rate + "%"}</b></div>
          <div><small>RANKED MATCHES</small><b>{matches.length}</b></div>
          <div><small>W – L</small><b>{wins}–{losses}</b></div>
        </div>
        <p className="kombat-detail-note">Calculated from published, non-voided ranked matches only. Casual matches are excluded.</p>
      </KombatCard>
      <KombatCard className="kombat-detail-panel">
        <h2>Matchups</h2>
        {Object.keys(opponents).length ? Object.values(opponents).sort((a,b)=>b.matches-a.matches).map(row=><div className="kombat-detail-matchup" key={row.name}><b>{row.name}</b><span>{row.wins} wins · {row.matches-row.wins} losses</span><strong>{Math.round(row.wins/row.matches*100)}%</strong></div>) : <p>No ranked matchups recorded for this fighter yet.</p>}
      </KombatCard>
      <KombatCard className="kombat-detail-panel">
        <h2>Latest ranked fights</h2>
        {matches.length ? matches.slice(0,10).map(row=><Link className="kombat-detail-fight" href={"/kombat/matches/"+row.id} key={row.id}>
          <span><b>{players[row.player_one_id] || "Player"} vs {players[row.player_two_id] || "Player"}</b><small>{new Date(row.published_at).toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"})}</small></span>
          <strong>{row.player_one_score}–{row.player_two_score}</strong>
        </Link>) : <p>No ranked matches with this fighter yet.</p>}
      </KombatCard>
      <Link href="/kombat/characters">← Back to Character Arena</Link>
    </div>
  </KombatPageShell>;
}
