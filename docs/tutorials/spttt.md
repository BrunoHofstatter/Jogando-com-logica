# Super Jogo da Velha: implemented playable tutorial

Implemented November 5, 2026. Replaces SPTTT's explanation overlays with a separate playable route using the shared session/history and production v2 rules. See [overview.md](overview.md) and [technical-contract.md](technical-contract.md).

## Teaching sequence

The child plays X. These are prepared exercises, not a continuous competitive match. Only exercises 2–3 share a position and show actual alternating moves. All child-facing copy is Brazilian Portuguese.

Coordinates below are zero-based board/cell indices in reading order; children see positional names instead.

| Exercise | Action and progression |
|---|---|
| 1: Small-board win | Center board (4), two Xs at cells 0/1 and two Os at 3/4. Complete the top row at cell 2. Show the large X and explain rows/columns/diagonals for four visible seconds. |
| 2: Sending O | Fresh center board. Play its upper-right cell (2), connecting that cell to the upper-right board (2). Hold the result for Continue. |
| 3: Being sent | Continue starts a 1.8-visible-second opponent demonstration: O legally plays cell 6 in board 2. Explain that this sends X to board 6. Minha vez enables input there; any empty cell advances. Show the resulting destination until Continue. |
| 4: Choose a destination | Fresh position, board 7 active. Ask the child to send O to board 1. Highlight the destination board, without initially marking the answer cell. Cell 1 succeeds; hold the result for Continue. |
| 5: Free choice | New fixture: board 0 won by X, board 4 tied, O to move in board 6. After 1.8 visible seconds O legally plays cell 0. Explain why all unfinished boards are now available and that tied boards also stay closed. Minha vez enables input; accept any legal X move. Hold its sending result until Continue. |
| 6: Large-board win | Fresh fixture: X owns boards 0/1; board 2 has two Xs at 0/1 and Os at 3/4. Complete cell 2, producing a real match win with line [0,1,2]. Hold the outcome for four visible seconds, record completion, then show a clean normal starting board. |
| Ready | Jogar returns to the intended mode/menu; Repetir tutorial restarts without clearing earlier history. |

Prepared fixtures need not represent a replay of a fully authored match. Board outcomes and all demonstrated/player actions use the real rules. There is no competitive AI in practice.

## Guidance and interaction

The real SPTTT board renderer, X/O SVGs, touch preview and confirmation, and board highlights are reused. Practice has a responsive blue instruction panel, gold target/destination markers, and a measured SVG arrow from the chosen cell to its corresponding board. Text repeats the same spatial mapping, including cases where the source and destination board coincide. Practice symbols fit their containing cells/boards; the ordinary renderer's fixed-size symbols are unchanged in normal games.

Steps 1/2 immediately mark their target. Dica or two unsuccessful attempts reveals the target in other action exercises. Hints never make a move or skip an objective. The first exercise explains the two-tap touch interaction. Keyboard activation uses ordinary focusable buttons with Portuguese positional/occupancy labels.

Legal moves missing a specific objective are previewed, explained as legal, and restored after 2.6 visible seconds. Illegal attempts leave the board unchanged and explain occupancy, active-board restrictions, or closed boards. A touch preview is neutral. Input locks synchronously during feedback, observation, and demonstrations; skip/navigation remain available.

Routing explanations use manual acknowledgement. Small/large wins use four-second observations. Every delayed transition belongs to TutorialSession, pauses while hidden, and cancels on replay, skip, navigation, or unmount. Reduced-motion CSS suppresses practice motion without removing reading periods. Progress does not depend on animation events.

## Entry and isolation

- Route: `ROUTES.SPTTT_TUTORIAL`, `/super-jogo-da-velha/tutorial`.
- Identity: `{ game: "spttt", scope: "core", version: 1 }`. Legacy `tutorial_spttt_v1_completed` is not used as playable completion or deleted.
- Local, AI, and online-lobby gates check history before gameplay/room hooks mount. Existing online sessions bypass onboarding; direct tutorial entry with an active session redirects to the lobby. App route cleanup preserves that session during the redirect.
- The rules/menu Tutorial button explicitly replays the lesson and returns to the menu. Automatic entry retains the requested local/AI/lobby destination, with validated unlocked AI difficulty.
- Router state carries return context, backed by session storage scoped to the history entry. Invalid/direct entry returns to the rules menu; refresh starts exercise 1.
- Pular records dismissal. Ordinary navigation/unmount cancels without writing completion or dismissal. Replay preserves earlier history.
- Practice never mounts normal gameplay pages or room hooks. The renderer suppresses AI, unlocks, and ordinary winner-overlay timers when its practice adapter is present. Normal match analytics do not run; global page views still do.

## Source and verification

`src/SPTTT/Tutorial/lesson.ts` owns fixtures/identity/targets. `SPTTTTutorialController.ts` owns progression, feedback, waits and history. `Pages/tutorialPage.tsx`, `TutorialConnection.tsx`, and `tutorial.module.css` own presentation. `TutorialGate.tsx` and `navigation.ts` own entry/return. `Components/SPTTT.tsx` exposes an optional practice adapter, while normal gameplay remains the default.

Controller and jsdom React tests cover the full lesson, production-rule outcomes, all nine follow-up choices, legal-alternative restoration, hints, input locking, touch confirmation, hidden-time pause, cancellation, StrictMode, gates, replay, storage failure, and return validation. These are code-based checks. Browser/visual verification and classroom learning validation have not been performed for this integration.

November 5 verification: 48 checks passed across SPTTT and the shared tutorial suites; production build and lint for changed source passed. The full suite reported 379 passing checks and two unrelated Rubik's interaction timeouts; both affected files then passed all 14 checks with one worker. Repository-wide lint still reports 60 errors and eight warnings outside the changed SPTTT/App/routes source. These results do not establish visual fit or learning effectiveness.
