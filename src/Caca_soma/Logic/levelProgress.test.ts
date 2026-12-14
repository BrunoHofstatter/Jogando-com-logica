// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { levels } from "./levelConfigs";
import {
  calculateStars,
  getAllProgress,
  getCurrentLevelId,
  getLevelProgress,
  isLevelUnlocked,
  resetAllProgress,
  unlockAllLevelProgress,
  updateLevelProgress,
} from "./levelProgress";

afterEach(() => {
  resetAllProgress();
  localStorage.clear();
});

describe("Caça Soma levelProgress", () => {
  it("initializes progress for all configured levels and repairs corrupt or partial saved data", () => {
    const initial = getAllProgress();
    expect(initial).toHaveLength(levels.length);
    expect(initial[0]).toMatchObject({
      levelId: 1,
      completed: false,
      bestStars: 0,
      bestTime: Infinity,
      bestCorrect: 0,
      attempts: 0,
    });

    // Malformed JSON falls back cleanly
    localStorage.setItem("cacasoma_level_progress", "{corrupt");
    expect(getAllProgress()).toHaveLength(levels.length);

    // Partial legacy record with null bestTime (JSON serialization of Infinity) is repaired
    localStorage.setItem(
      "cacasoma_level_progress",
      JSON.stringify([{ levelId: 1, completed: 1, bestStars: 2, bestTime: null }]),
    );
    const repaired = getLevelProgress(1);
    expect(repaired).toMatchObject({
      levelId: 1,
      completed: true,
      bestStars: 2,
      bestTime: Infinity,
      bestCorrect: 0,
      attempts: 0,
      lastPlayed: "",
    });
  });

  it("tracks monotonic best stats, enforces unlock thresholds, and supports unlockAll/reset", () => {
    const level1Rounds = levels[0].rounds ?? 5;
    expect(isLevelUnlocked(1)).toBe(true);
    expect(isLevelUnlocked(2)).toBe(false);
    expect(isLevelUnlocked(999)).toBe(false);
    expect(getCurrentLevelId()).toBe(1);

    // 1 star marks level 1 complete without unlocking level 2
    updateLevelProgress({
      levelId: 1,
      rounds: [],
      starsEarned: 1,
      totalTime: 90,
      totalCorrect: level1Rounds,
      passed: false,
    });
    expect(getLevelProgress(1)).toMatchObject({
      completed: true,
      bestStars: 1,
      bestTime: 90,
      attempts: 1,
    });
    expect(isLevelUnlocked(2)).toBe(false);
    expect(getCurrentLevelId()).toBe(1);

    // Better run updates bestStars and bestTime and unlocks level 2
    updateLevelProgress({
      levelId: 1,
      rounds: [],
      starsEarned: 3,
      totalTime: 20,
      totalCorrect: level1Rounds,
      passed: true,
    });
    expect(isLevelUnlocked(2)).toBe(true);
    expect(getCurrentLevelId()).toBe(2);

    // Worse run does not downgrade bestStars, bestTime, bestCorrect, or completed
    updateLevelProgress({
      levelId: 1,
      rounds: [],
      starsEarned: 0,
      totalTime: 120,
      totalCorrect: 1,
      passed: false,
    });
    expect(getLevelProgress(1)).toMatchObject({
      completed: true,
      bestStars: 3,
      bestTime: 20,
      bestCorrect: level1Rounds,
      attempts: 3,
    });

    // unlockAllLevelProgress unlocks every level; resetAllProgress restores level 1
    unlockAllLevelProgress();
    expect(getCurrentLevelId()).toBe(levels[levels.length - 1].levelId);
    expect(isLevelUnlocked(levels[levels.length - 1].levelId)).toBe(true);

    resetAllProgress();
    expect(isLevelUnlocked(2)).toBe(false);
    expect(getCurrentLevelId()).toBe(1);
  });

  it("calculates 0-3 stars based on completion and level time thresholds", () => {
    const level1 = levels[0];
    const level1Rounds = level1.rounds ?? 5;
    expect(calculateStars(0, 10, 1)).toBe(0);
    expect(calculateStars(level1Rounds, -1, 1)).toBe(0);
    expect(calculateStars(level1Rounds, Number.NaN, 1)).toBe(0);
    expect(calculateStars(level1Rounds, 10, 999)).toBe(0);

    expect(calculateStars(level1Rounds, level1.starThresholds.threeStarTime, 1)).toBe(3);
    expect(calculateStars(level1Rounds, level1.starThresholds.twoStarTime, 1)).toBe(2);
    expect(calculateStars(level1Rounds, level1.starThresholds.twoStarTime + 10, 1)).toBe(1);

    // Boss clear-board level uses lockedCells rather than round count
    const bossLevel = levels.find((l) => l.completionRule === "clear-board");
    expect(bossLevel).toBeDefined();
    if (bossLevel) {
      const totalCells = bossLevel.boardSize ** 2;
      expect(calculateStars(0, bossLevel.starThresholds.threeStarTime, bossLevel.levelId, totalCells - 1)).toBe(0);
      expect(calculateStars(0, bossLevel.starThresholds.threeStarTime, bossLevel.levelId, totalCells)).toBe(3);
    }
  });
});
