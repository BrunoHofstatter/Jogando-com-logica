// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StopMultiplayerRoundPhase } from "../Logic/multiplayer/types";
import StopMultiplayerGamePage from "./multiplayerGamePage";

const online = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
  submitAnswerSnapshot: vi.fn(), pressStop: vi.fn(), requestRematch: vi.fn(), leave: vi.fn(),
}));
vi.mock("../Hooks/useStopMultiplayer", () => ({
  useStopMultiplayer: () => ({ ...online.current, submitAnswerSnapshot: online.submitAnswerSnapshot, pressStop: online.pressStop, requestRematch: online.requestRematch }),
  leaveStopMultiplayerRoom: online.leave,
}));

let container: HTMLDivElement, root: Root, interruptionCount: number, serverTimeOffsetMs: number;
const player = (id: string, name: string) => ({ id, name, connected: true, isHost: id === "p1", totalScore: 0, joinedAt: 0 });
function round(phase: StopMultiplayerRoundPhase, roundNumber = 1) {
  const now = Date.now();
  return {
    roundNumber, difficulty: "d1", phase, startedAt: now, safetyEndsAt: now + 120_000, phaseEndsAt: now + 120_000,
    stoppedByPlayerId: null, lockedAt: null, resultsByPlayerId: {},
    round: { magicNumber: 5 + roundNumber, columns: 2, boxes: [1, 2].map(operand => ({ id: `box-${operand}`, kind: "single", operation: "+", operand })) },
  };
}
/** Every server broadcast is a new state object, even when nothing changed for this player. */
function show(connectionStatus: string, currentRound: ReturnType<typeof round>) {
  if (connectionStatus === "connecting") interruptionCount += 1;
  online.current = {
    connectionStatus, interruptionCount, serverTimeOffsetMs, roomCode: "ABCD", playerId: "p1", errorMessage: null,
    state: {
      status: "playing", settings: { roundCount: 5 }, players: [player("p1", "Ana"), player("p2", "Bia")],
      currentRoundNumber: currentRound.roundNumber, currentRound: { ...currentRound }, winnerPlayerIds: [], rematchPlayerIds: [],
    },
  };
  act(() => root.render(<MemoryRouter><StopMultiplayerGamePage /></MemoryRouter>));
}
const inputs = () => [...container.querySelectorAll("input")];
function type(index: number, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(inputs()[index], value);
    inputs()[index].dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const lastSent = () => online.submitAnswerSnapshot.mock.calls[online.submitAnswerSnapshot.mock.calls.length - 1]?.[0];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.clearAllMocks(); interruptionCount = 0; serverTimeOffsetMs = 0;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount()); container.remove();
  vi.useRealTimers(); vi.unstubAllGlobals();
});

it("sends each typed answer while connected, without repeating unchanged ones", () => {
  const current = round("playing");
  show("playing", current);
  type(0, "7");
  expect(lastSent()).toEqual(["7", ""]);
  type(1, "8");
  expect(lastSent()).toEqual(["7", "8"]);
  const calls = online.submitAnswerSnapshot.mock.calls.length;
  show("playing", current); // For example, another player's update.
  expect(online.submitAnswerSnapshot).toHaveBeenCalledTimes(calls);
});

it("sends answers typed during an interruption once the room recovers", () => {
  const current = round("playing");
  show("playing", current);
  type(0, "7");
  online.submitAnswerSnapshot.mockClear();

  show("connecting", current); // This player, or any classmate, lost the connection.
  type(1, "8");
  expect(online.submitAnswerSnapshot).not.toHaveBeenCalled();
  show("playing", current);
  expect(online.submitAnswerSnapshot.mock.calls).toEqual([[["7", "8"]]]);
});

it("sends again when a second interruption could have swallowed the answers", () => {
  const current = round("playing");
  show("playing", current);
  type(0, "7");
  show("connecting", current);
  show("playing", current); // The server ignores this one if another classmate is still away.
  show("connecting", current);
  online.submitAnswerSnapshot.mockClear();
  show("playing", current);
  expect(online.submitAnswerSnapshot.mock.calls).toEqual([[["7", ""]]]);
});

it("sends again when an interruption ends before the page could show it", () => {
  const current = round("playing");
  show("playing", current);
  type(0, "7");
  online.submitAnswerSnapshot.mockClear();
  interruptionCount += 1; // Interrupted and restored in one network batch: "connecting" is never rendered.
  show("playing", current);
  expect(online.submitAnswerSnapshot.mock.calls).toEqual([[["7", ""]]]);
});

it("does not replace the server's saved answers with blanks after a page reload", () => {
  const current = round("playing");
  show("connecting", current);
  show("playing", current);
  expect(online.submitAnswerSnapshot).not.toHaveBeenCalled();
});

it("sends a cleared answer after an interruption", () => {
  const current = round("playing");
  show("playing", current);
  type(0, "7");
  online.submitAnswerSnapshot.mockClear();
  show("connecting", current);
  type(0, "");
  expect(online.submitAnswerSnapshot).not.toHaveBeenCalled();
  show("playing", current);
  expect(online.submitAnswerSnapshot.mock.calls).toEqual([[["", ""]]]);
});

it("starts each round blank and never sends the previous round's answers", () => {
  show("playing", round("playing"));
  type(0, "7"); type(1, "8");
  show("playing", round("results"));
  online.submitAnswerSnapshot.mockClear();
  show("playing", round("countdown", 2));
  show("playing", round("playing", 2));
  expect(inputs().map(input => input.value)).toEqual(["", ""]);
  expect(online.submitAnswerSnapshot).not.toHaveBeenCalled();
});

it("stops only with every answer filled, and otherwise points at the blank one", () => {
  show("playing", round("playing"));
  const stop = () => act(() => container.querySelector<HTMLButtonElement>('[data-target="stopbutton"]')!.click());
  type(0, "7");
  stop();
  expect(online.pressStop).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(inputs()[1]);
  type(1, "8");
  stop();
  expect(online.pressStop).toHaveBeenCalledWith(["7", "8"]);
});

it.each([0, 600_000, -600_000])("shows the server's round time when the device clock is off by %i ms", (deviceError) => {
  const current = round("playing");
  const serverNow = Date.now() + 5_000; // Five seconds into the round.
  serverTimeOffsetMs = -deviceError;
  vi.setSystemTime(serverNow + deviceError);
  show("playing", current);
  expect(container.textContent).toContain("Tempo: 5 segundos");
  show("playing", { ...current, phase: "countdown", phaseEndsAt: serverNow + 3_000 });
  expect(container.textContent).toContain("Começa em 3 segundos");
});
