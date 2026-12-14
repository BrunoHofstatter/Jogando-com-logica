import { describe, expect, expectTypeOf, it } from "vitest";
import { getStopBoxCorrectAnswer } from "../stopRound";
import {
  addStopMultiplayerPlayer,
  addStopMultiplayerRematchVote,
  advanceStopMultiplayerRound,
  archiveCurrentStopMultiplayerRound,
  createStopMultiplayerInitialState,
  finishStopMultiplayerMatch,
  getStopMultiplayerDifficultyForRound,
  markStopMultiplayerPlayerConnection,
  moveStopMultiplayerRoundToPlaying,
  moveStopMultiplayerRoundToResults,
  normalizeStopAnswerSnapshot,
  normalizeStopMultiplayerSettings,
  removeStopMultiplayerPlayer,
  resolveStopMultiplayerRoundLock,
  restartStopMultiplayerMatch,
  startStopMultiplayerMatch,
  updateStopMultiplayerSettings,
} from "./matchLogic";
import type {
  RoomCreatedPayload,
  StateUpdatedPayload,
  StopClientToServerEvents,
  StopServerToClientEvents,
} from "./protocol";
import {
  DEFAULT_STOP_MULTIPLAYER_SETTINGS,
  STOP_MULTIPLAYER_DEFAULT_SAFETY_TIME_SECONDS,
  STOP_MULTIPLAYER_LOCK_DURATION_MS,
  STOP_MULTIPLAYER_MAX_PLAYERS,
  STOP_MULTIPLAYER_MAX_ROUNDS,
  STOP_MULTIPLAYER_MIN_PLAYERS,
  STOP_MULTIPLAYER_PRE_ROUND_DURATION_MS,
  STOP_MULTIPLAYER_RESULTS_DURATION_MS,
  type StopMultiplayerState,
} from "./types";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("Stop multiplayer matchLogic", () => {
  it("normalizes settings with defaults, clamping, rounding, and invalid-input fallbacks", () => {
    expect(normalizeStopMultiplayerSettings()).toEqual(DEFAULT_STOP_MULTIPLAYER_SETTINGS);
    expect(DEFAULT_STOP_MULTIPLAYER_SETTINGS).toEqual({
      difficulty: "d2",
      progressiveDifficulty: false,
      roundCount: 5,
      playerLimit: 8,
    });

    expect(
      normalizeStopMultiplayerSettings({
        difficulty: "d5",
        progressiveDifficulty: true,
        roundCount: 99,
        playerLimit: 1,
      }),
    ).toEqual({
      difficulty: "d5",
      progressiveDifficulty: true,
      roundCount: STOP_MULTIPLAYER_MAX_ROUNDS,
      playerLimit: STOP_MULTIPLAYER_MIN_PLAYERS,
    });

    expect(
      normalizeStopMultiplayerSettings({
        roundCount: 0,
        playerLimit: 99,
      }),
    ).toEqual({
      difficulty: "d2",
      progressiveDifficulty: false,
      roundCount: 1,
      playerLimit: STOP_MULTIPLAYER_MAX_PLAYERS,
    });

    expect(
      normalizeStopMultiplayerSettings({
        difficulty: "invalid" as never,
        roundCount: Number.NaN,
        playerLimit: 4.6,
      }),
    ).toEqual({
      difficulty: "d2",
      progressiveDifficulty: false,
      roundCount: 5,
      playerLimit: 5,
    });
  });

  it("enforces lobby membership, host-only settings updates, and capacity limits", () => {
    const initial = createStopMultiplayerInitialState({ id: "host", name: "Ana" }, 1000, {
      playerLimit: 3,
      roundCount: 2,
    });
    expect(initial.status).toBe("lobby");
    expect(initial.hostPlayerId).toBe("host");
    expect(initial.players).toHaveLength(1);

    // Cannot start with fewer than 2 players
    expect(startStopMultiplayerMatch(initial, "host", 1001)).toEqual({
      ok: false,
      code: "not_enough_players",
    });

    const withP2 = addStopMultiplayerPlayer(initial, { id: "p2", name: "Beto" }, 1010);
    expect(withP2.ok).toBe(true);
    if (!withP2.ok) return;

    const withP3 = addStopMultiplayerPlayer(withP2.state, { id: "p3", name: "Caio" }, 1020);
    expect(withP3.ok).toBe(true);
    if (!withP3.ok) return;

    // Capacity reached (playerLimit = 3)
    expect(addStopMultiplayerPlayer(withP3.state, { id: "p4", name: "Duda" }, 1030)).toEqual({
      ok: false,
      code: "room_full",
    });

    // Non-host cannot update settings or start
    expect(
      updateStopMultiplayerSettings(withP3.state, "p2", { roundCount: 4 }, 1040),
    ).toEqual({ ok: false, code: "host_only" });
    expect(startStopMultiplayerMatch(withP3.state, "p2", 1040)).toEqual({
      ok: false,
      code: "host_only",
    });

    // Host cannot reduce playerLimit below current player count
    expect(
      updateStopMultiplayerSettings(withP3.state, "host", { playerLimit: 2 }, 1045),
    ).toEqual({ ok: false, code: "invalid_settings" });

    // Host partial patch preserves untouched settings while normalizing patched fields
    const updated = updateStopMultiplayerSettings(
      withP3.state,
      "host",
      { difficulty: "d4", progressiveDifficulty: true },
      1048,
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.state.settings).toEqual({
      difficulty: "d4",
      progressiveDifficulty: true,
      roundCount: 2,
      playerLimit: 3,
    });

    // Connection toggle & player removal validate membership
    expect(markStopMultiplayerPlayerConnection(withP3.state, "unknown", false, 1050)).toEqual({
      ok: false,
      code: "unauthorized",
    });
    const disconnected = markStopMultiplayerPlayerConnection(withP3.state, "p3", false, 1050);
    expect(disconnected.ok).toBe(true);
    if (!disconnected.ok) return;
    expect(disconnected.state.players.find((p) => p.id === "p3")?.connected).toBe(false);

    expect(removeStopMultiplayerPlayer(disconnected.state, "unknown", 1060)).toEqual({
      ok: false,
      code: "unauthorized",
    });
    const removed = removeStopMultiplayerPlayer(disconnected.state, "p3", 1060);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.state.players.map((p) => p.id)).toEqual(["host", "p2"]);
  });

  it("computes fixed vs progressive difficulty per round and clamps at d6", () => {
    const fixed = normalizeStopMultiplayerSettings({
      difficulty: "d3",
      progressiveDifficulty: false,
    });
    expect(getStopMultiplayerDifficultyForRound(fixed, 1)).toBe("d3");
    expect(getStopMultiplayerDifficultyForRound(fixed, 5)).toBe("d3");

    const progressive = normalizeStopMultiplayerSettings({
      difficulty: "d4",
      progressiveDifficulty: true,
    });
    expect(getStopMultiplayerDifficultyForRound(progressive, 1)).toBe("d4");
    expect(getStopMultiplayerDifficultyForRound(progressive, 2)).toBe("d5");
    expect(getStopMultiplayerDifficultyForRound(progressive, 3)).toBe("d6");
    expect(getStopMultiplayerDifficultyForRound(progressive, 6)).toBe("d6");
  });

  it("normalizes answer snapshots by padding, truncating, and sanitizing non-strings", () => {
    expect(normalizeStopAnswerSnapshot(["1", "2"], 4)).toEqual(["1", "2", "", ""]);
    expect(normalizeStopAnswerSnapshot(["1", "2", "3", "4"], 2)).toEqual(["1", "2"]);
    expect(
      normalizeStopAnswerSnapshot([null as unknown as string, "7", undefined as unknown as string], 3),
    ).toEqual(["", "7", ""]);
  });

  it("runs a full multi-round match with multiplayer point weights, ties, rematch votes, and restart", () => {
    const rng = createSeededRng(2026);
    const lobby = createStopMultiplayerInitialState({ id: "host", name: "Ana" }, 1000, {
      difficulty: "d5",
      progressiveDifficulty: true,
      roundCount: 2,
      playerLimit: STOP_MULTIPLAYER_MAX_PLAYERS,
    });
    const joined = addStopMultiplayerPlayer(lobby, { id: "p2", name: "Beto" }, 1100);
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const started = startStopMultiplayerMatch(joined.state, "host", 2000, rng);
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    let state = started.state;
    expect(state.status).toBe("playing");
    expect(state.currentRoundNumber).toBe(1);
    expect(state.currentRound?.phase).toBe("countdown");
    expect(state.currentRound?.difficulty).toBe("d5");
    expect(state.currentRound?.phaseEndsAt).toBe(2000 + STOP_MULTIPLAYER_PRE_ROUND_DURATION_MS);

    // Room cannot be joined, edited, or started again once match started
    expect(addStopMultiplayerPlayer(state, { id: "p3", name: "Caio" }, 2050)).toEqual({
      ok: false,
      code: "room_not_joinable",
    });
    expect(updateStopMultiplayerSettings(state, "host", { roundCount: 3 }, 2050)).toEqual({
      ok: false,
      code: "room_not_joinable",
    });
    expect(startStopMultiplayerMatch(state, "host", 2050, rng)).toEqual({
      ok: false,
      code: "room_not_joinable",
    });

    // Verify multiplayer point weights on d5 (has x, ÷, dual +/- and dual x/-)
    for (const box of state.currentRound!.round.boxes) {
      if (box.kind === "single") {
        expect(box.points).toBe(box.operation === "+" || box.operation === "-" ? 2 : 3);
      } else {
        const hasMulOrDiv = box.operations.some((op) => op === "x" || op === "÷");
        expect(box.points).toBe(hasMulOrDiv ? 4 : 3);
      }
    }

    const playStart = 2000 + STOP_MULTIPLAYER_PRE_ROUND_DURATION_MS + 350;
    state = moveStopMultiplayerRoundToPlaying(state, playStart);
    expect(state.currentRound?.phase).toBe("playing");
    expect(state.currentRound?.startedAt).toBe(playStart);
    expect(state.currentRound?.safetyEndsAt).toBe(
      playStart + STOP_MULTIPLAYER_DEFAULT_SAFETY_TIME_SECONDS * 1000,
    );
    expect(state.currentRound?.phaseEndsAt).toBe(state.currentRound?.safetyEndsAt);

    // Both players submit identical answers (all correct on round 1) -> tie
    const round1 = state.currentRound!.round;
    const round1CorrectAnswers = round1.boxes.map((box) =>
      String(getStopBoxCorrectAnswer(round1.magicNumber, box)),
    );
    const round1MaxPoints = round1.boxes.reduce((sum, box) => sum + box.points, 0);

    state = resolveStopMultiplayerRoundLock(
      state,
      {
        host: round1CorrectAnswers,
        p2: round1CorrectAnswers,
      },
      "host",
      playStart + 15_000,
    );
    expect(state.currentRound?.phase).toBe("locked");
    expect(state.currentRound?.stoppedByPlayerId).toBe("host");
    expect(state.currentRound?.phaseEndsAt).toBe(
      playStart + 15_000 + STOP_MULTIPLAYER_LOCK_DURATION_MS,
    );
    expect(state.players.map((p) => p.totalScore)).toEqual([round1MaxPoints, round1MaxPoints]);

    state = moveStopMultiplayerRoundToResults(state, playStart + 17_000);
    expect(state.currentRound?.phase).toBe("results");
    expect(state.currentRound?.phaseEndsAt).toBe(
      playStart + 17_000 + STOP_MULTIPLAYER_RESULTS_DURATION_MS,
    );

    state = archiveCurrentStopMultiplayerRound(state, playStart + 24_000);
    expect(state.currentRound).toBeNull();
    expect(state.completedRounds).toHaveLength(1);

    // Round 2 advances to progressive difficulty d6
    state = advanceStopMultiplayerRound(state, playStart + 24_000, rng);
    expect(state.status).toBe("playing");
    expect(state.currentRoundNumber).toBe(2);
    expect(state.currentRound?.difficulty).toBe("d6");

    // Round 2 locked by safety timeout (stoppedByPlayerId = null) with both blank -> keeps tie
    state = resolveStopMultiplayerRoundLock(state, {}, null, playStart + 150_000);
    expect(state.currentRound?.stoppedByPlayerId).toBeNull();
    state = archiveCurrentStopMultiplayerRound(state, playStart + 160_000);

    // Advancing past roundCount=2 ends the match and keeps both tied winners
    state = advanceStopMultiplayerRound(state, playStart + 160_000, rng);
    expect(state.status).toBe("ended");
    expect(state.currentRound).toBeNull();
    expect(state.winnerPlayerIds).toEqual(["host", "p2"]);

    // Rematch vote guards & idempotency
    expect(addStopMultiplayerRematchVote(state, "outsider", playStart + 161_000)).toEqual({
      ok: false,
      code: "unauthorized",
    });
    const vote1 = addStopMultiplayerRematchVote(state, "host", playStart + 161_000);
    expect(vote1.ok).toBe(true);
    if (!vote1.ok) return;
    const duplicateVote = addStopMultiplayerRematchVote(vote1.state, "host", playStart + 161_500);
    expect(duplicateVote).toEqual({ ok: true, state: vote1.state });

    const vote2 = addStopMultiplayerRematchVote(vote1.state, "p2", playStart + 162_000);
    expect(vote2.ok).toBe(true);
    if (!vote2.ok) return;
    expect(vote2.state.rematchPlayerIds).toEqual(["host", "p2"]);

    // Restart resets scores, completedRounds, winners, rematch votes and starts round 1
    const restarted = restartStopMultiplayerMatch(vote2.state, playStart + 163_000, rng);
    expect(restarted.status).toBe("playing");
    expect(restarted.currentRoundNumber).toBe(1);
    expect(restarted.completedRounds).toEqual([]);
    expect(restarted.winnerPlayerIds).toEqual([]);
    expect(restarted.rematchPlayerIds).toEqual([]);
    expect(restarted.players.map((p) => p.totalScore)).toEqual([0, 0]);
    expect(restarted.currentRound?.difficulty).toBe("d5");

    // Rematch vote and restart are rejected / no-op while playing
    expect(addStopMultiplayerRematchVote(restarted, "host", playStart + 164_000)).toEqual({
      ok: false,
      code: "room_not_joinable",
    });
    expect(restartStopMultiplayerMatch(restarted, playStart + 164_000, rng)).toBe(restarted);
  });

  it("picks the highest scorer even when all players have negative scores", () => {
    const base = createStopMultiplayerInitialState({ id: "host", name: "Ana" }, 1000);
    const joined = addStopMultiplayerPlayer(base, { id: "p2", name: "Beto" }, 1001);
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const negativeState: StopMultiplayerState = {
      ...joined.state,
      players: [
        { ...joined.state.players[0], totalScore: -10 },
        { ...joined.state.players[1], totalScore: -4 },
      ],
    };

    const ended = finishStopMultiplayerMatch(negativeState, 2000);
    expect(ended.status).toBe("ended");
    expect(ended.winnerPlayerIds).toEqual(["p2"]);
  });

  it("keeps multiplayer protocol payload types aligned with StopMultiplayerState", () => {
    expectTypeOf<RoomCreatedPayload["state"]>().toEqualTypeOf<StopMultiplayerState>();
    expectTypeOf<StateUpdatedPayload["state"]>().toEqualTypeOf<StopMultiplayerState>();
    expectTypeOf<StopClientToServerEvents>().toHaveProperty("create_room");
    expectTypeOf<StopClientToServerEvents>().toHaveProperty("press_stop");
    expectTypeOf<StopClientToServerEvents>().toHaveProperty("remove_player");
    expectTypeOf<StopServerToClientEvents>().toHaveProperty("state_updated");
    expectTypeOf<StopServerToClientEvents>().toHaveProperty("classroom_rooms_updated");
  });
});
