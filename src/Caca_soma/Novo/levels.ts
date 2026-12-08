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
  example?: boolean;     // Earlier design kept for comparison; listed after the current levels
}

const list = (...values: number[]): RoundTarget => ({ list: values });

export const novoLevels: NovoLevel[] = [
  // Current levels. Fixed single targets for levels 1-3, target lists from level 4 on.
  {
    // Simple 1-8 board; 9 pairs every tile.
    id: 'n1', name: '1', columns: 4, selection: 2,
    numbers: [1, 2, 3, 4, 5, 6, 7, 8],
    rounds: [list(7), list(9), list(11)],
    starTimes: { two: 25, three: 16 },
  },
  {
    // Introduces repeated numbers: 4 can be 2 + 2 and 8 can be 4 + 4.
    id: 'n2', name: '2', columns: 3, selection: 2,
    numbers: [1, 2, 2, 3, 4, 4, 5, 6, 7],
    rounds: [list(4), list(8), list(11)],
    starTimes: { two: 28, three: 18 },
  },
  {
    // Introduces gaps (no 3 or 9); targets climb by 3.
    id: 'n3', name: '3', columns: 5, selection: 2,
    numbers: [1, 2, 4, 5, 6, 7, 8, 10, 11, 12],
    rounds: [list(9), list(12), list(15), list(18)],
    starTimes: { two: 40, three: 26 },
  },
  {
    // Target lists begin. Two rows: top row alone, then mixed rows, then bottom row alone.
    id: '4a', name: '4A', columns: 5, selection: 2,
    numbers: [1, 2, 3, 4, 5, 10, 11, 12, 13, 14],
    rounds: [list(6, 7, 8), list(13, 14, 15), list(15, 16), list(23, 24, 25)],
    starTimes: { two: 45, three: 30 },
  },
  {
    // Same idea as 4A with set tiles instead of rows, to compare the two.
    id: '4b', name: '4B', columns: 5, selection: 2,
    numbers: [1, 2, 4, 5, 7, 8, 10, 11, 13, 14],
    rounds: [list(8, 9, 10), list(12, 13), list(15, 16), list(15, 17, 19)],
    starTimes: { two: 45, three: 30 },
  },
  {
    // Multiples of 10. Rows whose last digits add to 10: 3-6 pairs with 14-17 and 34-37,
    // 23-26 pairs with 14-17 and 34-37, and 4 + 6 makes 10.
    id: 'm10', name: 'M10', columns: 4, selection: 2,
    numbers: [3, 4, 5, 6, 14, 15, 16, 17, 23, 24, 25, 26, 34, 35, 36, 37],
    rounds: [list(20, 30), list(40, 50), list(10, 20), list(60, 70), list(30, 40)],
    starTimes: { two: 80, three: 55 },
  },
  {
    // Three close options per round, spread over 30-60. Tiles found by search.
    id: 'x26', name: 'X26', columns: 4, selection: 2,
    numbers: [4, 6, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 27, 28, 29, 43],
    rounds: [list(42, 43, 44), list(33, 34, 35), list(52, 53, 54), list(38, 39, 40), list(47, 48, 49)],
    starTimes: { two: 85, three: 60 },
  },
  {
    // X26 with row runs instead (F = fileiras), 4 rounds.
    id: 'x26f', name: 'X26F', columns: 4, selection: 2,
    numbers: [6, 7, 8, 9, 14, 15, 16, 17, 23, 24, 25, 26, 32, 33, 34, 35],
    rounds: [list(40, 41, 42), list(57, 58, 59), list(30, 31, 32), list(48, 49, 50)],
    starTimes: { two: 70, three: 48 },
  },

  // Earlier designs, kept as examples. Pairs only; boards built around their targets.
  {
    // 8 small numbers; almost every tile pairs to 9 or 10.
    id: '1', name: 'E1', example: true, columns: 4, selection: 2,
    numbers: [2, 3, 4, 5, 5, 6, 7, 8],
    rounds: [list(9, 10), list(9, 10), list(9, 10)],
    starTimes: { two: 30, three: 20 },
  },
  {
    // A clean run from 2 to 11; first sums past 10.
    id: '2', name: 'E2', example: true, columns: 5, selection: 2,
    numbers: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    rounds: [list(12, 13), list(12, 13), list(12, 13), list(12, 13, 14)],
    starTimes: { two: 40, three: 28 },
  },
  {
    // Two runs, 4–9 and 11–16, that mirror each other around 20.
    id: '3', name: 'E3', example: true, columns: 4, selection: 2,
    numbers: [4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16],
    rounds: [list(19, 20), list(20, 21), list(19, 20, 21), list(19, 20, 21)],
    starTimes: { two: 48, three: 32 },
  },
  {
    // Same board size, bigger numbers: pairs mirror each other around 50.
    id: '4', name: 'E4', example: true, columns: 4, selection: 2,
    numbers: [12, 14, 17, 19, 21, 23, 27, 29, 31, 33, 36, 38],
    rounds: [list(48, 50), list(50, 52), list(48, 50, 52), list(48, 50, 52)],
    starTimes: { two: 56, three: 38 },
  },
  {
    // 16 tiles mirrored around 60, with two tiles that only pair for 58 or 62.
    id: '5', name: 'E5', example: true, columns: 4, selection: 2,
    numbers: [11, 14, 17, 19, 22, 24, 26, 28, 32, 34, 36, 38, 41, 43, 46, 49],
    rounds: [list(58, 60), list(60, 62), list(58, 60, 62), list(59, 60, 61), list(58, 60, 62)],
    starTimes: { two: 75, three: 50 },
  },
  {
    // Player-designed: targets chosen first, tiles picked to fit them.
    id: 'cc', name: 'CC', example: true, columns: 4, selection: 2,
    numbers: [5, 8, 12, 13, 14, 15, 15, 18, 19, 20, 20, 25, 30, 42, 43, 50],
    rounds: [list(23, 27), list(30, 40), list(42, 45), list(55, 57)],
    starTimes: { two: 70, three: 45 },
  },
  {
    // Each row is a run of five: 1–5, 10–14, 20–24, 30–34. Targets say which rows pair up.
    id: '6', name: 'E6', example: true, columns: 5, selection: 2,
    numbers: [1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 20, 21, 22, 23, 24, 30, 31, 32, 33, 34],
    rounds: [list(25, 26), list(35, 36), list(35, 36), list(25, 26, 27), list(44, 45, 46), list(34, 35, 36)],
    starTimes: { two: 85, three: 60 },
  },
  {
    // 20 big numbers. Every tile pairs to 85, but some rounds ask for 80–90 instead.
    id: '7', name: 'E7', example: true, columns: 5, selection: 2,
    numbers: [14, 17, 21, 23, 26, 29, 31, 34, 37, 39, 46, 48, 51, 54, 56, 59, 62, 64, 68, 71],
    rounds: [list(80, 82), list(84, 85, 86), list(85, 87), list(88, 90), list(84, 85, 86), list(80, 85, 90)],
    starTimes: { two: 100, three: 70 },
  },
];

export const getNovoLevel = (id: string | undefined) => novoLevels.find(level => level.id === id);

// "Next level" stays inside the same group, so the last current level doesn't lead into the examples.
export const getNextNovoLevel = (id: string) => {
  const index = novoLevels.findIndex(level => level.id === id);
  const next = novoLevels[index + 1];
  return next && Boolean(next.example) === Boolean(novoLevels[index]?.example) ? next : undefined;
};
