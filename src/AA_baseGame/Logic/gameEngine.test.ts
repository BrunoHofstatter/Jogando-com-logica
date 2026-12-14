import { describe, expect, it } from "vitest";
import { gameConfig } from "./gameConfig";
import { GameEngine } from "./gameEngine";
import { gameRules } from "./gameRules";
import type { GameEvent } from "./types";

describe("AA_baseGame legacy Checkers engine", () => {
  it("initializes an 8x8 board with 12 checkers per player and player 1 starting", () => {
    const engine = new GameEngine();
    const events: GameEvent[] = [];
    engine.addEventListener((event) => events.push(event));

    const state = engine.initializeGame(gameConfig, gameRules);

    expect(state.board).toHaveLength(8);
    expect(state.board[0]).toHaveLength(8);
    expect(state.currentPlayer).toBe(1);
    expect(state.gamePhase).toBe("playing");
    expect(engine.countPieces(state, { owner: 0 })).toBe(12);
    expect(engine.countPieces(state, { owner: 1 })).toBe(12);
    expect(engine.validateGameState(state)).toBe(true);
    expect(state.playerData).toEqual({ 0: {}, 1: {} });
    expect(events.map((e) => e.type)).toEqual(["turn_start"]);
  });

  it("executes valid diagonal moves, rejects invalid moves, and switches turns", () => {
    const engine = new GameEngine();
    const state = engine.initializeGame(gameConfig, gameRules);

    // Player 1 moves downward from (2, 1) to (3, 0)
    const moved = engine.executeAction(
      state,
      { type: "move", from: { row: 2, col: 1 }, to: { row: 3, col: 0 } },
      gameRules,
    );

    expect(moved).toBe(true);
    expect(state.board[2][1]).toBeNull();
    expect(state.board[3][0]?.owner).toBe(1);
    expect(state.currentPlayer).toBe(0);
    expect(state.turnCount).toBe(1);

    // Move player 0 forward from (5, 0) to (4, 1) and advance a turn so (5, 0) is empty,
    // then verify moving backward onto the empty (5, 0) square is rejected strictly by direction.
    const player0Moved = engine.executeAction(
      state,
      { type: "move", from: { row: 5, col: 0 }, to: { row: 4, col: 1 } },
      gameRules,
    );
    expect(player0Moved).toBe(true);
    expect(state.currentPlayer).toBe(1);

    expect(
      engine.executeAction(
        state,
        { type: "move", from: { row: 2, col: 3 }, to: { row: 3, col: 2 } },
        gameRules,
      ),
    ).toBe(true);
    expect(state.currentPlayer).toBe(0);
    expect(state.board[5][0]).toBeNull();

    const backward = engine.executeAction(
      state,
      { type: "move", from: { row: 4, col: 1 }, to: { row: 5, col: 0 } },
      gameRules,
    );
    expect(backward).toBe(false);
    expect(state.currentPlayer).toBe(0);
  });

  it("captures an opponent piece on a two-square diagonal jump and detects win when opponent has no moves", () => {
    const engine = new GameEngine();
    const state = engine.initializeGame(
      {
        ...gameConfig,
        initialSetup: [
          { type: "checker", row: 2, col: 1, owner: 1, data: { isKing: false } },
          { type: "checker", row: 3, col: 2, owner: 0, data: { isKing: false } },
        ],
      },
      gameRules,
    );

    const captureAction = engine
      .getAvailableActions(state, gameRules, { row: 2, col: 1 })
      .find((action) => action.type === "capture");

    expect(captureAction).toEqual({
      type: "capture",
      from: { row: 2, col: 1 },
      to: { row: 4, col: 3 },
    });

    const captured = engine.executeAction(state, captureAction!, gameRules);

    expect(captured).toBe(true);
    expect(state.board[3][2]).toBeNull();
    expect(state.board[4][3]?.owner).toBe(1);
    expect(captureAction?.capturedPiece?.owner).toBe(0);

    // After turn passes to player 0, player 0 has no pieces left so checkWinCondition reports player 1 as winner
    expect(state.currentPlayer).toBe(0);
    const win = gameRules.checkWinCondition(state);
    expect(win).toEqual({
      winner: 1,
      reason: "Player 1 has no valid moves!",
    });
  });
});
