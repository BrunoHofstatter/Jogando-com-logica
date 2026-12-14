// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearActiveClassroomSession,
  getActiveClassroomSession,
  setActiveClassroomSession,
  useActiveClassroomSession,
  type ActiveClassroomSession,
} from "./activeClassroomSession";

afterEach(() => {
  clearActiveClassroomSession();
  localStorage.clear();
  vi.useRealTimers();
});

describe("activeClassroomSession", () => {
  it("normalizes codes, persists valid sessions, rejects invalid or expired ones, and clears storage", () => {
    const future = Date.now() + 60_000;
    setActiveClassroomSession({ code: " abcd ", expiresAt: future });

    expect(getActiveClassroomSession()).toEqual({ code: "ABCD", expiresAt: future });
    expect(JSON.parse(localStorage.getItem("active_classroom_session_v1") ?? "null")).toEqual({
      code: "ABCD",
      expiresAt: future,
    });

    // Invalid code (contains excluded chars I/0/L/O or wrong length) clears active session
    setActiveClassroomSession({ code: "I0LO", expiresAt: future });
    expect(getActiveClassroomSession()).toBeNull();
    expect(localStorage.getItem("active_classroom_session_v1")).toBeNull();

    setActiveClassroomSession({ code: "ABC", expiresAt: future });
    expect(getActiveClassroomSession()).toBeNull();

    // Already-expired timestamp clears active session
    setActiveClassroomSession({ code: "EFGH", expiresAt: Date.now() - 1000 });
    expect(getActiveClassroomSession()).toBeNull();
  });

  it("auto-clears when expiry timer fires and syncs subscribers via useActiveClassroomSession and storage events", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    const previousActEnv = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

    const observed: Array<ActiveClassroomSession | null> = [];
    function Probe() {
      const session = useActiveClassroomSession();
      observed.push(session);
      return null;
    }

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => {
        root.render(<Probe />);
      });
      expect(observed[observed.length - 1]).toBeNull();

      const expiresAt = Date.now() + 5_000;
      act(() => {
        setActiveClassroomSession({ code: "mnpr", expiresAt });
      });
      expect(observed[observed.length - 1]).toEqual({ code: "MNPR", expiresAt });

      // Cross-tab storage event updates the hook state
      const crossTabSession = { code: "WXYZ", expiresAt: Date.now() + 10_000 };
      localStorage.setItem("active_classroom_session_v1", JSON.stringify(crossTabSession));
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: "active_classroom_session_v1" }));
      });
      expect(observed[observed.length - 1]).toEqual(crossTabSession);

      // Advancing past expiresAt clears session automatically
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(observed[observed.length - 1]).toBeNull();
      expect(getActiveClassroomSession()).toBeNull();
      expect(localStorage.getItem("active_classroom_session_v1")).toBeNull();
    } finally {
      act(() => {
        root.unmount();
      });
      (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = previousActEnv;
    }
  });
});
