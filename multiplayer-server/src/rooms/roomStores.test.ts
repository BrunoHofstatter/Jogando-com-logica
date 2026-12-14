import { describe, expect, it, vi } from "vitest";
import { CLASSROOM_TTL_MS, createClassroomStore } from "../classrooms/classroomStore.ts";
import { isSafeGeneratedCode } from "./codeSafety.ts";
import { generateRoomCode } from "./roomCode.ts";
import { createRoomStore } from "./roomStore.ts";
import { ROOM_CODE_LENGTH } from "./roomTypes.ts";

describe("codeSafety", () => {
  it("rejects direct unsafe fragments regardless of casing", () => {
    expect(isSafeGeneratedCode("PUTA")).toBe(false);
    expect(isSafeGeneratedCode("foda")).toBe(false);
    expect(isSafeGeneratedCode("ACUB")).toBe(false);
    expect(isSafeGeneratedCode("XKKK")).toBe(false);
  });

  it("rejects leetspeak variants and allows safe codes", () => {
    expect(isSafeGeneratedCode("P4UX")).toBe(false); // 4 -> A => PAUX
    expect(isSafeGeneratedCode("F0D4")).toBe(false); // 0 -> O, 4 -> A => FODA
    expect(isSafeGeneratedCode("M3RD")).toBe(false); // 3 -> E => MERD
    expect(isSafeGeneratedCode("8057")).toBe(false); // 8->B, 0->O, 5->S, 7->T => BOST
    expect(isSafeGeneratedCode("P1CA")).toBe(false); // 1 -> I => PICA

    expect(isSafeGeneratedCode("ABCD")).toBe(true);
    expect(isSafeGeneratedCode("GH29")).toBe(true);
    expect(isSafeGeneratedCode("MNPR")).toBe(true);
  });
});

describe("roomCode", () => {
  it("generates codes of ROOM_CODE_LENGTH using only unambiguous characters", () => {
    const allowed = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/;
    const existing = new Set<string>();

    for (let i = 0; i < 40; i += 1) {
      const code = generateRoomCode(existing);
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect(code).toMatch(allowed);
      expect(isSafeGeneratedCode(code)).toBe(true);
      existing.add(code);
    }
  });

  it("retries when a candidate collides with existingCodes or fails codeSafety", () => {
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    // "CUAB" (unsafe: contains "CU"), then "ABCD" (collides with existing), then "EFGH" (accepted)
    const sequence = [..."CUAB", ..."ABCD", ..."EFGH"].map((ch) => alphabet.indexOf(ch));
    let cursor = 0;
    const randomSpy = vi
      .spyOn(Math, "random")
      .mockImplementation(() => (sequence[cursor++] + 0.01) / alphabet.length);

    try {
      const code = generateRoomCode(new Set(["ABCD"]));
      expect(code).toBe("EFGH");
      expect(cursor).toBe(12);
    } finally {
      randomSpy.mockRestore();
    }
  });
});

describe("roomStore", () => {
  it("tracks rooms, finds by socketId across sparse seats, and cleans up timers on deleteRoom", () => {
    vi.useFakeTimers();
    try {
      const onDelete = vi.fn();
      const waitingCb = vi.fn();
      const closeCb = vi.fn();
      const store = createRoomStore(onDelete);

      const room = {
        code: "EFGH",
        players: [null, { socketId: "host-channel" }],
        waitingTimeout: setTimeout(waitingCb, 5_000) as unknown as NodeJS.Timeout,
        closeTimeout: setTimeout(closeCb, 5_000) as unknown as NodeJS.Timeout,
      };

      store.setRoom(room);
      expect(store.getRoom("EFGH")).toBe(room);
      expect(store.getRooms().size).toBe(1);
      expect(store.findRoomBySocketId("host-channel")).toBe(room);
      expect(store.findRoomBySocketId("missing")).toBeUndefined();

      store.deleteRoom("NONE");
      expect(onDelete).not.toHaveBeenCalled();

      store.deleteRoom("EFGH");
      expect(store.getRoom("EFGH")).toBeUndefined();
      expect(store.findRoomBySocketId("host-channel")).toBeUndefined();
      expect(onDelete).toHaveBeenCalledTimes(1);
      expect(onDelete).toHaveBeenCalledWith(room);

      vi.advanceTimersByTime(10_000);
      expect(waitingCb).not.toHaveBeenCalled();
      expect(closeCb).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("classroomStore", () => {
  it("creates safe temporary classrooms, filters/sorts managed classrooms, handles manual delete and TTL expiry", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    try {
      const onDelete = vi.fn();
      const store = createClassroomStore(onDelete);

      const first = store.createClassroom();
      expect(first.code).toMatch(/^[A-HJ-KM-NP-Z]{4}$/);
      expect(isSafeGeneratedCode(first.code)).toBe(true);
      expect(first.managementToken.length).toBeGreaterThan(0);
      expect(first.expiresAt).toBe(Date.now() + CLASSROOM_TTL_MS);
      expect(store.getClassroom(first.code)).toEqual(first);

      vi.advanceTimersByTime(1_000);
      const second = store.createClassroom();
      expect(second.code).not.toBe(first.code);

      // getManagedClassrooms filters to matching tokens and sorts ascending by expiresAt
      expect(
        store.getManagedClassrooms([second.managementToken, "unknown", first.managementToken]),
      ).toEqual([first, second]);

      // Manual delete clears timer and triggers onDelete once
      expect(store.deleteClassroom("0000")).toBe(false);
      expect(store.deleteClassroom(first.code)).toBe(true);
      expect(store.getClassroom(first.code)).toBeUndefined();
      expect(onDelete).toHaveBeenCalledTimes(1);
      expect(onDelete).toHaveBeenCalledWith(first.code);

      // Automatic TTL expiry deletes second classroom and invokes onDelete
      vi.advanceTimersByTime(CLASSROOM_TTL_MS);
      expect(store.getClassroom(second.code)).toBeUndefined();
      expect(onDelete).toHaveBeenCalledTimes(2);
      expect(onDelete).toHaveBeenLastCalledWith(second.code);

      // dispose() clears remaining classrooms without invoking onDelete
      const third = store.createClassroom();
      store.dispose();
      expect(store.getClassroom(third.code)).toBeUndefined();
      vi.advanceTimersByTime(CLASSROOM_TTL_MS + 1000);
      expect(onDelete).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
