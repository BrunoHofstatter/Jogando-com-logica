import { describe, expect, it } from "vitest";
import {
  difficulties,
  getRandomDifficultyKey,
  type DifficultyKey,
} from "./gameConfig";
import { levels } from "./levelsConfig";
import {
  range,
  rangeWithSkip,
  stepRange,
  stepRangeWithSkip,
} from "./numberUtils";
import {
  areAllStopAnswersFilled,
  createStopRound,
  createStopRoundTemplateFromDifficulty,
  createStopRoundTemplateFromLevel,
  evaluateStopRound,
  getFirstBlankStopAnswerIndex,
  getStopBoxCorrectAnswer,
  isStopAnswerFilled,
  type StopRound,
  type StopRoundTemplate,
} from "./stopRound";
import {
  calculate,
  isClose,
  validateAnswer,
  validateDualAnswer,
} from "./validationUtils";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("Stop numberUtils", () => {
  it("generates inclusive ranges and stepped ranges", () => {
    expect(range(3, 6)).toEqual([3, 4, 5, 6]);
    expect(range(5, 5)).toEqual([5]);
    expect(stepRange(2, 10, 2)).toEqual([2, 4, 6, 8, 10]);
    expect(stepRange(1, 10, 3)).toEqual([1, 4, 7, 10]);
  });

  it("filters skipped values and rounds decimal step ranges to 2 places", () => {
    expect(rangeWithSkip(1, 6, [2, 5])).toEqual([1, 3, 4, 6]);
    expect(stepRangeWithSkip(0, 0.5, 0.1, [0.3])).toEqual([0, 0.1, 0.2, 0.4, 0.5]);
    expect(stepRangeWithSkip(10, 30, 10)).toEqual([10, 20, 30]);
  });
});

describe("Stop validationUtils", () => {
  it("computes basic arithmetic operations and returns NaN for unknown operators", () => {
    expect(calculate("+", 8, 5)).toBe(13);
    expect(calculate("-", 8, 5)).toBe(3);
    expect(calculate("x", 8, 5)).toBe(40);
    expect(calculate("÷", 8, 4)).toBe(2);
    expect(calculate("%", 8, 4)).toBeNaN();
  });

  it("uses epsilon tolerance for isClose and division validation", () => {
    expect(isClose(2.000001, 2)).toBe(true);
    expect(isClose(2.001, 2)).toBe(false);
    expect(isClose(2.001, 2, 0.01)).toBe(true);

    expect(validateAnswer("+", 7, 3, "10")).toEqual({
      isCorrect: true,
      correctAnswer: 10,
    });
    expect(validateAnswer("+", 7, 3, "10.000001")).toEqual({
      isCorrect: false,
      correctAnswer: 10,
    });
    expect(validateAnswer("÷", 10, 3, "3.333333")).toEqual({
      isCorrect: true,
      correctAnswer: 10 / 3,
    });
  });

  it("evaluates dual calculations sequentially from the magic number", () => {
    expect(validateDualAnswer(["+", "-"], 6, [4, 3], "7")).toEqual({
      isCorrect: true,
      correctAnswer: 7,
    });
    expect(validateDualAnswer(["x", "-"], 5, [3, 4], "11")).toEqual({
      isCorrect: true,
      correctAnswer: 11,
    });
    expect(validateDualAnswer(["+", "÷"], 7, [3, 3], "3.333333")).toEqual({
      isCorrect: true,
      correctAnswer: 10 / 3,
    });
    expect(validateDualAnswer(["+", "-"], 6, [4, 3], "8")).toEqual({
      isCorrect: false,
      correctAnswer: 7,
    });
  });
});

describe("Stop round generation and evaluation (stopRound)", () => {
  it("creates difficulty templates matching documented columns, negative-subtraction policy, and box counts", () => {
    const allKeys: DifficultyKey[] = ["d1", "d2", "d3", "d4", "d5", "d6"];

    for (const key of allKeys) {
      const template = createStopRoundTemplateFromDifficulty(key);
      expect(template.columns).toBe(key === "d1" ? 4 : 5);
      expect(template.allowNegativeSubtraction).toBe(key === "d6");

      const round = createStopRound(template, createSeededRng(42));
      expect(difficulties[key].possibleRandomNumbers).toContain(round.magicNumber);
      expect(round.columns).toBe(template.columns);

      // docs/games/stop.md documents that d1 generates 8 boxes (8 operand arrays vs 9 ops), while d2..d6 total 10 boxes.
      expect(round.boxes).toHaveLength(key === "d1" ? 8 : 10);
    }
  });

  it("creates level templates with non-negative subtraction and authored columns", () => {
    for (const level of levels) {
      const template = createStopRoundTemplateFromLevel(level);
      expect(template.allowNegativeSubtraction).toBe(false);
      expect(template.columns).toBe(level.columns ?? 5);

      const round = createStopRound(template, createSeededRng(level.id * 97));
      expect(level.possibleRandomNumbers).toContain(round.magicNumber);
      expect(round.boxes).toHaveLength(
        level.possibleNumbersByBox.length + level.dualBoxes.length,
      );
    }
  });

  it("enforces integer division and non-negative subtraction across repeated generated rounds", () => {
    const rng = createSeededRng(123456);
    const nonNegativeKeys: DifficultyKey[] = ["d1", "d2", "d3", "d4", "d5"];

    for (const key of nonNegativeKeys) {
      const template = createStopRoundTemplateFromDifficulty(key);
      for (let sample = 0; sample < 25; sample += 1) {
        const round = createStopRound(template, rng);
        for (const box of round.boxes) {
          const correct = getStopBoxCorrectAnswer(round.magicNumber, box);
          expect(Number.isInteger(correct)).toBe(true);
          expect(correct).toBeGreaterThanOrEqual(0);
        }
      }
    }

    // d6 permits negative subtraction, but all division (including dual ["+", "÷"]) must remain exact integers
    const d6Template = createStopRoundTemplateFromDifficulty("d6");
    for (let sample = 0; sample < 25; sample += 1) {
      const round = createStopRound(d6Template, rng);
      for (const box of round.boxes) {
        const correct = getStopBoxCorrectAnswer(round.magicNumber, box);
        expect(Number.isInteger(correct)).toBe(true);
      }
    }
  });

  it("assigns solo point weights (single +/- = 1, x/÷ = 2; dual w/o ÷ = 3, w/ ÷ = 4) and excludes prior difficulty in getRandomDifficultyKey", () => {
    const template: StopRoundTemplate = {
      possibleNumbersByBox: [[2], [3]],
      contasPorBox: ["+", "x"],
      possibleRandomNumbers: [6],
      dualBoxes: [
        { numbers1: [2], numbers2: [1], operations: ["x", "-"] },
        { numbers1: [2], numbers2: [2], operations: ["+", "÷"] },
      ],
      columns: 4,
      allowNegativeSubtraction: false,
    };
    const round = createStopRound(template, () => 0);
    const addBox = round.boxes.find((box) => box.kind === "single" && box.operation === "+");
    const mulBox = round.boxes.find((box) => box.kind === "single" && box.operation === "x");
    const mulSubDual = round.boxes.find(
      (box) => box.kind === "dual" && box.operations[0] === "x",
    );
    const addDivDual = round.boxes.find(
      (box) => box.kind === "dual" && box.operations[1] === "÷",
    );

    expect(addBox?.points).toBe(1);
    expect(mulBox?.points).toBe(2);
    expect(mulSubDual?.points).toBe(3);
    expect(addDivDual?.points).toBe(4);

    for (let i = 0; i < 20; i += 1) {
      const picked = getRandomDifficultyKey("d2");
      expect(picked).not.toBe("d2");
      expect(picked in difficulties).toBe(true);
    }
  });

  it("permits negative subtraction in d6 and falls back to baseNumber when no valid operand exists", () => {
    const negativeAllowedTemplate: StopRoundTemplate = {
      possibleNumbersByBox: [[20]],
      contasPorBox: ["-"],
      possibleRandomNumbers: [5],
      dualBoxes: [],
      columns: 5,
      allowNegativeSubtraction: true,
    };
    const negativeRound = createStopRound(negativeAllowedTemplate, () => 0);
    expect(negativeRound.boxes[0]).toMatchObject({
      kind: "single",
      operation: "-",
      operand: 20,
      points: 1,
    });
    expect(getStopBoxCorrectAnswer(5, negativeRound.boxes[0])).toBe(-15);

    const fallbackTemplate: StopRoundTemplate = {
      possibleNumbersByBox: [[20], [0, 3]],
      contasPorBox: ["-", "÷"],
      possibleRandomNumbers: [7],
      dualBoxes: [
        {
          numbers1: [3],
          numbers2: [4],
          operations: ["+", "÷"],
        },
      ],
      columns: 4,
      allowNegativeSubtraction: false,
    };
    // Deterministic rng returning 0.99 keeps order predictable while exercising fallbacks
    const fallbackRound = createStopRound(fallbackTemplate, () => 0.99);
    const subtractionBox = fallbackRound.boxes.find(
      (box) => box.kind === "single" && box.operation === "-",
    );
    const divisionBox = fallbackRound.boxes.find(
      (box) => box.kind === "single" && box.operation === "÷",
    );
    const dualBox = fallbackRound.boxes.find((box) => box.kind === "dual");

    expect(subtractionBox).toMatchObject({ operand: 7, points: 1 });
    expect(divisionBox).toMatchObject({ operand: 7, points: 2 });
    expect(dualBox).toMatchObject({ operands: [3, 10], points: 4 });
    expect(getStopBoxCorrectAnswer(7, subtractionBox!)).toBe(0);
    expect(getStopBoxCorrectAnswer(7, divisionBox!)).toBe(1);
    expect(getStopBoxCorrectAnswer(7, dualBox!)).toBe(1);
  });

  it("checks answer completeness helpers accurately", () => {
    expect(isStopAnswerFilled(" 42 ")).toBe(true);
    expect(isStopAnswerFilled("   ")).toBe(false);
    expect(areAllStopAnswersFilled(["1", "0", "-5"])).toBe(true);
    expect(areAllStopAnswersFilled(["1", " ", "3"])).toBe(false);
    expect(getFirstBlankStopAnswerIndex(["1", "", "3"])).toBe(1);
    expect(getFirstBlankStopAnswerIndex(["1", "2", "3"])).toBe(-1);
  });

  it("evaluates single and dual boxes with trimming, blank=0, wrong=-points, and division tolerance", () => {
    const round: StopRound = {
      magicNumber: 10,
      columns: 4,
      boxes: [
        { id: "single-0", kind: "single", operation: "+", operand: 5, points: 1 },
        { id: "single-1", kind: "single", operation: "x", operand: 3, points: 2 },
        { id: "single-2", kind: "single", operation: "÷", operand: 3, points: 2 },
        {
          id: "dual-0",
          kind: "dual",
          operations: ["+", "-"],
          operands: [4, 2],
          points: 3,
        },
        {
          id: "dual-1",
          kind: "dual",
          operations: ["+", "÷"],
          operands: [2, 4],
          points: 4,
        },
      ],
    };

    const evaluation = evaluateStopRound(round, [
      " 15 ",      // correct (+1)
      "abc",       // non-numeric wrong (-2)
      "3.333333",  // division within epsilon (+2)
      "   ",       // blank (0)
      // omitted 5th answer defaults to blank (0)
    ]);

    expect(evaluation.correctCount).toBe(2);
    expect(evaluation.wrongCount).toBe(1);
    expect(evaluation.blankCount).toBe(2);
    expect(evaluation.answeredCount).toBe(3);
    expect(evaluation.totalPoints).toBe(1 - 2 + 2);
    expect(evaluation.boxResults.map((box) => box.status)).toEqual([
      "correct",
      "wrong",
      "correct",
      "blank",
      "blank",
    ]);
    expect(evaluation.boxResults[3].correctAnswer).toBe(12);
    expect(evaluation.boxResults[4].correctAnswer).toBe(3);
  });
});
