import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { describe, expect, it } from "vitest";
import type {
  ClassroomCreatedPayload,
  ClassroomDeletedPayload,
  ClassroomJoinedPayload,
  ClassroomMonitorUpdatedPayload,
  ClassroomRoomsUpdatedPayload,
  ClassroomUnavailablePayload,
  ManagedClassroomsPayload,
  MultiplayerErrorPayload,
  OpponentLeftPayload,
  RematchRequestedPayload,
  RematchStartedPayload,
  RoomClosedPayload,
  RoomCreatedPayload,
  RoomJoinedPayload,
  RoomReadyPayload,
  StateUpdatedPayload,
} from "../../../src/CrownChase/Logic/multiplayer/protocol.ts";
import { createMultiplayerServer } from "../server.ts";

function next<T>(
  socket: Socket,
  event: string,
  matches: (value: T) => boolean = () => true,
  timeoutMs = 8000,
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
  return { server, url: `http://127.0.0.1:${port}` };
}

function connectClient(url: string, auth?: Record<string, unknown>): Socket {
  return io(url, {
    forceNew: true,
    reconnection: false,
    transports: ["websocket"],
    auth,
  });
}

describe("Crown Chase registerRoomHandlers", () => {
  it("validates room creation/join, enforces turn & legality, runs rematch after win, and closes on leave", async () => {
    const { server, url } = await startTestServer();
    const host = connectClient(url);
    const guest = connectClient(url);
    const outsider = connectClient(url);

    try {
      await Promise.all([next(host, "connect"), next(guest, "connect"), next(outsider, "connect")]);

      // Invalid player name rejected
      const badName = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "A" });
      expect((await badName).code).toBe("invalid_name");

      // Host creates room (name trimmed)
      const createdPromise = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "  Ana  " });
      const created = await createdPromise;
      expect(created.seat).toBe(1);
      expect(created.players).toEqual([{ seat: 1, name: "Ana", connected: true }]);
      const roomCode = created.code;

      // Invalid join attempts: bad name, unknown room, and self-rejoin
      const badJoinName = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("join_room", { code: roomCode, playerName: " " });
      expect((await badJoinName).code).toBe("invalid_name");

      const missingRoom = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("join_room", { code: "0000", playerName: "Beto" });
      expect((await missingRoom).code).toBe("room_not_found");

      const selfJoin = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("join_room", { code: roomCode, playerName: "Ana" });
      expect((await selfJoin).code).toBe("room_not_joinable");

      // Guest joins using padded lowercase code -> room becomes playing
      const joinedPromise = next<RoomJoinedPayload>(guest, "room_joined");
      const hostReadyPromise = next<RoomReadyPayload>(host, "room_ready");
      const guestReadyPromise = next<RoomReadyPayload>(guest, "room_ready");
      guest.emit("join_room", { code: ` ${roomCode.toLowerCase()} `, playerName: "Beto" });

      const joined = await joinedPromise;
      const [hostReady, guestReady] = await Promise.all([hostReadyPromise, guestReadyPromise]);
      expect(joined.seat).toBe(0);
      expect(hostReady.players).toEqual([
        { seat: 0, name: "Beto", connected: true },
        { seat: 1, name: "Ana", connected: true },
      ]);
      expect(guestReady.state.currentPlayer).toBe(1);

      // Third player cannot join an already started (full) room
      const fullError = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("join_room", { code: roomCode, playerName: "Caio" });
      expect((await fullError).code).toBe("room_not_joinable");

      // Unauthorized, out-of-turn, and illegal moves are rejected
      const outsiderMoveErr = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("submit_move", {
        code: roomCode,
        intent: { from: { row: 3, col: 1 }, to: { row: 2, col: 1 } },
      });
      expect((await outsiderMoveErr).code).toBe("unauthorized");

      const outOfTurnErr = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("submit_move", {
        code: roomCode,
        intent: { from: { row: 0, col: 3 }, to: { row: 1, col: 2 } },
      });
      expect((await outOfTurnErr).code).toBe("not_your_turn");

      const illegalMoveErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("submit_move", {
        code: roomCode,
        intent: { from: { row: 4, col: 0 }, to: { row: 3, col: 0 } }, // king is immobile
      });
      expect((await illegalMoveErr).code).toBe("illegal_move");

      // Rematch rejected before game ends
      const earlyRematch = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("request_rematch", { code: roomCode });
      expect((await earlyRematch).code).toBe("room_not_joinable");

      // Play a 9-ply sequence ending with Player 1 jumper capturing Player 0 king at (0, 4)
      const moves: Array<{
        socket: Socket;
        from: { row: number; col: number };
        to: { row: number; col: number };
      }> = [
        { socket: host, from: { row: 3, col: 1 }, to: { row: 2, col: 1 } },
        { socket: guest, from: { row: 0, col: 3 }, to: { row: 1, col: 2 } },
        { socket: host, from: { row: 2, col: 1 }, to: { row: 1, col: 1 } },
        { socket: guest, from: { row: 2, col: 4 }, to: { row: 3, col: 4 } },
        { socket: host, from: { row: 1, col: 1 }, to: { row: 0, col: 1 } },
        { socket: guest, from: { row: 3, col: 4 }, to: { row: 2, col: 4 } },
        { socket: host, from: { row: 0, col: 1 }, to: { row: 0, col: 3 } },
        { socket: guest, from: { row: 2, col: 4 }, to: { row: 3, col: 4 } },
        { socket: host, from: { row: 0, col: 3 }, to: { row: 0, col: 4 } },
      ];

      let latestState: StateUpdatedPayload | null = null;
      for (const move of moves) {
        const hostUpdate = next<StateUpdatedPayload>(host, "state_updated");
        const guestUpdate = next<StateUpdatedPayload>(guest, "state_updated");
        move.socket.emit("submit_move", {
          code: roomCode,
          intent: { from: move.from, to: move.to },
        });
        const [fromHost, fromGuest] = await Promise.all([hostUpdate, guestUpdate]);
        expect(fromHost.state).toEqual(fromGuest.state);
        latestState = fromHost;
      }

      expect(latestState?.state.status).toBe("ended");
      expect(latestState?.state.winner).toBe(1);

      // Both players vote for rematch -> rematch_requested then rematch_started with fresh state
      const rematchReq1 = next<RematchRequestedPayload>(guest, "rematch_requested");
      host.emit("request_rematch", { code: roomCode });
      expect((await rematchReq1).requestedBy).toBe(1);

      const rematchStartHost = next<RematchStartedPayload>(host, "rematch_started");
      const rematchStartGuest = next<RematchStartedPayload>(guest, "rematch_started");
      guest.emit("request_rematch", { code: roomCode });
      const [restartedHost, restartedGuest] = await Promise.all([
        rematchStartHost,
        rematchStartGuest,
      ]);
      expect(restartedHost.state.status).toBe("playing");
      expect(restartedHost.state.turnCount).toBe(0);
      expect(restartedGuest.state.currentPlayer).toBe(1);

      // Leaving room closes it immediately for the remaining player
      const opponentLeft = next<OpponentLeftPayload>(guest, "opponent_left");
      const roomClosed = next<RoomClosedPayload>(guest, "room_closed");
      host.emit("leave_room", { code: roomCode });
      expect(await opponentLeft).toMatchObject({
        code: roomCode,
        seat: 1,
        reason: "leave_room",
      });
      expect(await roomClosed).toMatchObject({
        code: roomCode,
        reason: "opponent_left",
      });

      const afterClose = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("join_room", { code: roomCode, playerName: "Caio" });
      expect((await afterClose).code).toBe("room_not_found");
    } finally {
      host.disconnect();
      guest.disconnect();
      outsider.disconnect();
      await server.close();
    }
  }, 15_000);

  it("restores a disconnected player within the reconnect grace window and closes the room when it expires", async () => {
    const { server, url } = await startTestServer({ disconnectGraceMs: 700 });
    const host = connectClient(url);
    const guest = connectClient(url);
    let guestReconnected: Socket | null = null;

    try {
      const hostReadySession = next<{ token: string; hasRoom: boolean }>(host, "session_ready");
      const guestReadySession = next<{ token: string; hasRoom: boolean }>(guest, "session_ready");
      await Promise.all([next(host, "connect"), next(guest, "connect")]);
      await hostReadySession;
      const { token: guestResumeToken } = await guestReadySession;

      const created = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "Ana" });
      const { code } = await created;

      const initialReady = next<RoomReadyPayload>(host, "room_ready");
      guest.emit("join_room", { code, playerName: "Beto" });
      await initialReady;

      // Disconnect guest -> host sees session_interrupted & guest connected=false
      const interrupted = next<{ code: string }>(host, "session_interrupted");
      const hostDisconnectedUpdate = next<RoomReadyPayload>(
        host,
        "room_ready",
        (payload) => payload.players.some((player) => player.seat === 0 && !player.connected),
      );
      guest.disconnect();
      expect(await interrupted).toEqual({ code });
      await hostDisconnectedUpdate;

      // Reconnect within grace window using resumeToken -> session and room state restored
      const restoredOnHost = next<void>(host, "session_restored");
      const hostReconnectedUpdate = next<RoomReadyPayload>(
        host,
        "room_ready",
        (payload) => payload.players.every((player) => player.connected),
      );
      guestReconnected = connectClient(url, { resumeToken: guestResumeToken });
      const resumedSession = next<{ token: string; hasRoom: boolean }>(
        guestReconnected,
        "session_ready",
      );
      const resumedJoin = next<RoomJoinedPayload>(guestReconnected, "room_joined");
      await next(guestReconnected, "connect");

      expect(await resumedSession).toEqual({ token: guestResumeToken, hasRoom: true });
      expect((await resumedJoin).seat).toBe(0);
      await Promise.all([restoredOnHost, hostReconnectedUpdate]);

      // Moves resume normally after reconnect (including from the reconnected guest's new socket.id)
      const hostMoveApplied = next<StateUpdatedPayload>(host, "state_updated");
      const guestMoveApplied = next<StateUpdatedPayload>(guestReconnected, "state_updated");
      host.emit("submit_move", {
        code,
        intent: { from: { row: 3, col: 1 }, to: { row: 2, col: 1 } },
      });
      const [hState, gState] = await Promise.all([hostMoveApplied, guestMoveApplied]);
      expect(hState.state.currentPlayer).toBe(0);
      expect(gState.state.currentPlayer).toBe(0);

      const hostAfterGuestMove = next<StateUpdatedPayload>(host, "state_updated");
      const guestAfterGuestMove = next<StateUpdatedPayload>(guestReconnected, "state_updated");
      guestReconnected.emit("submit_move", {
        code,
        intent: { from: { row: 0, col: 3 }, to: { row: 1, col: 2 } },
      });
      const [hState2, gState2] = await Promise.all([hostAfterGuestMove, guestAfterGuestMove]);
      expect(hState2.state.currentPlayer).toBe(1);
      expect(gState2.state.currentPlayer).toBe(1);

      // Second disconnect without returning -> expires after disconnectGraceMs and closes the room
      const opponentLeft = next<OpponentLeftPayload>(host, "opponent_left");
      const roomClosed = next<RoomClosedPayload>(host, "room_closed");
      guestReconnected.disconnect();
      expect(await opponentLeft).toMatchObject({ code, seat: 0 });
      expect(await roomClosed).toMatchObject({ code, reason: "opponent_left" });
    } finally {
      host.disconnect();
      guest.disconnect();
      guestReconnected?.disconnect();
      await server.close();
    }
  }, 15_000);

  it("manages temporary classrooms and broadcasts open room updates and unavailability", async () => {
    const { server, url } = await startTestServer();
    const teacher = connectClient(url);
    const browser = connectClient(url);
    const host = connectClient(url);
    const guest = connectClient(url);

    try {
      await Promise.all([
        next(teacher, "connect"),
        next(browser, "connect"),
        next(host, "connect"),
        next(guest, "connect"),
      ]);

      // Teacher creates a classroom and queries managed classrooms
      const classroomCreated = next<ClassroomCreatedPayload>(teacher, "classroom_created");
      teacher.emit("create_classroom", { requestId: "req-cls-1" });
      const { classroom } = await classroomCreated;

      const managedList = next<ManagedClassroomsPayload>(teacher, "managed_classrooms");
      teacher.emit("list_managed_classrooms", {
        managementTokens: [classroom.managementToken],
      });
      expect((await managedList).classrooms).toEqual([classroom]);

      const unknownClassroomCode = classroom.code === "ZZZZ" ? "AAAA" : "ZZZZ";

      // Joining or creating a room in an unknown classroom returns classroom_not_found
      const missingClassroom = next<MultiplayerErrorPayload>(browser, "multiplayer_error");
      browser.emit("join_classroom", { code: unknownClassroomCode });
      expect((await missingClassroom).code).toBe("classroom_not_found");

      const createInMissingClassroom = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "Ana", classroomCode: unknownClassroomCode });
      expect((await createInMissingClassroom).code).toBe("classroom_not_found");

      // Teacher monitor requires valid managementToken
      const badWatch = next<MultiplayerErrorPayload>(teacher, "multiplayer_error");
      teacher.emit("watch_classroom", {
        code: classroom.code,
        managementToken: "wrong-token",
      });
      expect((await badWatch).code).toBe("unauthorized");

      const initialMonitor = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      teacher.emit("watch_classroom", {
        code: classroom.code,
        managementToken: classroom.managementToken,
      });
      expect(await initialMonitor).toEqual({ classroomCode: classroom.code, rooms: [] });

      // Browser joins valid classroom
      const joinedClassroom = next<ClassroomJoinedPayload>(browser, "classroom_joined");
      browser.emit("join_classroom", { code: classroom.code.toLowerCase() });
      expect((await joinedClassroom).openRooms).toEqual([]);

      // Host creates a room in the classroom -> browser and teacher monitor get live broadcasts
      const roomsAfterCreate = next<ClassroomRoomsUpdatedPayload>(
        browser,
        "classroom_rooms_updated",
      );
      const monitorAfterCreate = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      const hostCreated = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "Ana", classroomCode: classroom.code });
      const createdRoom = await hostCreated;
      expect(await roomsAfterCreate).toEqual({
        classroomCode: classroom.code,
        openRooms: [{ code: createdRoom.code, hostName: "Ana" }],
      });
      expect((await monitorAfterCreate).rooms).toEqual([
        expect.objectContaining({
          code: createdRoom.code,
          game: "crown_chase",
          status: "waiting",
          capacity: 2,
          players: [{ name: "Ana", connected: true }],
        }),
      ]);

      // Explicit list_open_rooms matches broadcast
      const listed = next<ClassroomRoomsUpdatedPayload>(browser, "classroom_rooms_updated");
      browser.emit("list_open_rooms", { classroomCode: classroom.code });
      expect((await listed).openRooms).toEqual([{ code: createdRoom.code, hostName: "Ana" }]);

      // Guest joins -> room leaves waiting state, broadcast clears openRooms and updates monitor
      const roomsAfterJoin = next<ClassroomRoomsUpdatedPayload>(
        browser,
        "classroom_rooms_updated",
      );
      const monitorAfterJoin = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      guest.emit("join_room", { code: createdRoom.code, playerName: "Beto" });
      expect((await roomsAfterJoin).openRooms).toEqual([]);
      expect((await monitorAfterJoin).rooms[0]).toMatchObject({
        code: createdRoom.code,
        status: "playing",
        players: [
          { name: "Beto", connected: true },
          { name: "Ana", connected: true },
        ],
      });

      teacher.emit("unwatch_classroom", {
        code: classroom.code,
        managementToken: classroom.managementToken,
      });

      // Unauthorized delete fails; authorized delete emits classroom_deleted & classroom_unavailable
      const badDelete = next<MultiplayerErrorPayload>(teacher, "multiplayer_error");
      teacher.emit("delete_classroom", {
        code: classroom.code,
        managementToken: "wrong-token",
      });
      expect((await badDelete).code).toBe("unauthorized");

      const deleted = next<ClassroomDeletedPayload>(teacher, "classroom_deleted");
      const unavailable = next<ClassroomUnavailablePayload>(browser, "classroom_unavailable");
      teacher.emit("delete_classroom", {
        code: classroom.code,
        managementToken: classroom.managementToken,
      });
      expect(await deleted).toEqual({ code: classroom.code });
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
