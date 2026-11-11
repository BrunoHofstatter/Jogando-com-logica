import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => {
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const socket = {
    connected: false,
    auth: {} as object,
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => { handlers.set(event, [...(handlers.get(event) ?? []), fn]); }),
    emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn(),
  };
  return { handlers, socket, io: vi.fn(() => socket) };
});
vi.mock("socket.io-client", () => ({ io: mock.io }));
import { cancelConnection, createReliableSocket, sendRoomRequest, sendClassroomRequest } from "./connection";
const receive = (event: string, payload?: unknown) => mock.handlers.get(event)?.forEach(fn => fn(payload));
function setup() {
  const callbacks = { pending: vi.fn(), failed: vi.fn(), idle: vi.fn(), hasRoom: vi.fn(() => false) };
  const socket = createReliableSocket("http://server/math-war", callbacks);
  return { socket, callbacks };
}
beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); mock.handlers.clear(); mock.socket.connected = false; });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

it("waits through a minute-long cold start and completes only after the room reply", () => {
  const { socket, callbacks } = setup();
  sendRoomRequest(socket, "create_room", { playerName: "Ana" });
  receive("connect_error", new Error("timeout")); vi.advanceTimersByTime(60_000);
  receive("connect_error", new Error("timeout"));
  expect(callbacks.failed).not.toHaveBeenCalled(); expect(mock.socket.emit).not.toHaveBeenCalled();
  mock.socket.connected = true; receive("connect"); receive("session_ready", { token: "secret", hasRoom: false });
  expect(mock.socket.emit).toHaveBeenCalledWith("create_room", expect.objectContaining({ playerName: "Ana", requestId: expect.any(String) }));
  receive("room_created", { code: "ABCD" }); vi.advanceTimersByTime(180_000);
  expect(callbacks.failed).not.toHaveBeenCalled();
});

it("resends the same operation ID after a lost reply and ignores a repeated click", () => {
  const { socket } = setup();
  mock.socket.connected = true; receive("session_ready", { token: "secret", hasRoom: false });
  sendRoomRequest(socket, "join_room", { code: "ABCD", playerName: "Ana" });
  sendRoomRequest(socket, "join_room", { code: "EFGH", playerName: "Ana" });
  vi.advanceTimersByTime(5_000);
  const calls = mock.socket.emit.mock.calls;
  expect(calls).toHaveLength(2); expect(calls[0]).toEqual(calls[1]);
  receive("operation_result", { requestId: calls[0][1].requestId, ok: true });
  vi.advanceTimersByTime(10_000); expect(mock.socket.emit).toHaveBeenCalledTimes(2);
});

it("cancels a pending cold-start request before it can create a background room", () => {
  const { socket, callbacks } = setup();
  sendRoomRequest(socket, "create_room", { playerName: "Ana" }); cancelConnection(socket);
  mock.socket.connected = true; receive("session_ready", { token: "late", hasRoom: false }); vi.advanceTimersByTime(180_000);
  expect(mock.socket.emit).not.toHaveBeenCalled(); expect(callbacks.failed).not.toHaveBeenCalled();
});

it("bounds startup and recovery, but clears the recovery deadline on a restored snapshot", () => {
  const { callbacks } = setup();
  vi.advanceTimersByTime(120_000); expect(callbacks.failed).toHaveBeenCalledOnce();
  const second = setup(); second.callbacks.hasRoom.mockReturnValue(true);
  receive("disconnect", "transport close"); vi.advanceTimersByTime(20_000);
  receive("session_ready", { token: "same", hasRoom: true }); receive("room_joined", { code: "ABCD" });
  vi.advanceTimersByTime(20_000); expect(second.callbacks.failed).not.toHaveBeenCalled();
});

it("exits the busy state after a rejected operation without treating transient errors as final", () => {
  const { socket, callbacks } = setup();
  mock.socket.connected = true; receive("session_ready", { token: "secret", hasRoom: false }); callbacks.idle.mockClear();
  sendRoomRequest(socket, "join_room", { code: "ABCD", playerName: "Ana" });
  const requestId = mock.socket.emit.mock.calls[0][1].requestId;
  receive("operation_result", { requestId, ok: false });
  expect(callbacks.idle).toHaveBeenCalledOnce(); expect(callbacks.failed).not.toHaveBeenCalled();
});

it("retries classroom creation with the teacher page's correlation ID", () => {
  const { socket, callbacks } = setup();
  mock.socket.connected = true; receive("session_ready", { token: "secret", hasRoom: false });
  sendClassroomRequest(socket, { requestId: "teacher-request" }); vi.advanceTimersByTime(5_000);
  expect(mock.socket.emit).toHaveBeenNthCalledWith(2, "create_classroom", { requestId: "teacher-request" });
  receive("classroom_created", { requestId: "teacher-request" }); vi.advanceTimersByTime(120_000);
  expect(mock.socket.emit).toHaveBeenCalledTimes(2); expect(callbacks.failed).not.toHaveBeenCalled();
});
