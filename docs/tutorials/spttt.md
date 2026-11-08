# Super Jogo da Velha: implemented playable tutorial

Implemented November 5, 2026; presentation revised November 8 following the Crown Chase lesson's board reuse, popup, hint, focus, and correction patterns. Replaces SPTTT's explanation overlays with a separate playable route using the shared session/history and production v2 rules. See [overview.md](overview.md) and [technical-contract.md](technical-contract.md).

## Teaching sequence

The child plays X. These are prepared exercises, not a continuous competitive match. Only exercises 2–3 share a position and show actual alternating moves. All child-facing copy is Brazilian Portuguese.

Coordinates below are zero-based board/cell indices in reading order; children see positional names instead.

| Exercise | Action and progression |
|---|---|
| 1: Small-board win | Center board (4), two Xs at cells 0/1 and two Os at 3/4. `Você é X` / `Complete uma linha de três X.` Complete cell 2, show the normal large X with `Tabuleiro conquistado!` for four visible seconds. |
| 2: Sending O | Fresh center board. Play its upper-right cell (2), connecting that cell to the upper-right board (2). Hold the result for Continue. |
| 3: Being sent | Continue starts a 1.8-visible-second opponent demonstration: O legally plays cell 6 in board 2. Explain that this sends X to board 6. Minha vez enables input there; any empty cell advances. Show the resulting destination until Continue. |
| 4: Choose a destination | Fresh position, board 7 active. Ask the child to send O to board 1. Highlight the destination board, without initially marking the answer cell. Cell 1 succeeds; hold the result for Continue. |
| 5: Free choice | New fixture: board 0 won by X, board 4 tied, O to move in board 6. After 1.8 visible seconds O legally plays cell 0. Explain why all unfinished boards are now available and that tied boards also stay closed. Minha vez enables input; accept any legal X move. Hold its sending result until Continue. |
| 6: Large-board win | Fresh fixture: X owns boards 0/1; board 2 has two Xs at 0/1 and Os at 3/4. Complete cell 2, producing a real match win with line [0,1,2]. Hold the outcome for four visible seconds, record completion, then show a clean normal starting board. |
| Ready | Jogar returns to the intended mode/menu; Repetir tutorial restarts without clearing earlier history. |

Prepared fixtures need not represent a replay of a fully authored match. Board outcomes and all demonstrated/player actions use the real rules. There is no competitive AI in practice.

## Guidance and interaction

The real SPTTT board renderer, dimensions, spacing, borders, X/O proportions, winner symbols, touch preview/confirmation, and board highlights are reused without tutorial geometry or symbol-size overrides. Only page chrome/HUD is removed. Invalid cells share the normal unavailable styling; practice input locks do not recolor legal cells during observations.

The board sits in the center column between equal side columns, independent of which blue popup is visible. Instructions alternate left/right in wide landscape and above/below in portrait or narrow landscape. Existing board sizing is retained even where stacking requires scrolling. Short secondary information can occupy the opposite side; there is no exercise label or repeated textual cell-to-board mapping.

Step 2 immediately marks its target to demonstrate the sending rule. Dica or two unsuccessful attempts reveals a gold target with a pointer in other action exercises. The separate lightbulb control follows Crown Chase; hints add no visible explanatory text, never make a move, and never skip an objective. Keyboard focus moves to a hinted cell; ordinary entry focuses a legal cell without exposing the answer to the destination challenge. Portuguese positional/occupancy labels remain. The first exercise shows a short two-tap reminder only on touch-oriented devices.

Pointers connect popups to relevant boards/cells and chosen cells to destination boards. SVG viewBox dimensions match the measured scene rather than stretching a square coordinate system. Rounded gold strokes with a pale outline and proportionate arrowheads stop outside their targets. A same-board send uses a curved loop. Resize observation and cancellable animation-frame measurement follow the normal board's pulse/hover geometry. Hidden pages stop frame tracking; unmount/revision changes cancel it.

Titles, paragraphs, toolbar/buttons, and central feedback explicitly own their text strokes. The leaking global Contact paragraph/strong/heading rules are scoped with `:where(.contato)` to preserve their specificity while preventing cross-page styling.

Legal moves missing a specific objective are previewed and restored after 2.6 visible seconds with a brief objective reminder, without describing them as illegal. Illegal attempts leave the board unchanged and explain occupancy, active-board restrictions, or closed boards. Corrections appear centrally over the board while ordinary popups dim, matching Crown Chase's feedback hierarchy. A touch preview is neutral. Input locks synchronously during feedback, observation, and demonstrations; skip/navigation remain available.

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

`src/SPTTT/Tutorial/lesson.ts` owns fixtures/identity/targets. `SPTTTTutorialController.ts` owns progression, feedback, waits and history. `Pages/tutorialPage.tsx`, `TutorialConnection.tsx`, `pointerGeometry.ts`, and `tutorial.module.css` own presentation. `TutorialGate.tsx` and `navigation.ts` own entry/return. `Components/SPTTT.tsx` exposes an optional practice adapter, while normal gameplay remains the default.

Controller and jsdom React tests cover the full lesson, production-rule outcomes, all nine follow-up choices, legal-alternative restoration, hints, input locking, touch confirmation, hidden-time pause, cancellation, StrictMode, gates, replay, storage failure, and return validation. These are code-based checks. Browser/visual verification and classroom learning validation have not been performed for this integration.

November 5 verification: 48 checks passed across SPTTT and the shared tutorial suites; production build and lint for changed source passed. The full suite reported 379 passing checks and two unrelated Rubik's interaction timeouts; both affected files then passed all 14 checks with one worker. Repository-wide lint still reports 60 errors and eight warnings outside the changed SPTTT/App/routes source. These results do not establish visual fit or learning effectiveness.

November 8 revision: 85 checks passed across SPTTT, shared tutorial, and Crown Chase tutorial suites. New code checks cover normal/practice board and SVG class parity, locked-input appearance, visual-only hints/focus, central feedback, scene-sized SVG viewBoxes on resize, edge clipping, and same-board loops. Production build and changed-source lint passed. Browser-based visual verification was not authorized or performed; these checks do not establish pixel-level visual equivalence or classroom effectiveness.
