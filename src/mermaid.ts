import type { ApiPicks } from "./picks.js";

const REGION_NAMES = ["Midwest", "West", "South", "East"] as const;
const REGION_CODES = ["MW", "W", "S", "E"] as const;

const escapeLabel = (value: string): string => value.replace(/"/g, "'").replace(/\n/g, "<br/>");
const winnerFor = (picks: ApiPicks, roundName: string, gameId: string): string =>
  picks[roundName]?.[gameId] ?? "TBD";

const labelLine = (left: string, right: string, winner: string): string =>
  `${left} vs ${right}<br/>Winner: ${winner}`;

const renderRegion = (regionName: string, regionCode: string, region: any, picks: ApiPicks): string[] => {
  const lines = [`  subgraph ${regionCode}[${regionName}]`, "    direction TB"];
  const matchups = Array.isArray(region?.matchups) ? [...region.matchups] : [];
  const sorted = matchups
    .filter((matchup) => String(matchup?.game_id ?? "").startsWith(regionCode))
    .sort((a, b) => Number(String(a.game_id).slice(regionCode.length)) - Number(String(b.game_id).slice(regionCode.length)));

  const r1Nodes = new Map<number, string>();
  for (const matchup of sorted) {
    const num = Number(String(matchup.game_id).slice(regionCode.length));
    const nodeId = `${regionCode}_R1_${num}`;
    lines.push(
      `    ${nodeId}["${escapeLabel(
        `R1 ${regionCode}${num}\n${labelLine(String(matchup.team_a), String(matchup.team_b), winnerFor(picks, "round_1", `${regionCode}${num}`))}`
      )}"]`
    );
    r1Nodes.set(num, nodeId);
  }

  const buildRound = (roundName: "round_2" | "round_3" | "round_4", count: number, prev: Map<number, string>) => {
    const next = new Map<number, string>();
    for (let i = 1; i <= count; i += 1) {
      const nodeId = `${regionCode}_R${roundName.slice(-1)}_${i}`;
      lines.push(
        `    ${nodeId}["${escapeLabel(
          `${roundName.toUpperCase()} ${regionCode}${i}\n${labelLine(`Winner of ${regionCode}${i * 2 - 1}`, `Winner of ${regionCode}${i * 2}`, winnerFor(picks, roundName, `${regionCode}${i}`))}`
        )}"]`
      );
      lines.push(`    ${prev.get(i * 2 - 1)} --> ${nodeId}`);
      lines.push(`    ${prev.get(i * 2)} --> ${nodeId}`);
      next.set(i, nodeId);
    }
    return next;
  };

  const r2 = buildRound("round_2", 4, r1Nodes);
  const r3 = buildRound("round_3", 2, r2);
  buildRound("round_4", 1, r3);
  lines.push("  end");
  return lines;
};

export const renderMermaidBracket = (bracket: Record<string, any>, picks: ApiPicks): string => {
  const lines = ["flowchart LR"];
  for (let i = 0; i < REGION_NAMES.length; i += 1) {
    lines.push(...renderRegion(REGION_NAMES[i], REGION_CODES[i], bracket.regions?.[REGION_NAMES[i]], picks));
  }

  const pairings = bracket.final_four_pairings ?? { FF1: { region_a: "E", region_b: "S" }, FF2: { region_a: "W", region_b: "MW" } };
  lines.push("  subgraph FINAL[Final Four]");
  lines.push("    direction TB");
  lines.push(
    `    FF1["${escapeLabel(`FF1\n${labelLine(`Winner of ${pairings.FF1.region_a}1`, `Winner of ${pairings.FF1.region_b}1`, winnerFor(picks, "round_5", "FF1"))}`)}"]`
  );
  lines.push(
    `    FF2["${escapeLabel(`FF2\n${labelLine(`Winner of ${pairings.FF2.region_a}1`, `Winner of ${pairings.FF2.region_b}1`, winnerFor(picks, "round_5", "FF2"))}`)}"]`
  );
  lines.push(
    `    CHAMP["${escapeLabel(`CHAMP\n${labelLine("Winner of FF1", "Winner of FF2", winnerFor(picks, "round_6", "CHAMP"))}`)}"]`
  );
  lines.push(`    ${pairings.FF1.region_a}_R4_1 --> FF1`);
  lines.push(`    ${pairings.FF1.region_b}_R4_1 --> FF1`);
  lines.push(`    ${pairings.FF2.region_a}_R4_1 --> FF2`);
  lines.push(`    ${pairings.FF2.region_b}_R4_1 --> FF2`);
  lines.push("    FF1 --> CHAMP");
  lines.push("    FF2 --> CHAMP");
  lines.push("  end");
  return lines.join("\n");
};
