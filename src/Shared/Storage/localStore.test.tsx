// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as cacaSoma from "../../Caca_soma/Logic/levelProgress";
import * as stop from "../../Stop/Logic/levelsConfig";
import Jogos from "../../Main/Pages/Jogos";
import StopGamePage from "../../Stop/Pages/StopGamePage";
import DynamicTutorial, { useTutorialCompleted } from "../Components/DynamicTutorial";
import { forgetUnsaved, readLocal, removeLocal, writeLocal } from "./localStore";

let container: HTMLDivElement, root: Root;
const denied = () => { throw new DOMException("denied", "SecurityError"); };
/** Real browsers refuse the property itself, not only its methods. */
const blockStorage = () => { vi.spyOn(window, "localStorage", "get").mockImplementation(denied); };
const fillStorage = () => vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount()); container.remove();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  forgetUnsaved(() => true);
});

describe("local store", () => {
  it("uses the browser's storage when it works", () => {
    writeLocal("key", "1");
    expect(localStorage.getItem("key")).toBe("1");
    localStorage.setItem("key", "2"); // Another tab, or the progress reset, stays visible.
    expect(readLocal("key")).toBe("2");
    removeLocal("key");
    expect(readLocal("key")).toBeNull();
  });

  it("remembers values for this page when storage is blocked", () => {
    blockStorage();
    expect(readLocal("key")).toBeNull();
    writeLocal("key", "1");
    expect(readLocal("key")).toBe("1");
    removeLocal("key");
    expect(readLocal("key")).toBeNull();
  });

  it("prefers a newer value that did not fit over the older stored one", () => {
    writeLocal("key", "old");
    const full = fillStorage();
    writeLocal("key", "new");
    expect(readLocal("key")).toBe("new");
    full.mockRestore();
    writeLocal("key", "newest");
    expect(localStorage.getItem("key")).toBe("newest");
    expect(readLocal("key")).toBe("newest");
  });
});

describe("deleting progress on the games page", () => {
  function deleteProgress(): string {
    vi.stubGlobal("confirm", () => true);
    act(() => root.render(<MemoryRouter><Jogos /></MemoryRouter>));
    const button = [...container.querySelectorAll("button")].find(node => node.textContent?.includes("Deletar"));
    act(() => button!.click());
    return container.textContent!;
  }

  it("works on stored progress", () => {
    expect(deleteProgress()).toContain("Não havia progresso salvo neste dispositivo.");
    stop.saveLevelStars(1, 3);
    expect(deleteProgress()).toContain("Progresso deletado.");
    expect(stop.getLevelStars(1)).toBe(0);
  });

  it.each([["blocked", blockStorage], ["full", fillStorage]])("also clears progress remembered while storage is %s", (_, breakStorage) => {
    breakStorage();
    stop.saveLevelStars(1, 3);
    writeLocal("key", "1");
    expect(deleteProgress()).toContain("Progresso deletado.");
    expect(stop.getLevelStars(1)).toBe(0);
    expect(readLocal("key")).toBe("1"); // Not progress.
  });

  it("says so when blocked storage leaves nothing to delete", () => {
    blockStorage();
    expect(deleteProgress()).toContain("Não foi possível deletar o progresso.");
  });
});

describe("games with blocked storage", () => {
  beforeEach(blockStorage);

  it("unlocks Stop levels during the session", () => {
    expect(stop.getCurrentLevelId()).toBe(1);
    stop.saveLevelStars(1, 3);
    expect(stop.getLevelStars(1)).toBe(3);
    expect(stop.isLevelUnlocked(2)).toBe(true);
  });

  it("unlocks Caça Soma levels during the session", () => {
    expect(cacaSoma.getCurrentLevelId()).toBe(1);
    cacaSoma.unlockAllLevelProgress();
    expect(cacaSoma.getCurrentLevelId()).toBeGreaterThan(1);
  });

  it("opens the Stop game instead of crashing", () => {
    vi.useFakeTimers();
    act(() => root.render(<MemoryRouter><StopGamePage /></MemoryRouter>));
    expect(container.childElementCount).toBeGreaterThan(0);
  });

  it("lets a tutorial finish and remembers it for the session", () => {
    vi.useFakeTimers();
    let completed = false;
    function Probe() { completed = useTutorialCompleted("blocked_v1")[0]; return null; }
    act(() => root.render(<Probe />));
    expect(completed).toBe(false);

    const onFinish = vi.fn();
    act(() => root.render(<DynamicTutorial styles={{}} storageKey="blocked_v1" steps={[{ id: "only", title: "Passo", body: "Texto" }]} onFinish={onFinish} />));
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(onFinish).toHaveBeenCalledWith(true);

    act(() => root.render(<Probe />));
    expect(completed).toBe(true);
  });
});
