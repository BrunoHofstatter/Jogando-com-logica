# Super Jogo da Velha: implemented playable tutorial

Material redesign implemented November 10, 2026, following the Crown Chase lesson. The child plays X in five prepared exercises, using the production v2 rules and normal board renderer. Exercises are independent except for the alternating moves within exercise 2. All child-facing copy is Brazilian Portuguese. See [overview.md](overview.md) and [technical-contract.md](technical-contract.md).

## Teaching sequence

Indices below are zero-based, in reading order; children see Portuguese positional names.

| Exercise / title | Setup and action | Advance |
|---|---|---|
| 1 — Tabuleiro pequeno | Board 4 active; X at 0/1, O at 3/4. Complete a line of three X at cell 2. Touch devices also show the two-tap reminder. | Keep the normal large X visible with `Tabuleiro conquistado!` and explain that three conquered boards in a line win the match. Automatically advance after four visible seconds. |
| 2 — Mandar O | Fresh, empty board 4. Explain that each cell sends O to the board in the same position. Invite mouse hover / one touch to preview using the real renderer. Any legal first choice is accepted; no target is pre-marked. | Show its sending arrow for 2.5 visible seconds. `Vez de O.` precedes the authored reply by 300 ms. O appears with a pop-in; its arrow explains where X must play for 1.5 visible seconds, with input locked. Enable X on that board; any legal move advances after one visible second. No manual acknowledgement. |
| 3 — Mande O | Board 7 active; board 1 outlined in gold. Primary instruction distinguishes playing below from sending O to the marked board; secondary `Você joga aqui.` points at board 7. Objective: cell 1. | Correct move shows its arrow and `Isso! O vai jogar ali.` for two visible seconds, then advances automatically. |
| 4 — Tabuleiro fechado | Board 0 won by X with empty cells remaining; no tied board. O starts in board 6 and plays cell 0 after 1.8 visible seconds. | Explain that the destination is already conquered and X may play in any open board. This is the lesson's sole `Continuar`. Any legal X move then shows its sending arrow for 1.5 visible seconds before automatic advance. |
| 5 — Tabuleiro grande | X owns boards 0/1. Board 2 has X at 0/1 and O at 3/4. Complete cell 2. | Production rules produce a real match win and winning line [0,1,2]. Show `Você venceu!` for four visible seconds, record completion, then show the ready screen. |
| Ready — Super Jogo da Velha | Clean `createInitialState()` board. `Agora é sua vez de jogar!` plus `A primeira jogada pode ser em qualquer casa.` | `Jogar` returns to the intended mode/menu; `Repetir tutorial` restarts without clearing history. |

O's deterministic reply in exercise 2 prefers cell `8 - d` in destination board `d`. It rejects occupied cells and cells 4 or d, falling back to the first empty cell outside those exclusions whose destination is open. This also handles X's center-cell self-send. Every reply is applied through production `applyMove`; no competitive AI runs.

## Guidance and interaction

Dica appears only while active in objective exercises 1, 3 and 5. First press or two meaningful misses gives level 1; second press or three misses gives level 2. Guidance resets on each new exercise, never plays or skips, and cannot exceed level 2.

- Exercises 1/5: level 1 marks the objective cell gold. Level 2 adds a pointer and `Jogue na casa dourada.`
- Exercise 3: level 1 is a text clue about the same position, without marking or focusing the answer. Level 2 marks the cell gold, adds a pointer and the explicit instruction.
- Keyboard focus moves to a revealed target. Ordinary entry uses the first legal cell, keeping exercise 3's answer undisclosed.
- Touch's first preview tap and mouse hover remain neutral and use normal preview behavior.

Legal objective misses are applied as previews, with a 2.6-visible-second correction before restoring the exact exercise. Exercise 3 keeps the arrow from the chosen cell to its actual destination and says `Essa casa manda O para outro tabuleiro.` Exercises 1/5 ask the child to complete the X line. Illegal attempts leave the board unchanged and explain occupancy, a closed board, or the active-board restriction. Outside board 7, exercise 3 says `Você joga no tabuleiro de baixo.`

Corrections occupy the popup area, outside the playable board (`data-feedback-placement="popup-area"`); ordinary popups and pointers dim. This preserves the active board and the previewed cell. Input locks synchronously during corrections, observations and demonstrations. Skip and navigation remain available.

## Presentation and timing

The normal board's geometry, dimensions, spacing, borders, X/O proportions, winner symbols, legal-cell styling and preview behavior are reused. Practice hides normal HUD and victory controls. The optional adapter adds only target/destination styling, raw intent reporting, and the authored spawned-cell animation. Winner symbols also pop in for practice; normal gameplay remains the default without the adapter.

Instruction popups use a distinct darker blue (#0369a1), white outlined text, light-red emphasis with a thin dark-red outline, and chunky buttons with hover lift, pressed and focus states. Primary and secondary popups remount per stage/phase with a 200 ms appearance; O and winner symbols use a 300 ms pop-in. Primary position follows the subject board's column in landscape and row in portrait; secondary uses the opposite side. Every landscape uses side-by-side layout. Board geometry is not overridden.

Pointers retain scene-sized SVG coordinates, rounded strokes, edge clipping, same-board curved loops, resize measurement and cleanup. All progression timers use `TutorialSession.wait`: hidden time is excluded, and replay, skip, stage changes and unmount cancel pending work. Reduced motion suppresses cosmetic animation and transitions while retaining reading durations. Progress never depends on animation events.

## Entry, history and isolation

- Route: `ROUTES.SPTTT_TUTORIAL`, `/super-jogo-da-velha/tutorial`.
- Identity: `{ game: "spttt", scope: "core", version: 2 }`. Earlier playable and legacy `tutorial_spttt_v1_completed` keys remain untouched. This material redesign gets independent completion/dismissal history.
- Local, AI and online-lobby gates run before normal match/room hooks mount. Active online sessions bypass onboarding. Direct tutorial entry with an active session redirects to the lobby without replacing it.
- Explicit menu replay returns to the rules menu; automatic entry retains the validated local/AI/lobby destination and unlocked difficulty. Router state has session-storage backup scoped to the history entry. Invalid/direct context falls back to the menu; refresh restarts exercise 1.
- Pular records dismissal. Ordinary navigation/unmount cancels without writing history. Replay preserves earlier completion. Completion is recorded only after the final observation.
- No normal AI, unlock, room participation or normal-match victory analytics runs in practice. Global page views still exist.

## Source map

| Source | Responsibility |
|---|---|
| `src/SPTTT/Logic/v2/` | Production legality, board outcomes, next-board selection and match wins. |
| `src/SPTTT/Tutorial/lesson.ts` | Identity, fixtures, objective cells and deterministic O reply. |
| `src/SPTTT/Tutorial/SPTTTTutorialController.ts` | Phases, synchronous locking, attempts, two-level hints, previews/restoration, session waits and history. |
| `src/SPTTT/Pages/tutorialPage.tsx` | Copy/emphasis, controls, focus, visibility/lifecycle and popup-area feedback. |
| `src/SPTTT/Tutorial/TutorialConnection.tsx`, `pointerGeometry.ts`, `tutorial.module.css` | Measured pointers, axis-aware popup placement and presentation. |
| `src/SPTTT/Components/SPTTT.tsx`, `Style/SPTTT.module.css` | Optional practice adapter and animations; original board sizing. |
| `src/SPTTT/Tutorial/TutorialGate.tsx`, `navigation.ts` | Entry gates and validated return context. |

## Verification record — 2026-11-10

Code-only verification; browser checks, screenshots, Playwright and local visual preview were prohibited and were not performed. Visual fit, popup/pointer overlap, narrow-landscape layout, animation appearance and classroom learning effectiveness remain unverified.

Controller and jsdom interaction tests cover the five-exercise sequence, sole Continue, all nine initial sending choices and legal O replies, follow-up choices, real outcomes, two-level guidance, legal preview arrows/restoration, correction placement, hidden-time pause, cancellation/replay, StrictMode, touch confirmation, keyboard focus, version-2 identity, normal-renderer parity, entry gates and return validation. Geometry tests cover both placement axes, scene proportions, clipping and self-send loops.

Results: `npx vitest run src/SPTTT src/Shared/Tutorial src/CrownChase/Tutorial` passed all 110 tests in nine files. `npm run build` passed TypeScript and the production build; Vite reported its large-chunk warning. Targeted ESLint passed all eight changed TypeScript/TSX files. The full repository test suite was not run for this scoped change.
