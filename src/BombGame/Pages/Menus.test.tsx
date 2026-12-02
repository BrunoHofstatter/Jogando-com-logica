// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RegrasPage from "./RegrasPage";
import LevelsMenuPage from "./LevelsMenuPage";
import Lobby from "./multiplayerLobbyPage";
import BombGamePage from "./BombGamePage";
import { BOMB_LEVELS } from "../Logic/levelCatalog";
import { getSelectedBombLevel, setSelectedBombLevel } from "../Logic/selectedLevel";
import { ROUTES } from "../../routes";
const { game } = vi.hoisted(() => ({ game: {
  levelId: 2, hintsEnabled: true, playerName: "Bruno", roomCode: null as string | null,
  connectionStatus: "idle", playerSeat: 0, gameState: null, opponentDisconnected: false,
  players: [{ seat: 0, name: "Bruno", preference: "either", ready: false }, { seat: 1, name: "Ana", preference: "manual", ready: true }],
  classroomCode: null as string | null, openClassroomRooms: [], errorMessage: null,
  createRoom: vi.fn(), joinRoom: vi.fn(), joinClassroom: vi.fn(), leaveClassroom: vi.fn(), leaveRoom: vi.fn(), setPreference: vi.fn(), setReady: vi.fn(),
} }));
vi.mock("../Hooks/useBombGameMultiplayer", () => ({ useBombGameMultiplayer: () => game }));
let container: HTMLDivElement, root: Root;
function Location() { const l = useLocation(); return <output>{l.pathname}{l.search}</output>; }
function render(node: ReactNode, path = "/") { act(() => root.render(<MemoryRouter initialEntries={[path]}>{node}<Location /></MemoryRouter>)); }
function button(text: string, scope: ParentNode = container) { const b = [...scope.querySelectorAll("button")].find(b => b.textContent === text); if (!b) throw Error("Missing button: " + text); return b; }
function click(b: Element) { act(() => (b as HTMLElement).click()); }
function escape() { act(() => document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))); }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); localStorage.clear(); vi.clearAllMocks();
  game.roomCode = null; game.connectionStatus = "idle"; game.players[0].ready = false; game.classroomCode = null;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it("shows the stored level on rules and carries it into play", () => {
  setSelectedBombLevel(3); render(<RegrasPage />);
  expect(button("Nível 3 · Navegação ≡")).toBeTruthy(); click(button("Jogar"));
  expect(container.querySelector("output")?.textContent).toBe(ROUTES.BOMB_GAME_MP_LOBBY + "?level=3");
});
it("opens rules, traps focus, closes with Escape and restores focus", () => {
  render(<RegrasPage />); const trigger = button("Como jogar"); trigger.focus(); click(trigger);
  const dialog = container.querySelector('[role="dialog"]')!; expect(dialog.textContent).toContain("Ninguém vê tudo");
  const close = dialog.querySelector("button")!; expect(document.activeElement).toBe(close);
  act(() => close.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(close); escape(); expect(container.querySelector('[role="dialog"]')).toBeNull(); expect(document.activeElement).toBe(trigger);
});
it.each(["JOGAR", "Escolher"])("catalog tiles highlight selection and %s saves/navigates", (action) => {
  setSelectedBombLevel(2); render(<LevelsMenuPage />);
  const tiles = [...container.querySelectorAll('button[aria-pressed]')];
  expect(tiles).toHaveLength(BOMB_LEVELS.length); expect(tiles[1].getAttribute("aria-pressed")).toBe("true");
  click(tiles[2]); expect(container.querySelector('[role="dialog"]')?.textContent).toContain("4:12");
  click(button(action)); expect(getSelectedBombLevel()).toBe(3);
  expect(container.querySelector("output")?.textContent).toBe(action === "JOGAR" ? ROUTES.BOMB_GAME_MP_LOBBY + "?level=3" : ROUTES.BOMB_GAME_RULES);
});
it("closes level previews by Escape and overlay", () => {
  render(<LevelsMenuPage />); click(container.querySelector('button[aria-pressed]')!); escape();
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  click(container.querySelector('button[aria-pressed]')!); click(container.querySelector('[role="dialog"]')!.parentElement!);
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});
it.each([undefined, "BKRM"])("creation passes selected level, hints and classroom %s", (classroom) => {
  game.classroomCode = classroom ?? null; render(<Lobby />, "/?level=2");
  expect(container.querySelector("select")).toBeNull(); expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  click(button(classroom ? "Criar Sala para a Turma" : "Criar Sala"));
  const dialog = container.querySelector('[role="dialog"]')!;
  const choices = dialog.querySelectorAll('button[aria-pressed]'); expect(choices[1].getAttribute("aria-pressed")).toBe("true");
  click(choices[2]); click(button("Sem dicas", dialog)); click(button("Criar sala", dialog));
  expect(game.createRoom).toHaveBeenCalledWith("Bruno", false, classroom, 3); expect(getSelectedBombLevel()).toBe(3);
});
it("creation cancels on Escape without creating a room", () => {
  render(<Lobby />); click(button("Criar Sala")); escape(); expect(game.createRoom).not.toHaveBeenCalled(); expect(container.querySelector('[role="dialog"]')).toBeNull();
});
it("role cards explain each choice and ready switches to cancel with waiting status", () => {
  game.roomCode = "ABCD"; game.connectionStatus = "room"; render(<BombGamePage />);
  const cards = container.querySelectorAll('button[aria-pressed]'); expect(cards).toHaveLength(3); expect(cards[0].textContent).toContain(BOMB_LEVELS[1].bomb);
  click(cards[0]); expect(game.setPreference).toHaveBeenCalledWith("bomb");
  click(button("Estou pronto!")); expect(game.setReady).toHaveBeenCalledWith(true);
  game.players[0].ready = true; render(<BombGamePage />);
  expect(container.textContent).toContain("Esperando seu amigo…"); expect([...container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].every(b => b.disabled)).toBe(true);
  click(button("Cancelar")); expect(game.setReady).toHaveBeenLastCalledWith(false);
});
