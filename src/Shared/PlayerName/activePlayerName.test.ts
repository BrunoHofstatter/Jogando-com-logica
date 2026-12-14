// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getActivePlayerName,
  normalizePlayerName,
  setActivePlayerName,
} from "./activePlayerName";

afterEach(() => {
  vi.restoreAllMocks();
  setActivePlayerName("");
  localStorage.clear();
});

describe("activePlayerName", () => {
  it("trims whitespace and caps names at 20 characters", () => {
    expect(normalizePlayerName("   ")).toBe("");
    expect(normalizePlayerName("  Ana Clara  ")).toBe("Ana Clara");
    expect(normalizePlayerName("12345678901234567890EXTRA")).toBe("12345678901234567890");
  });

  it("persists normalized names to localStorage and removes the key when cleared", () => {
    expect(getActivePlayerName()).toBe("");

    setActivePlayerName("  Beto  ");
    expect(localStorage.getItem("active_player_name_v1")).toBe("Beto");
    expect(getActivePlayerName()).toBe("Beto");

    setActivePlayerName("   ");
    expect(localStorage.getItem("active_player_name_v1")).toBeNull();
    expect(getActivePlayerName()).toBe("");
  });

  it("retains the in-memory name when browser storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(() => setActivePlayerName("  Caio  ")).not.toThrow();
    expect(getActivePlayerName()).toBe("Caio");
  });
});
