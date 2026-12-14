import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { describe, expect, it } from "vitest";
import type {
  CacaSomaClassroomRoomsPayload,
  CacaSomaRoomSettings,
  MultiplayerErrorPayload,
  PlayerLeftPayload,
  PlayerRemovedPayload,
  RoomClosedPayload,
  RoomCreatedPayload,
  RoomJoinedPayload,
  RoomReadyPayload,
  RoomUpdatedPayload,
  StateUpdatedPayload,
} from "../../../src/Caca_soma/Logic/multiplayer/protocol.ts";
import type {
  ClassroomCreatedPayload,
  ClassroomMonitorUpdatedPayload,
  ClassroomUnavailablePayload,
} from "../../../src/CrownChase/Logic/multiplayer/protocol.ts";
import {
  advanceMultiplayerRoundPhase,
  applyMultiplayerAction,
  createMultiplayerInitialState,
  expireMultiplayerRound,
  resolveMultiplayerAction,
} from "../cacaSoma/cacaSomaAdapter.ts";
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

function findCellCombinationForTarget(boardValues: readonly number[], target: number): number[] {
  for (let i = 0; i < boardValues.length; i += 1) {
    for (let j = i + 1; j < boardValues.length; j += 1) {
      if (boardValues[i] + boardValues[j] === target) {
        return [i, j];
      }
    }
  }
  for (let i = 0; i < boardValues.length; i += 1) {
    for (let j = i + 1; j < boardValues.length; j += 1) {
      for (let k = j + 1; k < boardValues.length; k += 1) {
        if (boardValues[i] + boardValues[j] + boardValues[k] === target) {
          return [i, j, k];
        }
      }
    }
  }
  throw new Error(`No 2- or 3-cell combination found for target ${target}`);
}

describe("Caça Soma server adapter (cacaSomaAdapter)", () => {
  it("maps seats for 1v1/2v2, advances phases, scores valid actions, and expires timed-out rounds", () => {
    const settings1v1: CacaSomaRoomSettings = {
      mode: "1v1",
      difficultyId: "easy",
      targetScore: 2,
    };
    const settings2v2: CacaSomaRoomSettings = {
      mode: "2v2",
      difficultyId: "medium",
      targetScore: 3,
    };

    expect(
      resolveMultiplayerAction(settings1v1, 1, { type: "set_player_selection", cellIds: [0, 1] }, 100),
    ).toEqual({
      type: "set_player_selection",
      team: 1,
      playerIndex: 0,
      cellIds: [0, 1],
      nowMs: 100,
    });
    expect(
      resolveMultiplayerAction(settings2v2, 3, { type: "set_player_ready", ready: true }, 200),
    ).toEqual({
      type: "set_player_ready",
      team: 1,
      playerIndex: 1,
      ready: true,
      nowMs: 200,
    });

    const state2v2 = createMultiplayerInitialState(settings2v2, 1_000);
    expect(state2v2.config.teamSize).toBe(2);
    expect(state2v2.teams[0].players).toHaveLength(2);
    expect(state2v2.teams[1].players).toHaveLength(2);

    // Advance countdown -> rolling -> playing
    let state = createMultiplayerInitialState(settings1v1, 1_000);
    expect(state.currentRound?.phase).toBe("countdown");

    const rollPhase = advanceMultiplayerRoundPhase(state, state.currentRound!.phaseEndsAtMs);
    expect(rollPhase.changed).toBe(true);
    state = rollPhase.state;
    expect(state.currentRound?.phase).toBe("rolling");

    const playPhase = advanceMultiplayerRoundPhase(state, state.currentRound!.phaseEndsAtMs);
    expect(playPhase.changed).toBe(true);
    state = playPhase.state;
    expect(state.currentRound?.phase).toBe("playing");

    // Team 0 submits faster valid selection, Team 1 submits slower valid selection -> Team 0 scores 1
    const target0 = state.currentRound!.targetNumbers[0];
    const pair0 = findCellCombinationForTarget(state.boardValues, target0);
    const select0 = applyMultiplayerAction(
      state,
      resolveMultiplayerAction(
        settings1v1,
        0,
        { type: "set_player_selection", cellIds: pair0 },
        state.currentRound!.playStartsAtMs + 50,
      ),
    );
    expect(select0.ok).toBe(true);
    if (!select0.ok) return;

    const ready0 = applyMultiplayerAction(
      select0.state,
      resolveMultiplayerAction(
        settings1v1,
        0,
        { type: "set_player_ready", ready: true },
        state.currentRound!.playStartsAtMs + 100,
      ),
    );
    expect(ready0.ok).toBe(true);
    if (!ready0.ok) return;
    expect(ready0.state.currentRound?.submissions[0]?.correct).toBe(true);

    const target1 = ready0.state.currentRound!.targetNumbers[1];
    const pair1 = findCellCombinationForTarget(ready0.state.boardValues, target1);
    const select1 = applyMultiplayerAction(
      ready0.state,
      resolveMultiplayerAction(
        settings1v1,
        1,
        { type: "set_player_selection", cellIds: pair1 },
        state.currentRound!.playStartsAtMs + 150,
      ),
    );
    expect(select1.ok).toBe(true);
    if (!select1.ok) return;

    const scored = applyMultiplayerAction(
      select1.state,
      resolveMultiplayerAction(
        settings1v1,
        1,
        { type: "set_player_ready", ready: true },
        state.currentRound!.playStartsAtMs + 250,
      ),
    );
    expect(scored.ok).toBe(true);
    if (!scored.ok) return;
    expect(scored.state.teams[0].score).toBe(1);

    // Expiring an active playing round resolves cleanly
    const expired = expireMultiplayerRound(state, state.currentRound!.deadlineAtMs);
    expect(expired.changed).toBe(true);
    expect(expired.events.some((e) => e.type === "round_resolved")).toBe(true);
  });
});

describe("Caça Soma registerCacaSomaRoomHandlers", () => {
  it("enforces lobby settings, 2v2->1v1 seat resync, host removal, start/action guards, and leave closure", async () => {
    const { server, baseUrl } = await startTestServer();
    const csUrl = `${baseUrl}/caca-soma`;
    const host = connectClient(csUrl);
    const guest1 = connectClient(csUrl);
    const guest2 = connectClient(csUrl);
    const extra = connectClient(csUrl);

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

      // Host creates default 2v2 room
      const createdPromise = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "  Ana  ", mode: "2v2" });
      const created = await createdPromise;
      const roomCode = created.code;
      expect(created.seat).toBe(0);
      expect(created.settings.mode).toBe("2v2");

      // Invalid joins
      const badJoinName = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("join_room", { code: roomCode, playerName: " " });
      expect((await badJoinName).code).toBe("invalid_name");

      const missingRoom = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("join_room", { code: "0000", playerName: "Beto" });
      expect((await missingRoom).code).toBe("room_not_found");

      // Two guests join seats 1 (team 0, playerIndex 1 in 2v2) and 2 (team 1, playerIndex 0)
      const g1Joined = next<RoomJoinedPayload>(guest1, "room_joined");
      guest1.emit("join_room", { code: ` ${roomCode.toLowerCase()} `, playerName: "Beto" });
      const g1Payload = await g1Joined;
      expect(g1Payload.seat).toBe(1);
      expect(g1Payload.players.find((p) => p.seat === 1)).toMatchObject({
        team: 0,
        playerIndex: 1,
      });

      const g2Joined = next<RoomJoinedPayload>(guest2, "room_joined");
      guest2.emit("join_room", { code: roomCode, playerName: "Caio" });
      expect((await g2Joined).seat).toBe(2);

      // Settings guards: non-host rejected, invalid targetScore rejected, shrinking 2v2->1v1 with seat 2 occupied rejected
      const nonHostSettings = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("update_room_settings", { code: roomCode, settingsPatch: { difficultyId: "easy" } });
      expect((await nonHostSettings).code).toBe("host_only");

      const badTarget = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("update_room_settings", {
        code: roomCode,
        settingsPatch: { targetScore: 99 as unknown as 2 },
      });
      expect((await badTarget).code).toBe("invalid_settings");

      const shrinkBlocked = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("update_room_settings", { code: roomCode, settingsPatch: { mode: "1v1" } });
      expect((await shrinkBlocked).code).toBe("invalid_settings");

      // Cannot start 2v2 with only 3/4 players
      const notEnough = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("start_match", { code: roomCode });
      expect((await notEnough).code).toBe("not_enough_players");

      // remove_player guards + removing seat 2
      const nonHostRemove = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("remove_player", { code: roomCode, seat: 2 });
      expect((await nonHostRemove).code).toBe("host_only");

      const removeHostErr = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("remove_player", { code: roomCode, seat: 0 });
      expect((await removeHostErr).code).toBe("unauthorized");

      const removedNotice = next<PlayerRemovedPayload>(guest2, "player_removed");
      const afterRemove = next<RoomUpdatedPayload>(
        host,
        "room_updated",
        (p) => p.players.length === 2,
      );
      host.emit("remove_player", { code: roomCode, seat: 2 });
      expect((await removedNotice).code).toBe(roomCode);
      await afterRemove;

      // Now switching to 1v1 succeeds and resyncs seat 1 to team 1 / playerIndex 0
      const switched1v1 = next<RoomUpdatedPayload>(
        host,
        "room_updated",
        (p) => p.settings.mode === "1v1",
      );
      host.emit("update_room_settings", {
        code: roomCode,
        settingsPatch: { mode: "1v1", difficultyId: "easy", targetScore: 2 },
      });
      const updated1v1 = await switched1v1;
      expect(updated1v1.players.find((p) => p.seat === 1)).toMatchObject({
        team: 1,
        playerIndex: 0,
      });

      // Third player gets room_full in 1v1
      const roomFullErr = next<MultiplayerErrorPayload>(extra, "multiplayer_error");
      extra.emit("join_room", { code: roomCode, playerName: "Duda" });
      expect((await roomFullErr).code).toBe("room_full");

      // Start match (non-host blocked, host succeeds)
      const nonHostStart = next<MultiplayerErrorPayload>(guest1, "multiplayer_error");
      guest1.emit("start_match", { code: roomCode });
      expect((await nonHostStart).code).toBe("host_only");

      const hostReady = next<RoomReadyPayload>(host, "room_ready");
      const guestReady = next<RoomReadyPayload>(guest1, "room_ready");
      host.emit("start_match", { code: roomCode });
      const [hReady, gReady] = await Promise.all([hostReady, guestReady]);
      expect(hReady.state.currentRound?.phase).toBe("countdown");
      expect(gReady.state.status).toBe("playing");

      // During countdown: submit_action returns round_expired, remove_player & early rematch return room_not_joinable
      const earlyAction = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("submit_action", {
        code: roomCode,
        intent: { type: "set_player_selection", cellIds: [0, 1] },
      });
      expect((await earlyAction).code).toBe("round_expired");

      const lateRemove = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("remove_player", { code: roomCode, seat: 1 });
      expect((await lateRemove).code).toBe("room_not_joinable");

      const lateJoin = next<MultiplayerErrorPayload>(extra, "multiplayer_error");
      extra.emit("join_room", { code: roomCode, playerName: "Duda" });
      expect((await lateJoin).code).toBe("room_not_joinable");

      const earlyRematch = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("request_rematch", { code: roomCode });
      expect((await earlyRematch).code).toBe("room_not_joinable");

      // Leaving active match closes room for everyone
      const playerLeft = next<PlayerLeftPayload>(guest1, "player_left");
      const roomClosed = next<RoomClosedPayload>(guest1, "room_closed");
      host.emit("leave_room", { code: roomCode });
      expect(await playerLeft).toMatchObject({ code: roomCode, seat: 0, reason: "leave_room" });
      expect(await roomClosed).toMatchObject({ code: roomCode, reason: "player_left" });

      const afterClose = next<MultiplayerErrorPayload>(extra, "multiplayer_error");
      extra.emit("join_room", { code: roomCode, playerName: "Duda" });
      expect((await afterClose).code).toBe("room_not_found");
    } finally {
      host.disconnect();
      guest1.disconnect();
      guest2.disconnect();
      extra.disconnect();
      await server.close();
    }
  }, 15_000);

  it("runs live 1v1 selection/scoring and handles reconnect restoration and grace-window expiry", async () => {
    const { server, baseUrl } = await startTestServer({ disconnectGraceMs: 700 });
    const csUrl = `${baseUrl}/caca-soma`;
    const host = connectClient(csUrl);
    const guest = connectClient(csUrl);
    let guestReconnected: Socket | null = null;

    try {
      const hostSession = next<{ token: string; hasRoom: boolean }>(host, "session_ready");
      const guestSession = next<{ token: string; hasRoom: boolean }>(guest, "session_ready");
      await Promise.all([next(host, "connect"), next(guest, "connect")]);
      await hostSession;
      const { token: guestResumeToken } = await guestSession;

      const created = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", { playerName: "Ana", mode: "1v1" });
      const { code } = await created;

      const configured = next<RoomUpdatedPayload>(
        host,
        "room_updated",
        (p) => p.settings.difficultyId === "easy" && p.settings.targetScore === 2,
      );
      host.emit("update_room_settings", {
        code,
        settingsPatch: { difficultyId: "easy", targetScore: 2 },
      });
      await configured;

      const joined = next<RoomJoinedPayload>(guest, "room_joined");
      guest.emit("join_room", { code, playerName: "Beto" });
      await joined;

      // Start match and wait for countdown (5s) -> rolling (1.5s) -> playing on both clients
      const hostPlaying = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.state.currentRound?.phase === "playing",
        15_000,
      );
      const guestPlaying = next<StateUpdatedPayload>(
        guest,
        "state_updated",
        (p) => p.state.currentRound?.phase === "playing",
        15_000,
      );
      host.emit("start_match", { code });
      const [hostPlayingPayload] = await Promise.all([hostPlaying, guestPlaying]);
      const playingState = hostPlayingPayload.state;

      // Host selects a valid pair for team 0
      const hostPair = findCellCombinationForTarget(
        playingState.boardValues,
        playingState.currentRound!.targetNumbers[0],
      );
      const afterHostSelect = next<StateUpdatedPayload>(
        guest,
        "state_updated",
        (p) => p.events.some((e) => e.type === "selection_changed" && e.team === 0),
      );
      host.emit("submit_action", {
        code,
        intent: { type: "set_player_selection", cellIds: hostPair },
      });
      expect((await afterHostSelect).state.teams[0].players[0].selectedCellIds).toEqual(hostPair);

      // Guest disconnects -> host sees session_interrupted & guest connected=false
      const interrupted = next<{ code: string }>(host, "session_interrupted");
      const disconnectedUpdate = next<RoomUpdatedPayload>(
        host,
        "room_updated",
        (p) => p.players.some((player) => player.seat === 1 && !player.connected),
      );
      guest.disconnect();
      expect(await interrupted).toEqual({ code });
      await disconnectedUpdate;

      // Guest reconnects within grace window using resumeToken
      const restored = next<void>(host, "session_restored");
      const reconnectedUpdate = next<RoomUpdatedPayload>(
        host,
        "room_updated",
        (p) => p.players.every((player) => player.connected),
      );
      guestReconnected = connectClient(csUrl, { resumeToken: guestResumeToken });
      const resumedSession = next<{ token: string; hasRoom: boolean }>(
        guestReconnected,
        "session_ready",
      );
      const resumedJoin = next<RoomJoinedPayload>(guestReconnected, "room_joined");
      await next(guestReconnected, "connect");

      expect(await resumedSession).toEqual({ token: guestResumeToken, hasRoom: true });
      const resumedPayload = await resumedJoin;
      expect(resumedPayload).toMatchObject({
        code,
        seat: 1,
        settings: { mode: "1v1", difficultyId: "easy", targetScore: 2 },
      });
      expect(resumedPayload.state?.teams[0].players[0].selectedCellIds).toEqual(hostPair);
      await Promise.all([restored, reconnectedUpdate]);

      // Illegal selection (duplicate cell) is rejected with illegal_move
      const duplicateErr = next<MultiplayerErrorPayload>(guestReconnected, "multiplayer_error");
      guestReconnected.emit("submit_action", {
        code,
        intent: { type: "set_player_selection", cellIds: [0, 0] },
      });
      expect((await duplicateErr).code).toBe("illegal_move");

      // Reconnected guest submits a selection with its new socket.id ([0, 1] sums to 3 < easy min target 5)
      const guestPair = [0, 1];
      const afterGuestSelect = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.events.some((e) => e.type === "selection_changed" && e.team === 1),
      );
      guestReconnected.emit("submit_action", {
        code,
        intent: { type: "set_player_selection", cellIds: guestPair },
      });
      expect((await afterGuestSelect).state.teams[1].players[0].selectedCellIds).toEqual(guestPair);

      // Host confirms valid ready, guest confirms wrong ready -> Team 0 scores 1 (one_correct)
      const afterHostReady = next<StateUpdatedPayload>(
        guestReconnected,
        "state_updated",
        (p) => p.events.some((e) => e.type === "team_submitted" && e.team === 0),
      );
      host.emit("submit_action", {
        code,
        intent: { type: "set_player_ready", ready: true },
      });
      expect((await afterHostReady).state.currentRound?.submissions[0]?.correct).toBe(true);

      const afterGuestReady = next<StateUpdatedPayload>(
        host,
        "state_updated",
        (p) => p.events.some((e) => e.type === "round_resolved"),
      );
      guestReconnected.emit("submit_action", {
        code,
        intent: { type: "set_player_ready", ready: true },
      });
      const resolvedState = (await afterGuestReady).state;
      expect(resolvedState.teams[0].score).toBe(1);
      expect(resolvedState.teams[1].score).toBe(0);
      expect(resolvedState.history).toHaveLength(1);

      // Permanent disconnect expires grace window and closes room
      const playerLeft = next<PlayerLeftPayload>(host, "player_left");
      const roomClosed = next<RoomClosedPayload>(host, "room_closed");
      guestReconnected.disconnect();
      expect(await playerLeft).toMatchObject({ code, seat: 1 });
      expect(await roomClosed).toMatchObject({ code, reason: "player_left" });
    } finally {
      host.disconnect();
      guest.disconnect();
      guestReconnected?.disconnect();
      await server.close();
    }
  }, 25_000);

  it("broadcasts Caça Soma classroom rooms, handles waiting-lobby guest leave, updates monitor, and propagates deletion", async () => {
    const { server, baseUrl } = await startTestServer();
    const teacher = connectClient(baseUrl);
    const browser = connectClient(`${baseUrl}/caca-soma`);
    const host = connectClient(`${baseUrl}/caca-soma`);
    const guest = connectClient(`${baseUrl}/caca-soma`);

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

      const badList = next<MultiplayerErrorPayload>(browser, "multiplayer_error");
      browser.emit("list_open_rooms", { classroomCode: unknownClassroomCode });
      expect((await badList).code).toBe("classroom_not_found");

      const badCreate = next<MultiplayerErrorPayload>(host, "multiplayer_error");
      host.emit("create_room", { playerName: "Ana", classroomCode: unknownClassroomCode });
      expect((await badCreate).code).toBe("classroom_not_found");

      const joinedClassroom = next<CacaSomaClassroomRoomsPayload>(browser, "classroom_joined");
      browser.emit("join_classroom", { code: classroom.code.toLowerCase() });
      expect((await joinedClassroom).openRooms).toEqual([]);

      // Host creates 2v2 classroom room -> browser + teacher monitor notified
      const roomsAfterCreate = next<CacaSomaClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
      );
      const monitorAfterCreate = next<ClassroomMonitorUpdatedPayload>(
        teacher,
        "classroom_monitor_updated",
      );
      const createdPromise = next<RoomCreatedPayload>(host, "room_created");
      host.emit("create_room", {
        playerName: "Ana",
        mode: "2v2",
        classroomCode: classroom.code,
      });
      const created = await createdPromise;

      expect(await roomsAfterCreate).toEqual({
        classroomCode: classroom.code,
        openRooms: [
          {
            code: created.code,
            hostName: "Ana",
            mode: "2v2",
            playerCount: 1,
            capacity: 4,
            difficultyId: "medium",
            targetScore: 3,
          },
        ],
      });
      expect((await monitorAfterCreate).rooms).toEqual([
        expect.objectContaining({
          code: created.code,
          game: "caca_soma",
          status: "waiting",
          capacity: 4,
        }),
      ]);

      // Host switches to 1v1 easy targetScore 2 -> broadcast reflects capacity 2
      const roomsAfterSettings = next<CacaSomaClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
        (p) => p.openRooms[0]?.mode === "1v1",
      );
      host.emit("update_room_settings", {
        code: created.code,
        settingsPatch: { mode: "1v1", difficultyId: "easy", targetScore: 2 },
      });
      expect((await roomsAfterSettings).openRooms[0]).toMatchObject({
        mode: "1v1",
        capacity: 2,
        difficultyId: "easy",
        targetScore: 2,
      });

      // Guest fills 1v1 room -> openRooms becomes empty; guest leaves waiting room -> reappears in openRooms
      const roomsAfterFill = next<CacaSomaClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
        (p) => p.openRooms.length === 0,
      );
      guest.emit("join_room", { code: created.code, playerName: "Beto" });
      await roomsAfterFill;

      const roomsAfterGuestLeave = next<CacaSomaClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
        (p) => p.openRooms.length === 1,
      );
      guest.emit("leave_room", { code: created.code });
      expect((await roomsAfterGuestLeave).openRooms[0].playerCount).toBe(1);

      const listed = next<CacaSomaClassroomRoomsPayload>(browser, "classroom_rooms_updated");
      browser.emit("list_open_rooms", { classroomCode: classroom.code });
      expect((await listed).openRooms).toHaveLength(1);

      // Host leaving waiting room closes it and clears classroom openRooms
      const roomsAfterHostLeave = next<CacaSomaClassroomRoomsPayload>(
        browser,
        "classroom_rooms_updated",
        (p) => p.openRooms.length === 0,
      );
      host.emit("leave_room", { code: created.code });
      await roomsAfterHostLeave;

      // Deleting classroom propagates classroom_unavailable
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
