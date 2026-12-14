import { configureReliability, disposeRoom, playerChannel, safeHandlers } from "./reliability.ts";
import {
  createTwoPlayerRoomHelpers,
  emitError,
  normalizeClassroomCode,
  normalizePlayerName,
  registerClassroomBrowserHandlers,
  type TwoPlayerClassroomRoom,
} from "./sharedSocketHelpers.ts";
import type { Namespace } from "socket.io";

import type {
  CrownChaseClientToServerEvents,
  CrownChaseServerToClientEvents,
  RoomPlayerInfo,
} from "../../../src/CrownChase/Logic/multiplayer/protocol.ts";
import type { CrownChaseState } from "../../../src/CrownChase/Logic/v2/index.ts";
import {
  applyMultiplayerMove,
  createMultiplayerInitialState,
  resolveMultiplayerMove,
} from "../crownChase/crownChaseAdapter.ts";
import { generateRoomCode } from "../rooms/roomCode.ts";
import { createRoomStore } from "../rooms/roomStore.ts";
import {
  CREATOR_SEAT,
  JOINER_SEAT,
  type RoomPlayer,
} from "../rooms/roomTypes.ts";
import type { ClassroomStore } from "../classrooms/classroomStore.ts";
import {
  getClassroomMonitorChannel,
  type ClassroomMonitor,
} from "../classrooms/classroomMonitor.ts";

type CrownChaseNamespace = Namespace<
  CrownChaseClientToServerEvents,
  CrownChaseServerToClientEvents
>;

type CrownChaseRoom = TwoPlayerClassroomRoom<CrownChaseState>;


export function registerRoomHandlers(
  io: CrownChaseNamespace,
  classroomStore: ClassroomStore,
  classroomMonitor: ClassroomMonitor,
  disconnectGraceMs = 30_000,
): void {
  const roomStore = createRoomStore<CrownChaseRoom>((room) => disposeRoom(io, room));
  const {
    getPlayerBySocketId,
    getOpenClassroomRooms,
    broadcastClassroomRooms,
    handlePlayerExit,
    scheduleWaitingRoomExpiry,
    leaveAnyExistingRoom,
  } = createTwoPlayerRoomHelpers({ io, roomStore, classroomMonitor });
  classroomMonitor.registerProvider("crown_chase", (classroomCode) =>
    [...roomStore.getRooms().values()]
      .filter((room) => room.visibility === "classroom" && room.classroomCode === classroomCode)
      .map((room) => ({
        code: room.code,
        game: "crown_chase",
        status: room.status,
        players: serializePlayers(room).map(({ name, connected }) => ({ name, connected })),
        capacity: 2,
        createdAt: room.createdAt,
      })),
  );

  configureReliability(io, (socket, connected) => {
    const room = roomStore.findRoomBySocketId(playerChannel(socket));
    if (!room) return false;
    const player = getPlayerBySocketId(room, playerChannel(socket));
    if (!player) return false;
    player.connected = connected;
    if (connected) {
      socket.join(room.code);
      socket.emit("room_joined", { code: room.code, seat: player.seat, state: room.state, players: serializePlayers(room) });
    }
    if (room.status !== "waiting") io.to(room.code).emit("room_ready", { code: room.code, state: room.state, players: serializePlayers(room) });
    broadcastClassroomRooms(room.classroomCode);
    return true;
  }, () => { for (const code of roomStore.getRooms().keys()) roomStore.deleteRoom(code); }, disconnectGraceMs);

  io.on("connection", (socket) => {
    const on = safeHandlers(socket);
    on("create_room", ({ playerName, classroomCode }) => {

      const normalizedName = normalizePlayerName(playerName);
      if (!normalizedName) {
        emitError(socket, "invalid_name", "Digite um nome com pelo menos 2 letras.");
        return;
      }

      const normalizedClassroomCode = classroomCode
        ? normalizeClassroomCode(classroomCode)
        : null;
      const classroom = normalizedClassroomCode
        ? classroomStore.getClassroom(normalizedClassroomCode)
        : undefined;
      if (classroomCode && !classroom) {
        emitError(socket, "classroom_not_found", "Turma não encontrada.");
        return;
      }

      leaveAnyExistingRoom(socket);
      const roomCode = generateRoomCode(new Set(roomStore.getRooms().keys()));
      const hostPlayer: RoomPlayer = {
        socketId: playerChannel(socket),
        seat: CREATOR_SEAT,
        name: normalizedName,
        connected: true,
      };
      const room: CrownChaseRoom = {
        code: roomCode,
        state: createMultiplayerInitialState(),
        status: "waiting",
        players: [null, null],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        rematchVotes: new Set(),
        waitingTimeout: null,
        closeTimeout: null,
        visibility: normalizedClassroomCode ? "classroom" : "private",
        classroomCode: normalizedClassroomCode,
      };

      room.players[CREATOR_SEAT] = hostPlayer;
      scheduleWaitingRoomExpiry(room);
      roomStore.setRoom(room);

      socket.join(roomCode);
      socket.emit("room_created", {
        code: roomCode,
        seat: CREATOR_SEAT,
        state: room.state,
        players: serializePlayers(room),
      });
      broadcastClassroomRooms(room.classroomCode);
    });

    on("join_room", ({ code, playerName }) => {

      const normalizedCode = code.trim().toUpperCase();
      const normalizedName = normalizePlayerName(playerName);

      if (!normalizedName) {
        emitError(socket, "invalid_name", "Digite um nome com pelo menos 2 letras.");
        return;
      }

      const room = roomStore.getRoom(normalizedCode);
      if (!room) {
        emitError(socket, "room_not_found", "Sala não encontrada.");
        return;
      }

      if (room.status !== "waiting") {
        emitError(socket, "room_not_joinable", "Essa sala já começou.");
        return;
      }

      if (room.players[JOINER_SEAT] !== null) {
        emitError(socket, "room_full", "Essa sala já está cheia.");
        return;
      }

      leaveAnyExistingRoom(socket);
      if (room.waitingTimeout) {
        clearTimeout(room.waitingTimeout);
        room.waitingTimeout = null;
      }

      room.players[JOINER_SEAT] = {
        socketId: playerChannel(socket),
        seat: JOINER_SEAT,
        name: normalizedName,
        connected: true,
      };
      room.status = room.state.status === "ended" ? "ended" : "playing";
      room.updatedAt = Date.now();
      room.rematchVotes.clear();

      socket.join(room.code);
      socket.emit("room_joined", {
        code: room.code,
        seat: JOINER_SEAT,
        state: room.state,
        players: serializePlayers(room),
      });
      io.to(room.code).emit("room_ready", {
        code: room.code,
        state: room.state,
        players: serializePlayers(room),
      });
      broadcastClassroomRooms(room.classroomCode);
    });

    on("create_classroom", (payload) => {
      const requestId = payload?.requestId;
      try {
        socket.emit("classroom_created", {
          requestId,
          classroom: classroomStore.createClassroom(),
        });
      } catch {
        socket.emit("classroom_create_failed", {
          requestId,
          code: "server_error",
          message: "Não foi possível criar a turma. Tente novamente.",
        });
      }
    });

    on("list_managed_classrooms", ({ managementTokens }) => {
      socket.emit("managed_classrooms", {
        classrooms: classroomStore.getManagedClassrooms(managementTokens),
      });
    });

    on("delete_classroom", ({ code, managementToken }) => {
      const normalizedCode = normalizeClassroomCode(code);
      const classroom = normalizedCode
        ? classroomStore.getClassroom(normalizedCode)
        : undefined;

      if (!classroom || classroom.managementToken !== managementToken) {
        emitError(socket, "unauthorized", "Não foi possível excluir essa turma.");
        return;
      }

      classroomStore.deleteClassroom(classroom.code);
      socket.emit("classroom_deleted", { code: classroom.code });
    });

    on("watch_classroom", ({ code, managementToken }) => {
      const normalizedCode = normalizeClassroomCode(code);
      const classroom = normalizedCode
        ? classroomStore.getClassroom(normalizedCode)
        : undefined;

      if (!classroom || classroom.managementToken !== managementToken) {
        emitError(socket, "unauthorized", "Não foi possível acompanhar essa turma.");
        return;
      }

      socket.join(getClassroomMonitorChannel(classroom.code));
      socket.emit("classroom_monitor_updated", {
        classroomCode: classroom.code,
        rooms: classroomMonitor.getRooms(classroom.code),
      });
    });

    on("unwatch_classroom", ({ code, managementToken }) => {
      const normalizedCode = normalizeClassroomCode(code);
      const classroom = normalizedCode
        ? classroomStore.getClassroom(normalizedCode)
        : undefined;

      if (classroom?.managementToken === managementToken) {
        socket.leave(getClassroomMonitorChannel(classroom.code));
      }
    });

    registerClassroomBrowserHandlers({
      on,
      socket,
      classroomStore,
      getOpenClassroomRooms,
    });

    on("submit_move", ({ code, intent }) => {
      const room = roomStore.getRoom(code.trim().toUpperCase());
      if (!room) {
        emitError(socket, "room_not_found", "Sala não encontrada.");
        return;
      }

      const player = getPlayerBySocketId(room, playerChannel(socket));
      if (!player) {
        emitError(socket, "unauthorized", "Você não pertence a esta sala.");
        return;
      }

      if (room.state.currentPlayer !== player.seat) {
        emitError(socket, "not_your_turn", "Ainda não é a sua vez.");
        return;
      }

      const action = resolveMultiplayerMove(room.state, intent, player.seat);
      if (!action) {
        emitError(socket, "illegal_move", "Movimento inválido.");
        return;
      }

      const result = applyMultiplayerMove(room.state, action);
      if (!result.ok) {
        emitError(socket, "illegal_move", "Movimento inválido.");
        return;
      }

      room.state = result.state;
      room.status = result.state.status === "ended" ? "ended" : "playing";
      room.updatedAt = Date.now();
      room.rematchVotes.clear();

      io.to(room.code).emit("state_updated", {
        code: room.code,
        state: room.state,
        events: result.events,
      });
      classroomMonitor.notifyClassroomChanged(room.classroomCode);
    });

    on("request_rematch", ({ code }) => {
      const room = roomStore.getRoom(code.trim().toUpperCase());
      if (!room) {
        emitError(socket, "room_not_found", "Sala não encontrada.");
        return;
      }

      const player = getPlayerBySocketId(room, playerChannel(socket));
      if (!player) {
        emitError(socket, "unauthorized", "Você não pertence a esta sala.");
        return;
      }

      if (room.state.status !== "ended") {
        emitError(socket, "room_not_joinable", "A revanche só pode começar ao final da partida.");
        return;
      }

      if (room.players.some((registeredPlayer) => registeredPlayer === null || !registeredPlayer.connected)) {
        emitError(socket, "room_not_joinable", "A sala precisa de dois jogadores para a revanche.");
        return;
      }

      if (room.rematchVotes.has(player.seat)) {
        return;
      }

      room.rematchVotes.add(player.seat);
      room.updatedAt = Date.now();
      io.to(room.code).emit("rematch_requested", {
        code: room.code,
        requestedBy: player.seat,
      });

      if (room.rematchVotes.size < 2) {
        return;
      }

      room.state = createMultiplayerInitialState();
      room.status = "playing";
      room.rematchVotes.clear();
      room.updatedAt = Date.now();

      io.to(room.code).emit("rematch_started", {
        code: room.code,
        state: room.state,
      });
      classroomMonitor.notifyClassroomChanged(room.classroomCode);
    });

    on("leave_room", ({ code }) => {
      const room = roomStore.getRoom(code.trim().toUpperCase());
      if (!room) {
        return;
      }

      handlePlayerExit(room, playerChannel(socket), "leave_room");
    });

    on("disconnect", () => {
      const room = roomStore.findRoomBySocketId(playerChannel(socket));
      if (!room) {
        return;
      }

      handlePlayerExit(room, playerChannel(socket), "leave_room");
    });
  });

function serializePlayers(room: CrownChaseRoom): RoomPlayerInfo[] {
  return room.players
    .filter((player): player is RoomPlayer => player !== null)
    .map((player) => ({
      seat: player.seat,
      name: player.name,
      connected: player.connected,
    }));
}

}
