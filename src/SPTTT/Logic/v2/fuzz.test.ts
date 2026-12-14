import { describe, expect, it, vi } from "vitest";
import { getAIMove } from "../aiPlayer";
import {
  applyMove,
  createInitialState,
  getAvailableMoves,
  isMoveIntentValid,
} from "./index";
import type { SptttState } from "./types";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function assertValidSptttState(state: SptttState): void {
  expect(state.boards).toHaveLength(9);
  expect(state.boardWinners).toHaveLength(9);
  for (const mini of state.boards) {
    expect(mini).toHaveLength(9);
  }
  if (state.status === "playing") {
    expect(state.winner).toBeNull();
    if (state.activeBoard !== null) {
      expect(state.boardWinners[state.activeBoard]).toBeNull();
    }
    expect(getAvailableMoves(state).length).toBeGreaterThan(0);
  } else {
    expect(["X", "O", "tie"]).toContain(state.winner);
    expect(getAvailableMoves(state)).toHaveLength(0);
  }
  expect(JSON.parse(JSON.stringify(state))).toEqual(state);
}

describe("SPTTT v2 seeded fuzz & AI stress tests", () => {
  it("terminates cleanly within 81 plies with valid state and JSON parity across 20 seeded random games", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const rng = createSeededRng(seed * 4219);
      let state = createInitialState();

      while (state.status === "playing" && state.turnCount <= 81) {
        const moves = getAvailableMoves(state);
        expect(moves.length).toBeGreaterThan(0);
        const chosen = moves[Math.floor(rng() * moves.length)];
        const snapshotBefore = JSON.stringify(state);

        const localResult = applyMove(state, chosen);
        const wireState = JSON.parse(snapshotBefore) as SptttState;
        expect(isMoveIntentValid(wireState, chosen)).toBe(true);
        const serverResult = applyMove(wireState, chosen);

        expect(localResult.ok).toBe(true);
        expect(serverResult).toEqual(localResult);
        expect(JSON.stringify(state)).toBe(snapshotBefore);

        if (!localResult.ok) break;
        state = localResult.state;
        assertValidSptttState(state);
      }

      expect(state.status).toBe("ended");
      expect(state.turnCount).toBeLessThanOrEqual(81);
    }
  });

  it("completes AI-vs-AI games across difficulties 1-4 within latency budget", () => {
    const rng = createSeededRng(1337);
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(rng);
    try {
      for (const difficulty of [1, 2, 3, 4] as const) {
        let state = createInitialState();
        const startMs = performance.now();

        while (state.status === "playing" && state.turnCount <= 81) {
          const move = getAIMove(state, difficulty);
          expect(isMoveIntentValid(state, move)).toBe(true);
          const applied = applyMove(state, move);
          expect(applied.ok).toBe(true);
          if (!applied.ok) break;
          state = applied.state;
          assertValidSptttState(state);
        }

        expect(state.status).toBe("ended");
        expect(performance.now() - startMs).toBeLessThan(2_000);
      }
    } finally {
      randomSpy.mockRestore();
    }
  });
});
