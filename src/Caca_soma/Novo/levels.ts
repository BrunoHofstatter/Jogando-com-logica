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

const range = (min: number, max: number): RoundTarget => ({ range: [min, max] });
const list = (...values: number[]): RoundTarget => ({ list: values });

export const novoLevels: NovoLevel[] = [
  {
    id: 'a', name: 'A', columns: 5, selection: 2,
    numbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    rounds: [range(4, 6), range(7, 10), range(8, 14), range(10, 15)],
    starTimes: { two: 50, three: 35 },
  },
  {
    id: 'b', name: 'B', columns: 4, selection: 2,
    numbers: [4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19, 21, 22, 23],
    rounds: [list(20, 30), list(20, 30), list(30, 40), list(30, 40), list(30, 40)],
    starTimes: { two: 75, three: 50 },
  },
  {
    id: 'c', name: 'C', columns: 5, selection: 3,
    numbers: [3, 5, 5, 7, 8, 9, 10, 12, 12, 14, 15, 16, 18, 20, 20, 22, 24, 25, 27, 30],
    rounds: [range(30, 40), range(35, 45), range(40, 50), range(45, 55), range(50, 60)],
    starTimes: { two: 110, three: 75 },
  },
  {
    id: 'cc', name: 'CC', columns: 4, selection: 2,
    numbers: [5, 8, 12, 13, 14, 15, 15, 18, 19, 20, 20, 25, 30, 42, 43, 50],
    rounds: [list(23, 27), list(30, 40), list(42, 45), list(55, 57)],
    starTimes: { two: 70, three: 45 },
  },
  {
    id: 'd', name: 'D', columns: 5, selection: '2-or-3',
    numbers: [2, 3, 4, 5, 6, 7, 8, 9, 15, 18, 22, 26, 29, 33, 35, 38, 41, 44, 47, 50, 53, 56, 59, 62, 65],
    rounds: [range(60, 75), range(65, 80), range(70, 85), range(75, 90), range(80, 95), range(85, 100)],
    starTimes: { two: 130, three: 90 },
  },
  {
    id: 'e', name: 'E', columns: 5, selection: '2-or-3',
    numbers: [17, 19, 23, 23, 28, 31, 34, 36, 36, 39, 42, 45, 47, 48, 51, 53, 56, 58, 61, 64, 67, 69, 72, 74, 78],
    rounds: [range(90, 110), range(100, 120), range(110, 130), range(120, 140), range(130, 150), range(100, 120)],
    starTimes: { two: 160, three: 110 },
  },
];

export const getNovoLevel = (id: string | undefined) => novoLevels.find(level => level.id === id);

export const getNextNovoLevel = (id: string) => novoLevels[novoLevels.findIndex(level => level.id === id) + 1];
