import type { RandomSource } from "./rng.js";
import { requestBalancedDecisions } from "./llm.js";
import type { RoundPicks } from "./picks.js";
import { BALANCED_TOTAL_BUDGET_MS, LM_STUDIO_TIMEOUT_MS } from "./config.js";

export type Strategy = "seed_order" | "balanced" | "chaos";

export interface TeamInfo {
  name: string;
  seed: number;
  region: string;
  recordPct?: number;
  wins?: number;
}

export interface GenerationDiagnostics {
  llmConsulted: number;
  llmOverrides: number;
  llmFallbacks: number;
  notes: string[];
}

const REGION_NAME_TO_CODE: Record<string, string> = {
  Midwest: "MW",
  West: "W",
  South: "S",
  East: "E",
};

const REGION_CODES = ["MW", "W", "S", "E"] as const;
const GAME_ID_PATTERN = /^([A-Z]+)(\d+)$/;

const parseRecord = (team: Record<string, any>): { pct?: number; wins?: number } => {
  const raw =
    typeof team.record === "string"
      ? team.record
      : typeof team.team_record === "string"
        ? team.team_record
        : undefined;
  if (raw) {
    const match = raw.match(/(\d+)-(\d+)/);
    if (match) {
      const wins = Number(match[1]);
      const losses = Number(match[2]);
      const total = wins + losses;
      if (total > 0) return { pct: wins / total, wins };
    }
  }
  if (Number.isFinite(team.wins) && Number.isFinite(team.losses)) {
    const wins = Number(team.wins);
    const losses = Number(team.losses);
    const total = wins + losses;
    if (total > 0) return { pct: wins / total, wins };
  }
  return {};
};

const buildTeamMap = (bracket: Record<string, any>): Record<string, TeamInfo> => {
  const teams: Record<string, TeamInfo> = {};
  for (const [regionName, region] of Object.entries(bracket.regions ?? {})) {
    const regionCode = REGION_NAME_TO_CODE[regionName];
    if (!regionCode || !Array.isArray((region as any).teams)) continue;
    for (const team of (region as any).teams) {
      if (!team?.name) continue;
      const record = parseRecord(team);
      teams[String(team.name)] = {
        name: String(team.name),
        seed: Number(team.seed ?? 16),
        region: regionCode,
        recordPct: record.pct,
        wins: record.wins,
      };
    }
  }
  return teams;
};

const alphabeticalWinner = (teamA: string, teamB: string): string =>
  teamA.localeCompare(teamB, undefined, { sensitivity: "base" }) <= 0 ? teamA : teamB;

const seedOrderWinner = (teamA: string, teamB: string, teamMap: Record<string, TeamInfo>): string => {
  const infoA = teamMap[teamA] ?? { seed: 16, name: teamA };
  const infoB = teamMap[teamB] ?? { seed: 16, name: teamB };
  if (infoA.seed !== infoB.seed) return infoA.seed < infoB.seed ? teamA : teamB;
  if (infoA.recordPct !== undefined && infoB.recordPct !== undefined && infoA.recordPct !== infoB.recordPct) {
    return infoA.recordPct > infoB.recordPct ? teamA : teamB;
  }
  if (infoA.wins !== undefined && infoB.wins !== undefined && infoA.wins !== infoB.wins) {
    return infoA.wins > infoB.wins ? teamA : teamB;
  }
  return alphabeticalWinner(teamA, teamB);
};

const sortKeys = (keys: string[], regionCode: string): string[] =>
  keys
    .filter((key) => key.startsWith(regionCode))
    .sort((a, b) => Number(a.slice(regionCode.length)) - Number(b.slice(regionCode.length)));

const chaosWinner = (teamA: string, teamB: string, rng: RandomSource): string =>
  rng.choice([teamA, teamB]);

type RoundName = keyof RoundPicks | "play_in";

interface PlannedMatchup {
  roundName: RoundName;
  gameId: string;
  teamA: string;
  teamB: string;
}

interface BalancedState {
  disabled: boolean;
}

const resolveBaselineWinner = ({
  strategy,
  teamA,
  teamB,
  teamMap,
  rng,
}: {
  strategy: Strategy;
  teamA: string;
  teamB: string;
  teamMap: Record<string, TeamInfo>;
  rng: RandomSource;
}): string => {
  if (strategy === "chaos") return chaosWinner(teamA, teamB, rng);
  return seedOrderWinner(teamA, teamB, teamMap);
};

const resolveMatchups = async ({
  strategy,
  matchups,
  teamMap,
  rng,
  diagnostics,
  deadlineMs,
  balancedState,
}: {
  strategy: Strategy;
  matchups: PlannedMatchup[];
  teamMap: Record<string, TeamInfo>;
  rng: RandomSource;
  diagnostics: GenerationDiagnostics;
  deadlineMs: number;
  balancedState: BalancedState;
}): Promise<Record<string, string>> => {
  const baselines = Object.fromEntries(
    matchups.map((matchup) => [
      `${matchup.roundName}.${matchup.gameId}`,
      resolveBaselineWinner({
        strategy,
        teamA: matchup.teamA,
        teamB: matchup.teamB,
        teamMap,
        rng,
      }),
    ])
  ) as Record<string, string>;

  if (strategy !== "balanced" || !matchups.length) return baselines;

  if (balancedState.disabled) {
    diagnostics.llmFallbacks += matchups.length;
    return baselines;
  }

  const timeRemaining = deadlineMs - Date.now();
  if (timeRemaining <= 0) {
    diagnostics.llmFallbacks += matchups.length;
    diagnostics.notes.push("Balanced strategy budget exhausted; remaining matchups used the seeded baseline.");
    balancedState.disabled = true;
    return baselines;
  }

  diagnostics.llmConsulted += matchups.length;
  const decisions = await requestBalancedDecisions(
    matchups.map((matchup) => ({
      strategy: "balanced",
      roundName: matchup.roundName,
      gameId: matchup.gameId,
      teamA: matchup.teamA,
      teamB: matchup.teamB,
      baselineWinner: baselines[`${matchup.roundName}.${matchup.gameId}`],
    })),
    Math.max(1000, Math.min(LM_STUDIO_TIMEOUT_MS, timeRemaining))
  );

  if (!decisions) {
    balancedState.disabled = true;
    diagnostics.llmFallbacks += matchups.length;
    diagnostics.notes.push("Balanced strategy model call failed or timed out; remaining matchups used the seeded baseline.");
    return baselines;
  }

  const winners: Record<string, string> = {};
  for (const matchup of matchups) {
    const key = `${matchup.roundName}.${matchup.gameId}`;
    const baseline = baselines[key];
    const decision = decisions[key];
    if (!decision || ![matchup.teamA, matchup.teamB].includes(decision.selected_winner)) {
      diagnostics.llmFallbacks += 1;
      winners[key] = baseline;
      continue;
    }
    if (decision.should_change_seeded_pick === false) {
      winners[key] = baseline;
      continue;
    }
    winners[key] = decision.selected_winner;
    if (decision.selected_winner !== baseline) {
      diagnostics.llmOverrides += 1;
      if (decision.reasoning) {
        diagnostics.notes.push(`${matchup.roundName}.${matchup.gameId}: ${decision.reasoning}`);
      }
    }
  }
  return winners;
};

const planRegionalRound = (
  prevRound: Record<string, TeamInfo>,
  regionCode: string,
  roundName: keyof RoundPicks,
  gameCount: number
): PlannedMatchup[] => {
  const keys = sortKeys(Object.keys(prevRound), regionCode);
  const matchups: PlannedMatchup[] = [];
  for (let idx = 0; idx < keys.length; idx += 2) {
    const teamA = prevRound[keys[idx]];
    const teamB = prevRound[keys[idx + 1]];
    if (!teamA || !teamB) continue;
    matchups.push({
      roundName,
      gameId: `${regionCode}${idx / 2 + 1}`,
      teamA: teamA.name,
      teamB: teamB.name,
    });
  }
  if (matchups.length !== gameCount) {
    throw new Error(`Round ${roundName} in ${regionCode} expected ${gameCount} matchups but got ${matchups.length}.`);
  }
  return matchups;
};

const applyRoundResults = (
  roundName: keyof RoundPicks,
  matchups: PlannedMatchup[],
  resolvedWinners: Record<string, string>,
  teamMap: Record<string, TeamInfo>
): Record<string, TeamInfo> => {
  const winners: Record<string, TeamInfo> = {};
  for (const matchup of matchups) {
    const key = `${roundName}.${matchup.gameId}`;
    const winner = resolvedWinners[key];
    if (!winner) {
      throw new Error(`Winner for ${key} was not resolved.`);
    }
    const regionCode = matchup.gameId.match(GAME_ID_PATTERN)?.[1] ?? "";
    winners[matchup.gameId] = { ...(teamMap[winner] ?? { name: winner, seed: 16, region: regionCode }) };
  }
  return winners;
};

export const buildBracketPicks = async (
  bracket: Record<string, any>,
  strategy: Strategy,
  rng: RandomSource
): Promise<{ picks: RoundPicks; diagnostics: GenerationDiagnostics }> => {
  const diagnostics: GenerationDiagnostics = {
    llmConsulted: 0,
    llmOverrides: 0,
    llmFallbacks: 0,
    notes: [],
  };
  const teamMap = buildTeamMap(bracket);
  const deadlineMs = Date.now() + BALANCED_TOTAL_BUDGET_MS;
  const balancedState: BalancedState = { disabled: false };
  const picks: RoundPicks = {
    round_1: {},
    round_2: {},
    round_3: {},
    round_4: {},
    round_5: {},
    round_6: {},
  };
  const winners: Record<string, Record<string, TeamInfo>> = {
    round_1: {},
    round_2: {},
    round_3: {},
    round_4: {},
  };

  const preparedRound1Matchups: Array<Record<string, any>> = [];
  const playInMatchups: PlannedMatchup[] = [];
  const round1Matchups: PlannedMatchup[] = [];
  for (const [regionName, region] of Object.entries(bracket.regions ?? {})) {
    const regionCode = REGION_NAME_TO_CODE[regionName];
    if (!regionCode || !Array.isArray((region as any).matchups)) continue;
    const matchups = [...(region as any).matchups]
      .filter((matchup) => String(matchup?.game_id ?? "").startsWith(regionCode))
      .sort((a, b) => Number(String(a.game_id).slice(regionCode.length)) - Number(String(b.game_id).slice(regionCode.length)));
    for (const matchupValue of matchups) {
      const matchup = { ...matchupValue };
      preparedRound1Matchups.push(matchup);
      if (matchup.play_in && Array.isArray(matchup.play_in_teams) && matchup.play_in_teams.length >= 2) {
        const [teamA, teamB] = matchup.play_in_teams.map(String);
        playInMatchups.push({
          roundName: "play_in",
          gameId: String(matchup.game_id),
          teamA,
          teamB,
        });
      }
    }
  }

  const playInWinners = await resolveMatchups({
    strategy,
    matchups: playInMatchups,
    teamMap,
    rng,
    diagnostics,
    deadlineMs,
    balancedState,
  });

  for (const matchup of preparedRound1Matchups) {
    if (matchup.play_in && Array.isArray(matchup.play_in_teams) && matchup.play_in_teams.length >= 2) {
      const playInWinner = playInWinners[`play_in.${String(matchup.game_id)}`];
      if (!playInWinner) {
        throw new Error(`Play-in winner for ${String(matchup.game_id)} was not resolved.`);
      }
      if (matchup.play_in_teams.includes(matchup.team_a)) {
        matchup.team_a = playInWinner;
      } else {
        matchup.team_b = playInWinner;
      }
    }
    round1Matchups.push({
      roundName: "round_1",
      gameId: String(matchup.game_id),
      teamA: String(matchup.team_a),
      teamB: String(matchup.team_b),
    });
  }

  const round1Winners = await resolveMatchups({
    strategy,
    matchups: round1Matchups,
    teamMap,
    rng,
    diagnostics,
    deadlineMs,
    balancedState,
  });
  for (const matchup of round1Matchups) {
    const key = `round_1.${matchup.gameId}`;
    const winner = round1Winners[key];
    const regionCode = matchup.gameId.match(GAME_ID_PATTERN)?.[1] ?? "";
    picks.round_1[matchup.gameId] = winner;
    winners.round_1[matchup.gameId] = { ...(teamMap[winner] ?? { name: winner, seed: 16, region: regionCode }) };
  }

  winners.round_2 = {};
  winners.round_3 = {};
  winners.round_4 = {};

  const round2Matchups: PlannedMatchup[] = [];
  for (const regionCode of REGION_CODES) {
    const round1Region = Object.fromEntries(
      sortKeys(Object.keys(winners.round_1), regionCode).map((key) => [key, winners.round_1[key]])
    ) as Record<string, TeamInfo>;
    round2Matchups.push(...planRegionalRound(round1Region, regionCode, "round_2", 4));
  }
  const round2Winners = await resolveMatchups({
    strategy,
    matchups: round2Matchups,
    teamMap,
    rng,
    diagnostics,
    deadlineMs,
    balancedState,
  });
  Object.assign(winners.round_2, applyRoundResults("round_2", round2Matchups, round2Winners, teamMap));
  for (const matchup of round2Matchups) {
    picks.round_2[matchup.gameId] = round2Winners[`round_2.${matchup.gameId}`];
  }

  const round3Matchups: PlannedMatchup[] = [];
  for (const regionCode of REGION_CODES) {
    const round2Region = Object.fromEntries(
      sortKeys(Object.keys(winners.round_2), regionCode).map((key) => [key, winners.round_2[key]])
    ) as Record<string, TeamInfo>;
    round3Matchups.push(...planRegionalRound(round2Region, regionCode, "round_3", 2));
  }
  const round3Winners = await resolveMatchups({
    strategy,
    matchups: round3Matchups,
    teamMap,
    rng,
    diagnostics,
    deadlineMs,
    balancedState,
  });
  Object.assign(winners.round_3, applyRoundResults("round_3", round3Matchups, round3Winners, teamMap));
  for (const matchup of round3Matchups) {
    picks.round_3[matchup.gameId] = round3Winners[`round_3.${matchup.gameId}`];
  }

  const round4Matchups: PlannedMatchup[] = [];
  for (const regionCode of REGION_CODES) {
    const round3Region = Object.fromEntries(
      sortKeys(Object.keys(winners.round_3), regionCode).map((key) => [key, winners.round_3[key]])
    ) as Record<string, TeamInfo>;
    round4Matchups.push(...planRegionalRound(round3Region, regionCode, "round_4", 1));
  }
  const round4Winners = await resolveMatchups({
    strategy,
    matchups: round4Matchups,
    teamMap,
    rng,
    diagnostics,
    deadlineMs,
    balancedState,
  });
  Object.assign(winners.round_4, applyRoundResults("round_4", round4Matchups, round4Winners, teamMap));
  for (const matchup of round4Matchups) {
    picks.round_4[matchup.gameId] = round4Winners[`round_4.${matchup.gameId}`];
  }

  const finalFour = bracket.final_four_pairings ?? {};
  const finalFourMatchups: PlannedMatchup[] = [];
  for (const [gameId, pairing] of Object.entries(finalFour)) {
    const teamA = winners.round_4[`${(pairing as any).region_a}1`];
    const teamB = winners.round_4[`${(pairing as any).region_b}1`];
    if (!teamA || !teamB) throw new Error(`Missing Final Four teams for ${gameId}.`);
    finalFourMatchups.push({
      roundName: "round_5",
      gameId: String(gameId),
      teamA: teamA.name,
      teamB: teamB.name,
    });
  }
  const finalFourWinners = await resolveMatchups({
    strategy,
    matchups: finalFourMatchups,
    teamMap,
    rng,
    diagnostics,
    deadlineMs,
    balancedState,
  });
  for (const matchup of finalFourMatchups) {
    picks.round_5[matchup.gameId] = finalFourWinners[`round_5.${matchup.gameId}`];
  }

  const ff1 = picks.round_5.FF1;
  const ff2 = picks.round_5.FF2;
  if (!ff1 || !ff2) throw new Error("Final Four winners could not be determined.");
  const championship = await resolveMatchups({
    strategy,
    teamMap,
    rng,
    diagnostics,
    deadlineMs,
    balancedState,
    matchups: [{ roundName: "round_6", gameId: "CHAMP", teamA: ff1, teamB: ff2 }],
  });
  picks.round_6.CHAMP = championship["round_6.CHAMP"];

  return { picks, diagnostics };
};

export const summarizePicks = (picks: RoundPicks) => ({
  final_four: picks.round_5,
  champion: picks.round_6.CHAMP,
});
