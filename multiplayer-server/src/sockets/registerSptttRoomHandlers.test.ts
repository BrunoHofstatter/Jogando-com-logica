import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { describe, expect, it } from "vitest";
import type {
  ClassroomCreatedPayload,
  ClassroomJoinedPayload,
  ClassroomMonitorUpdatedPayload,
  ClassroomRoomsUpdatedPayload,
  ClassroomUnavailablePayload,
} from "../../../src/CrownChase/Logic/multiplayer/protocol.ts";
import type {
  MultiplayerErrorPayload,
  OpponentLeftPayload,
  RematchRequestedPayload,
  RematchStartedPayload,
  RoomClosedPayload,
  RoomCreatedPayload,
  RoomJoinedPayload,
  RoomReadyPayload,
  StateUpdatedPayload,
} from "../../../src/SPTTT/Logic/multiplayer/protocol.ts";
import { createMultiplayerServer } from "../server.ts";
import {
  applyMultiplayerMove,
  createMultiplayerInitialState,
  resolveMultiplayerMove,
} from "../spttt/sptttAdapter.ts";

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

describe("SPTTT server adapter (sptttAdapter)", () => {
  it("creates initial state with X starting, validates mark/board legality, and applies moves", () => {
    const state = createMultiplayerInitialState();
    expect(state.currentPlayer).toBe("X");
    expect(state.activeBoard).toBeNull();
    expect(state.status).toBe("playing");

    // Wrong mark or out-of-bounds intent returns null
    expect(resolveMultiplayerMove(state, { boardIndex: 0, cellIndex: 4 }, "O")).toBeNull();
    expect(resolveMultiplayerMove(state, { boardIndex: 9, cellIndex: 0 }, "X")).toBeNull();

    const validIntent = resolveMultiplayerMove(state, { boardIndex: 0, cellIndex: 4 }, "X");
    expect(validIntent).toEqual({ boardIndex: 0, cellIndex: 4 });

    const applied = applyMultiplayerMove(state, validIntent!);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.state.currentPlayer).toBe("O");
    expect(applied.state.activeBoard).toBe(4);

    // Playing on the wrong active board fails resolution and application
    expect(resolveMultiplayerMove(applied.state, { boardIndex: 0, cellIndex: 0 }, "O")).toBeNull();
    const illegal = applyMultiplayerMove(applied.state, { boardIndex: 0, cellIndex: 0 });
    expect(illegal.ok).toBe(false);
  });
});

describe("SPTTT registerSptttRoomHandlers", () => {
  it("validates room lifecycle, turn/board rules, full win + rematch, and leave closure", async () => {
    const { server, baseUrl } = await startTestServer();
    const sptttUrl = `${baseUrl}/spttt`;
    const host = connectClient(sptttUrl);
    const guest = connectClient(sptttUrl);
    const outsider = connectClient(sptttUrl);

    try {
      await Promise.all([next(host, "connect"), next(guest, "connect"), next(outsider, "connect")]);

      // Invalid player name rejected
      const badName = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "A" });
      expect((await badName).code).toBe("invalid_name");

      // Host creates room (seat 1 -> mark "X")
      const createdPromise = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "  Ana  " });
      const created = await createdPromise;
      expect(created.seat).toBe(1);
      expect(created.mark).toBe("X");
      expect(created.players).toEqual([{ seat: 1, mark: "X", name: "Ana", connected: true }]);
      const roomCode = created.code;

      // Invalid join attempts: bad name, unknown room, self-join
      const badJoinName = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("join_room", { code: roomCode, playerName: " " });
      expect((await badJoinName).code).toBe("invalid_name");

      const missingRoom = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("join_room", { code: "0000", playerName: "Beto" });
      expect((await missingRoom).code).toBe("room_not_found");

      const selfJoin = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("join_room", { code: roomCode, playerName: "Ana" });
      expect((await selfJoin).code).toBe("room_not_joinable");

      // Guest joins (seat 0 -> mark "O")
      const joinedPromise = next<RoomJoinedPayload>(guest, "room_joined");
      const hostReadyPromise = next<RoomReadyPayload>(host, "room_ready");
      const guestReadyPromise = next<RoomReadyPayload>(guest, "room_ready");
      guest.emit("join_room", { code: ` ${roomCode.toLowerCase()} `, playerName: "Beto" });

      const joined = await joinedPromise;
      const [hostReady, guestReady] = await Promise.all([hostReadyPromise, guestReadyPromise]);
      expect(joined.seat).toBe(0);
      expect(joined.mark).toBe("O");
      expect(hostReady.players).toEqual([
        { seat: 0, mark: "O", name: "Beto", connected: true },
        { seat: 1, mark: "X", name: "Ana", connected: true },
      ]);
      expect(guestReady.state.currentPlayer).toBe("X");

      // Third player cannot join an active room
      const thirdPlayerErr = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("join_room", { code: roomCode, playerName: "Caio" });
      expect((await thirdPlayerErr).code).toBe("room_not_joinable");

      // Move guards: unknown room, unauthorized outsider, out-of-turn guest, illegal move
      const missingMoveErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("submit_move", { code: "0000", intent: { boardIndex: 0, cellIndex: 0 } });
      expect((await missingMoveErr).code).toBe("room_not_found");

      const outsiderMoveErr = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("submit_move", { code: roomCode, intent: { boardIndex: 0, cellIndex: 0 } });
      expect((await outsiderMoveErr).code).toBe("unauthorized");

      const outOfTurnErr = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("submit_move", { code: roomCode, intent: { boardIndex: 0, cellIndex: 0 } });
      expect((await outOfTurnErr).code).toBe("not_your_turn");

      const illegalMoveErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("submit_move", { code: roomCode, intent: { boardIndex: 9, cellIndex: 0 } });
      expect((await illegalMoveErr).code).toBe("illegal_move");

      // Rematch guards while playing
      const missingRematch = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("request_rematch", { code: "0000" });
      expect((await missingRematch).code).toBe("room_not_found");

      const outsiderRematch = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("request_rematch", { code: roomCode });
      expect((await outsiderRematch).code).toBe("unauthorized");

      const earlyRematch = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("request_rematch", { code: roomCode });
      expect((await earlyRematch).code).toBe("room_not_joinable");

      // 17-ply deterministic game: X wins boards 0, 1, 2 (middle row 3-4-5) while O plays cells 0-1-2 in boards 3, 4, 5
      const sequence: Array<{ socket: Socket; boardIndex: number; cellIndex: number }> = [
        { socket: host, boardIndex: 0, cellIndex: 3 },
        { socket: guest, boardIndex: 3, cellIndex: 0 },
        { socket: host, boardIndex: 0, cellIndex: 4 },
        { socket: guest, boardIndex: 4, cellIndex: 0 },
        { socket: host, boardIndex: 0, cellIndex: 5 },
        { socket: guest, boardIndex: 5, cellIndex: 1 },
        { socket: host, boardIndex: 1, cellIndex: 3 },
        { socket: guest, boardIndex: 3, cellIndex: 1 },
        { socket: host, boardIndex: 1, cellIndex: 4 },
        { socket: guest, boardIndex: 4, cellIndex: 1 },
        { socket: host, boardIndex: 1, cellIndex: 5 },
        { socket: guest, boardIndex: 5, cellIndex: 2 },
        { socket: host, boardIndex: 2, cellIndex: 3 },
        { socket: guest, boardIndex: 3, cellIndex: 2 },
        { socket: host, boardIndex: 2, cellIndex: 4 },
        { socket: guest, boardIndex: 4, cellIndex: 2 },
        { socket: host, boardIndex: 2, cellIndex: 5 },
      ];

      let latest: StateUpdatedPayload | null = null;
      for (let i = 0; i < sequence.length; i += 1) {
        const step = sequence[i];
        if (i === 1) {
          // Verify active-board enforcement: after X played (0, 3), O must play on board 3
          const wrongBoardErr = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
          guest.emit("submit_move", { code: roomCode, intent: { boardIndex: 1, cellIndex: 0 } });
          expect((await wrongBoardErr).code).toBe("illegal_move");
        }
        const hostUpdate = next<StateUpdatedPayload>(host, "state_updated");
        const guestUpdate = next<StateUpdatedPayload>(guest, "state_updated");
        step.socket.emit("submit_move", {
          code: roomCode,
          intent: { boardIndex: step.boardIndex, cellIndex: step.cellIndex },
        });
        const [fromHost, fromGuest] = await Promise.all([hostUpdate, guestUpdate]);
        expect(fromHost.state).toEqual(fromGuest.state);
        latest = fromHost;
      }

      expect(latest?.state.status).toBe("ended");
      expect(latest?.state.winner).toBe("X");
      expect(latest?.state.boardWinners.slice(0, 3)).toEqual(["X", "X", "X"]);

      // Both players vote for rematch -> rematch_requested, then rematch_started with fresh board
      const rematchReq = next<RematchRequestedPayload>(guest, "rematch_requested");
      host.emit("request_rematch", { code: roomCode });
      expect((await rematchReq).requestedBy).toBe(1);

      const rematchStartHost = next<RematchStartedPayload>(host, "rematch_started");
      const rematchStartGuest = next<RematchStartedPayload>(guest, "rematch_started");
      guest.emit("request_rematch", { code: roomCode });
      const [restartedHost, restartedGuest] = await Promise.all([
        rematchStartHost,
        rematchStartGuest,
      ]);
      expect(restartedHost.state.status).toBe("playing");
      expect(restartedHost.state.turnCount).toBe(0);
      expect(restartedGuest.state.currentPlayer).toBe("X");
      expect(restartedGuest.state.activeBoard).toBeNull();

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
    const { server, baseUrl } = await startTestServer({ disconnectGraceMs: 700 });
    const sptttUrl = `${baseUrl}/spttt`;
    const host = connectClient(sptttUrl);
    const guest = connectClient(sptttUrl);
    let guestReconnected: Socket | null = null;

    try {
      const hostSession = next<{ token: string; hasRoom: boolean }>(host, "session_ready");
      const guestSession = next<{ token: string; hasRoom: boolean }>(guest, "session_ready");
      await Promise.all([next(host, "connect"), next(guest, "connect")]);
      await hostSession;
      const { token: guestResumeToken } = await guestSession;

      const created = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "Ana" });
      const { code } = await created;

      const initialReady = next<RoomReadyPayload>(host, "room_ready");
      guest.emit("join_room", { code, playerName: "Beto" });
      await initialReady;

      // Guest disconnects -> host sees session_interrupted & connected=false
      const interrupted = next<{ code: string }>(host, "session_interrupted");
      const disconnectedReady = next<RoomReadyPayload>(
        host,
        "room_ready",
        (payload) => payload.players.some((player) => player.seat === 0 && !player.connected),
      );
      guest.disconnect();
      expect(await interrupted).toEqual({ code });
      await disconnectedReady;

      // Reconnect within grace window using resumeToken
      const restored = next<void>(host, "session_restored");
      const reconnectedReady = next<RoomReadyPayload>(
        host,
        "room_ready",
        (payload) => payload.players.every((player) => player.connected),
      );
      guestReconnected = connectClient(sptttUrl, { resumeToken: guestResumeToken });
      const resumedSession = next<{ token: string; hasRoom: boolean }>(
        guestReconnected,
        "session_ready",
      );
      const resumedJoin = next<RoomJoinedPayload>(guestReconnected, "room_joined");
      await next(guestReconnected, "connect");

      expect(await resumedSession).toEqual({ token: guestResumeToken, hasRoom: true });
      expect(await resumedJoin).toMatchObject({ seat: 0, mark: "O" });
      await Promise.all([restored, reconnectedReady]);

      // Both host and reconnected guest (new socket.id) can submit legal moves
      const afterHostMove = next<StateUpdatedPayload>(guestReconnected, "state_updated");
      host.emit("submit_move", { code, intent: { boardIndex: 0, cellIndex: 4 } });
      expect((await afterHostMove).state).toMatchObject({
        currentPlayer: "O",
        activeBoard: 4,
      });

      const afterGuestMove = next<StateUpdatedPayload>(host, "state_updated");
      guestReconnected.emit("submit_move", { code, intent: { boardIndex: 4, cellIndex: 2 } });
      expect((await afterGuestMove).state).toMatchObject({
        currentPlayer: "X",
        activeBoard: 2,
      });

      // Permanent disconnect expires grace window and closes the room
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

  it("broadcasts SPTTT classroom rooms, reports to teacher monitor, and propagates deletion", async () => {
    const { server, baseUrl } = await startTestServer();
    const teacher = connectClient(baseUrl);
    const browser = connectClient(`${baseUrl}/spttt`);
    const host = connectClient(`${baseUrl}/spttt`);
    const guest = connectClient(`${baseUrl}/spttt`);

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

      const badJoinClassroom = next<MultiplayerErrorPayload>(browser, "multiplayer_error");
      browser.emit("join_classroom", { code: unknownClassroomCode });
      expect((await badJoinClassroom).code).toBe("classroom_not_found");

      const badListClassroom = next<MultiplayerErrorPayload>(browser, "multiplayer_error");
      browser.emit("list_open_rooms", { classroomCode: unknownClassroomCode });
      expect((await badListClassroom).code).toBe("classroom_not_found");

      const badCreateClassroom = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "Ana", classroomCode: unknownClassroomCode });
      expect((await badCreateClassroom).code).toBe("classroom_not_found");

      const joinedClassroom = next<ClassroomJoinedPayload>(browser, "classroom_joined");
      browser.emit("join_classroom", { code: classroom.code.toLowerCase() });
      expect((await joinedClassroom).openRooms).toEqual([]);

      // Host creates SPTTT room in classroom -> browser + teacher monitor notified
      const roomsAfterCreate = next<ClassroomRoomsUpdatedPayload>(
        browser,
        "classroom_rooms_updated",
      );
      const monitorAfterCreate = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      const roomCreated = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "Ana", classroomCode: classroom.code });
      const created = await roomCreated;

      expect(await roomsAfterCreate).toEqual({
        classroomCode: classroom.code,
        openRooms: [{ code: created.code, hostName: "Ana" }],
      });
      expect((await monitorAfterCreate).rooms).toEqual([
        expect.objectContaining({
          code: created.code,
          game: "spttt",
          status: "waiting",
          capacity: 2,
          players: [{ name: "Ana", connected: true }],
        }),
      ]);

      const listed = next<ClassroomRoomsUpdatedPayload>(browser, "classroom_rooms_updated");
      browser.emit("list_open_rooms", { classroomCode: classroom.code });
      expect((await listed).openRooms).toEqual([{ code: created.code, hostName: "Ana" }]);

      // Guest joins -> openRooms clears and monitor transitions to playing
      const roomsAfterJoin = next<ClassroomRoomsUpdatedPayload>(
        browser,
        "classroom_rooms_updated",
      );
      const monitorAfterJoin = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      guest.emit("join_room", { code: created.code, playerName: "Beto" });
      expect((await roomsAfterJoin).openRooms).toEqual([]);
      expect((await monitorAfterJoin).rooms[0]).toMatchObject({
        code: created.code,
        game: "spttt",
        status: "playing",
      });

      const unavailable = next<ClassroomUnavailablePayload>(browser, "classroom_unavailable");
      teacher.emit("delete_classroom", {
        code: classroom.code,
        managementToken: classroom.managementToken,
      });
      expect((await unavailable).classroomCode).toBe(classroom.code);

      browser.emit("leave_classroom", { code: classroom.code });
    } finally {
      teacher.disconnect();
      browser.disconnect();
      host.disconnect();
      guest.disconnect();
      await server.close();
    }
  }, 15_000);
});
