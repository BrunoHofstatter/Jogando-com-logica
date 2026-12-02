// Hidden Caça Soma rework prototype. Each level authors its exact tiles;
// targets stay random within each round's range or list.

export type SelectionRule = 2 | 3 | '2-or-3';
export type RoundTarget = { range: [number, number] } | { list: number[] };

export interface NovoLevel {
  id: string;            // URL slug
  name: string;          // Display name
  numbers: number[];     // Positive integers, repeats allowed, ascending
  columns: number;
  selection: SelectionRule;
  rounds: RoundTarget[];
  starTimes: { two: number; three: number }; // Seconds; provisional until play-tested
}

const list = (...values: number[]): RoundTarget => ({ list: values });

// Pairs only. Each board is built around its targets so that most tiles you look at
// have a partner on the board; levels grow in board size and number size.
export const novoLevels: NovoLevel[] = [
  {
    // 8 small numbers; almost every tile pairs to 9 or 10.
    id: '1', name: '1', columns: 4, selection: 2,
    numbers: [2, 3, 4, 5, 5, 6, 7, 8],
    rounds: [list(9, 10), list(9, 10), list(9, 10)],
    starTimes: { two: 30, three: 20 },
  },
  {
    // A clean run from 2 to 11; first sums past 10.
    id: '2', name: '2', columns: 5, selection: 2,
    numbers: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    rounds: [list(12, 13), list(12, 13), list(12, 13), list(12, 13, 14)],
    starTimes: { two: 40, three: 28 },
  },
  {
    // Two runs, 4–9 and 11–16, that mirror each other around 20.
    id: '3', name: '3', columns: 4, selection: 2,
    numbers: [4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16],
    rounds: [list(19, 20), list(20, 21), list(19, 20, 21), list(19, 20, 21)],
    starTimes: { two: 48, three: 32 },
  },
  {
    // Same board size, bigger numbers: pairs mirror each other around 50.
    id: '4', name: '4', columns: 4, selection: 2,
    numbers: [12, 14, 17, 19, 21, 23, 27, 29, 31, 33, 36, 38],
    rounds: [list(48, 50), list(50, 52), list(48, 50, 52), list(48, 50, 52)],
    starTimes: { two: 56, three: 38 },
  },
  {
    // 16 tiles mirrored around 60, with two tiles that only pair for 58 or 62.
    id: '5', name: '5', columns: 4, selection: 2,
    numbers: [11, 14, 17, 19, 22, 24, 26, 28, 32, 34, 36, 38, 41, 43, 46, 49],
    rounds: [list(58, 60), list(60, 62), list(58, 60, 62), list(59, 60, 61), list(58, 60, 62)],
    starTimes: { two: 75, three: 50 },
  },
  {
    // Player-designed: targets chosen first, tiles picked to fit them.
    id: 'cc', name: 'CC', columns: 4, selection: 2,
    numbers: [5, 8, 12, 13, 14, 15, 15, 18, 19, 20, 20, 25, 30, 42, 43, 50],
    rounds: [list(23, 27), list(30, 40), list(42, 45), list(55, 57)],
    starTimes: { two: 70, three: 45 },
  },
  {
    // Each row is a run of five: 1–5, 10–14, 20–24, 30–34. Targets say which rows pair up.
    id: '6', name: '6', columns: 5, selection: 2,
    numbers: [1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 20, 21, 22, 23, 24, 30, 31, 32, 33, 34],
    rounds: [list(25, 26), list(35, 36), list(35, 36), list(25, 26, 27), list(44, 45, 46), list(34, 35, 36)],
    starTimes: { two: 85, three: 60 },
  },
  {
    // 20 big numbers. Every tile pairs to 85, but some rounds ask for 80–90 instead.
    id: '7', name: '7', columns: 5, selection: 2,
    numbers: [14, 17, 21, 23, 26, 29, 31, 34, 37, 39, 46, 48, 51, 54, 56, 59, 62, 64, 68, 71],
    rounds: [list(80, 82), list(84, 85, 86), list(85, 87), list(88, 90), list(84, 85, 86), list(80, 85, 90)],
    starTimes: { two: 100, three: 70 },
  },
];

export const getNovoLevel = (id: string | undefined) => novoLevels.find(level => level.id === id);

export const getNextNovoLevel = (id: string) => novoLevels[novoLevels.findIndex(level => level.id === id) + 1];
