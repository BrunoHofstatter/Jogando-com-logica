# Autonomous Maintenance & Cleanup Log

On-demand guide and persistent state tracker for recurring, low-intervention performance, testing, and code-cleanup sessions (for example, when spending spare model quota across multiple threads).

Read `AGENTS.md` first, then read this entire file before touching any code so you do not duplicate completed work, re-report already-flagged items, or modify off-limits areas.

## Session workflow (time-boxed loop)

1. **Check the clock:** Record the start time (`Get-Date` on Windows PowerShell) at the start of the session.
2. **Pick one focused pass:** Choose the highest-priority unchecked item from **Up next / safe queue** below, or—once the queue is drained or if the user scoped you to another area—discover a concrete, measurable, low-risk improvement in `src/` or `multiplayer-server/src/` that is not already covered in **Completed passes** or **Do not touch**.
3. **Lock behavior before refactoring:** Never refactor an untested module without adding behavior-locking tests for it first.
4. **Verify:** Run all relevant checks and confirm they pass:
   - `npm run test`
   - `npm run lint`
   - `npm run build`
   - `npm --prefix multiplayer-server run check`
5. **Cross-model review:** Before committing a pass, delegate a code review of the pass's `git diff` and changed files to a fresh **Gemini 4 Neon** subagent (`antigravity` / `gemini-4-neon`, `thought_level: "high"`), unless the user explicitly specifies another reviewer or asks to skip review. Ask the reviewer to check for:
   - unintended behavior, UX, or visual regressions;
   - React hook/effect, state, or multiplayer edge-case bugs;
   - performance regressions;
   - `AGENTS.md` violations (UTF-8 accents, `import.meta.env.BASE_URL`, fluid CSS, etc.);
   - unnecessary cosmetic churn.
6. **Fix & commit:** Address valid review findings yourself, re-run verification checks, update this file (check off or remove completed queue items, append to **Completed passes**, deduplicate any new findings in **Needs Bruno's approval**), and make **one clean commit** for the pass (unless the user asked not to commit).
7. **Check budget between passes:** Check `Get-Date` only after a pass is cleanly finished and verified.
   - If elapsed time is still under the user's soft time budget (default: 60 minutes if unspecified) **and** a meaningful, safe pass remains, start the next pass.
   - If past the budget, or if only cosmetic/risky work remains, stop cleanly. Never leave the working tree broken or mid-refactor, and never invent cosmetic churn just to fill time.

> **Running multiple threads in parallel:** If two threads run at the exact same time, they will not see each other's uncommitted updates to this file. For concurrent runs, the user should assign each thread a distinct module or queue item so edits do not collide.

## Hard guardrails (do not auto-apply)

- Do **not** change student-facing Brazilian Portuguese copy, game rules, difficulty/balance, timers, AI strength, or visual design.
- Do **not** remove Bootstrap (`bootstrap.min.css`) or rewrite `px`/`rem` layout CSS without explicit user approval.
- Do **not** delete legacy routes (`oldClass1`, `AA_baseGame`, etc.), root-level scripts, or apparently unused assets in `public/` without explicit user approval.
- When code and documentation disagree, **do not pick a side**—record the discrepancy under **Needs Bruno's approval** and keep current behavior intact.
- Do **not** push, deploy, or create extra Git worktrees unless the user explicitly asks.

---

## Up next / safe queue

*(Editable list. Remove or mark items done once completed; add newly discovered safe, verifiable improvements here. Baseline audited 2026-12-13 at `20bb683`: frontend & server `tsc` pass; `vitest` 510/512 with 2 timeouts; `eslint` 60 errors / 7 warnings; main bundle ~913 KB JS / ~794 KB CSS.)*

### Priority foundation (do in order first)

- [ ] **Zero remaining ESLint errors (6 errors / 7 warnings left after pass 8):** All 6 remaining errors are unused symbols/`any` in `src/RubiksClass/{Classes/oldClass1/old_class1.tsx,Components/hintButton.tsx,RubiksMainPage.tsx}`, which are waiting on the "keep or retire `oldClass1`" decision under **Needs Bruno's approval**, so leave them until that is answered. Hook-dependency warnings remain in `Caca_soma/Pages/VersusModePage.tsx`, `Caca_soma/componentes/{sorteio,timer}.tsx`, `AA_baseGame/Components/board-component.tsx`, and `Shared/Components/DynamicTutorial.tsx` (plus 2 `react-refresh` warnings). Adding those dependencies would change when effects re-run, so treat each as a behavior change: lock it with a test first or leave it suppressed with a comment. Do not remove `oldClass1` routes.

### High-value test coverage (any order, 1 pass per item)

- [x] **Stop Matemático unit tests (done in pass 9):** Covered `src/Stop/Logic/{stopRound,validationUtils,numberUtils,levelsConfig,gameConfig}.ts`, `src/Stop/Logic/multiplayer/{matchLogic,protocol}.ts`, and `multiplayer-server/src/stop/{stopAdapter,stopRoomStore}.ts` against `docs/games/stop.md`.
- [x] **Multiplayer server handler tests — Caça Coroa & shared room stores (done in pass 10):** Tested `registerRoomHandlers.ts`, `rooms/{roomStore,codeSafety,roomCode}.ts`, and `classrooms/classroomStore.ts` (join/leave, invalid codes/names, full/started rooms, out-of-turn/illegal moves, rematch, reconnect grace window + expiry, classroom broadcasts & teacher monitor).
- [x] **Multiplayer server handler tests — Guerra Matemática (done in pass 11):** Tested `multiplayer-server/src/sockets/registerMathWarRoomHandlers.ts` and `mathWar/mathWarAdapter.ts`.
- [x] **Multiplayer server handler tests — Super Jogo da Velha (done in pass 12):** Tested `multiplayer-server/src/sockets/registerSptttRoomHandlers.ts` and `spttt/sptttAdapter.ts`.
- [ ] **Multiplayer server handler tests — Stop Matemático:** Test `multiplayer-server/src/sockets/registerStopRoomHandlers.ts` (including non-host exit keeping match alive).
- [ ] **Multiplayer server handler tests — Caça Soma:** Test `multiplayer-server/src/sockets/registerCacaSomaRoomHandlers.ts` and `cacaSoma/cacaSomaAdapter.ts`.
- [ ] **Seeded random-playout ("fuzz") & AI stress tests:** Add deterministic seeded Vitest suites (no new dependencies) for `src/{CrownChase,MathWar,SPTTT,Caca_soma}/Logic/v2/`, especially untested `src/MathWar/Logic/v2/ai.ts`. Assert termination, state validity/serializability, AI legal moves + latency budget, and local-vs-server parity.

### Safe refactors & ongoing polish (after prerequisites)


- [ ] **Deduplicate shared multiplayer socket helpers** *(prerequisite: all 5 handler test items above completed)*: Extract duplicated helpers (`normalizeClassroomCode`, `emitError`, `broadcastClassroomRooms`, `getOpenClassroomRooms`, `normalizePlayerName`, `leaveAnyExistingRoom`, `handlePlayerExit`, `getClassroomChannel`) across `multiplayer-server/src/sockets/register*Handlers.ts` while preserving per-game lifecycle differences.
- [ ] **Pending approved Rubik's Class 3 fixes:** Check `repoSupport/recommended-changes.md` (`R3-3`, `R3-4`, remaining `R3-5`) and implement with tests if still pending.
- [ ] **Docs-vs-code drift sync (small safe updates):** Update `AGENTS.md` directory tree/context table (`src/GameTemplate/`, `src/Caca_soma/Novo/`, `docs/tutorials/{math-war,spttt}.md`, `docs/plans/tutorials/caca-soma-outline.md`) and verify links across `docs/`.

---

## Completed passes

*(Append-only log. Add one row per completed pass so future threads skip already-cleaned areas unless those files changed significantly afterward.)*

| Date | Commit | Area / files touched | Summary & before/after metrics | Reviewer |
|---|---|---|---|---|
| *(baseline)* | `20bb683` | — | Baseline recorded 2026-12-13: 510/512 tests (2 timeouts), 60 ESLint errors / 7 warnings, ~913 KB main JS / ~794 KB CSS. | — |
| 2026-12-13 | `dadc8ee` | `Class1Interactions.test.tsx`, `Class3ReviewInteractions.test.tsx` | Both tests take ~2.2–2.5 s alone but ~5–6 s under full-suite parallel load. Gave the two frame-by-frame simulations an explicit 20 s per-test timeout; no timings or assertions changed. Tests 510/512 → 512/512, three consecutive full runs. Root-cause render waste queued separately. | Gemini 4 Neon (high): no bugs; suggested batching frame ticks, and found the component render waste now in the queue |
| 2026-12-13 | `5d7ef06` | `Caca_soma/componentes/{GameButton,tabuleiro,timer,iniciar}.tsx`, `Caca_soma/Pages/VersusModePage.tsx`, `Stop/Logic/{gameConfig,gameLogic,levelsConfig}.ts`; deleted `CrownChase/Logic/{gameEngine,gameRules,gameConfig,types}.ts` (~1,100 lines, only imported each other) | `GameButton` called `useEffect` after an early `return null`. React silently tolerates the 1→0 hook change, so this was not a crash, but the Enter listener leaked after `gameOver` flipped (proven by a test that failed before the fix). Added `GameButton.test.tsx` and `VersusModePage.test.tsx` (full match to 5 points + restart). Removed unused imports and state, a dead helper, and a `@ts-ignore`. ESLint 60 → 24 errors (7 warnings unchanged); tests 512 → 515. | Gemini 4 Neon (high): no bugs; added its suggested "Enter does nothing before play" assertion |
| 2026-12-13 | `cea6aa8` | `src/App.tsx` | 51 route pages now load through `React.lazy` inside one `<Suspense fallback={null}>`. Eager on purpose: Home/Jogos/Sobre/Contato/Teste (global CSS), shell chrome, multiplayer leave helpers, and the three Rubik's lessons (cross-file `composes:` duplicates their CSS into each lazy chunk, which made equal-specificity overrides depend on visit order). Main bundle **913 KB → 479 KB JS (−48%)**, **794 KB → 329 KB CSS (−59%)**. Tests 515/515; a headless-Chromium smoke test rendered 13 routes, and old-vs-new screenshots matched (remaining diffs were animations and font-swap timing; a DevTools check confirmed the computed font). | Gemini 4 Neon (high): found the Rubik's `composes:` cascade bug (fixed by keeping the lessons eager); removed the redundant inner Suspense per its note; error handling for failed chunk loads went to approval |
| 2026-12-13 | `eaee486` | `src/Main/Components/RouteErrorBoundary.{tsx,module.css,test.tsx}`, `src/App.tsx` | Approved by Bruno. An error boundary around the lazy routes, keyed by path + query, shows "Ops! A página não abriu." with a connection or generic message and "Tentar de novo" (full reload, because `React.lazy` caches failed imports). Home/Return navigation recovers without a reload. No automatic `vite:preloadError` reload: offline it would replace the message with the browser's error page, and `gh-pages -a` keeps old chunks. Chromium check: offline navigation shows the message (desktop + phone), Home works while offline, and pages load again once online. Tests 515 → 520. | Gemini 4 Neon (high): found that the error was cleared on the same commit it was caught (fixed with `getDerivedStateFromProps`; the new test fails on the old logic), plus mobile press-effect and `min()` sizing issues (fixed) |
| 2026-12-13 | `b19abe2` | `RubiksClass/Classes/Class1_dimensions/{Class1Cube.tsx,Class1Interactions.test.tsx}` | The drag-cue loop now calls `setRotation` only when travel changes and `setFrame` only when travel or opacity changes, so still frames (~54% of each cycle) no longer re-render every sticker twice. A new `Profiler` test counts commits during the 1 s pause: 40 commits before, 0 after (it fails on the old code), then checks that the hand still moves. The long demo test dropped from ~3.1–4.0 s to ~1.4–2.1 s in a two-file run. The 20 s timeouts from pass 1 stay for now: the Class 3 test is a different component, and the Class 1 one still has little margin under full-suite load. Tests 521/521. | Gemini 4 Neon (high): no bugs; extended the test so it covers actual motion, per its note |
| 2026-12-13 | `2e43c2d` | `RubiksClass/Classes/Class3_totalSquares/useFaceMotion{.ts,.test.tsx}`; deleted `Caca_soma/componentes/iniciar.tsx` | Same changed-value guard as pass 5 in the one-shot Class 3 drag cue (~5.5 s of identical frames). The new hook test counts zero `Profiler` commits during the 1 s delay and the 4.5 s gap (old code: 18 extra commits in the delay alone; it fails), checks motion on both passes, and runs to completion. Separately deleted an unimported component. Tests 522/522. | Gemini 4 Neon (high): no bugs; re-verified the deleted file is unused; test strengthened (gap + pass 2) per its note |
| 2026-12-13 | `b4771d5` | `AA_baseGame/Components/board-component.tsx`, `AA_baseGame/Logic/{gameEngine,gameRules}.ts` | Lint-only: removed unused type imports, an unused local, and unused parameters on two not-implemented stub methods. `any` types and the hook-dependency warning were left alone (they affect behavior). ESLint 24 → 14 errors. Tests 522/522. | Gemini 4 Neon (high): no issues; confirmed the removed imports had no side effects and the stubs have no call sites |
| 2026-12-14 | `bb0a947` | `AA_baseGame/Logic/{types,gameEngine}.ts`, `AA_baseGame/Logic/gameEngine.test.ts`, `AA_baseGame/Components/board-component.tsx` | Replaced all 8 `no-explicit-any` annotations in `types.ts` and `gameEngine.ts` with structural interfaces (`PieceData`, `GameData`, `PlayerData`, `ActionData` with `[key: string]: unknown`) and `unknown` for `GameEvent.data`, plus optional chaining in two closure lookups in `board-component.tsx` required by `tsc -b`. Added `gameEngine.test.ts` covering initialization, `playerData`, move validation, capture, and win detection. ESLint 14 → 6 errors (all remaining 6 in deferred `oldClass1` files); tests 522 → 525. | Gemini 4 Neon (high): no blocking issues; strengthened `gameEngine.test.ts` to test backward rejection onto an empty square and assert `state.playerData` per its note |
| 2026-12-14 | `2c6e3ac` | `src/Stop/Logic/{stopRound,levelsConfig}.test.ts`, `src/Stop/Logic/multiplayer/matchLogic.test.ts`, `multiplayer-server/src/stop/stopAdapter.test.ts` | Added 24 unit tests covering `numberUtils`, `validationUtils`, `stopRound`, `gameConfig`, `levelsConfig`, `matchLogic`, `protocol`, `stopAdapter`, and `stopRoomStore` against `docs/games/stop.md` with zero production changes. Reported doc-vs-code observations (undocumented wrong-answer `-points` penalty and multiplayer point weights in `docs/games/stop.md`, plus `moveStopMultiplayerRoundToPlaying` `phaseEndsAt`/`safetyEndsAt` drift) under **Needs Bruno's approval**. Tests 525 → 549. | Gemini 4 Neon (high): no blocking issues; tightened `d6` division checks, non-numeric answer, partial settings patch, clamp bounds, level 10 cap, and mocked `Math.random` in `stopAdapter.test.ts` per its notes |
| 2026-12-14 | `550d609` | `multiplayer-server/src/rooms/roomStores.test.ts`, `multiplayer-server/src/sockets/registerRoomHandlers.test.ts` | Added 9 tests covering `codeSafety`, `roomCode`, `roomStore`, `classroomStore` (TTL expiry, management tokens, timer cleanup), and `registerRoomHandlers` over real Socket.IO (join/leave, invalid names/codes, started room rejection, out-of-turn/illegal moves, 9-ply win + rematch, reconnect grace window restoration + post-reconnect guest move + expiry, classroom broadcasts, and teacher `watch_classroom`/`unwatch_classroom`). Zero production changes. Tests 549 → 558. | Gemini 4 Neon (high): flagged tight `250 ms` grace window & default 5 s Vitest timeout vs 8 s `next()` helper; bumped grace to `700 ms`, added `15_000 ms` test timeouts, post-reconnect guest move, `watch_classroom` coverage, and collision-free unknown codes |
| 2026-12-14 | `83e4ac8` | `multiplayer-server/src/sockets/registerMathWarRoomHandlers.test.ts` | Added 4 tests covering `mathWarAdapter` (`createMultiplayerInitialState`, `resolveMultiplayerMove`, `applyMultiplayerMove`) and `registerMathWarRoomHandlers` on `/math-war` (room validation, join/leave, started-room rejection, move authorization/turn/legality, synchronized moves, rematch guards, reconnect grace window restoration + post-reconnect guest move + expiry, classroom broadcasts, teacher monitor integration, and classroom deletion). Zero production changes. Tests 558 → 562. | Gemini 4 Neon (high): no blocking issues or flakiness risks (verified dice-roll determinism); added `request_rematch` `room_not_found`/`unauthorized` guards, `list_open_rooms` unknown classroom, and `leave_classroom` per its notes |
| 2026-12-14 | Pass 12 commit (*"Add server handler tests for Super Jogo da Velha"*) | `multiplayer-server/src/sockets/registerSptttRoomHandlers.test.ts` | Added 4 tests covering `sptttAdapter` (`createMultiplayerInitialState`, `resolveMultiplayerMove`, `applyMultiplayerMove`) and `registerSptttRoomHandlers` on `/spttt` (seat-to-mark mapping `1→X`/`0→O`, room validation, active-board legality, deterministic 17-ply win + rematch happy path, leave closure, reconnect grace window restoration + post-reconnect guest move + expiry, classroom broadcasts, teacher monitor integration, and classroom deletion). Discovered real reconnect bug (`registerSptttRoomHandlers.ts:77` omits `mark` on reconnect `room_joined`, locking out reconnected SPTTT clients in `useSptttMultiplayer.ts`), logged under **Needs Bruno's approval** without changing production code. Tests 562 → 566. | Gemini 4 Neon (high): no blocking issues or flakiness risks; confirmed the SPTTT reconnect missing-`mark` client lockout bug in `useSptttMultiplayer.ts` / `SPTTT.tsx` |

---

## Needs Bruno's approval

*(Editable, deduplicated list of riskier, visual, or product-decision items discovered during maintenance. Do not auto-apply these; do not add duplicates if already listed.)*

- **Bootstrap global CSS (`src/main.tsx:3`, ~794 KB built CSS):** Bootstrap utility classes appear unused, but its global reset affects margins/buttons/fonts across pages. Needs a read-only dependency audit + visual sign-off before removal.
- **Image optimization & unused assets in `public/`:** Active heavy PNGs (`crown_chase_physicalBoard.png` 1.8 MB, `iconStop.png` 844 KB, `sptttLogo.png` 433 KB, `5x5.png` 427 KB, `mathwarBoard.png` 327 KB) could be converted to WebP/compressed; ~8 MB of apparently unused files (`imagemXadrez.png`, `crownChaseHero-concept.png`, `imagemCubo*.png`, `damasLogo.png`, `6x6.png`, `7x7.png`, `Logo png (2).png`, `vite.svg`, `imagem_damas.png`, `bombGameCase*.webp`) need Bruno's OK before removal.
- **Legacy `oldClass1` route (`ROUTES.CLASS_1_OLD`, `src/RubiksClass/Classes/oldClass1/`, `RubiksMainPage.tsx`, `hintButton.tsx`):** Confirm whether to keep or retire.
- **Root-level stray scripts & committed output images:** `fix_gameboard.js`, `remove_button.js`, `update_stop_css.js`, plus committed images under `artifacts/` and `output/`—confirm whether to delete or archive.
- **Fixed CSS units (`px`/`rem`):** 304 occurrences across 79 CSS files (some acceptable like 1–3 px borders/shadows, others layout-affecting). Needs a classification report + per-game visual check before converting.
- **Home button icon invisible when the network drops before it is first shown:** `homeButton.png` (`HomeButton` in `src/App.tsx`) is first fetched on the first non-Home page, so a student who loses Wi-Fi right after opening Home sees an empty top-right corner on the error screen (the Return arrow still works). Options: preload the icon in `index.html` or inline it as an SVG. Small change, but it touches shared chrome, so confirm first.
- **Accessibility gaps:** ~31 `<img>` tags missing `alt`, ~19 clickable `div`/`span` elements in `Caca_soma` and `Stop`, sparse `aria-*` attributes in `Stop` and `Main`. Mechanical fixes can be queued once student-facing Portuguese label wording is approved.
- **Stop Matemático doc-vs-code & timer quirk (`docs/games/stop.md`, `src/Stop/Logic/multiplayer/matchLogic.ts:289-292`):** `docs/games/stop.md` does not mention that wrong answers deduct `-box.points` (blank = `0`, allowing negative totals) or that multiplayer box point weights (`+`/`-` = 2, `x`/`÷` = 3, dual with `x`/`÷` = 4, other dual = 3) differ from solo `stopRound.ts` (`1`/`2`/`3`/`4`), and omits `multiplayer-server/src/stop/stopRoomStore.ts` from Main Files. Separately, `moveStopMultiplayerRoundToPlaying` sets `phaseEndsAt` to the pre-update `safetyEndsAt` while recomputing `safetyEndsAt = now + 120_000`, so the two diverge slightly if `now !== startedAt`. Confirm whether to document current scoring and align `phaseEndsAt` with the recomputed `safetyEndsAt`.
- **SPTTT reconnect drops `mark` and locks out reconnected player (`multiplayer-server/src/sockets/registerSptttRoomHandlers.ts:77`):** On reconnect inside `configureReliability`, `room_joined` is emitted without `mark: getPlayerMark(player.seat as PlayerSeat)` (missed by `tsc` because `Presence` uses an untyped `Socket`). `src/SPTTT/Hooks/useSptttMultiplayer.ts:206-220` overwrites `playerMark` with `payload.mark` (`undefined`), which sets `interactionBlocked` in `src/SPTTT/Components/SPTTT.tsx:93` and traps the player on `"Preparando a partida..."` after a refresh. Confirm to apply the 1-line server fix and assert `mark` in `registerSptttRoomHandlers.test.ts`.

---

## Do not touch / decided against

*(Permanent list of areas or suggestions Bruno explicitly rejected or asked agents to leave alone. Never re-suggest or modify these.)*

- *(none yet)*
