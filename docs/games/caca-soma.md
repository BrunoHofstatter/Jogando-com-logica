# Caça Soma (Number Hunting)

## Purpose

Use this file as the main reference when discussing ideas, redesigning the game, or making code changes to Caça Soma.

Keep current implemented behavior separate from future ideas. The game now has three distinct systems:

- solo levels mode
- legacy local 2-player versus mode
- online points-race mode

They share the core idea of selecting numbers whose sum matches a Magic Number, but their pacing, scoring, and implementations differ.

## Current Reality

- Caça Soma is implemented and playable.
- Solo levels mode is shipped.
- Legacy local 2-player versus mode is still shipped.
- Online multiplayer is implemented with server-authoritative private rooms and classroom-visible waiting rooms.
- Online supports `1v1` and `2v2`.
- Creating an online room first asks only whether the room is `1v1` or `2v2`.
- Online settings live inside the room and only the host can change them.
- While a match is still waiting to start, the host can remove non-host players after confirming the action.
- The host starts the online match manually after the required players join.
- Online points mode is the only online scoring mode currently implemented.
- Online total-time mode remains a future idea.

## Levels Rework Prototype (In Progress)

A hidden rework of solo levels mode lives in `src/Caca_soma/Novo/`, at `/caca-soma/novo` (`ROUTES.CACA_SOMA_NOVO`). It is not linked from any menu and is lazy-loaded. The shipped levels mode above is untouched; versus and online are out of scope until the levels rework is settled.

Agreed design (December 2026):

- Each level authors an exact list of 8-20 tiles: positive integers, repeats allowed, always shown in ascending order. No fixed square boards. The board size is fixed within a level and grows across levels (8, 10, 12, 16, 20).
- Each round defines a target range or a target list. Targets are random among sums the remaining tiles can make; if the round's range/list became impossible, any achievable sum is used.
- One board per level; correct answers consume their tiles permanently. Players choose freely how to reach each target.
- A wrong answer keeps the same target and clears the selection.
- A `Confirmar` button (also Enter) submits; it is disabled until the selection count is valid.
- Speed remains part of the game: completion gives 1 star, time goals give 2-3 stars.
- Prototype progress uses its own storage key (`cacasoma_novo_progress`); all prototype levels are unlocked. Nothing from the old 30-level structure or saved progress carries over.
- Pairs only for now. Three-number answers were too complex when only a triple could reach the target; they may return later as an optional extra on late levels, where a pair always works.
- The first levels use one fixed target per round; from level 4 on, rounds use target lists of 2-3 close numbers. Boards are planned around their targets (targets first, then tiles) so that the tile a player looks at usually has its complement on the board. Play-testing showed that missing complements are the main source of difficulty on sparse boards.
- Row-run boards (each row is a consecutive run, such as 1-5 / 10-14) are a preferred format: the target tells the player which rows to combine.
- With fixed targets and consumed tiles, the last rounds of a small board usually have a single answer whatever the board; more tiles or target lists are what keep later rounds open.
- Each level leaves at least 4 tiles for its last round so the final answer is still a choice.
- The rolling animation spins through every sum the remaining board can make (at least a span of 8), never only the round's few targets.

Current levels, in order: `1` (1-8), `2` (repeats), `3` (gaps), `4A` (two rows) and `4B` (set tiles) to compare, `M10` (multiples of 10 on rows whose last digits add to 10), `X26` (searched board, 3 close targets per round over 30-60) and `X26F` (the same idea on rows, 4 rounds), in `src/Caca_soma/Novo/levels.ts`. Earlier designs stay listed as examples (`E1`-`E7`, `CC`); "next level" stays inside each group. `CC` was designed by the founder and accepts a small chance (about 4%) of a fallback target; the tests check every possible sequence of answers to confirm every other level never needs one. Star times are provisional guesses.

## Core Game Idea

The player selects board numbers whose sum matches the Magic Number.

Important shared concepts:

- board cells contain fixed numeric values
- selected numbers contribute to the attempted sum
- cells used in correct answers become unavailable later
- target generation should prefer solvable rounds

Submission differs by mode:

- levels submit by clicking outside the board or pressing Enter, with a separate solo attempt flow
- local versus retains the older board/timer implementation
- online uses an explicit `Pronto` button

## Solo Levels Mode

### Summary

Levels mode is a solo progression system with multiple rounds, stars, and unlocks.

Each level defines:

- board size
- number of rounds, or the board-clearing completion rule for level 30
- required selected-number count
- valid Magic Number ranges per round
- time thresholds for two and three stars; completing all rounds guarantees one star

### Current Flow

1. The player enters a level.
2. The player clicks `Começar`.
3. A Magic Number is generated.
4. The timer starts.
5. The player selects numbers whose sum should match the target.
6. The player confirms the attempt through the local submission flow.
7. A correct answer locks its cells and advances the round. A wrong answer clears the selection and retries the same round with another solvable target whenever possible.
8. Incorrect attempts get brief red/shake feedback and a correction message; successful answers pulse green. Retry transitions total approximately 3 seconds, successful round transitions 4 seconds, including target rolling. Feedback and rolling do not count toward solving time.
9. At the end, completion earns one star. Total active solving time, including wrong attempts and without extra penalties, determines two or three stars. There is no hard deadline.

### Current Level Structure

- 30 levels are defined. Levels 1-10 retain their original settings after the retry rework.
- Levels 1-5 and 23 use 5x5 boards; levels 6-19, 29, and 30 use 7x7; levels 20-22 and 24-28 use 10x10.
- Levels 1-14 and 23 require pairs; 15-17 and 21 require triples; 28 requires pairs. Other later levels allow either 2 or 3 numbers.
- Levels 11-29 have fixed authored settings with varied pace and a rough upward difficulty trend, not a strict measurable increase on every level.
- Regular levels contain 4 to 8 rounds. Level 30 finishes only when all 49 cells are locked, with no fixed round count.
- Level 30 shuffles three copies of each range (20-30, 31-40, 41-50, 51-60, 61-70, 71-80, 81-90) on every fresh start. A new successful round advances the queue; wrong attempts retain the active range and do not consume another entry. Unsolvable queued ranges are skipped. After the queue is exhausted, targets use any solvable remaining sum. A lone final cell becomes its own target and permits exactly one selection.
- The selection rule stays visible above the board. The boss tracker shows marked cells rather than a fixed round total.
- Earning at least 2 stars unlocks the next level.
- Existing stars and unlocks remain saved; unfinished sessions never resume after leaving. Retrying starts from round one with a fresh board.
- Levels 1-10 retain their provisional 20% time increase. Levels 11-29 use the agreed campaign budgets; level 30 provisionally uses 420 seconds for two stars and 300 for three. All goals still need play-testing and calibration.
- Gameplay and results display whole seconds rounded up while reward calculations retain precise active time. Results show mistakes and expandable round/attempt details.
- The round tracker uses gray upcoming circles, a yellow current circle, and green completed circles with checkmarks, matching the Class 3 summary game. It has no progress bar.
- Screen-edge feedback pulses last 1.3 seconds. Wrong-answer feedback appears over the center of the board with the attempted sum in yellow and the target in blue. Round details open in a separate dismissible overlay above the completion dialog.
- Confirming too few numbers shows a centered popup that dismisses on tap/Enter or after 2.5 seconds. It does not count a mistake, clear valid selections, or pause solving time.

### Level Lockout

- Correct answers permanently remove the selected cells for the rest of that level.
- Wrong answers do not permanently consume cells.

## Legacy Local Versus Mode

### Summary

The legacy local versus mode is a same-device 2-player format with alternating turns. It remains implemented, but the online mode is now the more deliberate competitive direction.

### Current Flow

1. Player 1 solves a generated Magic Number.
2. Player 2 receives another target and repeats the process.
3. Times are compared.
4. The faster correct player receives a point.
5. First to 5 points wins.

### Legacy Characteristics

- 10x10 board.
- Players may select 2 or 3 numbers.
- Correct cells stay unavailable later in the match.
- Wrong answers use the older penalty-time model.
- This mode has technical and product debt. Avoid treating it as the reference architecture for online work.

## Online Points-Race Mode

### Summary

Online mode is a server-authoritative points race for private rooms. The same Magic Number should be shown to both sides whenever possible.

Players:

- choose `1v1` or `2v2` in a quick prompt when creating a room
- create or join a private room using a 4-character code
- enter a temporary classroom code to discover open rooms
- choose settings inside the room
- wait for the host to press `Começar Partida`
- race to solve each round

### Supported Room Modes

#### 1v1

- 2 room seats.
- One player per team.
- Easy: exactly 2 selected numbers.
- Medium and Hard: 2 or 3 selected numbers.
- No selection-change cooldown.

#### 2v2

- 4 room seats.
- Two players per team.
- Each player selects exactly one number.
- The team answer therefore always contains exactly 2 numbers.
- A player can only change their own selected cell.
- Teammates can see each other's selected cell.
- A teammate's ready cell shows a small checkmark.
- Selection changes have a 1-second cooldown.

### Difficulty Presets

| Difficulty | Board | Round play time | Board values | Magic Number range |
|------------|-------|-----------------|--------------|--------------------|
| Easy | 5x5 | 60 seconds | 1 to 25 | 5 to 35 |
| Medium | 7x7 | 90 seconds | 1 to 49 | 10 to 70 |
| Hard | 10x10 | 120 seconds | 1 to 100 | 20 to 150 |

Online board values are ordered, not shuffled.

Online Magic Numbers are generated from solvable sums in the selected difficulty's range when possible.

### Round Start Phases

Every online round is server-controlled:

1. `countdown`: overlay shows `Rodada X começa em...` for 3 seconds.
2. `rolling`: the Magic Number visually rolls for 1.5 seconds.
3. `playing`: the real Magic Number is revealed, the timer starts, and actions are accepted.

The server rejects selection and ready actions before the `playing` phase. This is real rules enforcement, not only a client-side animation.

### Ready And Submission Rules

- Each player presses `Pronto` explicitly.
- Changing a selection makes only that player unready.
- In 2v2, the team submits automatically when both teammates are ready and both required cells are selected.
- In 1v1, the player submits automatically when ready with a valid number count.
- Opponent selections remain hidden during the round.

### Scoring

- One round gives at most one point.
- If only one side is correct, that side scores.
- If both sides are wrong or time out, nobody scores.
- If both sides are correct, the faster side scores.
- Times are compared at 0.01-second precision internally.
- If rounded times tie, nobody scores.
- Match target score can be 2, 3, 4, or 5 points. Default is 3.

The visible countdown timer uses whole seconds for readability.

### Persistent Lockout

- Cells used in correct online answers become locked for that team for the rest of the match.
- Teams lock cells independently, so their available boards can diverge.
- Wrong answers do not lock cells.

### Target Generation

- Prefer a shared Magic Number solvable by both teams' remaining cells.
- If no shared target exists, generate a distinct solvable target for each side.
- The fallback strategy is called `fallback_distinct`.
- The fallback avoids broken rounds but should remain rare.

### Room Lifecycle

- Waiting rooms expire after 10 minutes.
- If the host leaves while waiting, the room closes.
- While waiting, the host can remove another player; the freed seat can be filled again.
- Once a match starts, a player leaving means the match cannot continue.
- A disconnect receives a short grace period before the room closes.
- Rematch uses the same room and requires all active players to vote.
- Refresh reconnection is not implemented.

## Educational Value

### Best Current Grade Fit

Best current fit is around 4th to 7th grade. This remains a recommendation, not a validated classroom result.

### Skills Developed

- rapid addition
- number composition and decomposition
- visual scanning
- speed and accuracy
- planning combinations under constraints
- team coordination in online 2v2

### Classroom Fit

- levels mode supports structured individual practice
- local versus supports same-device pair competition
- online 1v1 supports quick head-to-head races
- online 2v2 supports collaborative team reasoning

## Main Files

### Solo And Legacy Local

- `src/Caca_soma/Pages/Regras_CacaSoma.tsx`
- `src/Caca_soma/Pages/LevelGamePage.tsx`
- `src/Caca_soma/Pages/LevelSelectionPage.tsx`
- `src/Caca_soma/Pages/VersusModePage.tsx`
- `src/Caca_soma/componentes/tabuleiro.tsx`
- `src/Caca_soma/Logic/levelConfigs.ts`
- `src/Caca_soma/Logic/levelProgress.ts`
- `src/Caca_soma/Logic/levelGameLogic.ts`
- `src/Caca_soma/Hooks/useSoloLevelGame.ts`

### Online V2

- `src/Caca_soma/Logic/v2/types.ts`
- `src/Caca_soma/Logic/v2/cacaSoma.ts`
- `src/Caca_soma/Logic/v2/cacaSoma.test.ts`
- `src/Caca_soma/Logic/multiplayer/protocol.ts`
- `src/Caca_soma/Hooks/useCacaSomaMultiplayer.ts`
- `src/Caca_soma/Pages/multiplayerLobbyPage.tsx`
- `src/Caca_soma/Pages/multiplayerGamePage.tsx`
- `multiplayer-server/src/cacaSoma/cacaSomaAdapter.ts`
- `multiplayer-server/src/cacaSoma/cacaSomaRoomTypes.ts`
- `multiplayer-server/src/sockets/registerCacaSomaRoomHandlers.ts`

## Known Limitations

- Refresh reconnection is not implemented.
- `fallback_distinct` is represented in state but does not yet have dedicated telemetry.
- Online total-time mode is not implemented.
- Public rules UI should remain concise; avoid trying to explain every online edge case in one modal.
- The legacy local versus flow still has older rough edges and should not guide new multiplayer architecture.

## Future Ideas

### Total-Time Online Mode

Future teaching-mode idea:

- teams play multiple rounds
- time accumulates
- a wrong answer can be retried until correct or timeout
- feedback could explain whether the submitted sum was above or below the target

This is not implemented.

### Telemetry

Track how often target generation uses `fallback_distinct`. If fallback becomes common, tune target generation or board-lockout behavior.
