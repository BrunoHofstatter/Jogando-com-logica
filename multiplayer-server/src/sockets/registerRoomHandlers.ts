import { configureReliability, disposeRoom, playerChannel, safeHandlers } from "./reliability.ts";
import type { Namespace, Socket } from "socket.io";

import type {
  ClassroomCode,
  CrownChaseClientToServerEvents,
  CrownChaseServerToClientEvents,
  MultiplayerErrorCode,
  OpenRoomSummary,
  RoomPlayerInfo,
} from "../../../src/CrownChase/Logic/multiplayer/protocol.ts";
import type { CrownChaseState, PlayerId } from "../../../src/CrownChase/Logic/v2/index.ts";
import {
  applyMultiplayerMove,
  createMultiplayerInitialState,
  resolveMultiplayerMove,
} from "../crownChase/crownChaseAdapter.ts";
import { generateRoomCode } from "../rooms/roomCode.ts";
import { createRoomStore } from "../rooms/roomStore.ts";
import {
  CREATOR_SEAT,
  DISCONNECT_GRACE_MS,
  JOINER_SEAT,
  WAITING_ROOM_TTL_MS,
  type MultiplayerRoom,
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

type CrownChaseSocket = Socket<
  CrownChaseClientToServerEvents,
  CrownChaseServerToClientEvents
>;

type CrownChaseRoom = MultiplayerRoom<CrownChaseState> & {
  visibility: "private" | "classroom";
  classroomCode: ClassroomCode | null;
};


export function registerRoomHandlers(
  io: CrownChaseNamespace,
  classroomStore: ClassroomStore,
  classroomMonitor: ClassroomMonitor,
  disconnectGraceMs = 30_000,
): void {
  const roomStore = createRoomStore<CrownChaseRoom>((room) => disposeRoom(io, room));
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
    broadcastClassroomRooms(io, classroomMonitor, room.classroomCode);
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

      leaveAnyExistingRoom(io, classroomMonitor, socket, "leave_room");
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
      scheduleWaitingRoomExpiry(io, classroomMonitor, room);
      roomStore.setRoom(room);

      socket.join(roomCode);
      socket.emit("room_created", {
        code: roomCode,
        seat: CREATOR_SEAT,
        state: room.state,
        players: serializePlayers(room),
      });
      broadcastClassroomRooms(io, classroomMonitor, room.classroomCode);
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

      leaveAnyExistingRoom(io, classroomMonitor, socket, "leave_room");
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
      broadcastClassroomRooms(io, classroomMonitor, room.classroomCode);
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

    on("join_classroom", ({ code }) => {
      const normalizedCode = normalizeClassroomCode(code);
      const classroom = normalizedCode ? classroomStore.getClassroom(normalizedCode) : undefined;
      if (!normalizedCode || !classroom) {
        emitError(socket, "classroom_not_found", "Turma não encontrada.");
        return;
      }

      socket.join(getClassroomChannel(normalizedCode));
      socket.emit("classroom_joined", {
        classroomCode: normalizedCode,
        expiresAt: classroom.expiresAt,
        openRooms: getOpenClassroomRooms(normalizedCode),
      });
    });

    on("leave_classroom", ({ code }) => {
      const normalizedCode = normalizeClassroomCode(code);
      if (normalizedCode) {
        socket.leave(getClassroomChannel(normalizedCode));
      }
    });

    on("list_open_rooms", ({ classroomCode }) => {
      const normalizedCode = normalizeClassroomCode(classroomCode);
      const classroom = normalizedCode ? classroomStore.getClassroom(normalizedCode) : undefined;
      if (!normalizedCode || !classroom) {
        emitError(socket, "classroom_not_found", "Turma não encontrada.");
        return;
      }

      socket.emit("classroom_rooms_updated", {
        classroomCode: normalizedCode,
        openRooms: getOpenClassroomRooms(normalizedCode),
      });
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

      handlePlayerExit(io, classroomMonitor, room, playerChannel(socket), "leave_room");
    });

    on("disconnect", () => {
      const room = roomStore.findRoomBySocketId(playerChannel(socket));
      if (!room) {
        return;
      }

      handlePlayerExit(io, classroomMonitor, room, playerChannel(socket), "leave_room");
    });
  });

function handlePlayerExit(
  io: CrownChaseNamespace,
  classroomMonitor: ClassroomMonitor,
  room: CrownChaseRoom,
  socketId: string,
  reason: "disconnect" | "leave_room",
): void {
  const player = getPlayerBySocketId(room, socketId);
  if (!player) {
    return;
  }

  if (room.waitingTimeout) {
    clearTimeout(room.waitingTimeout);
    room.waitingTimeout = null;
  }

  if (reason === "leave_room") {
    closeRoomImmediately(io, classroomMonitor, room, player.seat, "O outro jogador saiu da sala.");
    return;
  }

  player.connected = false;
  room.updatedAt = Date.now();

  const remainingPlayer = room.players.find(
    (registeredPlayer) => registeredPlayer !== null && registeredPlayer.socketId !== socketId,
  );

  if (!remainingPlayer) {
    roomStore.deleteRoom(room.code);
    broadcastClassroomRooms(io, classroomMonitor, room.classroomCode);
    return;
  }

  io.to(remainingPlayer.socketId).emit("opponent_left", {
    code: room.code,
    seat: player.seat,
    reason: "disconnect",
    message: "O outro jogador desconectou. A sala será encerrada em instantes.",
  });

  if (room.closeTimeout) {
    clearTimeout(room.closeTimeout);
  }

  room.closeTimeout = setTimeout(() => {
    const latestRoom = roomStore.getRoom(room.code);
    if (!latestRoom) {
      return;
    }

    io.to(remainingPlayer.socketId).emit("room_closed", {
      code: latestRoom.code,
      reason: "opponent_left",
      message: "A sala foi encerrada porque o outro jogador não voltou.",
    });
    roomStore.deleteRoom(latestRoom.code);
    broadcastClassroomRooms(io, classroomMonitor, latestRoom.classroomCode);
  }, DISCONNECT_GRACE_MS);
}

function closeRoomImmediately(
  io: CrownChaseNamespace,
  classroomMonitor: ClassroomMonitor,
  room: CrownChaseRoom,
  leavingSeat: PlayerId,
  message: string,
): void {
  const remainingPlayer = room.players.find(
    (player) => player !== null && player.seat !== leavingSeat,
  );

  if (remainingPlayer) {
    io.to(remainingPlayer.socketId).emit("opponent_left", {
      code: room.code,
      seat: leavingSeat,
      reason: "leave_room",
      message,
    });

    io.to(remainingPlayer.socketId).emit("room_closed", {
      code: room.code,
      reason: room.status === "waiting" ? "waiting_host_left" : "opponent_left",
      message,
    });
  }

  roomStore.deleteRoom(room.code);
  broadcastClassroomRooms(io, classroomMonitor, room.classroomCode);
}

function scheduleWaitingRoomExpiry(
  io: CrownChaseNamespace,
  classroomMonitor: ClassroomMonitor,
  room: CrownChaseRoom,
): void {
  if (room.waitingTimeout) {
    clearTimeout(room.waitingTimeout);
  }

  room.waitingTimeout = setTimeout(() => {
    const latestRoom = roomStore.getRoom(room.code);
    if (!latestRoom) {
      return;
    }

    const host = latestRoom.players[CREATOR_SEAT];
    if (host?.connected) {
      io.to(host.socketId).emit("room_closed", {
        code: latestRoom.code,
        reason: "room_expired",
        message: "A sala expirou porque ninguém entrou a tempo.",
      });
    }

    roomStore.deleteRoom(latestRoom.code);
    broadcastClassroomRooms(io, classroomMonitor, latestRoom.classroomCode);
  }, WAITING_ROOM_TTL_MS);
}

function leaveAnyExistingRoom(
  io: CrownChaseNamespace,
  classroomMonitor: ClassroomMonitor,
  socket: CrownChaseSocket,
  reason: "leave_room",
): void {
  const currentRoom = roomStore.findRoomBySocketId(playerChannel(socket));
  if (!currentRoom) {
    return;
  }

  handlePlayerExit(io, classroomMonitor, currentRoom, playerChannel(socket), reason);
}

function getPlayerBySocketId(
  room: CrownChaseRoom,
  socketId: string,
): RoomPlayer | null {
  return room.players.find((player) => player?.socketId === socketId) ?? null;
}

function serializePlayers(room: CrownChaseRoom): RoomPlayerInfo[] {
  return room.players
    .filter((player): player is RoomPlayer => player !== null)
    .map((player) => ({
      seat: player.seat,
      name: player.name,
      connected: player.connected,
    }));
}

function normalizePlayerName(playerName: string): string | null {
  const normalizedName = playerName.trim().slice(0, 20);
  return normalizedName.length >= 2 ? normalizedName : null;
}

function normalizeClassroomCode(code: string): ClassroomCode | null {
  const normalizedCode = code.trim().toUpperCase();
  return /^[A-HJ-KM-NP-Z]{4}$/.test(normalizedCode) ? normalizedCode : null;
}

function getClassroomChannel(classroomCode: ClassroomCode): string {
  return `classroom:${classroomCode}`;
}

function getOpenClassroomRooms(classroomCode: ClassroomCode): OpenRoomSummary[] {
  return [...roomStore.getRooms().values()]
    .filter((room) =>
      room.visibility === "classroom"
      && room.classroomCode === classroomCode
      && room.status === "waiting"
      && room.players[CREATOR_SEAT]?.connected,
    )
    .map((room) => ({
      code: room.code,
      hostName: room.players[CREATOR_SEAT]?.name ?? "",
    }))
    .sort((left, right) => left.hostName.localeCompare(right.hostName));
}

function broadcastClassroomRooms(
  io: CrownChaseNamespace,
  classroomMonitor: ClassroomMonitor,
  classroomCode: ClassroomCode | null,
): void {
  if (!classroomCode) {
    return;
  }

  io.to(getClassroomChannel(classroomCode)).emit("classroom_rooms_updated", {
    classroomCode,
    openRooms: getOpenClassroomRooms(classroomCode),
  });
  classroomMonitor.notifyClassroomChanged(classroomCode);
}

function emitError(
  socket: CrownChaseSocket,
  code: MultiplayerErrorCode,
  message: string,
): void {
  socket.emit("multiplayer_error", { code, message });
}

}
