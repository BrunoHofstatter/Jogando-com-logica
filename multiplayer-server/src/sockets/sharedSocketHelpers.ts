import type { ClassroomCode, OpenRoomSummary } from "../../../src/CrownChase/Logic/multiplayer/protocol.ts";
import type { ClassroomMonitor } from "../classrooms/classroomMonitor.ts";
import type { ClassroomStore } from "../classrooms/classroomStore.ts";
import type { createRoomStore } from "../rooms/roomStore.ts";
import {
  CREATOR_SEAT,
  DISCONNECT_GRACE_MS,
  WAITING_ROOM_TTL_MS,
  type MultiplayerRoom,
  type RoomPlayer,
  type RoomSeat,
} from "../rooms/roomTypes.ts";
import { playerChannel } from "./reliability.ts";
import type { Socket } from "socket.io";

export type TwoPlayerClassroomRoom<TState> = MultiplayerRoom<TState> & {
  visibility: "private" | "classroom";
  classroomCode: ClassroomCode | null;
};

type ErrorSocket<TCode extends string> = {
  emit(event: "multiplayer_error", payload: { code: TCode; message: string }): unknown;
};

type ClassroomRoomsNamespace<TOpenRoom> = {
  to(room: string): {
    emit(
      event: "classroom_rooms_updated",
      payload: { classroomCode: ClassroomCode; openRooms: TOpenRoom[] },
    ): unknown;
  };
};

type TwoPlayerExitNamespace<TOpenRoom> = {
  to(room: string): {
    emit(
      event: "classroom_rooms_updated",
      payload: { classroomCode: ClassroomCode; openRooms: TOpenRoom[] },
    ): unknown;
    emit(
      event: "opponent_left",
      payload: {
        code: string;
        seat: RoomSeat;
        reason: "disconnect" | "leave_room";
        message: string;
      },
    ): unknown;
    emit(
      event: "room_closed",
      payload: {
        code: string;
        reason: "waiting_host_left" | "opponent_left" | "room_expired";
        message: string;
      },
    ): unknown;
  };
};

type ClassroomBrowserSocket<TOpenRoom> = {
  join(room: string): unknown;
  leave(room: string): unknown;
  emit(
    event: "multiplayer_error",
    payload: { code: "classroom_not_found"; message: string },
  ): unknown;
  emit(
    event: "classroom_joined",
    payload: { classroomCode: ClassroomCode; expiresAt: number; openRooms: TOpenRoom[] },
  ): unknown;
  emit(
    event: "classroom_rooms_updated",
    payload: { classroomCode: ClassroomCode; openRooms: TOpenRoom[] },
  ): unknown;
};

type ClassroomBrowserRegistrar = {
  (event: "join_classroom", listener: (payload: { code: ClassroomCode }) => void): unknown;
  (event: "leave_classroom", listener: (payload: { code: ClassroomCode }) => void): unknown;
  (event: "list_open_rooms", listener: (payload: { classroomCode: ClassroomCode }) => void): unknown;
};

export function normalizePlayerName(playerName: string): string | null {
  const normalizedName = playerName.trim().slice(0, 20);
  return normalizedName.length >= 2 ? normalizedName : null;
}

export function normalizeClassroomCode(code: string): ClassroomCode | null {
  const normalizedCode = code.trim().toUpperCase();
  return /^[A-HJ-KM-NP-Z]{4}$/.test(normalizedCode) ? normalizedCode : null;
}

export function getClassroomChannel(classroomCode: ClassroomCode): string {
  return `classroom:${classroomCode}`;
}

export function emitError<TCode extends string>(
  socket: ErrorSocket<TCode>,
  code: TCode,
  message: string,
): void {
  socket.emit("multiplayer_error", { code, message });
}

export function broadcastClassroomRooms<TOpenRoom>(
  io: ClassroomRoomsNamespace<TOpenRoom>,
  classroomMonitor: ClassroomMonitor,
  classroomCode: ClassroomCode | null,
  getOpenRooms: (code: ClassroomCode) => TOpenRoom[],
): void {
  if (!classroomCode) {
    return;
  }

  io.to(getClassroomChannel(classroomCode)).emit("classroom_rooms_updated", {
    classroomCode,
    openRooms: getOpenRooms(classroomCode),
  });
  classroomMonitor.notifyClassroomChanged(classroomCode);
}

export function leaveAnyExistingRoom<TRoom>(
  findRoomBySocketId: (socketId: string) => TRoom | undefined,
  socket: Socket,
  onExit: (room: TRoom, socketId: string) => void,
): void {
  const channel = playerChannel(socket);
  const currentRoom = findRoomBySocketId(channel);
  if (!currentRoom) {
    return;
  }

  onExit(currentRoom, channel);
}

export function registerClassroomBrowserHandlers<TOpenRoom>(options: {
  on: ClassroomBrowserRegistrar;
  socket: ClassroomBrowserSocket<TOpenRoom>;
  classroomStore: ClassroomStore;
  getOpenClassroomRooms: (classroomCode: ClassroomCode) => TOpenRoom[];
  joinChannelOnList?: boolean;
}): void {
  const { on, socket, classroomStore, getOpenClassroomRooms, joinChannelOnList = false } = options;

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

    if (joinChannelOnList) {
      socket.join(getClassroomChannel(normalizedCode));
    }

    socket.emit("classroom_rooms_updated", {
      classroomCode: normalizedCode,
      openRooms: getOpenClassroomRooms(normalizedCode),
    });
  });
}

export function createTwoPlayerRoomHelpers<
  TRoom extends TwoPlayerClassroomRoom<unknown>,
>(options: {
  io: TwoPlayerExitNamespace<OpenRoomSummary>;
  roomStore: ReturnType<typeof createRoomStore<TRoom>>;
  classroomMonitor: ClassroomMonitor;
}) {
  const { io, roomStore, classroomMonitor } = options;

  const getPlayerBySocketId = (room: TRoom, socketId: string): RoomPlayer | null =>
    room.players.find((player) => player?.socketId === socketId) ?? null;

  const getOpenClassroomRooms = (classroomCode: ClassroomCode): OpenRoomSummary[] =>
    [...roomStore.getRooms().values()]
      .filter(
        (room) =>
          room.visibility === "classroom" &&
          room.classroomCode === classroomCode &&
          room.status === "waiting" &&
          room.players[CREATOR_SEAT]?.connected,
      )
      .map((room) => ({
        code: room.code,
        hostName: room.players[CREATOR_SEAT]?.name ?? "",
      }))
      .sort((left, right) => left.hostName.localeCompare(right.hostName));

  const broadcastRooms = (classroomCode: ClassroomCode | null): void => {
    broadcastClassroomRooms(io, classroomMonitor, classroomCode, getOpenClassroomRooms);
  };

  const closeRoomImmediately = (room: TRoom, leavingSeat: RoomSeat, message: string): void => {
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
    broadcastRooms(room.classroomCode);
  };

  const handlePlayerExit = (
    room: TRoom,
    socketId: string,
    reason: "disconnect" | "leave_room",
  ): void => {
    const player = getPlayerBySocketId(room, socketId);
    if (!player) {
      return;
    }

    if (room.waitingTimeout) {
      clearTimeout(room.waitingTimeout);
      room.waitingTimeout = null;
    }

    if (reason === "leave_room") {
      closeRoomImmediately(room, player.seat, "O outro jogador saiu da sala.");
      return;
    }

    player.connected = false;
    room.updatedAt = Date.now();

    const remainingPlayer = room.players.find(
      (registeredPlayer) => registeredPlayer !== null && registeredPlayer.socketId !== socketId,
    );

    if (!remainingPlayer) {
      roomStore.deleteRoom(room.code);
      broadcastRooms(room.classroomCode);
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
      broadcastRooms(latestRoom.classroomCode);
    }, DISCONNECT_GRACE_MS);
  };

  const scheduleWaitingRoomExpiry = (room: TRoom): void => {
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
      broadcastRooms(latestRoom.classroomCode);
    }, WAITING_ROOM_TTL_MS);
  };

  const leaveExistingRoom = (socket: Socket): void => {
    leaveAnyExistingRoom(roomStore.findRoomBySocketId, socket, (room, channel) => {
      handlePlayerExit(room, channel, "leave_room");
    });
  };

  return {
    getPlayerBySocketId,
    getOpenClassroomRooms,
    broadcastClassroomRooms: broadcastRooms,
    closeRoomImmediately,
    handlePlayerExit,
    scheduleWaitingRoomExpiry,
    leaveAnyExistingRoom: leaveExistingRoom,
  };
}
