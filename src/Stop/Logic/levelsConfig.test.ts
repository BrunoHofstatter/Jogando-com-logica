// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  getCurrentLevelId,
  getLevelById,
  getLevelStars,
  isLevelUnlocked,
  levels,
  resetAllProgress,
  saveLevelStars,
  STORAGE_KEY_PREFIX,
} from "./levelsConfig";

afterEach(() => {
  localStorage.clear();
});

describe("Stop levelsConfig", () => {
  it("defines 10 well-formed levels matching documented box counts and grid widths", () => {
    expect(levels).toHaveLength(10);
    expect(levels.map((level) => level.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    for (const level of levels) {
      expect(level.possibleNumbersByBox.length).toBe(level.contasPorBox.length);
      expect(level.possibleRandomNumbers.length).toBeGreaterThan(0);

      const totalBoxes = level.possibleNumbersByBox.length + level.dualBoxes.length;
      if (level.id <= 3) {
        expect(totalBoxes).toBe(6);
        expect(level.columns).toBe(3);
      } else {
        expect(totalBoxes).toBe(8);
        expect(level.columns).toBe(4);
      }

      expect(level.stars[1].minCorrect).toBeLessThanOrEqual(level.stars[2].minCorrect);
      expect(level.stars[2].minCorrect).toBeLessThanOrEqual(level.stars[3].minCorrect);
      expect(level.stars[1].maxTime).toBeGreaterThanOrEqual(level.stars[2].maxTime);
      expect(level.stars[2].maxTime).toBeGreaterThanOrEqual(level.stars[3].maxTime);
    }

    expect(getLevelById(5)?.id).toBe(5);
    expect(getLevelById(99)).toBeUndefined();
  });

  it("persists highest star count only and requires at least 2 stars to unlock the next level", () => {
    expect(getLevelStars(1)).toBe(0);
    expect(isLevelUnlocked(1)).toBe(true);
    expect(isLevelUnlocked(2)).toBe(false);
    expect(getCurrentLevelId()).toBe(1);

    // 1 star clears the level but does NOT unlock level 2
    saveLevelStars(1, 1);
    expect(getLevelStars(1)).toBe(1);
    expect(isLevelUnlocked(2)).toBe(false);
    expect(getCurrentLevelId()).toBe(1);

    // 2 stars unlocks level 2
    saveLevelStars(1, 2);
    expect(getLevelStars(1)).toBe(2);
    expect(isLevelUnlocked(2)).toBe(true);
    expect(isLevelUnlocked(3)).toBe(false);
    expect(getCurrentLevelId()).toBe(2);

    // Saving a lower star score must never overwrite a higher best score
    saveLevelStars(1, 3);
    saveLevelStars(1, 1);
    expect(getLevelStars(1)).toBe(3);
    expect(localStorage.getItem(`${STORAGE_KEY_PREFIX}1`)).toBe("3");

    // Once all 10 levels have >= 2 stars, getCurrentLevelId caps at 10
    for (const level of levels) {
      saveLevelStars(level.id, 2);
    }
    expect(getCurrentLevelId()).toBe(10);
  });

  it("resets all Stop level progress keys without touching unrelated storage entries", () => {
    saveLevelStars(1, 3);
    saveLevelStars(2, 2);
    localStorage.setItem("unrelated_key", "keep");

    expect(getCurrentLevelId()).toBe(3);
    resetAllProgress();

    expect(getLevelStars(1)).toBe(0);
    expect(getLevelStars(2)).toBe(0);
    expect(isLevelUnlocked(2)).toBe(false);
    expect(getCurrentLevelId()).toBe(1);
    expect(localStorage.getItem("unrelated_key")).toBe("keep");
  });
});
