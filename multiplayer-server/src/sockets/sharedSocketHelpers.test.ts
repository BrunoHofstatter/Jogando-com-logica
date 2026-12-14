import { describe, expect, it, vi } from "vitest";
import { createClassroomStore } from "../classrooms/classroomStore.ts";
import { createRoomStore } from "../rooms/roomStore.ts";
import {
  CREATOR_SEAT,
  DISCONNECT_GRACE_MS,
  JOINER_SEAT,
  WAITING_ROOM_TTL_MS,
} from "../rooms/roomTypes.ts";
import {
  broadcastClassroomRooms,
  createTwoPlayerRoomHelpers,
  emitError,
  getClassroomChannel,
  normalizeClassroomCode,
  normalizePlayerName,
  registerClassroomBrowserHandlers,
  type TwoPlayerClassroomRoom,
} from "./sharedSocketHelpers.ts";

describe("sharedSocketHelpers", () => {
  it("normalizes player names (trim, max 20 chars, min 2 chars)", () => {
    expect(normalizePlayerName("   ")).toBeNull();
    expect(normalizePlayerName("A")).toBeNull();
    expect(normalizePlayerName("  Ana  ")).toBe("Ana");
    expect(normalizePlayerName("1234567890123456789012345")).toBe("12345678901234567890");
  });

  it("normalizes classroom codes and builds classroom channel names", () => {
    expect(normalizeClassroomCode(" abcd ")).toBe("ABCD");
    expect(normalizeClassroomCode("I0LO")).toBeNull();
    expect(normalizeClassroomCode("ABC")).toBeNull();
    expect(normalizeClassroomCode("ABCDE")).toBeNull();
    expect(getClassroomChannel("ABCD")).toBe("classroom:ABCD");
  });

  it("emits multiplayer_error and broadcasts classroom room updates only when classroomCode is present", () => {
    const socket = { emit: vi.fn() };
    emitError(socket, "invalid_name", "Nome inválido.");
    expect(socket.emit).toHaveBeenCalledWith("multiplayer_error", {
      code: "invalid_name",
      message: "Nome inválido.",
    });

    const emit = vi.fn();
    const io = { to: vi.fn(() => ({ emit })) };
    const monitor = {
      registerProvider: vi.fn(),
      getRooms: vi.fn(() => []),
      notifyClassroomChanged: vi.fn(),
    };

    broadcastClassroomRooms(io, monitor, null, () => []);
    expect(io.to).not.toHaveBeenCalled();
    expect(monitor.notifyClassroomChanged).not.toHaveBeenCalled();

    const openRooms = [{ code: "EFGH", hostName: "Ana" }];
    broadcastClassroomRooms(io, monitor, "ABCD", () => openRooms);
    expect(io.to).toHaveBeenCalledWith("classroom:ABCD");
    expect(emit).toHaveBeenCalledWith("classroom_rooms_updated", {
      classroomCode: "ABCD",
      openRooms,
    });
    expect(monitor.notifyClassroomChanged).toHaveBeenCalledWith("ABCD");
  });

  it("registers classroom browser handlers respecting joinChannelOnList and invalid codes", () => {
    const classroomStore = createClassroomStore(() => {});
    try {
      const classroom = classroomStore.createClassroom();
      const handlers = new Map<string, (payload: unknown) => void>();
      const on = (event: string, listener: (payload: never) => void) => {
        handlers.set(event, listener as (payload: unknown) => void);
      };
      const socket = { join: vi.fn(), leave: vi.fn(), emit: vi.fn() };

      registerClassroomBrowserHandlers({
        on,
        socket,
        classroomStore,
        getOpenClassroomRooms: () => [{ code: "ROOM", hostName: "Ana" }],
        joinChannelOnList: false,
      });

      handlers.get("list_open_rooms")?.({ classroomCode: classroom.code });
      expect(socket.join).not.toHaveBeenCalled();
      expect(socket.emit).toHaveBeenCalledWith("classroom_rooms_updated", {
        classroomCode: classroom.code,
        openRooms: [{ code: "ROOM", hostName: "Ana" }],
      });

      // Re-register with joinChannelOnList: true (BombGame behavior)
      const bombHandlers = new Map<string, (payload: unknown) => void>();
      const bombSocket = { join: vi.fn(), leave: vi.fn(), emit: vi.fn() };
      registerClassroomBrowserHandlers({
        on: (event: string, listener: (payload: never) => void) => {
          bombHandlers.set(event, listener as (payload: unknown) => void);
        },
        socket: bombSocket,
        classroomStore,
        getOpenClassroomRooms: () => [],
        joinChannelOnList: true,
      });

      bombHandlers.get("list_open_rooms")?.({ classroomCode: classroom.code });
      expect(bombSocket.join).toHaveBeenCalledWith(getClassroomChannel(classroom.code));

      bombHandlers.get("join_classroom")?.({ code: "0000" });
      expect(bombSocket.emit).toHaveBeenCalledWith("multiplayer_error", {
        code: "classroom_not_found",
        message: "Turma não encontrada.",
      });
    } finally {
      classroomStore.dispose();
    }
  });

  it("manages 2-player open room sorting, waiting-room TTL expiry, and disconnect grace expiry", () => {
    vi.useFakeTimers();
    try {
      const emitted: Array<{ target: string; event: string; payload: unknown }> = [];
      const io = {
        to: (target: string) => ({
          emit: (event: string, payload: unknown) => {
            emitted.push({ target, event, payload });
            return true;
          },
        }),
      };
      const monitor = {
        registerProvider: vi.fn(),
        getRooms: vi.fn(() => []),
        notifyClassroomChanged: vi.fn(),
      };
      const roomStore = createRoomStore<TwoPlayerClassroomRoom<null>>();
      const helpers = createTwoPlayerRoomHelpers({ io, roomStore, classroomMonitor: monitor });

      const makeRoom = (
        code: string,
        hostName: string,
        status: "waiting" | "playing",
        withGuest = false,
      ): TwoPlayerClassroomRoom<null> => ({
        code,
        state: null,
        status,
        players: [
          withGuest ? { socketId: `${code}-guest`, seat: JOINER_SEAT, name: "Guest", connected: true } : null,
          { socketId: `${code}-host`, seat: CREATOR_SEAT, name: hostName, connected: true },
        ],
        createdAt: 0,
        updatedAt: 0,
        rematchVotes: new Set(),
        waitingTimeout: null,
        closeTimeout: null,
        visibility: "classroom",
        classroomCode: "ABCD",
      });

      const roomB = makeRoom("BBBB", "Bruno", "waiting");
      const roomA = makeRoom("AAAA", "Ana", "waiting");
      const roomPlaying = makeRoom("CCCC", "Caio", "playing", true);
      roomStore.setRoom(roomB);
      roomStore.setRoom(roomA);
      roomStore.setRoom(roomPlaying);

      // Only waiting rooms appear, sorted by hostName
      expect(helpers.getOpenClassroomRooms("ABCD")).toEqual([
        { code: "AAAA", hostName: "Ana" },
        { code: "BBBB", hostName: "Bruno" },
      ]);

      // Waiting room TTL expiry closes room and notifies connected host
      helpers.scheduleWaitingRoomExpiry(roomA);
      vi.advanceTimersByTime(WAITING_ROOM_TTL_MS);
      expect(roomStore.getRoom("AAAA")).toBeUndefined();
      expect(emitted).toContainEqual(
        expect.objectContaining({
          target: "AAAA-host",
          event: "room_closed",
          payload: expect.objectContaining({ code: "AAAA", reason: "room_expired" }),
        }),
      );

      // Disconnect grace timeout notifies remaining player and deletes room after DISCONNECT_GRACE_MS
      helpers.handlePlayerExit(roomPlaying, "CCCC-guest", "disconnect");
      expect(roomStore.getRoom("CCCC")).toBeDefined();
      expect(emitted).toContainEqual(
        expect.objectContaining({
          target: "CCCC-host",
          event: "opponent_left",
          payload: expect.objectContaining({ code: "CCCC", reason: "disconnect" }),
        }),
      );

      vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
      expect(roomStore.getRoom("CCCC")).toBeUndefined();
      expect(emitted).toContainEqual(
        expect.objectContaining({
          target: "CCCC-host",
          event: "room_closed",
          payload: expect.objectContaining({ code: "CCCC", reason: "opponent_left" }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

