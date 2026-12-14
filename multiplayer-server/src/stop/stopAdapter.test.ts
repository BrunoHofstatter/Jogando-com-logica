import { describe, expect, it, vi } from "vitest";
import { getStopBoxCorrectAnswer } from "../../../src/Stop/Logic/stopRound.ts";
import {
  addStopRoomPlayer,
  addStopRoomRematchVote,
  advanceStopRoomRound,
  archiveStopRoomCurrentRound,
  createStopRoomInitialState,
  markStopRoomPlayerConnection,
  moveStopRoomToPlaying,
  moveStopRoomToResults,
  removeStopRoomPlayer,
  resolveStopRoomRoundLock,
  restartStopRoomMatch,
  startStopRoomMatch,
  updateStopRoomSettings,
} from "./stopAdapter.ts";
import { createStopRoomStore } from "./stopRoomStore.ts";
import type { StopMultiplayerRoom } from "./stopRoomTypes.ts";

describe("Stop multiplayer server adapter (stopAdapter)", () => {
  it("drives a complete room lifecycle with parity to shared Stop matchLogic", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.25);
    try {
      const initial = createStopRoomInitialState("host-1", "Ana", 1000);
      expect(initial.status).toBe("lobby");
      expect(initial.players[0]).toMatchObject({
        id: "host-1",
        name: "Ana",
        isHost: true,
        connected: true,
      });

      const withGuest = addStopRoomPlayer(initial, "guest-1", "Beto", 1100);
      expect(withGuest.ok).toBe(true);
      if (!withGuest.ok) return;

      const withExtra = addStopRoomPlayer(withGuest.state, "guest-2", "Caio", 1150);
      expect(withExtra.ok).toBe(true);
      if (!withExtra.ok) return;

      const disconnected = markStopRoomPlayerConnection(withExtra.state, "guest-2", false, 1180);
      expect(disconnected.ok).toBe(true);
      if (!disconnected.ok) return;
      expect(disconnected.state.players[2].connected).toBe(false);

      const removed = removeStopRoomPlayer(disconnected.state, "guest-2", 1190);
      expect(removed.ok).toBe(true);
      if (!removed.ok) return;
      expect(removed.state.players).toHaveLength(2);

      const configured = updateStopRoomSettings(
        removed.state,
        "host-1",
        { difficulty: "d1", roundCount: 1, progressiveDifficulty: false },
        1200,
      );
      expect(configured.ok).toBe(true);
      if (!configured.ok) return;

      const started = startStopRoomMatch(configured.state, "host-1", 2000);
      expect(started.ok).toBe(true);
      if (!started.ok) return;

      let state = moveStopRoomToPlaying(started.state, 9000);
      expect(state.currentRound?.phase).toBe("playing");

      const round = state.currentRound!.round;
      const hostAnswers = round.boxes.map((box) =>
        String(getStopBoxCorrectAnswer(round.magicNumber, box)),
      );
      const guestAnswers = round.boxes.map(() => "");

      state = resolveStopRoomRoundLock(
        state,
        { "host-1": hostAnswers, "guest-1": guestAnswers },
        "host-1",
        15_000,
      );
      expect(state.currentRound?.phase).toBe("locked");
      expect(state.players[0].totalScore).toBe(16);
      expect(state.players[1].totalScore).toBe(0);

      state = moveStopRoomToResults(state, 16_800);
      expect(state.currentRound?.phase).toBe("results");

      state = archiveStopRoomCurrentRound(state, 23_800);
      expect(state.currentRound).toBeNull();
      expect(state.completedRounds).toHaveLength(1);

      state = advanceStopRoomRound(state, 23_800);
      expect(state.status).toBe("ended");
      expect(state.winnerPlayerIds).toEqual(["host-1"]);

      const vote1 = addStopRoomRematchVote(state, "host-1", 24_000);
      expect(vote1.ok).toBe(true);
      if (!vote1.ok) return;
      const vote2 = addStopRoomRematchVote(vote1.state, "guest-1", 24_500);
      expect(vote2.ok).toBe(true);
      if (!vote2.ok) return;

      const restarted = restartStopRoomMatch(vote2.state, 25_000);
      expect(restarted.status).toBe("playing");
      expect(restarted.currentRoundNumber).toBe(1);
      expect(restarted.players.map((p) => p.totalScore)).toEqual([0, 0]);
    } finally {
      randomSpy.mockRestore();
    }
  });
});

describe("Stop multiplayer room store (stopRoomStore)", () => {
  it("stores, locates by socketId, and cleans up timers and callbacks on deleteRoom", () => {
    vi.useFakeTimers();
    try {
      const onDelete = vi.fn();
      const store = createStopRoomStore(onDelete);
      const waitingCallback = vi.fn();
      const roundPhaseCallback = vi.fn();

      const room: StopMultiplayerRoom = {
        code: "ABCD",
        visibility: "private",
        classroomCode: null,
        state: createStopRoomInitialState("host-1", "Ana", 1000),
        participants: [
          { playerId: "host-1", socketId: "socket-host" },
          { playerId: "guest-1", socketId: "socket-guest" },
        ],
        answerSnapshotsByPlayerId: {},
        createdAt: 1000,
        updatedAt: 1000,
        waitingTimeout: setTimeout(waitingCallback, 5000) as unknown as NodeJS.Timeout,
        roundPhaseTimeout: setTimeout(roundPhaseCallback, 5000) as unknown as NodeJS.Timeout,
      };

      store.setRoom(room);
      expect(store.getRoom("ABCD")).toBe(room);
      expect(store.getRooms().size).toBe(1);
      expect(store.findRoomBySocketId("socket-guest")).toBe(room);
      expect(store.findRoomBySocketId("missing-socket")).toBeUndefined();

      // Deleting an unknown room code is a safe no-op
      store.deleteRoom("ZZZZ");
      expect(onDelete).not.toHaveBeenCalled();

      store.deleteRoom("ABCD");
      expect(store.getRoom("ABCD")).toBeUndefined();
      expect(store.findRoomBySocketId("socket-guest")).toBeUndefined();
      expect(onDelete).toHaveBeenCalledTimes(1);
      expect(onDelete).toHaveBeenCalledWith(room);

      // Both room timers must have been cleared on deletion
      vi.advanceTimersByTime(10_000);
      expect(waitingCallback).not.toHaveBeenCalled();
      expect(roundPhaseCallback).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
