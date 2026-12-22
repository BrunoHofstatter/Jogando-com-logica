// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** One contract for every game's online client: only the wire boundary (socket.io-client) is faked. */
type Handler = (payload?: unknown) => void;
const wire = vi.hoisted(() => {
  const handlers = new Map<string, ((payload?: unknown) => void)[]>();
  const socket = {
    connected: false, active: true, auth: {} as object,
    on: vi.fn((event: string, handler: (payload?: unknown) => void) => { handlers.set(event, [...(handlers.get(event) ?? []), handler]); }),
    emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn(),
  };
  // Each page load gets a disconnected socket with no listeners.
  const io = vi.fn((url: string, options: { auth: object }) => { void url; handlers.clear(); socket.connected = false; socket.auth = options.auth; return socket; });
  return { handlers, socket, io };
});
vi.mock("socket.io-client", () => ({ io: wire.io }));
vi.mock("react-ga4", () => ({ default: { initialize: vi.fn(), send: vi.fn(), event: vi.fn(), set: vi.fn(), gtag: vi.fn() } }));

interface Client {
  connectionStatus: string; roomCode: string | null; playerName: string; errorMessage: string | null;
  classroomCode: string | null; openClassroomRooms: unknown[];
  joinRoom(code: string, name: string): void;
  joinClassroom(code: string): void; leaveClassroom(): void; leaveRoom(): void;
  [key: string]: unknown;
}
interface GameClient { useClient(): Client; leave(): void; hasActive(): boolean }
interface Game {
  name: string; url: string; storageKey: string;
  load(): Promise<GameClient>;
  create(client: Client): void; createPayload: object;
  /** Fields that identify the local player, as sent by the server on (re)join. */
  identity: object;
  /** The same fields as the hook exposes them. */
  player: object;
  /** What the server really broadcasts when a match starts, and after the resumed player's room_joined. */
  startEvent: string; resumeEvent: string;
  lobbyState: unknown; playingState: unknown; endedState: unknown;
  act(client: Client): void; action: [event: string, payload: object];
}
const twoPlayers = [{ seat: 0, name: "Bia", connected: true }, { seat: 1, name: "Ana", connected: true }];
const board = {
  create: (client: Client) => (client.createRoom as (name: string) => void)("  Ana  "),
  createPayload: { playerName: "Ana" },
  lobbyState: { status: "active" }, playingState: { status: "active" }, endedState: { status: "ended" },
  act: (client: Client) => (client.submitMove as (intent: unknown) => void)({ to: 1 }),
  action: ["submit_move", { code: "ABCD", intent: { to: 1 } }] as Game["action"],
  startEvent: "room_ready", resumeEvent: "room_ready",
};
const cast = (value: unknown) => value as () => Client;
const GAMES: Game[] = [
  {
    ...board, name: "Caça Coroa", url: "http://server", storageKey: "crownchase_multiplayer_session_v1", identity: { seat: 0 }, player: { playerSeat: 0 },
    load: async () => { const m = await import("../../CrownChase/Hooks/useCrownChaseMultiplayer"); return { useClient: cast(m.useCrownChaseMultiplayer), leave: m.leaveCrownChaseMultiplayerRoom, hasActive: m.hasActiveCrownChaseMultiplayerSession }; },
  },
  {
    ...board, name: "Guerra Matemática", url: "http://server/math-war", storageKey: "mathwar_multiplayer_session_v1", identity: { seat: 0 }, player: { playerSeat: 0 },
    load: async () => { const m = await import("../../MathWar/Hooks/useMathWarMultiplayer"); return { useClient: cast(m.useMathWarMultiplayer), leave: m.leaveMathWarMultiplayerRoom, hasActive: m.hasActiveMathWarMultiplayerSession }; },
  },
  {
    ...board, name: "Super Jogo da Velha", url: "http://server/spttt", storageKey: "spttt_multiplayer_session_v1", identity: { seat: 0, mark: "O" }, player: { playerSeat: 0, playerMark: "O" },
    load: async () => { const m = await import("../../SPTTT/Hooks/useSPTTTMultiplayer"); return { useClient: cast(m.useSPTTTMultiplayer), leave: m.leaveSPTTTMultiplayerRoom, hasActive: m.hasActiveSPTTTMultiplayerSession }; },
  },
  {
    name: "Stop Matemático", url: "http://server/stop", storageKey: "stop_multiplayer_session_v1", identity: { playerId: "p1" }, player: { playerId: "p1" },
    startEvent: "state_updated", resumeEvent: "state_updated",
    create: board.create, createPayload: board.createPayload,
    lobbyState: { status: "lobby" }, playingState: { status: "playing" }, endedState: { status: "ended" },
    act: client => (client.submitAnswerSnapshot as (answers: string[]) => void)(["7"]),
    action: ["submit_answer_snapshot", { code: "ABCD", answers: ["7"] }],
    load: async () => { const m = await import("../../Stop/Hooks/useStopMultiplayer"); return { useClient: cast(m.useStopMultiplayer), leave: m.leaveStopMultiplayerRoom, hasActive: m.hasActiveStopMultiplayerSession }; },
  },
  {
    name: "Caça Soma", url: "http://server/caca-soma", storageKey: "cacasoma_multiplayer_session_v1", identity: { seat: 1 }, player: { playerSeat: 1 },
    startEvent: "room_ready", resumeEvent: "room_updated",
    create: client => (client.createRoom as (name: string, mode: string) => void)("  Ana  ", "1v1"), createPayload: { playerName: "Ana", mode: "1v1" },
    lobbyState: null, playingState: { status: "active" }, endedState: { status: "ended" },
    act: client => (client.submitAction as (intent: unknown) => void)({ type: "toggle" }),
    action: ["submit_action", { code: "ABCD", intent: { type: "toggle" } }],
    load: async () => { const m = await import("../../Caca_soma/Hooks/useCacaSomaMultiplayer"); return { useClient: cast(m.useCacaSomaMultiplayer), leave: m.leaveCacaSomaMultiplayerRoom, hasActive: m.hasActiveCacaSomaMultiplayerSession }; },
  },
];

let container: HTMLDivElement, root: Root, client: Client;
const receive: (event: string, payload?: unknown) => void = (event, payload) =>
  act(() => wire.handlers.get(event)?.forEach((handler: Handler) => handler(payload)));
let mounts = 0;
const connect = (hasRoom = false) => { wire.socket.connected = true; receive("connect"); receive("session_ready", { token: "resume", hasRoom }); };
const drop = () => { wire.socket.connected = false; receive("disconnect", "transport close"); };
const sent = (event: string) => wire.socket.emit.mock.calls.filter(call => call[0] === event).map(call => call[1]);
const run = (action: () => void) => act(action);
async function mount(game: Game): Promise<GameClient> {
  // Fresh modules stand in for a page load; browser storage survives it.
  vi.resetModules();
  const loaded = await game.load();
  const { useClient } = loaded;
  function Probe() { client = useClient(); return null; }
  act(() => root.render(<Probe key={mounts += 1} />));
  return loaded;
}
const room = (game: Game, state: unknown, extra: object = {}) =>
  ({ code: "ABCD", ...game.identity, players: twoPlayers, settings: { mode: "1v1" }, serverNowMs: Date.now(), state, ...extra });
async function mountInMatch(game: Game): Promise<GameClient> {
  const loaded = await mount(game);
  connect();
  run(() => client.joinRoom("abcd", "Ana"));
  receive("room_joined", room(game, game.lobbyState));
  receive(game.startEvent, room(game, game.playingState));
  expect(client).toMatchObject({ connectionStatus: "playing", ...game.player });
  return loaded;
}
/** The server's replies when it recognizes the resume token. */
function resume(game: Game) {
  connect(true);
  receive("room_joined", room(game, game.playingState));
  receive(game.resumeEvent, room(game, game.playingState));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("VITE_MULTIPLAYER_SERVER_URL", "http://server");
  vi.clearAllMocks();
  wire.handlers.clear();
  wire.socket.connected = false;
  sessionStorage.clear(); localStorage.clear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount()); container.remove();
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe.each(GAMES)("$name online client", (game) => {
  it("creates a room on its own namespace and follows the server's state", async () => {
    await mount(game);
    expect(wire.io).toHaveBeenCalledWith(game.url, expect.anything());
    connect();
    expect(client.connectionStatus).toBe("idle");
    run(() => game.create(client));
    expect(client).toMatchObject({ connectionStatus: "connecting", playerName: "Ana", errorMessage: null });
    expect(sent("create_room")).toEqual([expect.objectContaining(game.createPayload)]);

    receive("room_created", room(game, game.lobbyState));
    expect(client).toMatchObject({ connectionStatus: "waiting", roomCode: "ABCD" });
    receive(game.startEvent, room(game, game.playingState));
    expect(client.connectionStatus).toBe("playing");
    receive("state_updated", room(game, game.endedState));
    expect(client.connectionStatus).toBe("ended");
  });

  it("rejects invalid names and codes locally, and normalizes a valid join", async () => {
    await mount(game); connect();
    run(() => client.joinRoom("ABCD", " A "));
    expect(client.errorMessage).toBe("Digite um nome com pelo menos 2 letras.");
    run(() => client.joinRoom("ABC", "Ana"));
    expect(client.errorMessage).toBe("Digite um código de sala com 4 caracteres.");
    expect(sent("join_room")).toEqual([]);
    run(() => client.joinRoom(" abcd ", " Ana "));
    expect(sent("join_room")).toEqual([expect.objectContaining({ code: "ABCD", playerName: "Ana" })]);
  });

  it("returns to idle when a join is refused, and does not retry it", async () => {
    await mount(game); connect();
    run(() => client.joinRoom("ABCD", "Ana"));
    receive("multiplayer_error", { code: "room_full", message: "Sala cheia." });
    expect(client).toMatchObject({ connectionStatus: "idle", roomCode: null, errorMessage: "Sala cheia." });
    const [{ requestId }] = sent("join_room") as { requestId: string }[];
    receive("operation_result", { requestId, ok: false });
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(sent("join_room")).toHaveLength(1);
    expect(client).toMatchObject({ connectionStatus: "idle", errorMessage: "Sala cheia." });
  });

  it("keeps the room on a mid-match error", async () => {
    await mountInMatch(game);
    receive("multiplayer_error", { code: "illegal_move", message: "Jogada inválida." });
    expect(client).toMatchObject({ connectionStatus: "playing", roomCode: "ABCD", errorMessage: "Jogada inválida." });
  });

  it("holds actions while disconnected and resumes the same seat after reconnecting", async () => {
    await mountInMatch(game);
    run(() => game.act(client));
    expect(sent(game.action[0])).toEqual([game.action[1]]);

    drop();
    expect(client).toMatchObject({ connectionStatus: "connecting", roomCode: "ABCD" });
    run(() => game.act(client));
    expect(sent(game.action[0])).toHaveLength(1);

    resume(game);
    expect(client).toMatchObject({ connectionStatus: "playing", errorMessage: null, ...game.player });
    run(() => game.act(client));
    expect(sent(game.action[0])).toHaveLength(2);
  });

  it("ignores late updates from another room", async () => {
    await mountInMatch(game);
    receive("state_updated", { ...room(game, game.endedState), code: "WXYZ" });
    expect(client).toMatchObject({ connectionStatus: "playing", roomCode: "ABCD" });
  });

  it("resumes the match after a page reload", async () => {
    await mountInMatch(game);
    expect(JSON.parse(sessionStorage.getItem(game.storageKey)!)).toMatchObject({ roomCode: "ABCD", playerName: "Ana" });
    await mount(game);
    expect(client).toMatchObject({ connectionStatus: "connecting", roomCode: "ABCD", playerName: "Ana" });
    expect(wire.io).toHaveBeenLastCalledWith(game.url, expect.objectContaining({ auth: { resumeToken: "resume" } }));
    resume(game);
    expect(client).toMatchObject({ connectionStatus: "playing", roomCode: "ABCD", errorMessage: null, ...game.player });
    run(() => game.act(client));
    expect(sent(game.action[0])).toEqual([game.action[1]]);
  });

  it("explains when the room is gone after a page reload", async () => {
    await mountInMatch(game);
    await mount(game);
    connect(false);
    expect(client).toMatchObject({ connectionStatus: "disconnected", errorMessage: "A sala não está mais disponível. Crie ou entre em uma sala novamente." });
  });

  it("starts clean when the saved session is corrupt", async () => {
    sessionStorage.setItem(game.storageKey, "{broken");
    await mount(game); connect();
    expect(client).toMatchObject({ connectionStatus: "idle", roomCode: null });
  });

  it("leaves the room on the server and forgets it, keeping only the name", async () => {
    const loaded = await mountInMatch(game);
    expect(loaded.hasActive()).toBe(true);
    run(() => client.leaveRoom());
    expect(sent("leave_room")).toEqual([{ code: "ABCD" }]);
    expect(wire.socket.disconnect).toHaveBeenCalled();
    expect(client).toMatchObject({ connectionStatus: "idle", roomCode: null, playerName: "Ana" });
    expect(loaded.hasActive()).toBe(false);
  });

  it("follows only its own classroom", async () => {
    await mount(game); connect();
    run(() => client.joinClassroom("abc"));
    expect(client.errorMessage).toBe("Digite um código de turma com 4 letras.");
    run(() => client.joinClassroom(" abcd "));
    expect(sent("join_classroom")).toEqual([{ code: "ABCD" }]);
    receive("classroom_joined", { classroomCode: "ABCD", expiresAt: Date.now() + 60_000, openRooms: [] });
    receive("classroom_rooms_updated", { classroomCode: "WXYZ", openRooms: [{ code: "ZZZZ" }] });
    expect(client).toMatchObject({ classroomCode: "ABCD", openClassroomRooms: [], errorMessage: null });
    receive("classroom_rooms_updated", { classroomCode: "ABCD", openRooms: [{ code: "QRST" }] });
    expect(client.openClassroomRooms).toEqual([{ code: "QRST" }]);

    drop(); connect(); // A new connection must re-enter the classroom.
    expect(sent("join_classroom")).toHaveLength(2);
    receive("classroom_unavailable", { classroomCode: "ABCD", message: "Turma encerrada." });
    expect(client).toMatchObject({ classroomCode: null, openClassroomRooms: [], errorMessage: "Turma encerrada." });
  });

  it("still plays when the browser blocks storage", async () => {
    const blocked = () => { throw new DOMException("denied", "SecurityError"); };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(blocked);
    await mountInMatch(game);
    receive("classroom_joined", { classroomCode: "ABCD", expiresAt: Date.now() + 60_000, openRooms: [] });
    expect(client.classroomCode).toBe("ABCD");
    run(() => client.leaveClassroom());
    expect(client.classroomCode).toBeNull();
    run(() => client.leaveRoom());
    expect(client).toMatchObject({ connectionStatus: "idle", roomCode: null, playerName: "Ana" });
  });
});

it("shows Caça Soma lobby changes made by the host", async () => {
  const game = GAMES.find(({ name }) => name === "Caça Soma")!;
  await mount(game); connect();
  run(() => client.joinRoom("ABCD", "Ana"));
  receive("room_joined", room(game, null));
  const settings = { mode: "2v2", difficultyId: "hard", targetScore: 5 };
  receive("room_updated", room(game, null, { settings, players: [...twoPlayers, { seat: 2, name: "Caio", connected: true }].reverse() }));
  expect(client).toMatchObject({ connectionStatus: "waiting", settings });
  expect((client.players as { name: string }[]).map(({ name }) => name)).toEqual(["Bia", "Ana", "Caio"]); // Sorted by seat.
});

it("counts Stop interruptions, so the page can send again what the server ignored", async () => {
  const stop = GAMES.find(game => game.name === "Stop Matemático")!;
  await mountInMatch(stop);
  const before = client.interruptionCount as number;
  receive("session_interrupted"); // A classmate lost the connection.
  expect(client).toMatchObject({ connectionStatus: "connecting", interruptionCount: before + 1 });
  receive("session_restored");
  receive("state_updated", room(stop, stop.playingState));
  expect(client).toMatchObject({ connectionStatus: "playing", interruptionCount: before + 1 });
  drop(); // This player lost the connection.
  expect(client).toMatchObject({ connectionStatus: "connecting", interruptionCount: before + 2 });
});

it("measures the Stop server's clock, and keeps the last value if a message has no valid time", async () => {
  const stop = GAMES.find(game => game.name === "Stop Matemático")!;
  await mountInMatch(stop);
  receive("state_updated", room(stop, stop.playingState, { serverNowMs: Date.now() - 600_000 }));
  expect(client.serverTimeOffsetMs).toBe(-600_000);
  for (const serverNowMs of [undefined, null]) receive("state_updated", room(stop, stop.playingState, { serverNowMs }));
  expect(client.serverTimeOffsetMs).toBe(-600_000);
});
