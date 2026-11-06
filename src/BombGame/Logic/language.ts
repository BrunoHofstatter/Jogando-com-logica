import type { BombRole, IntentResult } from "./level1";
export type SymbolId = "star" | "square" | "circle" | "triangle";
export type IconId = "heart" | "x" | "flag" | "music";
export type LanguageSectionId = 1 | 2 | 3 | 4;
export interface WordPlacement { word: string; row: number; col: number; direction: "horizontal" | "vertical" }
export interface LanguageMistake { section: LanguageSectionId; row: 0 | 1 | null; value: string | number | null }
export interface LanguageState {
  symbolSentence: SymbolId[]; symbolKey: { symbol: SymbolId; word: string }[]; symbolAnswer: number | null;
  gridRows: number; gridCols: number; grid: string[]; placements: WordPlacement[]; targetWord: "SOMA";
  foundWord: { start: number; end: number } | null; wrongWordCells: number[] | null;
  iconOrderBomb: IconId[]; iconKeyManual: { icon: IconId; word: string }[]; iconSolution: IconId[]; iconProgress: IconId[]; iconRevision: number;
  spelledCalculations: { expression: string; result: number }[]; spelledAnswers: [string | null, string | null];
  completedSections: LanguageSectionId[]; lastEventId: number; lastMistake: LanguageMistake | null; lastNotice: { kind: "not_a_word"; eventId: number } | null;
}
export type LanguageIntent =
  | { type: "language_submit_symbol_answer"; value: number }
  | { type: "language_select_word"; start: number; end: number }
  | { type: "language_select_icon"; icon: IconId; revision: number }
  | { type: "language_submit_spelled"; row: 0 | 1; value: string };
const words = ["SOMA", "MENOS", "VEZES", "LADO"];
const icons: IconId[] = ["heart", "x", "flag", "music"];
function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1));[items[i], items[j]] = [items[j], items[i]]; } return items;
}
export function segmentCells(cols: number, start: number, end: number): number[] {
  const a = Math.min(start, end), b = Math.max(start, end);
  if (Math.floor(a / cols) !== Math.floor(b / cols) && a % cols !== b % cols) return [];
  const step = Math.floor(a / cols) === Math.floor(b / cols) ? 1 : cols;
  return Array.from({ length: (b - a) / step + 1 }, (_, i) => a + i * step);
}
export function readSegment(grid: readonly string[], cols: number, start: number, end: number): string {
  if (![start, end].every(i => Number.isInteger(i) && i >= 0 && i < grid.length)) return "";
  return segmentCells(cols, start, end).map(i => grid[i]).join("");
}
function makeGrid(random: () => number): { grid: string[]; placements: WordPlacement[] } {
  for (let attempt = 0; attempt < 128; attempt++) {
    const grid = Array<string>(42).fill(""); const placements: WordPlacement[] = [];
    for (const word of words) for (let trial = 0; trial < 80; trial++) {
      const horizontal = random() < .5;
      const row = Math.floor(random() * (horizontal ? 6 : 7 - word.length));
      const col = Math.floor(random() * (horizontal ? 8 - word.length : 7));
      const cells = Array.from(word, (_, i) => row * 7 + col + i * (horizontal ? 1 : 7));
      if (cells.some((cell, i) => grid[cell] && grid[cell] !== word[i])) continue;
      cells.forEach((cell, i) => { grid[cell] = word[i]; });
      placements.push({ word, row, col, direction: horizontal ? "horizontal" : "vertical" }); break;
    }
    if (placements.length !== 4) continue;
    for (let i = 0; i < 42; i++) if (!grid[i]) grid[i] = String.fromCharCode(65 + Math.floor(random() * 26));
    if (words.every(word => {
      let count = 0;
      for (let i = 0; i < 42; i++) for (const step of [1, 7]) {
        const end = i + (word.length - 1) * step;
        if ((step === 7 || Math.floor(i / 7) === Math.floor(end / 7)) && readSegment(grid, 7, i, end) === word) count++;
      } return count === 1;
    })) return { grid, placements };
  }
  return { grid: ["SOMABCD", "MENOSFG", "VEZESHI", "LADOJKL", "QRSTUVW", "XYZBCDF"].join("").split(""), placements: words.map((word, row) => ({ word, row, col: 0, direction: "horizontal" })) };
}
export function createLanguageState(random: () => number = Math.random): LanguageState {
  return {
    symbolSentence: ["star", "square", "circle", "triangle"], symbolKey: [{ symbol: "square", word: "lados" }, { symbol: "circle", word: "tem" }, { symbol: "triangle", word: "um quadrado" }, { symbol: "star", word: "Quantos" }], symbolAnswer: null,
    gridRows: 6, gridCols: 7, ...makeGrid(random), targetWord: "SOMA", foundWord: null, wrongWordCells: null,
    iconOrderBomb: shuffle([...icons], random), iconKeyManual: shuffle(icons.map((icon, i) => ({ icon, word: ["Árvore", "Escola", "Janela", "Pé"][i] })), random), iconSolution: [...icons], iconProgress: [], iconRevision: 0,
    spelledCalculations: [{ expression: "27 + 32", result: 59 }, { expression: "95 − 20", result: 75 }], spelledAnswers: [null, null], completedSections: [], lastEventId: 0, lastMistake: null, lastNotice: null,
  };
}
export function numberToPortugueseWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 99) throw new RangeError("Número fora do intervalo");
  const small = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "catorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
  return n < 20 ? small[n] : ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"][Math.floor(n / 10)] + (n % 10 ? ` e ${small[n % 10]}` : "");
}
const normalize = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
export function applyLanguageIntent(state: LanguageState, role: BombRole, raw: unknown): IntentResult {
  const rejected = { accepted: false, mistake: false, completed: false };
  if (role !== "bomb" || !raw || typeof raw !== "object") return rejected;
  const intent = raw as Record<string, unknown>;
  let section: LanguageSectionId; let wrong = false; let row: 0 | 1 | null = null; let value: string | number | null = null;
  if (intent.type === "language_submit_symbol_answer") {
    section = 1;
    if (state.completedSections.includes(section) || typeof intent.value !== "number" || !Number.isInteger(intent.value) || intent.value < 0 || intent.value > 999) return rejected;
    value = intent.value; wrong = value !== 4;
    if (!wrong) { state.symbolAnswer = value; state.completedSections.push(section); }
  } else if (intent.type === "language_select_word") {
    section = 2;
    if (state.completedSections.includes(section) || typeof intent.start !== "number" || typeof intent.end !== "number") return rejected;
    const word = readSegment(state.grid, state.gridCols, intent.start, intent.end); if (!word) return rejected;
    state.wrongWordCells = null;
    if (word === state.targetWord) { state.foundWord = { start: Math.min(intent.start, intent.end), end: Math.max(intent.start, intent.end) }; state.completedSections.push(section); }
    else if (words.includes(word)) { wrong = true; value = word; state.wrongWordCells = segmentCells(state.gridCols, intent.start, intent.end); }
    else state.lastNotice = { kind: "not_a_word", eventId: state.lastEventId + 1 };
  } else if (intent.type === "language_select_icon") {
    section = 3;
    if (state.completedSections.includes(section) || intent.revision !== state.iconRevision || !icons.includes(intent.icon as IconId) || state.iconProgress.includes(intent.icon as IconId)) return rejected;
    state.iconRevision++; wrong = intent.icon !== state.iconSolution[state.iconProgress.length];
    if (!wrong) { state.iconProgress.push(intent.icon as IconId); if (state.iconProgress.length === 4) state.completedSections.push(section); }
  } else if (intent.type === "language_submit_spelled") {
    section = 4;
    if ((intent.row !== 0 && intent.row !== 1) || typeof intent.value !== "string" || intent.value.length > 60 || !intent.value.trim() || state.spelledAnswers[intent.row] !== null) return rejected;
    row = intent.row; value = intent.value; wrong = normalize(value) !== normalize(numberToPortugueseWords(state.spelledCalculations[row].result));
    if (!wrong) { state.spelledAnswers[row] = numberToPortugueseWords(state.spelledCalculations[row].result); if (state.spelledAnswers.every(a => a !== null)) state.completedSections.push(section); }
  } else return rejected;
  state.lastEventId++; state.lastMistake = wrong ? { section, row, value } : null;
  if (state.lastNotice?.eventId !== state.lastEventId) state.lastNotice = null;
  return { accepted: true, mistake: wrong, completed: state.completedSections.length === 4 };
}
