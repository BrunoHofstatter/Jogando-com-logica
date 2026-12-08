import type { NovoLevel, RoundTarget, SelectionRule } from './levels';

export const selectionCounts = (rule: SelectionRule): number[] => (rule === '2-or-3' ? [2, 3] : [rule]);

export const acceptsCount = (rule: SelectionRule, count: number) => selectionCounts(rule).includes(count);

// Sums reachable by choosing `counts` distinct tiles. Repeated values are separate tiles.
export const achievableSums = (values: number[], counts: number[]): number[] => {
  const sums = new Set<number>();
  const walk = (start: number, picked: number, sum: number, count: number) => {
    if (picked === count) { sums.add(sum); return; }
    for (let index = start; index <= values.length - (count - picked); index++) {
      walk(index + 1, picked + 1, sum + values[index], count);
    }
  };
  counts.forEach(count => { if (values.length >= count) walk(0, 0, 0, count); });
  return [...sums].sort((left, right) => left - right);
};

export const fitsRound = (round: RoundTarget, sum: number) =>
  'range' in round ? sum >= round.range[0] && sum <= round.range[1] : round.list.includes(sum);

export interface TargetChoice {
  target: number;
  fallback: boolean;         // True when the authored range/list became impossible
  rollFrom: [number, number]; // Bounds for the rolling animation
}

// Prefer the round's authored targets; otherwise any target the remaining tiles can make.
export const chooseTarget = (round: RoundTarget, remaining: number[], rule: SelectionRule,
  random: () => number = Math.random): TargetChoice | null => {
  const sums = achievableSums(remaining, selectionCounts(rule));
  if (!sums.length) return null;
  const authored = sums.filter(sum => fitsRound(round, sum));
  const pool = authored.length ? authored : sums;
  const target = pool[Math.floor(random() * pool.length)];
  return { target, fallback: !authored.length, rollFrom: rollBounds(sums, target) };
};

// The roll spins through everything the board can still make, not just the round's
// few targets, so it never flickers between two numbers. Small boards get a wider spin.
const MIN_ROLL_SPAN = 8;
export const rollBounds = (sums: number[], target: number): [number, number] => {
  const min = sums[0];
  const max = sums[sums.length - 1];
  if (max - min >= MIN_ROLL_SPAN) return [min, max];
  const low = Math.max(1, target - MIN_ROLL_SPAN / 2);
  return [low, low + MIN_ROLL_SPAN];
};

export const calculateNovoStars = (level: NovoLevel, completed: boolean, totalTime: number) => {
  if (!completed || !Number.isFinite(totalTime) || totalTime < 0) return 0;
  if (totalTime <= level.starTimes.three) return 3;
  if (totalTime <= level.starTimes.two) return 2;
  return 1;
};

export const selectionLabel = (rule: SelectionRule) =>
  rule === '2-or-3' ? '2 ou 3 números' : `${rule} números`;

// Ceil prevents a time beyond a star goal from looking within it.
export const displaySeconds = (seconds: number) => Math.ceil(seconds);
