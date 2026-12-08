import { describe, expect, it } from 'vitest';
import { getNextNovoLevel, novoLevels } from './levels';
import { acceptsCount, achievableSums, calculateNovoStars, chooseTarget, fitsRound, rollBounds, selectionCounts } from './logic';

// CC was designed by hand and accepted with a small chance of a fallback target.
const FALLBACK_ALLOWED = new Set(['cc']);

// True if some sequence of correct pair answers leaves a round with none of its targets possible.
const canReachFallback = (numbers: number[], rounds: (typeof novoLevels)[number]['rounds']) => {
  const seen = new Set<string>();
  const walk = (remaining: number[], round: number): boolean => {
    if (round === rounds.length) return false;
    const key = `${round}|${remaining.join(',')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    let fits = false;
    for (let i = 0; i < remaining.length; i++) {
      for (let j = i + 1; j < remaining.length; j++) {
        if (!fitsRound(rounds[round], remaining[i] + remaining[j])) continue;
        fits = true;
        if (walk(remaining.filter((_, k) => k !== i && k !== j), round + 1)) return true;
      }
    }
    return !fits;
  };
  return walk([...numbers], 0);
};

describe('authored levels', () => {
  it.each(novoLevels.map(level => [level.id, level] as const))('level %s follows the board rules', (_, level) => {
    expect(level.numbers.length).toBeGreaterThanOrEqual(8);
    expect(level.numbers.length).toBeLessThanOrEqual(20);
    level.numbers.forEach((value, index) => {
      expect(Number.isInteger(value) && value > 0).toBe(true);
      if (index > 0) expect(value).toBeGreaterThanOrEqual(level.numbers[index - 1]);
    });
    // Even when every answer uses the most tiles allowed, the board never runs out.
    expect(level.rounds.length * Math.max(...selectionCounts(level.selection))).toBeLessThanOrEqual(level.numbers.length);
    expect(level.starTimes.three).toBeLessThan(level.starTimes.two);
    // The last round still offers a choice: at least four tiles are left.
    expect(level.numbers.length - 2 * (level.rounds.length - 1)).toBeGreaterThanOrEqual(4);
  });

  it.each(novoLevels.filter(level => level.selection === 2 && !FALLBACK_ALLOWED.has(level.id))
    .map(level => [level.id, level] as const))('level %s never needs a fallback target, whatever pairs are chosen', (_, level) => {
    expect(canReachFallback(level.numbers, level.rounds)).toBe(false);
  });

  it('has unique level ids', () => {
    expect(new Set(novoLevels.map(level => level.id)).size).toBe(novoLevels.length);
  });

  it('keeps "next level" inside the current levels or inside the examples', () => {
    expect(getNextNovoLevel('n1')?.id).toBe('n2');
    expect(getNextNovoLevel('x26f')).toBeUndefined();
    expect(getNextNovoLevel('1')?.id).toBe('2');
    expect(getNextNovoLevel(novoLevels[novoLevels.length - 1].id)).toBeUndefined();
  });

  it('can always offer a first-round target from the authored range or list', () => {
    novoLevels.forEach(level => {
      expect(chooseTarget(level.rounds[0], level.numbers, level.selection)?.fallback).toBe(false);
    });
  });
});

describe('target selection', () => {
  it('treats repeated values as separate tiles', () => {
    expect(achievableSums([12, 12], [2])).toEqual([24]);
    expect(achievableSums([12], [2])).toEqual([]);
  });

  it('accepts pairs, triples, or either according to the rule', () => {
    expect(acceptsCount(2, 2)).toBe(true);
    expect(acceptsCount(2, 3)).toBe(false);
    expect(acceptsCount(3, 2)).toBe(false);
    expect(acceptsCount('2-or-3', 2) && acceptsCount('2-or-3', 3)).toBe(true);
    expect(achievableSums([1, 2, 4], [2, 3])).toEqual([3, 5, 6, 7]);
  });

  it('picks only achievable targets inside a range or list', () => {
    const fromRange = chooseTarget({ range: [5, 6] }, [1, 2, 4, 8], 2, () => 0.99);
    expect(fromRange).toMatchObject({ target: 6, fallback: false });
    const fromList = chooseTarget({ list: [9, 100] }, [1, 2, 4, 8], 2, () => 0.99);
    expect(fromList).toMatchObject({ target: 9, fallback: false });
  });

  it('falls back to any achievable target when the round cannot be met', () => {
    const choice = chooseTarget({ range: [50, 60] }, [1, 2, 4], 2, () => 0);
    expect(choice).toMatchObject({ target: 3, fallback: true });
  });

  it('rolls through every sum the board can make, never just the round targets', () => {
    expect(chooseTarget({ list: [9, 10] }, [1, 2, 3, 4, 5, 6, 7, 8], 2, () => 0)?.rollFrom).toEqual([3, 15]);
    // Too few sums for a lively roll: spin around the target instead.
    expect(rollBounds([9, 10], 9)).toEqual([5, 13]);
    expect(rollBounds([3, 4], 3)).toEqual([1, 9]);
  });

  it('reports no target when too few tiles remain', () => {
    expect(chooseTarget({ range: [1, 10] }, [3], 2)).toBeNull();
  });

  it('keeps every level playable to the end whatever correct answers are chosen', () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    novoLevels.forEach(level => {
      for (let run = 0; run < 200; run++) {
        let remaining = [...level.numbers];
        level.rounds.forEach(round => {
          const choice = chooseTarget(round, remaining, level.selection, random);
          expect(choice).not.toBeNull();
          // Remove one random valid answer for that target.
          const answers: number[][] = [];
          const walk = (start: number, picked: number[], count: number) => {
            if (picked.length === count) {
              if (picked.reduce((sum, index) => sum + remaining[index], 0) === choice!.target) answers.push(picked);
              return;
            }
            for (let index = start; index < remaining.length; index++) walk(index + 1, [...picked, index], count);
          };
          selectionCounts(level.selection).forEach(count => walk(0, [], count));
          const answer = answers[Math.floor(random() * answers.length)];
          remaining = remaining.filter((_, index) => !answer.includes(index));
        });
      }
    });
  });
});

describe('stars', () => {
  const level = novoLevels[0];
  it('gives one star for finishing and more for faster inclusive times', () => {
    expect(calculateNovoStars(level, false, 1)).toBe(0);
    expect(calculateNovoStars(level, true, level.starTimes.three)).toBe(3);
    expect(calculateNovoStars(level, true, level.starTimes.two)).toBe(2);
    expect(calculateNovoStars(level, true, level.starTimes.two + 0.01)).toBe(1);
  });
});
