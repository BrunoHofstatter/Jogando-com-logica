import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { describe, expect, it } from "vitest";
import type {
  ClassroomCreatedPayload,
  ClassroomMonitorUpdatedPayload,
  ClassroomUnavailablePayload,
} from "../../../src/CrownChase/Logic/multiplayer/protocol.ts";
import type {
  MultiplayerErrorPayload,
  PlayerRemovedPayload,
  RoomClosedPayload,
  RoomCreatedPayload,
  RoomJoinedPayload,
  StateUpdatedPayload,
  StopClassroomRoomsPayload,
} from "../../../src/Stop/Logic/multiplayer/protocol.ts";
import { getStopBoxCorrectAnswer } from "../../../src/Stop/Logic/stopRound.ts";
import { createMultiplayerServer } from "../server.ts";

function next<T>(
  socket: Socket,
  event: string,
  matches: (value: T) => boolean = () => true,
  timeoutMs = 12_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);
    const listener = (value: T) => {
      if (!matches(value)) return;
      clearTimeout(timeout);
      socket.off(event, listener);
      resolve(value);
    };
    socket.on(event, listener);
  });
}

async function startTestServer(options?: { disconnectGraceMs?: number }) {
  const server = createMultiplayerServer(options);
  await new Promise<void>((resolve) => server.httpServer.listen(0, "127.0.0.1", resolve));
  const port = (server.httpServer.address() as AddressInfo).port;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

function connectClient(url: string, auth?: Record<string, unknown>): Socket {
  return io(url, {
    forceNew: true,
    reconnection: false,
    transports: ["websocket"],
    auth,
  });
}

describe("Stop registerStopRoomHandlers", () => {
  it("enforces lobby settings, capacity, host removal, non-host exit keeping match alive, and host exit closing room", async () => {
    const { server, baseUrl } = await startTestServer();
    const stopUrl = `${baseUrl}/stop`;
    const host = connectClient(stopUrl);
    const guest1 = connectClient(stopUrl);
    const guest2 = connectClient(stopUrl);
    const extra = connectClient(stopUrl);

    try {
      await Promise.all([
        next(host, "connect"),
        next(guest1, "connect"),
        next(guest2, "connect"),
        next(extra, "connect"),
      ]);

      // Invalid name rejected
      const badName = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "A" });
      expect((await badName).code).toBe("invalid_name");

      // Host creates room
      const createdPromise = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "  Ana  " });
      const created = await createdPromise;
      const roomCode = created.code;
      expect(created.state.status).toBe("lobby");
      expect(created.state.players[0]).toMatchObject({
        id: created.playerId,
        name: "Ana",
        isHost: true,
      });

      // Cannot start with only 1 player
      const notEnough = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("start_match", { code: roomCode });
      expect((await notEnough).code).toBe("not_enough_players");

      // Invalid joins
      const badJoinName = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("join_room", { code: roomCode, playerName: " " });
      expect((await badJoinName).code).toBe("invalid_name");

      const missingRoom = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("join_room", { code: "0000", playerName: "Beto" });
      expect((await missingRoom).code).toBe("room_not_found");

      // Two guests join
      const g1Joined = next<RoomJoinedPayload>(guest1, "room_joined");
      guest1.emit("join_room", { code: ` ${roomCode.toLowerCase()} `, playerName: "Beto" });
      const guest1Info = await g1Joined;

      const g2Joined = next<RoomJoinedPayload>(guest2, "room_joined");
      guest2.emit("join_room", { code: roomCode, playerName: "Caio" });
      const guest2Info = await g2Joined;

      // Settings guards: non-host rejected, reducing limit below current count rejected
      const nonHostSettings = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("update_room_settings", { code: roomCode, settingsPatch: { roundCount: 2 } });
      expect((await nonHostSettings).code).toBe("host_only");

      const tooSmallLimit = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("update_room_settings", { code: roomCode, settingsPatch: { playerLimit: 2 } });
      expect((await tooSmallLimit).code).toBe("invalid_settings");

      // Host sets playerLimit = 3 -> 4th player gets room_full
      const settingsUpdated = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.settings.playerLimit === 3,
      );
      host.emit("update_room_settings", {
        code: roomCode,
        settingsPatch: { difficulty: "d1", roundCount: 2, playerLimit: 3 },
      });
      const { serverNowMs } = await settingsUpdated;
      expect(Math.abs(Date.now() - serverNowMs!)).toBeLessThan(5_000); // Clients correct their clocks with it.

      const roomFullErr = next<MultiplayerErrorPayload>(extra, "multiplayer_error");
      extra.emit("join_room", { code: roomCode, playerName: "Duda" });
      expect((await roomFullErr).code).toBe("room_full");

      // remove_player guards: non-host rejected, removing host rejected
      const nonHostRemove = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("remove_player", { code: roomCode, playerId: guest2Info.playerId });
      expect((await nonHostRemove).code).toBe("host_only");

      const removeSelfErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("remove_player", { code: roomCode, playerId: created.playerId });
      expect((await removeSelfErr).code).toBe("unauthorized");

      // Host removes guest2 in lobby -> guest2 gets player_removed, others get state_updated
      const removedNotice = next<PlayerRemovedPayload>(guest2, "player_removed");
      const afterRemove = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.players.length === 2,
      );
      host.emit("remove_player", { code: roomCode, playerId: guest2Info.playerId });
      expect((await removedNotice).code).toBe(roomCode);
      expect((await afterRemove).state.players.map((p) => p.id)).toEqual([
        created.playerId,
        guest1Info.playerId,
      ]);

      // Non-host cannot start match; host starts match -> countdown phase
      const nonHostStart = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("start_match", { code: roomCode });
      expect((await nonHostStart).code).toBe("host_only");

      const matchStarted = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.status === "playing",
      );
      host.emit("start_match", { code: roomCode });
      const started = await matchStarted;
      expect(started.state.currentRound?.phase).toBe("countdown");

      // press_stop during countdown rejected with round_not_active; remove_player after start rejected
      const earlyStop = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("press_stop", { code: roomCode, answers: ["1"] });
      expect((await earlyStop).code).toBe("round_not_active");

      const lateRemove = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("remove_player", { code: roomCode, playerId: guest1Info.playerId });
      expect((await lateRemove).code).toBe("room_not_joinable");

      // Joining an in-progress match returns room_not_joinable
      const lateJoin = next<MultiplayerErrorPayload>(extra, "multiplayer_error");
      extra.emit("join_room", { code: roomCode, playerName: "Duda" });
      expect((await lateJoin).code).toBe("room_not_joinable");

      // Non-host leaving during an active match keeps the match alive and marks them disconnected
      const afterGuestExit = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.players.some((player) => player.id === guest1Info.playerId && !player.connected),
      );
      guest1.emit("leave_room", { code: roomCode });
      const aliveState = (await afterGuestExit).state;
      expect(aliveState.status).toBe("playing");
      expect(aliveState.players.find((p) => p.id === created.playerId)?.connected).toBe(true);
      expect(aliveState.players.find((p) => p.id === guest1Info.playerId)?.connected).toBe(false);

      // Host leaving closes and deletes the room; await room_closed before probing from extra socket
      const hostClosed = next<RoomClosedPayload>(host, "room_closed");
      host.emit("leave_room", { code: roomCode });
      expect((await hostClosed).reason).toBe("host_left");

      const afterHostLeave = next<MultiplayerErrorPayload>(extra, "multiplayer_error");
      extra.emit("join_room", { code: roomCode, playerName: "Duda" });
      expect((await afterHostLeave).code).toBe("room_not_found");
    } finally {
      host.disconnect();
      guest1.disconnect();
      guest2.disconnect();
      extra.disconnect();
      await server.close();
    }
  }, 15_000);

  it("runs a full Stop round (countdown -> playing -> snapshots + STOP -> locked -> results -> ended -> rematch)", async () => {
    const { server, baseUrl } = await startTestServer();
    const stopUrl = `${baseUrl}/stop`;
    const host = connectClient(stopUrl);
    const guest = connectClient(stopUrl);

    try {
      await Promise.all([next(host, "connect"), next(guest, "connect")]);

      const created = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "Ana" });
      const { code: roomCode, playerId: hostId } = await created;

      const joined = next<RoomJoinedPayload>(guest, "room_joined");
      guest.emit("join_room", { code: roomCode, playerName: "Beto" });
      const { playerId: guestId } = await joined;

      const configured = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.settings.roundCount === 1 && p.state.settings.difficulty === "d1",
      );
      host.emit("update_room_settings", {
        code: roomCode,
        settingsPatch: { difficulty: "d1", roundCount: 1, progressiveDifficulty: false },
      });
      await configured;

      // Start match and wait for countdown -> playing
      const playingPromise = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.currentRound?.phase === "playing",
        15_000,
      );
      host.emit("start_match", { code: roomCode });
      const playingState = (await playingPromise).state;
      const round = playingState.currentRound!.round;
      const hostCorrectAnswers = round.boxes.map((box) =>
        String(getStopBoxCorrectAnswer(round.magicNumber, box)),
      );

      // Guest submits a partial snapshot (first box correct, rest blank) and awaits operation_result ack
      const guestSnapshot = round.boxes.map((box, index) =>
        index === 0 ? String(getStopBoxCorrectAnswer(round.magicNumber, box)) : "",
      );
      const snapshotAck = next<{ requestId: string; ok: boolean }>(
        guest,
        "operation_result",
        (p) => p.requestId === "guest-snapshot-1",
      );
      guest.emit("submit_answer_snapshot", {
        code: roomCode,
        answers: guestSnapshot,
        requestId: "guest-snapshot-1",
      });
      expect((await snapshotAck).ok).toBe(true);

      // Incomplete press_stop rejected
      const incompleteErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("press_stop", {
        code: roomCode,
        answers: hostCorrectAnswers.map((ans, index) => (index === 0 ? " " : ans)),
      });
      expect((await incompleteErr).code).toBe("answers_incomplete");

      // Complete press_stop locks the round and scores both players from latest snapshots
      const lockedPromise = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.currentRound?.phase === "locked",
      );
      host.emit("press_stop", { code: roomCode, answers: hostCorrectAnswers });
      const lockedState = (await lockedPromise).state;
      expect(lockedState.currentRound?.stoppedByPlayerId).toBe(hostId);
      expect(lockedState.players.find((p) => p.id === hostId)?.totalScore).toBe(16);
      expect(lockedState.players.find((p) => p.id === guestId)?.totalScore).toBe(2);

      // Transitions automatically: locked -> results -> ended (roundCount = 1)
      const resultsPromise = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.currentRound?.phase === "results",
        10_000,
      );
      await resultsPromise;

      const endedPromise = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.status === "ended",
        15_000,
      );
      const endedState = (await endedPromise).state;
      expect(endedState.winnerPlayerIds).toEqual([hostId]);
      expect(endedState.completedRounds).toHaveLength(1);

      // Rematch requires all players' votes -> restarts fresh on round 1
      const firstVote = next<StateUpdatedPayload>(
        guest,
        "state_updated",
        (p) => p.state.rematchPlayerIds.includes(hostId),
      );
      host.emit("request_rematch", { code: roomCode });
      expect((await firstVote).state.status).toBe("ended");

      const restartedPromise = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.status === "playing" && p.state.currentRoundNumber === 1,
      );
      guest.emit("request_rematch", { code: roomCode });
      const restarted = (await restartedPromise).state;
      expect(restarted.players.map((p) => p.totalScore)).toEqual([0, 0]);
      expect(restarted.completedRounds).toEqual([]);
    } finally {
      host.disconnect();
      guest.disconnect();
      await server.close();
    }
  }, 30_000);

  it("broadcasts Stop classroom rooms with settings summary, updates teacher monitor, and closes on host leave", async () => {
    const { server, baseUrl } = await startTestServer();
    const teacher = connectClient(baseUrl);
    const browser = connectClient(`${baseUrl}/stop`);
    const host = connectClient(`${baseUrl}/stop`);
    const guest = connectClient(`${baseUrl}/stop`);

    try {
      await Promise.all([
        next(teacher, "connect"),
        next(browser, "connect"),
        next(host, "connect"),
        next(guest, "connect"),
      ]);

      const classroomCreated = next<ClassroomCreatedPayload>(teacher, "classroom_created");
      teacher.emit("create_classroom", {});
      const { classroom } = await classroomCreated;
      const unknownClassroomCode = classroom.code === "ZZZZ" ? "AAAA" : "ZZZZ";

      const initialMonitor = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      teacher.emit("watch_classroom", {
        code: classroom.code,
        managementToken: classroom.managementToken,
      });
      expect((await initialMonitor).rooms).toEqual([]);

      const badJoin = next<MultiplayerErrorPayload>(browser, "multiplayer_error");
      browser.emit("join_classroom", { code: unknownClassroomCode });
      expect((await badJoin).code).toBe("classroom_not_found");

      const badCreate = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "Ana", classroomCode: unknownClassroomCode });
      expect((await badCreate).code).toBe("classroom_not_found");

      const joinedClassroom = next<StopClassroomRoomsPayload>(browser, "classroom_joined");
      browser.emit("join_classroom", { code: classroom.code.toLowerCase() });
      expect((await joinedClassroom).openRooms).toEqual([]);

      // Host creates classroom Stop room -> browser and monitor notified
      const roomsAfterCreate = next<StopClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
      );
      const monitorAfterCreate = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      const createdPromise = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "Ana", classroomCode: classroom.code });
      const created = await createdPromise;

      expect(await roomsAfterCreate).toEqual({
        classroomCode: classroom.code,
        openRooms: [
          {
            code: created.code,
            hostName: "Ana",
            playerCount: 1,
            playerLimit: 8,
            difficulty: "d2",
            roundCount: 5,
            progressiveDifficulty: false,
          },
        ],
      });
      expect((await monitorAfterCreate).rooms).toEqual([
        expect.objectContaining({
          code: created.code,
          game: "stop",
          status: "waiting",
          capacity: 8,
        }),
      ]);

      // Updating settings broadcasts updated summary
      const roomsAfterSettings = next<StopClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
        (p) => p.openRooms[0]?.difficulty === "d3",
      );
      host.emit("update_room_settings", {
        code: created.code,
        settingsPatch: { difficulty: "d3", roundCount: 3, progressiveDifficulty: true },
      });
      expect((await roomsAfterSettings).openRooms[0]).toMatchObject({
        difficulty: "d3",
        roundCount: 3,
        progressiveDifficulty: true,
      });

      // Guest joins -> playerCount becomes 2; list_open_rooms reflects updated count
      const roomsAfterJoin = next<StopClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
        (p) => p.openRooms[0]?.playerCount === 2,
      );
      guest.emit("join_room", { code: created.code, playerName: "Beto" });
      await roomsAfterJoin;

      const listedRooms = next<StopClassroomRoomsPayload>(browser, "classroom_rooms_updated");
      browser.emit("list_open_rooms", { classroomCode: classroom.code });
      expect((await listedRooms).openRooms[0]).toMatchObject({
        code: created.code,
        playerCount: 2,
        difficulty: "d3",
      });

      const guestClosed = next<RoomClosedPayload>(guest, "room_closed");
      const roomsAfterClose = next<StopClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
        (p) => p.openRooms.length === 0,
      );
      host.emit("leave_room", { code: created.code });
      expect((await guestClosed).reason).toBe("host_left");
      await roomsAfterClose;

      // Classroom deletion broadcasts classroom_unavailable to /stop listener
      const unavailable = next<ClassroomUnavailablePayload>(browser, "classroom_unavailable");
      teacher.emit("delete_classroom", {
        code: classroom.code,
        managementToken: classroom.managementToken,
      });
      expect((await unavailable).classroomCode).toBe(classroom.code);
    } finally {
      teacher.disconnect();
      browser.disconnect();
      host.disconnect();
      guest.disconnect();
      await server.close();
    }
  }, 15_000);
});
