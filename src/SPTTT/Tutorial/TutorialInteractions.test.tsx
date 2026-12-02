// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TutorialGate from "./TutorialGate";
import TutorialPage from "../Pages/tutorialPage";
import SPTTT from "../Components/SPTTT";
import { fixture, SPTTT_TUTORIAL } from "./lesson";
import { ROUTES } from "../../routes";
import { allowedDifficulty, menuReturn, readReturn, saveReturn, validateReturn } from "./navigation";
import { recordTutorialHistory } from "../../Shared/Tutorial/tutorialHistory";

const flags = vi.hoisted(() => ({ online: false, unseen: true, mounted: vi.fn() }));
vi.mock("../Hooks/useSPTTTMultiplayer", () => ({ hasActiveSPTTTMultiplayerSession: () => flags.online }));
vi.mock("../../Shared/Tutorial/tutorialHistory", async original => ({
  ...await original<typeof import("../../Shared/Tutorial/tutorialHistory")>(),
  unseenLessons: (ids: unknown[]) => flags.unseen ? ids : [],
  recordTutorialHistory: vi.fn(() => { flags.unseen = false; }),
}));
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  flags.online = false; flags.unseen = true; localStorage.clear(); sessionStorage.clear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const button = (text: string) => [...container.querySelectorAll("button")].find(node => node.textContent === text)!;
const cell = (board: number, index: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${board}-${index}"]`)!;
const click = (element: HTMLElement) => { expect(element).toBeTruthy(); act(() => element.click()); };
const tick = (ms = 4000) => act(() => vi.advanceTimersByTime(ms));
function Destination() { const l = useLocation(); flags.mounted(); return <output>{l.pathname}:{l.state?.difficulty}</output>; }
function render(path: string = ROUTES.SPTTT_TUTORIAL, state?: object) {
  act(() => root.render(<StrictMode><MemoryRouter initialEntries={[{ pathname: path, state }]}><Routes>
    <Route path={ROUTES.SPTTT_TUTORIAL} element={<TutorialPage />} />
    {[ROUTES.SPTTT_GAME, ROUTES.SPTTT_AI, ROUTES.SPTTT_MP_LOBBY].map(p => <Route key={p} path={p} element={<TutorialGate><Destination /></TutorialGate>} />)}
    <Route path={ROUTES.SPTTT_RULES} element={<Destination />} />
  </Routes></MemoryRouter></StrictMode>));
}
it.each([ROUTES.SPTTT_GAME, ROUTES.SPTTT_AI, ROUTES.SPTTT_MP_LOBBY])("gates %s before mounting a match, and skip returns to the intended destination", path => {
  localStorage.setItem("game_progress_spttt", "3");
  render(path, { difficulty: 3 });
  expect(flags.mounted).not.toHaveBeenCalled();
  expect(container.querySelectorAll("[data-cell]")).toHaveLength(81);
  click(button("Pular"));
  expect(container.querySelector("output")?.textContent).toBe(`${path}:${path === ROUTES.SPTTT_AI ? 3 : ""}`);
  expect(recordTutorialHistory).toHaveBeenCalledWith(SPTTT_TUTORIAL, "dismissed");
});
it("bypasses onboarding for an active room and redirects direct practice to the lobby", () => {
  flags.online = true; render();
  expect(container.querySelector("output")?.textContent).toContain(ROUTES.SPTTT_MP_LOBBY);
  expect(recordTutorialHistory).not.toHaveBeenCalled();
});
it("seen history enters normal gameplay directly", () => {
  flags.unseen = false; render(ROUTES.SPTTT_GAME);
  expect(flags.mounted).toHaveBeenCalled();
});
it("completes all five exercises with exactly one Continue through the real board in StrictMode without mounting normal match effects", () => {
  render(ROUTES.SPTTT_AI, { difficulty: 1 });
  click(cell(4, 2)); tick();
  click(cell(4, 2));
  expect(container.querySelector('[data-tutorial-destination="true"]')?.getAttribute("data-target")).toBe("smallboard-2");
  expect(button("Continuar")).toBeUndefined(); expect(button("Dica")).toBeUndefined();
  tick(4300);
  expect(cell(2, 6).getAttribute("aria-label")).toContain(": O");
  click(cell(6, 4)); tick(1000);
  expect(container.querySelectorAll('[data-tutorial-target="true"]')).toHaveLength(0);
  click(button("Dica")); expect(cell(7, 1).hasAttribute("data-tutorial-target")).toBe(false);
  click(button("Dica")); expect(cell(7, 1).getAttribute("data-tutorial-target")).toBe("true");
  click(cell(7, 1)); tick(3800); expect(button("Dica")).toBeUndefined(); click(button("Continuar"));
  click(cell(8, 8)); tick(1500);
  click(cell(2, 2)); expect(container.textContent).toContain("Você venceu!");
  expect(recordTutorialHistory).not.toHaveBeenCalled();
  tick(); expect(recordTutorialHistory).toHaveBeenCalledExactlyOnceWith(SPTTT_TUTORIAL, "completed");
  expect(flags.mounted).not.toHaveBeenCalled(); expect(localStorage.getItem("game_progress_spttt")).toBeNull();
  expect([...container.querySelectorAll("[data-cell]")].every(node => node.getAttribute("aria-label")?.endsWith(": vazia"))).toBe(true);
  click(button("Repetir tutorial")); expect(container.querySelector("[data-stage]")?.getAttribute("data-stage")).toBe("1");
  expect(recordTutorialHistory).toHaveBeenCalledTimes(1);
  click(button("Pular")); expect(container.querySelector("output")?.textContent).toBe(`${ROUTES.SPTTT_AI}:1`);
});
it("touch requires preview then confirmation, and an incorrect legal move restores the exercise", () => {
  render();
  act(() => cell(4, 5).dispatchEvent(new Event("touchstart", { bubbles: true })));
  expect(container.querySelector('[data-phase="active"]')).not.toBeNull();
  act(() => cell(4, 5).dispatchEvent(new Event("touchstart", { bubbles: true })));
  expect(container.querySelector('[data-tutorial-popup="feedback"]')?.textContent).toBe("Tente completar a linha de X.");
  expect(cell(4, 5).getAttribute("aria-label")).toContain(": X");
  tick(2600); expect(cell(4, 5).getAttribute("aria-label")).toContain(": vazia");
  act(() => cell(4, 2).dispatchEvent(new Event("touchstart", { bubbles: true })));
  act(() => cell(4, 2).dispatchEvent(new Event("touchstart", { bubbles: true })));
  expect(container.textContent).toContain("Tabuleiro conquistado!");
});
it("normal local input respects interaction locking and keeps keyboard click support", () => {
  const changed = vi.fn();
  act(() => root.render(<SPTTT gameState={fixture(2)} interactionLocked onGameStateChange={changed} />));
  click(cell(4, 0)); expect(changed).not.toHaveBeenCalled();
  act(() => root.render(<SPTTT gameState={fixture(2)} onGameStateChange={changed} />));
  click(cell(4, 0)); expect(changed).toHaveBeenCalledOnce();
});
it("reuses normal board, cell and SVG classes and preserves them while practice input is locked", () => {
  const board = fixture(1), onAttempt = vi.fn();
  const appearance = () => ({
    board: container.querySelector('[data-target="bigboard"]')?.className,
    smallBoards: [...container.querySelectorAll('[data-target^="smallboard-"]')].map(node => node.className),
    cells: [...container.querySelectorAll('[data-cell]')].map(node => node.className),
    symbols: [...container.querySelectorAll('[data-cell] svg')].map(node => node.outerHTML),
  });
  act(() => root.render(<SPTTT gameState={board} />));
  const normal = appearance();
  act(() => root.render(<SPTTT gameState={board} practice={{ onAttempt, target: null, destination: null, revision: 1 }} />));
  expect(appearance()).toEqual(normal);
  act(() => root.render(<SPTTT gameState={board} interactionLocked practice={{ onAttempt, target: null, destination: null, revision: 2 }} />));
  expect(appearance()).toEqual(normal);
  click(cell(4, 2)); expect(onAttempt).not.toHaveBeenCalled();
});
it("stage 3 hints give a clue before exposing and focusing the target", () => {
  render(); click(cell(4, 2)); tick();
  expect(button("Dica")).toBeUndefined();
  click(cell(4, 2)); tick(4300); click(cell(6, 4)); tick(1000);
  expect(document.activeElement).not.toBe(cell(7, 1));
  click(button("Dica"));
  expect(container.querySelector('[data-tutorial-popup="instruction"]')!.textContent).toContain("mesmo lugar");
  expect(cell(7, 1).hasAttribute("data-tutorial-target")).toBe(false);
  expect(document.activeElement).not.toBe(cell(7, 1));
  click(button("Dica"));
  expect(cell(7, 1).dataset.tutorialTarget).toBe("true");
  expect(document.activeElement).toBe(cell(7, 1));
});
it("keeps legal-miss routing and docks corrections outside the playable board", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute("data-stage")) return new DOMRect(0, 0, 1000, 600);
    if (this.hasAttribute("data-cell")) return new DOMRect(300, 400, 30, 30);
    return new DOMRect(100, 100, 120, 120);
  });
  render(); click(cell(4, 2)); tick(); click(cell(4, 2)); tick(4300); click(cell(6, 4)); tick(1000);
  click(cell(7, 0));
  const feedback = container.querySelector('[data-tutorial-popup="feedback"]')!;
  expect(feedback.getAttribute("data-feedback-placement")).toBe("popup-area");
  expect(feedback.closest('[data-target="bigboard"]')).toBeNull();
  expect(feedback.textContent).toContain("outro tabuleiro");
  expect(container.querySelector('[data-pointer-kind="sending"]')).not.toBeNull();
  expect(container.querySelector('[data-tutorial-destination="true"]')?.getAttribute("data-target")).toBe("smallboard-0");
  click(cell(7, 1)); expect(cell(7, 1).getAttribute("aria-label")).toContain("vazia");
  tick(2600); expect(cell(7, 0).getAttribute("aria-label")).toContain("vazia");
});
it("fits the pointer viewBox to measured scene dimensions on resize", () => {
  let portrait = false;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute("data-stage")) return new DOMRect(0, 0, portrait ? 600 : 1000, portrait ? 1000 : 600);
    if (this.hasAttribute("data-tutorial-popup")) return new DOMRect(10, 100, 120, 80);
    return new DOMRect(200, 100, 300, 300);
  });
  render();
  const svg = () => container.querySelector("[data-tutorial-pointers]")!;
  expect(svg().getAttribute("viewBox")).toBe("0 0 1000 600");
  expect(svg().hasAttribute("preserveAspectRatio")).toBe(false);
  expect(svg().querySelectorAll("g path")).toHaveLength(2);
  portrait = true;
  act(() => window.dispatchEvent(new Event("resize")));
  expect(svg().getAttribute("viewBox")).toBe("0 0 600 1000");
});
it("works with blocked storage and validates return context and unlocked difficulty", () => {
  for (const method of ["getItem", "setItem", "removeItem"] as const) vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error("Blocked"); });
  expect(allowedDifficulty(4)).toBe(1);
  expect(validateReturn({ destination: "/untrusted" })).toEqual(menuReturn);
  expect(() => saveReturn({ destination: ROUTES.SPTTT_GAME }, "test")).not.toThrow();
  expect(readReturn(null, "test")).toEqual(menuReturn);
  render(); click(button("Pular"));
  expect(container.querySelector("output")?.textContent).toContain(ROUTES.SPTTT_RULES);
});
it("session return backup is scoped to its history entry", () => {
  saveReturn({ destination: ROUTES.SPTTT_GAME }, "one");
  expect(readReturn(null, "one").destination).toBe(ROUTES.SPTTT_GAME);
  expect(readReturn(null, "two")).toEqual(menuReturn);
  localStorage.setItem("game_progress_spttt", "2");
  expect(validateReturn({ destination: ROUTES.SPTTT_AI, difficulty: 4 }).difficulty).toBe(1);
  expect(validateReturn({ destination: ROUTES.SPTTT_AI, difficulty: 2 }).difficulty).toBe(2);
});

it("remounts phase popups and animates the authored O while keeping input locked", () => {
  render();
  const first = container.querySelector('[data-tutorial-popup="instruction"]');
  click(cell(4, 2));
  expect(container.querySelector('[data-tutorial-popup="instruction"]')).not.toBe(first);
  expect(button("Continuar")).toBeUndefined();
  tick();
  expect(button("Dica")).toBeUndefined();
  expect(container.querySelectorAll('[data-tutorial-target]')).toHaveLength(0);
  act(() => cell(4, 2).dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  expect(container.querySelector('[data-target="smallboard-2"]')?.className).toContain("previewNext");
  expect(container.querySelector('[data-phase="active"]')).not.toBeNull();
  click(cell(4, 2)); tick(2500);
  expect(container.textContent).toContain("Vez de O.");
  tick(300);
  expect(cell(2, 6).querySelector('[data-tutorial-spawned]')).not.toBeNull();
  expect(cell(6, 0).getAttribute("aria-disabled")).toBe("true");
  click(cell(6, 0)); expect(cell(6, 0).getAttribute("aria-label")).toContain("vazia");
  tick(1500); expect(cell(6, 0).getAttribute("aria-disabled")).toBe("false");
});
