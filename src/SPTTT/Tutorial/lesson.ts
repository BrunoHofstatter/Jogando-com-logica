import { checkBoardWinner, createInitialState, type MoveIntent, type SptttState } from "../Logic/v2";
import type { TutorialIdentity } from "../../Shared/Tutorial/tutorialHistory";

export const SPTTT_TUTORIAL: TutorialIdentity = { game: "spttt", scope: "core", version: 2 };
export const boardNames = ["de cima, à esquerda", "de cima, no meio", "de cima, à direita", "do meio, à esquerda", "central", "do meio, à direita", "de baixo, à esquerda", "de baixo, no meio", "de baixo, à direita"];
export const cellNames = ["de cima, à esquerda", "de cima, no meio", "de cima, à direita", "do meio, à esquerda", "central", "do meio, à direita", "de baixo, à esquerda", "de baixo, no meio", "de baixo, à direita"];

export function fixture(stage: number): SptttState {
  const state = createInitialState();
  if (stage === 1 || stage === 5) {
    const board = stage === 1 ? 4 : 2;
    state.activeBoard = board;
    state.boards[board] = ["X", "X", null, "O", "O", null, null, null, null];
    if (stage === 5) {
      state.boards[0] = ["X", "X", "X", "O", "O", null, null, null, null];
      state.boards[1] = ["X", "X", "X", "O", "O", null, null, null, null];
      state.boards[7][4] = "O";
      state.boards[8][4] = "O";
    }
  } else if (stage === 2) state.activeBoard = 4;
  else if (stage === 3) state.activeBoard = 7;
  else if (stage === 4) {
    state.boards[0] = ["X", "X", "X", "O", "O", null, null, null, null];
    state.currentPlayer = "O";
    state.boards[6][4] = "O";
    state.activeBoard = 6;
  }
  state.boardWinners = state.boards.map(checkBoardWinner);
  state.turnCount = state.boards.flat().filter(Boolean).length;
  return state;
}

export function objective(stage: number): MoveIntent | null {
  if (stage === 1) return { boardIndex: 4, cellIndex: 2 };
  if (stage === 3) return { boardIndex: 7, cellIndex: 1 };
  if (stage === 5) return { boardIndex: 2, cellIndex: 2 };
  return null;
}

/** Deterministic legal reply with a visually distinct destination. */
export function opponentMove(state: SptttState): MoveIntent {
  const boardIndex = state.activeBoard!;
  const cells = [8 - boardIndex, ...Array.from({ length: 9 }, (_, i) => i)];
  const cellIndex = cells.find(c => c !== boardIndex && c !== 4 && state.boards[boardIndex][c] === null && state.boardWinners[c] === null);
  if (cellIndex === undefined) throw new Error("No authored tutorial reply");
  return { boardIndex, cellIndex };
}
