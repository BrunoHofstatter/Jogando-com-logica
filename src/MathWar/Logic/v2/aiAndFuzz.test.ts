import { describe, expect, it, vi } from "vitest";
import { getAIMove, type AIDifficulty } from "./ai";
import {
  applyAction,
  createEmptyBoard,
  createInitialState,
  createState,
  getLegalActions,
  getPlayerPieces,
  MATH_WAR_BOARD_HEIGHT,
  MATH_WAR_BOARD_WIDTH,
  resolveMoveIntent,
} from "./mathWar";
import type { DiceRoll, MathWarState } from "./types";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function assertValidMathWarState(state: MathWarState): void {
  expect(state.board).toHaveLength(MATH_WAR_BOARD_HEIGHT);
  for (const row of state.board) {
    expect(row).toHaveLength(MATH_WAR_BOARD_WIDTH);
  }
  expect(state.diceRoll).toHaveLength(2);
  expect(state.diceRoll[0]).toBeGreaterThanOrEqual(1);
  expect(state.diceRoll[0]).toBeLessThanOrEqual(5);
  expect(state.diceRoll[1]).toBeGreaterThanOrEqual(1);
  expect(state.diceRoll[1]).toBeLessThanOrEqual(5);

  const p0Pieces = getPlayerPieces(state, 0);
  const p1Pieces = getPlayerPieces(state, 1);
  const p0Captains = p0Pieces.filter((p) => p.piece.isCaptain).length;
  const p1Captains = p1Pieces.filter((p) => p.piece.isCaptain).length;
  if (state.status === "playing") {
    expect(p0Captains).toBe(1);
    expect(p1Captains).toBe(1);
  } else {
    expect(p0Captains).toBeLessThanOrEqual(1);
    expect(p1Captains).toBeLessThanOrEqual(1);
    expect(state.endReason).not.toBeNull();
  }

  // Serializable across wire (server <-> client parity)
  expect(JSON.parse(JSON.stringify(state))).toEqual(state);
}

describe("Math War v2 AI & seeded fuzz tests", () => {
  it("returns null on ended states and always returns legal actions across difficulties 1-4", () => {
    const rng = createSeededRng(101);
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(rng);
    try {
      const initial = createInitialState({ startingPlayer: 1, startingDiceRoll: [3, 4], rng });
      const ended: MathWarState = { ...initial, status: "ended", winner: 1, endReason: "captain_captured" };
      expect(getAIMove(ended, 1)).toBeNull();
      expect(getAIMove(ended, 4)).toBeNull();

      const difficulties: AIDifficulty[] = [1, 2, 3, 4];
      for (const difficulty of difficulties) {
        let state = createInitialState({ startingPlayer: 1, rng });
        const startTime = performance.now();

        for (let ply = 0; ply < 12 && state.status === "playing"; ply += 1) {
          const move = getAIMove(state, difficulty);
          const legal = getLegalActions(state);
          if (legal.length === 0) {
            expect(move).toBeNull();
            break;
          }
          expect(move).not.toBeNull();

          const resolved = resolveMoveIntent(state, { from: move!.from, to: move!.to }, state.currentPlayer);
          expect(resolved).toEqual(move);

          const nextDice: DiceRoll = [
            Math.floor(rng() * 5) + 1,
            Math.floor(rng() * 5) + 1,
          ];
          const applied = applyAction(state, resolved!, { nextDiceRoll: nextDice });
          expect(applied.ok).toBe(true);
          if (!applied.ok) break;
          state = applied.state;
          assertValidMathWarState(state);
        }

        const elapsedMs = performance.now() - startTime;
        expect(elapsedMs).toBeLessThan(3_000);
      }
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("captures an exposed enemy captain on difficulties 2, 3, and 4 and protects a threatened captain on difficulty 4", () => {
    const rng = createSeededRng(202);
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(rng);
    try {
      // Exposed enemy captain at (4, 4) reachable by player 1 piece at (4, 3)
      const captureBoard = createEmptyBoard();
      captureBoard[7][0] = { id: "p1-cap", type: "sum", owner: 1, value: 4, isCaptain: true };
      captureBoard[4][3] = { id: "p1-atk", type: "sum", owner: 1, value: 4, isCaptain: false };
      captureBoard[4][4] = { id: "p0-cap", type: "sum", owner: 0, value: 2, isCaptain: true };

      const captureState = createState({
        board: captureBoard,
        currentPlayer: 1,
        diceRoll: [4, 4],
      });

      for (const difficulty of [2, 3, 4] as const) {
        const move = getAIMove(captureState, difficulty);
        expect(move?.type).toBe("capture");
        expect(move?.to).toEqual({ row: 4, col: 4 });
      }

      // Threatened captain at (4, 4) threatened by opponent at (4, 3); difficulty 4 should escape or capture threat
      const defenseBoard = createEmptyBoard();
      defenseBoard[0][0] = { id: "p0-cap", type: "sum", owner: 0, value: 4, isCaptain: true };
      defenseBoard[4][3] = { id: "p0-threat", type: "sum", owner: 0, value: 4, isCaptain: false };
      defenseBoard[4][4] = { id: "p1-cap", type: "sum", owner: 1, value: 4, isCaptain: true };

      const defenseState = createState({
        board: defenseBoard,
        currentPlayer: 1,
        diceRoll: [5, 5],
      });

      const d4Move = getAIMove(defenseState, 4);
      expect(d4Move).not.toBeNull();
      const afterD4 = applyAction(defenseState, d4Move!, { nextDiceRoll: [5, 5] });
      expect(afterD4.ok).toBe(true);
      if (!afterD4.ok) return;

      // Enemy should no longer have an immediate capture of player 1's captain
      const p1CapAfter = getPlayerPieces(afterD4.state, 1).find((p) => p.piece.isCaptain);
      expect(p1CapAfter).toBeDefined();
      const enemyCapturesOfCap = getLegalActions(afterD4.state, 0).filter(
        (action) =>
          action.type === "capture" &&
          action.to.row === p1CapAfter!.position.row &&
          action.to.col === p1CapAfter!.position.col,
      );
      expect(enemyCapturesOfCap).toHaveLength(0);
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("preserves invariants, immutability, and JSON round-trip parity across seeded random playouts", () => {
    for (let seed = 1; seed <= 8; seed += 1) {
      const rng = createSeededRng(seed * 7919);
      let state = createInitialState({ startingPlayer: 1, rng });
      let previousTotalPieces =
        getPlayerPieces(state, 0).length + getPlayerPieces(state, 1).length;

      for (let ply = 0; ply < 80 && state.status === "playing"; ply += 1) {
        const legal = getLegalActions(state);
        if (legal.length === 0) break;

        const chosen = legal[Math.floor(rng() * legal.length)];
        const snapshotBefore = JSON.stringify(state);
        const nextDice: DiceRoll = [
          Math.floor(rng() * 5) + 1,
          Math.floor(rng() * 5) + 1,
        ];

        // Direct local apply vs serialized round-trip (server) apply must match identically
        const localResult = applyAction(state, chosen, { nextDiceRoll: nextDice });
        const wireState = JSON.parse(snapshotBefore) as MathWarState;
        const resolvedWire = resolveMoveIntent(
          wireState,
          { from: chosen.from, to: chosen.to },
          wireState.currentPlayer,
        );
        expect(resolvedWire).toEqual(chosen);
        const serverResult = applyAction(wireState, resolvedWire!, { nextDiceRoll: nextDice });

        expect(localResult.ok).toBe(true);
        expect(serverResult).toEqual(localResult);
        expect(JSON.stringify(state)).toBe(snapshotBefore);

        if (!localResult.ok) break;
        state = localResult.state;
        assertValidMathWarState(state);

        const totalPieces =
          getPlayerPieces(state, 0).length + getPlayerPieces(state, 1).length;
        expect(totalPieces).toBeLessThanOrEqual(previousTotalPieces);
        previousTotalPieces = totalPieces;
      }
    }
  });
});
