import { expect, it } from "vitest";
import { applyLanguageIntent, createLanguageState, numberToPortugueseWords, readSegment, type LanguageState, type LanguageSectionId } from "./language";
import { projectBombLevel } from "./levelViews";
import type { SharedViewState } from "./multiplayer/protocol";
function seeded(seed: number) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }
function selectWord(s: LanguageState, word: string, reverse = false) {
  const p = s.placements.find(p => p.word === word)!; const start = p.row * 7 + p.col, end = start + (word.length - 1) * (p.direction === "horizontal" ? 1 : 7);
  return { type: "language_select_word", start: reverse ? end : start, end: reverse ? start : end };
}
it("generates 600 unique, uppercase, bounded grids and independently shuffled icon permutations", () => {
  const orders = new Set<string>(), manualOrders = new Set<string>(); let different = 0;
  for (let seed = 0; seed < 600; seed++) {
    const s = createLanguageState(seeded(seed));
    expect(s.gridRows).toBe(6); expect(s.gridCols).toBe(7); expect(s.grid).toHaveLength(42); expect(s.grid.join("")).toMatch(/^[A-Z]{42}$/);
    for (const word of ["SOMA", "MENOS", "VEZES", "LADO"]) {
      let count = 0;
      for (let i = 0; i < 42; i++) for (const step of [1, 7]) { const end = i + (word.length - 1) * step; if ((step === 7 || Math.floor(i / 7) === Math.floor(end / 7)) && readSegment(s.grid, 7, i, end) === word) count++; }
      expect(count).toBe(1);
      const p = selectWord(s, word); expect(readSegment(s.grid, 7, p.start, p.end)).toBe(word);
    }
    expect([...s.iconOrderBomb].sort()).toEqual(["flag", "heart", "music", "x"]);
    const order = s.iconKeyManual.map(k => k.icon); expect([...order].sort()).toEqual([...s.iconOrderBomb].sort());
    orders.add(s.iconOrderBomb.join()); manualOrders.add(order.join()); if (order.join() !== s.iconOrderBomb.join()) different++;
  }
  expect(orders.size).toBe(24); expect(manualOrders.size).toBe(24); expect(different).toBeGreaterThan(400);
  for (const random of [() => 0, () => .999999]) expect(createLanguageState(random).placements).toHaveLength(4);
});
it("validates symbol answers and rejects solved inputs", () => {
  const s = createLanguageState();
  for (const value of [1.5, "4", -1, 1000, NaN]) expect(applyLanguageIntent(s, "bomb", { type: "language_submit_symbol_answer", value }).accepted).toBe(false);
  expect(applyLanguageIntent(s, "bomb", { type: "language_submit_symbol_answer", value: 3 }).mistake).toBe(true);
  expect(applyLanguageIntent(s, "bomb", { type: "language_submit_symbol_answer", value: 4 }).mistake).toBe(false);
  expect(s.completedSections).toEqual([1]); expect(applyLanguageIntent(s, "bomb", { type: "language_submit_symbol_answer", value: 4 }).accepted).toBe(false);
});
it("accepts either endpoint order, charges only distractors and rejects invalid segments", () => {
  for (const reverse of [false, true]) { const s = createLanguageState(); expect(applyLanguageIntent(s, "bomb", selectWord(s, "SOMA", reverse)).accepted).toBe(true); expect(s.completedSections).toEqual([2]); expect(applyLanguageIntent(s, "bomb", selectWord(s, "SOMA")).accepted).toBe(false); }
  const s = createLanguageState();
  for (const word of ["MENOS", "VEZES", "LADO"]) { expect(applyLanguageIntent(s, "bomb", selectWord(s, word)).mistake).toBe(true); expect(s.wrongWordCells?.length).toBe(word.length); }
  const event = s.lastEventId;
  expect(applyLanguageIntent(s, "bomb", { type: "language_select_word", start: 0, end: 1 })).toMatchObject({ accepted: true, mistake: false }); expect(s.lastNotice).toEqual({ kind: "not_a_word", eventId: event + 1 });
  for (const [start, end] of [[0, 8], [-1, 4], [0, 42], [0, 1.5]]) expect(applyLanguageIntent(s, "bomb", { type: "language_select_word", start, end }).accepted).toBe(false);
});
it("preserves icon progress on mistakes and rejects repeats and stale revisions", () => {
  const s = createLanguageState(); const send = (icon: string, revision = s.iconRevision) => applyLanguageIntent(s, "bomb", { type: "language_select_icon", icon, revision });
  expect(send("heart").mistake).toBe(false); expect(send("music").mistake).toBe(true); expect(s.iconProgress).toEqual(["heart"]);
  expect(send("x", 0).accepted).toBe(false); expect(send("heart").accepted).toBe(false); expect(send("invalid").accepted).toBe(false);
  for (const icon of ["x", "flag", "music"]) send(icon); expect(s.completedSections).toEqual([3]);
});
it("normalizes words while rejecting malformed text and charging incorrect answers", () => {
  for (const value of ["Cinquenta e Nove", "  cinqüenta   e nove "]) { const s = createLanguageState(); expect(applyLanguageIntent(s, "bomb", { type: "language_submit_spelled", row: 0, value }).mistake).toBe(false); expect(s.spelledAnswers[0]).toBe("cinquenta e nove"); }
  const s = createLanguageState(); const send = (value: unknown, row = 0) => applyLanguageIntent(s, "bomb", { type: "language_submit_spelled", row, value });
  for (const value of ["59", "cinquenta"]) { expect(send(value).mistake).toBe(true); expect(s.lastMistake?.row).toBe(0); }
  for (const value of ["", "   ", "a".repeat(61), 59, null]) expect(send(value).accepted).toBe(false);
  expect(send("SETENTA E CINCO", 1).mistake).toBe(false); expect(send("setenta e cinco", 1).accepted).toBe(false);
});
it.each([[0, "zero"], [1, "um"], [10, "dez"], [15, "quinze"], [20, "vinte"], [21, "vinte e um"], [59, "cinquenta e nove"], [75, "setenta e cinco"], [99, "noventa e nove"]])("spells %s", (n, word) => expect(numberToPortugueseWords(n as number)).toBe(word));
function permutations(items: LanguageSectionId[]): LanguageSectionId[][] { return items.length ? items.flatMap(i => permutations(items.filter(j => j !== i)).map(rest => [i, ...rest])) : [[]]; }
it("allows all 24 completion orders and only completes after all sections", () => {
  for (const order of permutations([1, 2, 3, 4])) {
    const s = createLanguageState();
    for (const [index, section] of order.entries()) {
      const intents = section === 1 ? [{ type: "language_submit_symbol_answer", value: 4 }] : section === 2 ? [selectWord(s, "SOMA")] : section === 3 ? s.iconSolution.map((icon, revision) => ({ type: "language_select_icon", icon, revision })) : [{ type: "language_submit_spelled", row: 0, value: "cinquenta e nove" }, { type: "language_submit_spelled", row: 1, value: "setenta e cinco" }];
      for (const [i, intent] of intents.entries()) { expect(applyLanguageIntent(s, "manual", intent).accepted).toBe(false); expect(applyLanguageIntent(s, "bomb", intent).completed).toBe(index === 3 && i === intents.length - 1); }
    }
  }
});
it("whitelists each role payload", () => {
  const s = createLanguageState(); const shared: SharedViewState = { roundId: "test", phase: "playing", lives: 3, hintsEnabled: true, countdownEndsAt: null, timerEndsAt: null, replayCountdownEndsAt: null, replayVotes: [], completedSections: [], eventId: 0, mistake: null, resultReason: null };
  const bomb = projectBombLevel({ id: 2, state: s }, "bomb", shared), manual = projectBombLevel({ id: 2, state: s }, "manual", shared);
  for (const key of ["placements", "targetWord", "iconSolution", "symbolKey", "spelledCalculations", "iconKeyManual"]) expect(bomb).not.toHaveProperty(key);
  for (const key of ["grid", "iconOrder", "iconProgress", "symbolAnswer", "spelledAnswers", "placements", "iconSolution"]) expect(manual).not.toHaveProperty(key);
  if (manual.levelId === 2 && manual.role === "manual") expect(manual.spelledCalculations).toEqual(["27 + 32", "95 − 20"]);
});
