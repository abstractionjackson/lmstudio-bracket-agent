export type ApiPicks = Record<string, Record<string, string>>;
export type RoundPicks = ApiPicks;

const REGION_CODES = ["S", "W", "MW", "E"] as const;

const buildExpectedShape = (): ApiPicks => {
  const expected: ApiPicks = {
    round_1: {},
    round_2: {},
    round_3: {},
    round_4: {},
    round_5: {},
    round_6: {},
  };

  for (const region of REGION_CODES) {
    for (let game = 1; game <= 8; game += 1) expected.round_1[`${region}${game}`] = "";
    for (let game = 1; game <= 4; game += 1) expected.round_2[`${region}${game}`] = "";
    for (let game = 1; game <= 2; game += 1) expected.round_3[`${region}${game}`] = "";
    expected.round_4[`${region}1`] = "";
  }
  expected.round_5.FF1 = "";
  expected.round_5.FF2 = "";
  expected.round_6.CHAMP = "";
  return expected;
};

export const EXPECTED_API_SHAPE = buildExpectedShape();

export const normalizeIncomingPicks = (picks: ApiPicks): ApiPicks => picks;

export const validateApiPicks = (picks: ApiPicks): void => {
  const missingRounds = Object.keys(EXPECTED_API_SHAPE).filter((roundName) => !picks[roundName]);
  if (missingRounds.length) {
    throw new Error(`Invalid BracketMadness API picks. Missing rounds: ${missingRounds.join(", ")}.`);
  }

  for (const [roundName, expectedGames] of Object.entries(EXPECTED_API_SHAPE)) {
    const actualGames = picks[roundName] ?? {};
    const expectedKeys = Object.keys(expectedGames);
    const actualKeys = Object.keys(actualGames);
    const missingGames = expectedKeys.filter((key) => !(key in actualGames));
    const unexpectedGames = actualKeys.filter((key) => !(key in expectedGames));
    if (missingGames.length || unexpectedGames.length) {
      throw new Error(
        `Invalid BracketMadness API picks in ${roundName}. Missing: ${missingGames.join(", ") || "none"}. Unexpected: ${unexpectedGames.join(", ") || "none"}.`
      );
    }
  }
};
