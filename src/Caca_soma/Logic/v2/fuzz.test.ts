import { describe, expect, it } from "vitest";
import {
  advanceRoundPhase,
  applyPlayerAction,
  createInitialState,
  createPointsRaceConfig,
  expireRound,
} from "./index";
import type { CacaSomaMatchState, DifficultyId } from "./types";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function findAvailableCombination(
  boardValues: readonly number[],
  locked: ReadonlySet<number>,
  target: number,
  allowedCounts: readonly number[],
  preferThree = false,
): number[] | null {
  const open = boardValues
    .map((value, id) => ({ id, value }))
    .filter(({ id }) => !locked.has(id));

  const tryTwo = (): number[] | null => {
    if (!allowedCounts.includes(2)) return null;
    for (let i = 0; i < open.length; i += 1) {
      for (let j = i + 1; j < open.length; j += 1) {
        if (open[i].value + open[j].value === target) {
          return [open[i].id, open[j].id];
        }
      }
    }
    return null;
  };

  const tryThree = (): number[] | null => {
    if (!allowedCounts.includes(3)) return null;
    for (let i = 0; i < open.length; i += 1) {
      for (let j = i + 1; j < open.length; j += 1) {
        for (let k = j + 1; k < open.length; k += 1) {
          if (open[i].value + open[j].value + open[k].value === target) {
            return [open[i].id, open[j].id, open[k].id];
          }
        }
      }
    }
    return null;
  };

  return preferThree ? tryThree() ?? tryTwo() : tryTwo() ?? tryThree();
}

describe("Caça Soma v2 seeded fuzz simulations", () => {
  it("terminates cleanly with valid scores, unique locked cells, immutability, and wire parity across difficulties and team sizes", () => {
    const cases: Array<{ difficultyId: DifficultyId; teamSize: 1 | 2; targetScore: number; seed: number }> = [
      { difficultyId: "easy", teamSize: 1, targetScore: 3, seed: 11 },
      { difficultyId: "medium", teamSize: 1, targetScore: 3, seed: 22 },
      { difficultyId: "hard", teamSize: 1, targetScore: 2, seed: 33 },
      { difficultyId: "easy", teamSize: 2, targetScore: 3, seed: 44 },
      { difficultyId: "medium", teamSize: 2, targetScore: 2, seed: 55 },
    ];

    for (const testCase of cases) {
      const rng = createSeededRng(testCase.seed * 9973);
      const config = createPointsRaceConfig({
        difficultyId: testCase.difficultyId,
        targetScore: testCase.targetScore,
        teamSize: testCase.teamSize,
      });

      let now = 10_000;
      let state: CacaSomaMatchState = createInitialState(config, now, rng);

      for (let guard = 0; guard < 20 && state.status === "playing"; guard += 1) {
        // Advance countdown -> rolling -> playing
        while (state.currentRound && state.currentRound.phase !== "playing") {
          now = state.currentRound.phaseEndsAtMs;
          const advanced = advanceRoundPhase(state, now);
          expect(advanced.changed).toBe(true);
          state = advanced.state;
        }
        if (state.status !== "playing" || !state.currentRound) break;

        const round = state.currentRound;
        const snapshotBefore = JSON.stringify(state);

        // Alternate between solving both teams (with alternating team order & 3-cell combos) and expiring a round
        if (guard % 3 === 2) {
          now = round.deadlineAtMs;
          const expired = expireRound(state, now, rng);
          expect(expired.changed).toBe(true);
          expect(JSON.stringify(state)).toBe(snapshotBefore);
          state = expired.state;
        } else {
          const teamOrder: readonly (0 | 1)[] = guard % 2 === 0 ? [0, 1] : [1, 0];
          const preferThree = config.teamSize === 1 && guard % 2 === 1;

          for (const team of teamOrder) {
            const locked = new Set(state.teams[team].lockedCellIds);
            const combo = findAvailableCombination(
              state.boardValues,
              locked,
              state.currentRound!.targetNumbers[team],
              config.allowedSelectionCounts,
              preferThree,
            );
            expect(combo).not.toBeNull();
            if (!combo) break;

            now += 150;
            if (config.teamSize === 1) {
              const selBefore = JSON.stringify(state);
              const selAction = {
                type: "set_player_selection" as const,
                team,
                playerIndex: 0,
                cellIds: combo,
                nowMs: now,
              };
              const localSel = applyPlayerAction(state, selAction, createSeededRng(guard + 1));
              const wireSel = applyPlayerAction(
                JSON.parse(selBefore) as CacaSomaMatchState,
                selAction,
                createSeededRng(guard + 1),
              );
              expect(localSel.ok).toBe(true);
              expect(wireSel).toEqual(localSel);
              expect(JSON.stringify(state)).toBe(selBefore);
              if (!localSel.ok) break;
              state = localSel.state;

              now += 50;
              const rdyBefore = JSON.stringify(state);
              const rdyAction = {
                type: "set_player_ready" as const,
                team,
                playerIndex: 0,
                ready: true,
                nowMs: now,
              };
              const nextSeed = Math.floor(rng() * 1_000_000) + 1;
              const localRdy = applyPlayerAction(state, rdyAction, createSeededRng(nextSeed));
              const wireRdy = applyPlayerAction(
                JSON.parse(rdyBefore) as CacaSomaMatchState,
                rdyAction,
                createSeededRng(nextSeed),
              );
              expect(localRdy.ok).toBe(true);
              expect(wireRdy).toEqual(localRdy);
              expect(JSON.stringify(state)).toBe(rdyBefore);
              if (!localRdy.ok) break;
              state = localRdy.state;
            } else {
              // 2v2: player 0 takes first cell, player 1 takes second cell
              for (const playerIndex of [0, 1] as const) {
                const before = JSON.stringify(state);
                const sel = applyPlayerAction(
                  state,
                  {
                    type: "set_player_selection",
                    team,
                    playerIndex,
                    cellIds: [combo[playerIndex]],
                    nowMs: now,
                  },
                  rng,
                );
                expect(sel.ok).toBe(true);
                expect(JSON.stringify(state)).toBe(before);
                if (!sel.ok) break;
                state = sel.state;
                now += 30;
              }
              for (const playerIndex of [0, 1] as const) {
                const before = JSON.stringify(state);
                const rdy = applyPlayerAction(
                  state,
                  { type: "set_player_ready", team, playerIndex, ready: true, nowMs: now },
                  rng,
                );
                expect(rdy.ok).toBe(true);
                expect(JSON.stringify(state)).toBe(before);
                if (!rdy.ok) break;
                state = rdy.state;
                now += 30;
              }
            }
            if (state.status !== "playing") break;
          }
        }

        // Invariants on every state
        expect(state.teams[0].score).toBeLessThanOrEqual(config.targetScore);
        expect(state.teams[1].score).toBeLessThanOrEqual(config.targetScore);
        expect(new Set(state.teams[0].lockedCellIds).size).toBe(state.teams[0].lockedCellIds.length);
        expect(new Set(state.teams[1].lockedCellIds).size).toBe(state.teams[1].lockedCellIds.length);
        expect(JSON.parse(JSON.stringify(state))).toEqual(state);
      }

      expect(state.status).toBe("ended");
      expect(["target_score", "board_exhausted"]).toContain(state.endReason);
    }
  });
});
