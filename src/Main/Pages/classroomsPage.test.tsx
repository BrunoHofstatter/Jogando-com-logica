// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetUnsaved } from "../../Shared/Storage/localStore";
import ClassroomsPage from "./classroomsPage";

/** Only the wire boundary (socket.io-client) is faked, as in Shared/Multiplayer/gameClients.test.tsx. */
const wire = vi.hoisted(() => {
  const handlers = new Map<string, ((payload?: unknown) => void)[]>();
  const socket = {
    connected: false, active: true, auth: {} as object,
    on: vi.fn((event: string, handler: (payload?: unknown) => void) => { handlers.set(event, [...(handlers.get(event) ?? []), handler]); }),
    emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn(),
  };
  return { handlers, socket, io: vi.fn((url: string, options: { auth: object }) => { void url; handlers.clear(); socket.connected = false; socket.auth = options.auth; return socket; }) };
});
vi.mock("socket.io-client", () => ({ io: wire.io }));
vi.mock("react-ga4", () => ({ default: { initialize: vi.fn(), send: vi.fn(), event: vi.fn(), set: vi.fn(), gtag: vi.fn() } }));

const TOKENS = "managed_classroom_tokens_v1";
let container: HTMLDivElement, root: Root;
const receive = (event: string, payload?: unknown) => act(() => wire.handlers.get(event)?.forEach(handler => handler(payload)));
const connect = () => { wire.socket.connected = true; receive("connect"); receive("session_ready", { token: "resume", hasRoom: false }); };
const drop = () => { wire.socket.connected = false; receive("disconnect", "transport close"); };
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const sent = (event: string) => wire.socket.emit.mock.calls.filter(call => call[0] === event).map(call => call[1]);
const button = (text: string) => [...container.querySelectorAll("button")].find(node => node.textContent!.trim() === text)!;
const click = (text: string) => act(() => button(text).click());
const cards = () => [...container.querySelectorAll('[class*="classroomCard"]')].map(card => card.querySelector('[class*="code"]')!.textContent);
const savedTokens = () => JSON.parse(localStorage.getItem(TOKENS) ?? "[]");
const classroom = (code: string) => ({ code, expiresAt: Date.now() + 8 * 3_600_000, managementToken: `token-${code}` });
const creationId = () => (sent("create_classroom")[0] as { requestId: string }).requestId;
const mount = () => act(() => root.render(<ClassroomsPage />));
function mountWith(...codes: string[]) {
  mount(); connect();
  receive("managed_classrooms", { classrooms: codes.map(classroom) });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("VITE_MULTIPLAYER_SERVER_URL", "http://server");
  vi.clearAllMocks();
  localStorage.clear(); sessionStorage.clear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount()); container.remove();
  forgetUnsaved(() => true);
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

it("lists this device's classrooms and forgets the ones that no longer exist", () => {
  localStorage.setItem(TOKENS, JSON.stringify(["token-ABCD", "token-GONE"]));
  mount();
  expect(button("Conectando...").disabled).toBe(true);
  connect();
  expect(sent("list_managed_classrooms")).toEqual([{ managementTokens: ["token-ABCD", "token-GONE"] }]);
  receive("managed_classrooms", { classrooms: [classroom("ABCD")] });
  expect(cards()).toEqual(["ABCD"]);
  expect(savedTokens()).toEqual(["token-ABCD"]);
  advance(60_000);
  expect(sent("list_managed_classrooms")).toHaveLength(2);
});

it("creates one classroom even when a slow server answers the resent request twice", () => {
  mountWith("ABCD");
  click("Criar Nova Turma");
  expect(button("Criando turma...").disabled).toBe(true);
  advance(5_000); // No reply yet, so the connection resends the same request.
  expect(creationId()).toEqual(expect.any(String));
  expect(sent("create_classroom")).toEqual([{ requestId: creationId() }, { requestId: creationId() }]);

  const reply = { requestId: creationId(), classroom: classroom("WXYZ") };
  for (let copy = 0; copy < 2; copy++) {
    receive("classroom_created", reply);
    receive("operation_result", { requestId: creationId(), ok: true });
  }
  expect(cards()).toEqual(["ABCD", "WXYZ"]);
  expect(savedTokens()).toEqual(["token-ABCD", "token-WXYZ"]);
  expect(button("Criar Nova Turma").disabled).toBe(false);
  advance(10_000);
  expect(sent("create_classroom")).toHaveLength(2);
});

it("does not lose a classroom created while the periodic refresh is due", () => {
  mountWith("ABCD");
  advance(59_000);
  click("Criar Nova Turma");
  advance(1_000); // The refresh would ask only for the older classroom.
  receive("classroom_created", { requestId: creationId(), classroom: classroom("WXYZ") });
  receive("operation_result", { requestId: creationId(), ok: true });
  // Answer every list request in order, each with the classrooms it asked about.
  const lists = sent("list_managed_classrooms") as { managementTokens: string[] }[];
  for (const { managementTokens } of lists.slice(1)) {
    receive("managed_classrooms", { classrooms: managementTokens.map(token => classroom(token.replace("token-", ""))) });
  }
  expect(cards()).toEqual(["ABCD", "WXYZ"]);
  expect(savedTokens()).toEqual(["token-ABCD", "token-WXYZ"]);

  advance(60_000);
  expect(sent("list_managed_classrooms").pop()).toEqual({ managementTokens: ["token-ABCD", "token-WXYZ"] });
});

it("explains a failed creation and allows another try", () => {
  mountWith();
  click("Criar Nova Turma");
  receive("classroom_create_failed", { requestId: creationId(), code: "server_error", message: "Não foi possível criar a turma." });
  receive("operation_result", { requestId: creationId(), ok: false });
  expect(container.textContent).toContain("Não foi possível criar a turma.");
  click("Criar Nova Turma");
  expect(container.textContent).not.toContain("Não foi possível criar a turma.");
  expect(sent("create_classroom")).toHaveLength(2);
});

it("monitors a classroom's rooms, again after reconnecting, until closed", () => {
  mountWith("ABCD");
  const watch = { code: "ABCD", managementToken: "token-ABCD" };
  click("Acompanhar salas");
  expect(sent("watch_classroom")).toEqual([watch]);
  expect(container.textContent).toContain("Atualizando salas...");
  receive("classroom_monitor_updated", { classroomCode: "ABCD", rooms: [
    { code: "QRST", game: "stop", status: "waiting", capacity: 4, createdAt: 0, players: [{ name: "Ana", connected: true }, { name: "Bia", connected: false }] },
  ] });
  for (const text of ["1 sala · 2 alunos nas salas", "Stop Matemático · Sala QRST", "Aguardando jogadores", "2/4 jogadores", "Bia desconectado", "2 vagas disponíveis"]) {
    expect(container.textContent).toContain(text);
  }

  drop();
  expect(container.textContent).toContain("Atualizando salas...");
  connect();
  receive("managed_classrooms", { classrooms: [classroom("ABCD")] });
  expect(sent("watch_classroom")).toEqual([watch, watch]);
  receive("classroom_monitor_updated", { classroomCode: "ABCD", rooms: [] });
  expect(container.textContent).toContain("Nenhuma sala criada nesta turma ainda.");

  click("Acompanhar salas");
  expect(sent("unwatch_classroom")).toEqual([watch]);
  receive("managed_classrooms", { classrooms: [classroom("ABCD")] });
  expect(sent("watch_classroom")).toHaveLength(2);
});

it("removes classrooms that are deleted, or expire while monitored", () => {
  mountWith("ABCD", "WXYZ");
  click("Excluir Turma");
  expect(sent("delete_classroom")).toEqual([{ code: "ABCD", managementToken: "token-ABCD" }]);
  expect(cards()).toEqual(["ABCD", "WXYZ"]); // Kept until the server confirms.
  receive("classroom_deleted", { code: "ABCD" });
  expect(cards()).toEqual(["WXYZ"]);
  click("Acompanhar salas"); // Only watched classrooms are told about their expiry.
  expect(sent("watch_classroom")).toHaveLength(1);
  receive("classroom_unavailable", { classroomCode: "WXYZ", message: "Essa turma não está mais disponível." });
  expect(container.textContent).toContain("Nenhuma turma temporária criada neste dispositivo.");
});

it("still shows a new classroom when the browser blocks storage", () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("denied", "SecurityError"); });
  mountWith();
  click("Criar Nova Turma");
  receive("classroom_created", { requestId: creationId(), classroom: classroom("ABCD") });
  expect(cards()).toEqual(["ABCD"]);
  advance(60_000); // The refresh must still ask for it.
  expect(sent("list_managed_classrooms").pop()).toEqual({ managementTokens: ["token-ABCD"] });
});

it("stops refreshing and disconnects when the page closes", () => {
  mountWith("ABCD");
  act(() => root.render(null));
  expect(wire.socket.disconnect).toHaveBeenCalled();
  const refreshes = sent("list_managed_classrooms").length;
  advance(180_000);
  expect(sent("list_managed_classrooms")).toHaveLength(refreshes);
});
