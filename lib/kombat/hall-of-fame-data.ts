/**
 * KOMBAT Hall of Fame data contract.
 * No champions have been crowned yet, so the collection is intentionally empty.
 * TODO: connect to frozen Kombat weekly snapshots when the crown workflow exists.
 * Do not source this data from Billiards or FIFA tables.
 */
export type KombatChampionSnapshot = {
  id: string;
  week_start: string;
  crowned_at: string;
  champion_player_id: string;
  runner_up_player_id: string | null;
  final_score: string | null;
  ranked_wins: number;
  ranked_losses: number;
  prize_amount: number | null;
  champion_elo: number | null;
  champion_elo_is_peak: boolean;
  fighter_id: string | null;
};

export const KOMBAT_HALL_OF_FAME_SNAPSHOTS: KombatChampionSnapshot[] = [];
