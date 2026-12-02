// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SPTTTTutorialController } from "./SPTTTTutorialController";
import { fixture, SPTTT_TUTORIAL } from "./lesson";
import { applyMove, checkBoardWinner, getAvailableMoves } from "../Logic/v2";
import { readTutorialHistory } from "../../Shared/Tutorial/tutorialHistory";

vi.mock("../../Shared/Tutorial/tutorialHistory", async original => ({
  ...await original<typeof import("../../Shared/Tutorial/tutorialHistory")>(),
  recordTutorialHistory: vi.fn(),
}));
import { recordTutorialHistory } from "../../Shared/Tutorial/tutorialHistory";

let c: SPTTTTutorialController;
const tick = (time = 4000) => vi.advanceTimersByTime(time);
function sending() { c.attempt({ boardIndex: 4, cellIndex: 2 }); tick(); }
function follow() { sending(); c.attempt({ boardIndex: 4, cellIndex: 2 }); tick(4300); }
function choose() { follow(); c.attempt({ boardIndex: 6, cellIndex: 4 }); tick(1000); }
function free() { choose(); c.attempt({ boardIndex: 7, cellIndex: 1 }); tick(3800); c.continue(); }
function final() { free(); c.attempt({ boardIndex: 8, cellIndex: 8 }); tick(1500); }
beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); c = new SPTTTTutorialController(); c.start(); });
afterEach(() => { c.dispose(); vi.useRealTimers(); });

it("finishes the small board using production rules and locks double input", () => {
  const before = c.getSnapshot().board;
  const expected = applyMove(before, { boardIndex: 4, cellIndex: 2 });
  c.attempt({ boardIndex: 4, cellIndex: 2 });
  expect(expected.ok).toBe(true);
  if (expected.ok) expect(c.getSnapshot().board).toEqual(expected.state);
  expect(c.getSnapshot().board.boardWinners[4]).toBe("X");
  const accepted = c.getSnapshot();
  c.attempt({ boardIndex: 2, cellIndex: 0 });
  expect(c.getSnapshot()).toBe(accepted);
  tick(); expect(c.getSnapshot().stage).toBe(2);
});

it("demonstrates both directions with actual alternating moves", () => {
  sending();
  c.attempt({ boardIndex: 4, cellIndex: 2 });
  expect(c.getSnapshot().board.activeBoard).toBe(2);
  expect(c.getSnapshot().board.currentPlayer).toBe("O");
  tick(2500); expect(c.getSnapshot().phase).toBe("demonstration");
  tick(300);
  expect(c.getSnapshot().board.boards[2][6]).toBe("O");
  expect(c.getSnapshot().board.activeBoard).toBe(6);
  expect(c.getSnapshot().board.currentPlayer).toBe("X");
  tick(1500); c.attempt({ boardIndex: 6, cellIndex: 4 });
  expect(c.getSnapshot().board.activeBoard).toBe(4);
  expect(c.getSnapshot().connection).toEqual({ boardIndex: 6, cellIndex: 4 });
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])("accepts any empty cell %s when following O", cellIndex => {
  follow(); c.attempt({ boardIndex: 6, cellIndex });
  expect(c.getSnapshot().phase).toBe("observation");
  expect(c.getSnapshot().board.boards[6][cellIndex]).toBe("X");
});

it("previews legal alternatives, restores the exact state and escalates hints without skipping", () => {
  choose(); const board = c.getSnapshot().board;
  for (let attempt = 0; attempt < 4; attempt++) {
    c.attempt({ boardIndex: 7, cellIndex: 0 });
    expect(c.getSnapshot().message).toContain("outro tabuleiro");
    expect(c.getSnapshot().board.boards[7][0]).toBe("X");
    expect(c.getSnapshot().hint).toBe(attempt >= 2 ? 2 : attempt === 1 ? 1 : 0);
    expect(c.getSnapshot().connection).toEqual({ boardIndex: 7, cellIndex: 0 });
    tick(2600);
    expect(c.getSnapshot().board).toBe(board);
    expect(c.getSnapshot().connection).toBeNull();
    expect(c.getSnapshot().stage).toBe(3);
  }
  expect(c.getSnapshot().hint).toBe(2);
  c.attempt({ boardIndex: 7, cellIndex: 1 });
  expect(c.getSnapshot().board.activeBoard).toBe(1);
});

it("explains an occupied cell and an inactive board without changing the fixture", () => {
  const board = c.getSnapshot().board;
  c.attempt({ boardIndex: 4, cellIndex: 0 });
  expect(c.getSnapshot().message).toContain("ocupada"); tick(2600);
  c.attempt({ boardIndex: 0, cellIndex: 0 });
  expect(c.getSnapshot().message).toContain("destacado"); tick(2600);
  expect(c.getSnapshot().board).toBe(board);
});

it("opens only unfinished boards after O sends X to a won board", () => {
  free(); const s = c.getSnapshot();
  expect(s.board.activeBoard).toBeNull();
  expect(s.board.boards[6][0]).toBe("O");
  expect(s.board.boardWinners[0]).toBe("X"); expect(s.board.boardWinners[4]).toBeNull();
  expect(getAvailableMoves(s.board).every(move => move.boardIndex !== 0)).toBe(true);
  c.attempt({ boardIndex: 0, cellIndex: 5 });
  expect(c.getSnapshot().message).toContain("terminou");
});

it("wins the large board before recording completion and resets to a clean starting board", () => {
  final(); c.attempt({ boardIndex: 2, cellIndex: 2 });
  expect(c.getSnapshot().board.winner).toBe("X");
  expect(c.getSnapshot().board.winningLine).toEqual([0, 1, 2]);
  expect(recordTutorialHistory).not.toHaveBeenCalled();
  tick();
  expect(recordTutorialHistory).toHaveBeenCalledExactlyOnceWith(SPTTT_TUTORIAL, "completed");
  expect(c.getSnapshot().phase).toBe("completed");
  expect(c.getSnapshot().board.boards.flat().every(cell => cell === null)).toBe(true);
  c.start(); expect(c.getSnapshot().stage).toBe(1);
  expect(recordTutorialHistory).toHaveBeenCalledTimes(1);
});

it.each(["dispose", "skip", "start"] as const)("%s cancels pending work without an accidental completion", method => {
  final(); c.attempt({ boardIndex: 2, cellIndex: 2 }); c[method](); tick(20000);
  expect(recordTutorialHistory).not.toHaveBeenCalledWith(SPTTT_TUTORIAL, "completed");
  if (method === "skip") expect(recordTutorialHistory).toHaveBeenCalledWith(SPTTT_TUTORIAL, "dismissed");
});

it("pauses observation and opponent timers while hidden", () => {
  c.attempt({ boardIndex: 4, cellIndex: 2 }); tick(1000); c.setVisible(false); tick(20000);
  expect(c.getSnapshot().stage).toBe(1);
  c.setVisible(true); tick(3000); expect(c.getSnapshot().stage).toBe(2);
  c.attempt({ boardIndex: 4, cellIndex: 2 }); tick(2500); c.setVisible(false); tick(20000);
  expect(c.getSnapshot().phase).toBe("demonstration");
  c.setVisible(true); tick(1800); expect(c.getSnapshot().board.currentPlayer).toBe("X");
});

it("fixtures agree with actual board outcomes and never contain a premature match win", () => {
  for (const stage of [1, 2, 3, 4, 5]) {
    const state = fixture(stage);
    expect(state.boardWinners).toEqual(state.boards.map(checkBoardWinner));
    expect(getAvailableMoves(state).length).toBeGreaterThan(0);
    expect(state.winner).toBeNull();
  }
  expect(readTutorialHistory(SPTTT_TUTORIAL).completed).toBe(false);
});

it.each(Array.from({ length: 9 }, (_, i) => i))("authors a legal distinct reply for initial cell %s", d => {
  sending(); c.attempt({ boardIndex: 4, cellIndex: d });
  const before = c.getSnapshot().board;
  tick(2800);
  const reply = c.getSnapshot().spawned!;
  expect(reply.boardIndex).toBe(d);
  expect(reply.cellIndex).not.toBe(d); expect(reply.cellIndex).not.toBe(4);
  expect(applyMove(before, reply).ok).toBe(true);
  expect(c.getSnapshot().board.boardWinners[reply.cellIndex]).toBeNull();
  tick(1500);
  expect(c.getSnapshot().phase).toBe("active");
  for (const move of getAvailableMoves(c.getSnapshot().board)) {
    // The first legal follow-up is sufficient to finish each initial branch.
    c.attempt(move); break;
  }
  tick(1000); expect(c.getSnapshot().stage).toBe(3);
});
it("uses version 2 and hints only on objectives, with two levels", () => {
  expect(SPTTT_TUTORIAL).toEqual({ game: "spttt", scope: "core", version: 2 });
  c.hint(); expect(c.getSnapshot().hint).toBe(1);
  c.hint(); c.hint(); expect(c.getSnapshot().hint).toBe(2);
  sending(); c.hint(); expect(c.getSnapshot().hint).toBe(0);
  choose(); c.hint(); expect(c.getSnapshot().hint).toBe(1);
  c.hint(); expect(c.getSnapshot().hint).toBe(2);
});

it.each(["dispose", "skip", "start"] as const)("%s invalidates the authored opponent wait", method => {
  sending(); c.attempt({ boardIndex: 4, cellIndex: 4 }); tick(2500);
  expect(c.getSnapshot().phase).toBe("demonstration");
  c[method](); const snapshot = c.getSnapshot(); tick(20000);
  expect(c.getSnapshot()).toBe(snapshot);
});
it("keeps free-choice misses hint-free and explains the lower board in stage 3", () => {
  choose(); const board = c.getSnapshot().board;
  c.attempt({ boardIndex: 1, cellIndex: 0 });
  expect(c.getSnapshot().message).toBe("Você joga no tabuleiro de baixo.");
  expect(c.getSnapshot().board).toBe(board); tick(2600);
  c.attempt({ boardIndex: 7, cellIndex: 1 }); tick(3800); c.continue();
  for (let i = 0; i < 3; i++) { c.attempt({ boardIndex: 0, cellIndex: 5 }); tick(2600); }
  expect(c.getSnapshot().hint).toBe(0);
});
