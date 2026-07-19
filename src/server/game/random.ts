export type RandomSource = () => number;

export function randomInt(maxExclusive: number, random: RandomSource): number {
  return Math.floor(random() * maxExclusive);
}
