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
  RoomClosedPayload,
  RoomCreatedPayload,
  RoomJoinedPayload,
  RoomReadyPayload,
  StateUpdatedPayload,
} from "../../../src/MathWar/Logic/multiplayer/protocol.ts";
import { getLegalActions } from "../../../src/MathWar/Logic/v2/index.ts";
import {
  applyMultiplayerMove,
  createMultiplayerInitialState,
  resolveMultiplayerMove,
} from "../mathWar/mathWarAdapter.ts";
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

describe("Math War server adapter (mathWarAdapter)", () => {
  it("creates initial state with player 1 starting, resolves legal intents, and rejects illegal ones", () => {
    const state = createMultiplayerInitialState();
    expect(state.currentPlayer).toBe(1);
    expect(state.status).toBe("playing");
    expect(state.diceRoll).toHaveLength(2);

    const legal = getLegalActions(state, 1);
    expect(legal.length).toBeGreaterThan(0);

    const first = legal[0];
    const resolved = resolveMultiplayerMove(state, { from: first.from, to: first.to }, 1);
    expect(resolved).toMatchObject({ from: first.from, to: first.to });

    // Wrong player or stationary intent returns null
    expect(resolveMultiplayerMove(state, { from: first.from, to: first.to }, 0)).toBeNull();
    expect(resolveMultiplayerMove(state, { from: { row: 0, col: 0 }, to: { row: 0, col: 0 } }, 1)).toBeNull();

    const applied = applyMultiplayerMove(state, resolved!);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.state.currentPlayer).toBe(0);
    expect(applied.events.length).toBeGreaterThan(0);

    // Re-applying the already-used action on the updated state fails
    const stale = applyMultiplayerMove(applied.state, resolved!);
    expect(stale.ok).toBe(false);
  });
});

describe("Math War registerMathWarRoomHandlers", () => {
  it("validates room lifecycle, turn & move legality, synchronized moves, rematch guard, and leave", async () => {
    const { server, baseUrl } = await startTestServer();
    const mathWarUrl = `${baseUrl}/math-war`;
    const host = connectClient(mathWarUrl);
    const guest = connectClient(mathWarUrl);
    const outsider = connectClient(mathWarUrl);

    try {
      await Promise.all([next(host, "connect"), next(guest, "connect"), next(outsider, "connect")]);

      // Invalid name rejected
      const badName = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "X" });
      expect((await badName).code).toBe("invalid_name");

      // Host creates room
      const createdPromise = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "  Ana  " });
      const created = await createdPromise;
      expect(created.seat).toBe(1);
      expect(created.players).toEqual([{ seat: 1, name: "Ana", connected: true }]);
      const roomCode = created.code;

      // Invalid joins: bad name, unknown room, self-join
      const badJoinName = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("join_room", { code: roomCode, playerName: " " });
      expect((await badJoinName).code).toBe("invalid_name");

      const missingRoom = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("join_room", { code: "0000", playerName: "Beto" });
      expect((await missingRoom).code).toBe("room_not_found");

      const selfJoin = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("join_room", { code: roomCode, playerName: "Ana" });
      expect((await selfJoin).code).toBe("room_not_joinable");

      // Guest joins -> room_joined + room_ready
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

      // Third player cannot join an active room
      const thirdPlayerErr = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("join_room", { code: roomCode, playerName: "Caio" });
      expect((await thirdPlayerErr).code).toBe("room_not_joinable");

      // Move guards: unknown room, unauthorized outsider, out-of-turn guest, illegal move
      const missingMoveErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("submit_move", {
        code: "0000",
        intent: { from: { row: 0, col: 0 }, to: { row: 0, col: 1 } },
      });
      expect((await missingMoveErr).code).toBe("room_not_found");

      const outsiderMoveErr = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("submit_move", {
        code: roomCode,
        intent: { from: { row: 6, col: 0 }, to: { row: 5, col: 0 } },
      });
      expect((await outsiderMoveErr).code).toBe("unauthorized");

      const outOfTurnErr = next<MultiplayerErrorPayload>(guest, "multiplayer_error");
      guest.emit("submit_move", {
        code: roomCode,
        intent: { from: { row: 1, col: 0 }, to: { row: 2, col: 0 } },
      });
      expect((await outOfTurnErr).code).toBe("not_your_turn");

      const illegalMoveErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("submit_move", {
        code: roomCode,
        intent: { from: { row: 0, col: 0 }, to: { row: 7, col: 7 } },
      });
      expect((await illegalMoveErr).code).toBe("illegal_move");

      // Rematch guards: unknown room, unauthorized outsider, and early request while playing
      const missingRematch = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("request_rematch", { code: "0000" });
      expect((await missingRematch).code).toBe("room_not_found");

      const outsiderRematch = next<MultiplayerErrorPayload>(outsider, "multiplayer_error");
      outsider.emit("request_rematch", { code: roomCode });
      expect((await outsiderRematch).code).toBe("unauthorized");

      const earlyRematch = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("request_rematch", { code: roomCode });
      expect((await earlyRematch).code).toBe("room_not_joinable");

      // Host executes a legal move, then guest executes a legal move
      let currentState = hostReady.state;
      const hostAction = getLegalActions(currentState, 1)[0];
      expect(hostAction).toBeDefined();

      const hostUpdate1 = next<StateUpdatedPayload>(host, "state_updated");
      const guestUpdate1 = next<StateUpdatedPayload>(guest, "state_updated");
      host.emit("submit_move", {
        code: roomCode,
        intent: { from: hostAction.from, to: hostAction.to },
      });
      const [h1, g1] = await Promise.all([hostUpdate1, guestUpdate1]);
      expect(h1.state).toEqual(g1.state);
      expect(h1.state.currentPlayer).toBe(0);
      currentState = h1.state;

      const guestAction = getLegalActions(currentState, 0)[0];
      expect(guestAction).toBeDefined();

      const hostUpdate2 = next<StateUpdatedPayload>(host, "state_updated");
      const guestUpdate2 = next<StateUpdatedPayload>(guest, "state_updated");
      guest.emit("submit_move", {
        code: roomCode,
        intent: { from: guestAction.from, to: guestAction.to },
      });
      const [h2, g2] = await Promise.all([hostUpdate2, guestUpdate2]);
      expect(h2.state).toEqual(g2.state);
      expect(h2.state.currentPlayer).toBe(1);

      // Leaving closes room immediately for the remaining player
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
    const mathWarUrl = `${baseUrl}/math-war`;
    const host = connectClient(mathWarUrl);
    const guest = connectClient(mathWarUrl);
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
      const readyPayload = await initialReady;

      // Guest disconnects -> interrupted + connected=false
      const interrupted = next<{ code: string }>(host, "session_interrupted");
      const disconnectedReady = next<RoomReadyPayload>(
        host,
        "room_ready",
        (payload) => payload.players.some((player) => player.seat === 0 && !player.connected),
      );
      guest.disconnect();
      expect(await interrupted).toEqual({ code });
      await disconnectedReady;

      // Guest reconnects within grace window using resumeToken
      const restored = next<void>(host, "session_restored");
      const reconnectedReady = next<RoomReadyPayload>(
        host,
        "room_ready",
        (payload) => payload.players.every((player) => player.connected),
      );
      guestReconnected = connectClient(mathWarUrl, { resumeToken: guestResumeToken });
      const resumedSession = next<{ token: string; hasRoom: boolean }>(
        guestReconnected,
        "session_ready",
      );
      const resumedJoin = next<RoomJoinedPayload>(guestReconnected, "room_joined");
      await next(guestReconnected, "connect");

      expect(await resumedSession).toEqual({ token: guestResumeToken, hasRoom: true });
      expect((await resumedJoin).seat).toBe(0);
      await Promise.all([restored, reconnectedReady]);

      // Both host and reconnected guest (new socket.id) can submit legal moves
      const hostAction = getLegalActions(readyPayload.state, 1)[0];
      const afterHostMove = next<StateUpdatedPayload>(guestReconnected, "state_updated");
      host.emit("submit_move", {
        code,
        intent: { from: hostAction.from, to: hostAction.to },
      });
      const stateAfterHost = (await afterHostMove).state;
      expect(stateAfterHost.currentPlayer).toBe(0);

      const guestAction = getLegalActions(stateAfterHost, 0)[0];
      const afterGuestMove = next<StateUpdatedPayload>(host, "state_updated");
      guestReconnected.emit("submit_move", {
        code,
        intent: { from: guestAction.from, to: guestAction.to },
      });
      expect((await afterGuestMove).state.currentPlayer).toBe(1);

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

  it("broadcasts Math War classroom rooms, reports to teacher monitor, and propagates deletion", async () => {
    const { server, baseUrl } = await startTestServer();
    const teacher = connectClient(baseUrl);
    const browser = connectClient(`${baseUrl}/math-war`);
    const host = connectClient(`${baseUrl}/math-war`);
    const guest = connectClient(`${baseUrl}/math-war`);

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

      // Unknown classroom rejected for join_classroom, list_open_rooms, and create_room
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

      // Create Math War room in classroom -> openRooms broadcast + teacher monitor update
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
          game: "math_war",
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
        game: "math_war",
        status: "playing",
      });

      // Deleting classroom on / broadcasts classroom_unavailable to /math-war listener
      const unavailable = next<ClassroomUnavailablePayload>(browser, "classroom_unavailable");
      teacher.emit("delete_classroom", {
        code: classroom.code,
        managementToken: classroom.managementToken,
      });
      expect((await unavailable).classroomCode).toBe(classroom.code);

      // leave_classroom handles cleanup without error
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
