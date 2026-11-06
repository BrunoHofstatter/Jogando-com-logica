// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { getSelectedBombLevel, setSelectedBombLevel } from "./selectedLevel";
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
it("defaults to 1, persists valid choices, and rejects invalid values", () => {
  expect(getSelectedBombLevel()).toBe(1);
  for (const id of [1, 2, 3] as const) { setSelectedBombLevel(id); expect(getSelectedBombLevel()).toBe(id); }
  for (const value of ["99", "no", "", "null"]) { localStorage.setItem("bombgame_selected_level_v1", value); expect(getSelectedBombLevel()).toBe(1); }
});
it("keeps playing when storage is unavailable", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("blocked"); });
  expect(getSelectedBombLevel()).toBe(1); expect(() => setSelectedBombLevel(2)).not.toThrow();
});
