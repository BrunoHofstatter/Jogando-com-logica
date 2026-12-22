// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { bombServerClock as BombServerClock } from "../Logic/serverClock";

/** Only the wire boundary (socket.io-client) is faked, as in Shared/Multiplayer/gameClients.test.tsx. */
const wire = vi.hoisted(() => {
  const handlers = new Map<string, ((payload?: unknown) => void)[]>();
  const socket = {
    connected: false, active: true, auth: {} as object,
    on: vi.fn((event: string, handler: (payload?: unknown) => void) => { handlers.set(event, [...(handlers.get(event) ?? []), handler]); }),
    emit: vi.fn(), connect: vi.fn(),
    disconnect: vi.fn(() => {
      if (!socket.connected) return;
      socket.connected = false;
      handlers.get("disconnect")?.forEach(handler => handler("io client disconnect"));
    }),
  };
  const io = vi.fn((url: string, options: { auth: object }) => { void url; handlers.clear(); socket.connected = false; socket.auth = options.auth; return socket; });
  return { handlers, socket, io };
});
vi.mock("socket.io-client", () => ({ io: wire.io }));
vi.mock("react-ga4", () => ({ default: { initialize: vi.fn(), send: vi.fn(), event: vi.fn(), set: vi.fn(), gtag: vi.fn() } }));

type Module = typeof import("./useBombGameMultiplayer");
let container: HTMLDivElement, root: Root;
let module: Module, clock: typeof BombServerClock, game: ReturnType<Module["useBombGameMultiplayer"]>;
const receive = (event: string, payload?: unknown) => act(() => wire.handlers.get(event)?.forEach(handler => handler(payload)));
const run = (action: () => void) => act(action);
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const sent = (event: string) => wire.socket.emit.mock.calls.filter(call => call[0] === event).map(call => call[1]);
const connect = (hasRoom = false) => { wire.socket.connected = true; receive("connect"); receive("session_ready", { token: "resume", hasRoom }); };
const drop = () => { wire.socket.connected = false; receive("disconnect", "transport close"); };

const player = (seat: number, name: string) => ({ seat, name, connected: true, preference: "either", role: null, ready: false });
const PLAYERS = [player(0, "Bia"), player(1, "Ana")];
const bombState = (extra: object = {}) => ({ levelId: 1, role: "bomb", phase: "playing", roundId: "r1", orderingProgress: [], ...extra });
const payload = (state: unknown, extra: object = {}) => ({ code: "ABCD", seat: 1, levelId: 1, hintsEnabled: false, players: PLAYERS, state, ...extra });

async function mount() {
  vi.resetModules(); // Fresh modules stand in for a page load.
  module = await import("./useBombGameMultiplayer");
  clock = (await import("../Logic/serverClock")).bombServerClock;
  function Probe() { game = module.useBombGameMultiplayer(); return null; }
  act(() => root.render(<Probe />));
}
async function mountInRound() {
  await mount(); connect();
  run(() => game.joinRoom(" abcd ", " Ana "));
  receive("room_joined", payload(null));
  receive("state_updated", payload(bombState()));
  expect(game).toMatchObject({ connectionStatus: "playing", roomCode: "ABCD", playerSeat: 1 });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("VITE_MULTIPLAYER_SERVER_URL", "http://server/");
  vi.clearAllMocks();
  wire.handlers.clear(); wire.socket.connected = false; wire.socket.auth = {};
  sessionStorage.clear(); localStorage.clear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount()); container.remove();
  vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

it("creates a room with its level and hints, then follows the room's phases", async () => {
  await mount();
  expect(wire.io).toHaveBeenCalledWith("http://server/bomb-game", expect.anything());
  connect();
  run(() => game.createRoom(" Ana ", false, undefined, 2));
  expect(sent("create_room")).toEqual([expect.objectContaining({ playerName: "Ana", hintsEnabled: false, levelId: 2 })]);
  receive("room_created", payload(null, { seat: 0, levelId: 2, players: [PLAYERS[0]] }));
  expect(game).toMatchObject({ connectionStatus: "waiting", levelId: 2, hintsEnabled: false, playerSeat: 0 });

  receive("state_updated", payload(null, { levelId: 2 }));
  expect(game.connectionStatus).toBe("room");
  for (const [phase, status] of [["countdown", "playing"], ["playing", "playing"], ["won", "ended"], ["lost", "ended"], ["replay_countdown", "ended"]]) {
    receive("state_updated", payload(bombState({ phase })));
    expect(game.connectionStatus).toBe(status);
  }
});

it("validates names and codes before contacting the server", async () => {
  await mount(); connect();
  run(() => game.createRoom("A", true));
  expect(game.errorMessage).toBe("Digite um nome com pelo menos 2 letras.");
  run(() => game.joinRoom("ABC", "Ana"));
  expect(game.errorMessage).toBe("Digite um código de sala com 4 caracteres.");
  run(() => game.joinClassroom("abc"));
  expect(game.errorMessage).toBe("Digite um código de turma com 4 letras.");
  expect(sent("create_room")).toEqual([]);
  expect(sent("join_room")).toEqual([]);
  expect(sent("join_classroom")).toEqual([]);
});

it("returns to idle when a join is refused", async () => {
  await mount(); connect();
  run(() => game.joinRoom("ABCD", "Ana"));
  expect(game.connectionStatus).toBe("connecting");
  const [{ requestId }] = sent("join_room") as { requestId: string }[];
  receive("multiplayer_error", { code: "room_full", message: "Sala cheia." });
  receive("operation_result", { requestId, ok: false });
  expect(game).toMatchObject({ connectionStatus: "idle", roomCode: null, errorMessage: "Sala cheia." });
});

it("sends each action once with its round, and blocks double clicks while ordering", async () => {
  await mountInRound();
  const pick = (value: number) => run(() => game.submit({ type: "select_ordering_number", value }));
  pick(7);
  expect(game.orderingPending).toBe(true);
  pick(9); // Still waiting for the server.
  expect(sent("submit_action")).toEqual([expect.objectContaining({ code: "ABCD", roundId: "r1", intent: { type: "select_ordering_number", value: 7 } })]);

  receive("state_updated", payload(bombState())); // Rejected: progress did not move.
  expect(game.orderingPending).toBe(false);
  pick(7); // The second half of a double click.
  expect(sent("submit_action")).toHaveLength(1);
  advance(650);
  pick(7); // A deliberate retry.
  expect(sent("submit_action")).toHaveLength(2);
  receive("state_updated", payload(bombState({ orderingProgress: [7] })));
  pick(7); // Progress moved, so this is a new choice.
  expect(sent("submit_action")).toHaveLength(3);
  const ids = (sent("submit_action") as { actionId: string }[]).map(({ actionId }) => actionId);
  expect(new Set(ids).size).toBe(3);
});

it("lets only the bomb player order numbers", async () => {
  await mountInRound();
  receive("state_updated", payload({ ...bombState(), role: "manual" }));
  run(() => game.submit({ type: "select_ordering_number", value: 7 }));
  expect(sent("submit_action")).toEqual([]);
  expect(game.orderingPending).toBe(false);
});

it("sends role, ready, and replay choices for its own room only while connected", async () => {
  await mountInRound();
  const choose = () => run(() => { game.setPreference("bomb"); game.setReady(true); game.setReplayVote(true); });
  choose();
  expect(sent("set_role_preference")).toEqual([{ code: "ABCD", preference: "bomb" }]);
  expect(sent("set_ready")).toEqual([{ code: "ABCD", ready: true }]);
  expect(sent("set_replay_vote")).toEqual([{ code: "ABCD", wantsReplay: true }]);
  drop(); choose();
  for (const event of ["set_role_preference", "set_ready", "set_replay_vote"]) expect(sent(event)).toHaveLength(1);
});

it("drops a pending order on disconnect and resumes the same seat", async () => {
  await mountInRound();
  run(() => game.submit({ type: "select_ordering_number", value: 7 }));
  drop();
  expect(game).toMatchObject({ connectionStatus: "connecting", orderingPending: false, roomCode: "ABCD" });
  connect(true);
  receive("room_joined", payload(bombState()));
  receive("state_updated", payload(bombState()));
  expect(game).toMatchObject({ connectionStatus: "playing", playerSeat: 1, opponentDisconnected: false });

  // The partner drops: the server broadcasts the room, then the interruption.
  receive("state_updated", payload(bombState(), { players: [{ ...PLAYERS[0], connected: false }, PLAYERS[1]] }));
  receive("session_interrupted", { code: "ABCD" });
  expect(game).toMatchObject({ connectionStatus: "connecting", opponentDisconnected: true });
  receive("session_restored");
  receive("state_updated", payload(bombState()));
  expect(game).toMatchObject({ connectionStatus: "playing", opponentDisconnected: false });
});

it("keeps the server clock synchronized only while connected", async () => {
  await mount(); connect();
  expect(sent("sync_time")).toHaveLength(1);
  const now = clock.now();
  run(() => (sent("sync_time")[0] as (serverNow: number) => void)(now + 5_000));
  expect(clock.now()).toBe(now + 5_000);
  advance(30_000);
  expect(sent("sync_time")).toHaveLength(2);
  drop(); advance(90_000);
  expect(sent("sync_time")).toHaveLength(2);
  connect();
  expect(sent("sync_time")).toHaveLength(3);
  run(() => game.leaveRoom()); advance(90_000);
  expect(sent("sync_time")).toHaveLength(3);
});

it("forgets a closed room, explains why, and can start another", async () => {
  await mountInRound();
  receive("room_closed", { code: "ABCD", message: "Seu amigo saiu." });
  expect(game).toMatchObject({ connectionStatus: "idle", roomCode: null, gameState: null, playerName: "Ana", errorMessage: "Seu amigo saiu." });
  expect(module.hasActiveBombGameSession()).toBe(false);
  run(() => game.createRoom("Ana", true));
  expect(wire.io).toHaveBeenCalledTimes(2);
  connect();
  expect(sent("create_room")).toHaveLength(1);
});

it("leaves the room for good when there is no classroom", async () => {
  await mountInRound();
  run(() => game.leaveRoom());
  expect(sent("leave_room")).toEqual([{ code: "ABCD" }]);
  expect(game).toMatchObject({ connectionStatus: "idle", roomCode: null, playerName: "Ana" });
  expect(module.hasActiveBombGameSession()).toBe(false);
});

it("keeps showing the classroom's open rooms after cancelling a room", async () => {
  await mount(); connect();
  run(() => game.joinClassroom("abcd"));
  receive("classroom_joined", { classroomCode: "ABCD", expiresAt: Date.now() + 600_000, openRooms: [] });
  run(() => game.createRoom("Ana", true, "ABCD"));
  receive("room_created", payload(null, { seat: 0, players: [player(0, "Ana")] }));

  run(() => game.leaveRoom()); // "Cancelar sala" stays on the lobby page.
  expect(game).toMatchObject({ roomCode: null, classroomCode: "ABCD" });
  expect(wire.io).toHaveBeenCalledTimes(2);
  expect(wire.socket.auth).toEqual({ resumeToken: undefined }); // Not the cancelled room's session.
  connect();
  expect(sent("join_classroom")).toHaveLength(2);
  const openRooms = [{ code: "QRST", hostName: "Bia", levelId: 1, hintsEnabled: true }];
  receive("classroom_joined", { classroomCode: "ABCD", expiresAt: Date.now() + 600_000, openRooms });
  expect(game).toMatchObject({ connectionStatus: "idle", openClassroomRooms: openRooms });

  receive("classroom_rooms_updated", { classroomCode: "WXYZ", openRooms: [] });
  expect(game.openClassroomRooms).toEqual(openRooms);
  receive("classroom_unavailable", { classroomCode: "ABCD", message: "Turma encerrada." });
  expect(game).toMatchObject({ classroomCode: null, openClassroomRooms: [], errorMessage: "Turma encerrada." });
});

it("stays disconnected when the player leaves the Bomb Game pages, even in a classroom", async () => {
  await mount(); connect();
  receive("classroom_joined", { classroomCode: "ABCD", expiresAt: Date.now() + 600_000, openRooms: [] });
  run(() => module.leaveBombGameRoom()); // Called by App on route changes.
  expect(module.hasActiveBombGameSession()).toBe(false);
  expect(wire.io).toHaveBeenCalledTimes(1);
});
