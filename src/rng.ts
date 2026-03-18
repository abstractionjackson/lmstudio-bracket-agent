import seedrandom from "seedrandom";

export type RandomSource = {
  random: () => number;
  int: (maxExclusive: number) => number;
  choice: <T>(values: readonly T[]) => T;
};

export const createRng = (seed?: number): RandomSource => {
  const rand = seedrandom(seed === undefined ? undefined : String(seed));
  const random = () => rand();
  const int = (maxExclusive: number) => Math.floor(random() * maxExclusive);
  const choice = <T>(values: readonly T[]) => {
    if (!values.length) throw new Error("Cannot choose from an empty array.");
    return values[int(values.length)];
  };
  return { random, int, choice };
};
