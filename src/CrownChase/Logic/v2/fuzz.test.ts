import { describe, expect, it, vi } from "vitest";
import { getAIMove, type AIDifficulty } from "../aiPlayer";
import {
  applyAction,
  CROWN_CHASE_BOARD_HEIGHT,
  CROWN_CHASE_BOARD_WIDTH,
  createInitialState,
  getLegalActions,
  resolveMoveIntent,
} from "./crownChase";
import type { CrownChaseState } from "./types";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function assertValidCrownChaseState(state: CrownChaseState): void {
  expect(state.board).toHaveLength(CROWN_CHASE_BOARD_HEIGHT);
  let p0Count = 0;
  let p1Count = 0;
  let p0Kings = 0;
  let p1Kings = 0;
  for (const row of state.board) {
    expect(row).toHaveLength(CROWN_CHASE_BOARD_WIDTH);
    for (const piece of row) {
      if (!piece) continue;
      if (piece.owner === 0) {
        p0Count += 1;
        if (piece.type === "king") p0Kings += 1;
      } else {
        p1Count += 1;
        if (piece.type === "king") p1Kings += 1;
      }
    }
  }
  if (state.status === "playing") {
    expect(p0Kings).toBe(1);
    expect(p1Kings).toBe(1);
  } else if (state.endReason === "king_captured") {
    expect(p0Kings + p1Kings).toBe(1);
  } else if (state.endReason === "double_stuck") {
    expect(state.winner).toBeNull();
  }
  expect(state.capturedByPlayer[0]).toBe(6 - p1Count);
  expect(state.capturedByPlayer[1]).toBe(6 - p0Count);
  expect(JSON.parse(JSON.stringify(state))).toEqual(state);
}

describe("Crown Chase v2 seeded fuzz & AI stress tests", () => {
  it("preserves invariants, immutability, and local-vs-server parity across 15 seeded random playouts", () => {
    for (let seed = 1; seed <= 15; seed += 1) {
      const rng = createSeededRng(seed * 3571);
      let state = createInitialState({ startingPlayer: 1 });

      for (let ply = 0; ply < 80 && state.status === "playing"; ply += 1) {
        const legal = getLegalActions(state);
        expect(legal.length).toBeGreaterThan(0);

        const chosen = legal[Math.floor(rng() * legal.length)];
        const snapshotBefore = JSON.stringify(state);

        const localResult = applyAction(state, chosen);
        const wireState = JSON.parse(snapshotBefore) as CrownChaseState;
        const wireAction = resolveMoveIntent(
          wireState,
          { from: chosen.from, to: chosen.to },
          wireState.currentPlayer,
        );
        expect(wireAction).toEqual(chosen);
        const serverResult = applyAction(wireState, wireAction!);

        expect(localResult.ok).toBe(true);
        expect(serverResult).toEqual(localResult);
        expect(JSON.stringify(state)).toBe(snapshotBefore);

        if (!localResult.ok) break;
        state = localResult.state;
        assertValidCrownChaseState(state);
      }
    }
  });

  it("plays legal AI moves across difficulties 1-4 within latency budget and terminates AI-vs-AI matches", () => {
    const rng = createSeededRng(909);
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(rng);
    try {
      const difficulties: AIDifficulty[] = [1, 2, 3, 4];
      for (const difficulty of difficulties) {
        let state = createInitialState({ startingPlayer: 1 });
        const startMs = performance.now();

        for (let ply = 0; ply < 12 && state.status === "playing"; ply += 1) {
          const move = getAIMove(state, difficulty);
          const resolved = resolveMoveIntent(
            state,
            { from: move.from, to: move.to },
            state.currentPlayer,
          );
          expect(resolved).toEqual(move);

          const applied = applyAction(state, move);
          expect(applied.ok).toBe(true);
          if (!applied.ok) break;
          state = applied.state;
          assertValidCrownChaseState(state);
        }

        expect(performance.now() - startMs).toBeLessThan(3_000);
      }

      // Aggressive AI (difficulty 3 vs difficulty 2) terminates with a valid winner/endReason
      let matchState = createInitialState({ startingPlayer: 1 });
      for (let ply = 0; ply < 160 && matchState.status === "playing"; ply += 1) {
        const difficulty: AIDifficulty = matchState.currentPlayer === 1 ? 3 : 2;
        const move = getAIMove(matchState, difficulty);
        const applied = applyAction(matchState, move);
        expect(applied.ok).toBe(true);
        if (!applied.ok) break;
        matchState = applied.state;
        assertValidCrownChaseState(matchState);
      }

      expect(matchState.status).toBe("ended");
      expect(matchState.endReason).not.toBeNull();
    } finally {
      randomSpy.mockRestore();
    }
  });
});
