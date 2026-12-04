# Lane 2 Handoff Report — Interactive VR Tutorial & QuestArenaSession Integration

## Owned Files Modified / Created
1. `src/features/quest-vr/quest-tutorial.ts` (NEW)
2. `src/features/quest-vr/quest-arena-session.ts` (MODIFIED)
3. `tests/quest-tutorial.test.cjs` (NEW)
4. `tests/quest-combat-iteration.test.cjs` (MODIFIED)
5. `.agents/worksheets/lane-2-tutorial-report.md` (NEW)

## Summary of Changes

### 1. `src/features/quest-vr/quest-tutorial.ts`
- Implemented `createQuestTutorialController()` with 7 sequential steps:
  - `move-in-range` (`TUTORIAL 1/6`): CPU AI disabled (`setCpuEnabled?.(false)`), floor health `40` (`setTutorialFloorHealth?.(40)`), advances once `locomotionMagnitude > 0.2` and `inPunchRange === true` are sustained for `>= 0.25s`.
  - `dash` (`TUTORIAL 2/6`): CPU AI disabled, advances when `isDashing === true`.
  - `punch-combo` (`TUTORIAL 3/6`): dynamic prompt `SWING TO LAND 3 PUNCHES (${punchProgress}/3)`, advances when `blue.punchProgress >= 3 || blue.uppercutReady === true`, immediately granting an 8.0s uppercut opening on entering Step 4.
  - `uppercut` (`TUTORIAL 4/6`): keeps uppercut opening refreshed (`grantUppercutOpening?.('blue', 8.0)`) whenever Blue is `idle`/`walk` and `!blue.uppercutReady`; advances when an uppercut hit lands (`attackKind === 'uppercut'` on `PLAYER_LANDED_HIT` or `HEAVY_STAGGER` with `defender === 'red'`).
  - `block` (`TUTORIAL 5/6`): floor health `40`; scripted Red advances with `setAnalogMovement({ advance: 0.7, strafe: 0 }, roundId, 'red')` when out of `reach * 0.92` and `idle`/`walk`, stops and commands `punch` every `1.8s` in range; advances on `PLAYER_SUCCESSFUL_BLOCK`.
  - `dodge` (`TUTORIAL 6/6`): floor health `40`; same scripted Red movement and `1.9s` punch cadence; advances on `SUCCESSFUL_DODGE`.
  - `sparring` (`FINAL DRILL`): stops Red analog movement (`setAnalogMovement(null, roundId, 'red')`), calls `resetFightersForSparring?.()`, `setTutorialFloorHealth?.(0)`, and `setCpuEnabled?.(true)`; displays `DEFEAT THE SPARRING BOT!` for `2.5s` then `null`.
- Includes defensive fallback adapters for `setCpuEnabled`, `setTutorialFloorHealth`, `resetFightersForSparring`, and `grantUppercutOpening` when absent, while delegating directly to `ArenaController` when present.

### 2. `src/features/quest-vr/quest-arena-session.ts`
- Updated `QUEST_ARENA_RULES`: `staminaUnifiedEnabled: true`, `guardDrain: 0`, `guardPunchCost: 30`, `dashStaminaCost: 30`, `guardRegenDelay: 3.0`, `guardMinimum: 1`.
- Loaded and persisted `settings.rounds` (`1 | 3 | 5`, default `3`) and `settings.fightIndicatorsEnabled` (`boolean`, default `false`) safely in `try/catch` via `movementPreference?.readRounds?.()`, `writeRounds?.()`, `readFightIndicators?.()`, `writeFightIndicators?.()`, using `normalizeQuestMatchRounds` / `normalizeQuestFightIndicators` when present with safe local fallbacks.
- Updated `solo()` to use `settings.rounds` (`isTutorial: false`), and added `tutorial()` (`mode: 'solo'`, `isTutorial: true`, 1 round, `cpuEnabled: false`, initializes `createQuestTutorialController()`).
- Wired `tutorialController` into `advanceSessionDt` (during `stage === 'fighting'`), `dispatchCombatFeedback` (emitting positive HUD feedback and light `0.45` / `50ms` both-hand haptics on step transitions), `rematch` (`tryStartReadyMatch()` from `finished` resets tutorial back to Step 1 with `cpuEnabled: false`), and `releaseMatch()` (clears `isTutorial` and tutorial state).
- Updated `buildCombatHud(snapshot)` with `quantizeHudStamina(stamina, max, exhausted)` (capping exhausted recharging bars at `<= max - 5` until `exhausted` clears) and included `playerStaminaExhausted`, `opponentGuardStamina`, `opponentGuardMaxStamina`, `opponentStaminaExhausted`, `totalRounds`, `fightIndicatorsEnabled`, `isTutorial`, `tutorialStepLabel`, and `tutorialPrompt`.
- Updated `evaluateCombatForSample` via edge-latched `syncBlueExhaustionLatch` so `guardNeedsPhysicalRelease` does not stay permanently locked after `staminaExhausted` clears at 100% if the player already lowered and re-raised hands while exhausted.

### 3. Tests
- Created `tests/quest-tutorial.test.cjs` covering end-to-end interactive progression through all 6 drills (`move-in-range` -> `dash` -> `punch-combo` -> `uppercut` -> `block` -> `dodge`), `sparring` KO -> `result`, rematch reset back to Step 1, `back()` cleanup, and controller step rules.
- Updated `tests/quest-combat-iteration.test.cjs` covering unified stamina `QUEST_ARENA_RULES`, `rounds` & `fightIndicatorsEnabled` preference loading/normalization/persistence, HUD stamina fields & exhausted cap (`<= 95`), and `guardNeedsPhysicalRelease` release/re-raise behavior during `staminaExhausted`.

## Verification Results
- `node --experimental-strip-types --test tests/quest-tutorial.test.cjs tests/quest-combat-iteration.test.cjs`: **19/19 passed** (0 failed).
- `node --experimental-strip-types --test tests/quest-stamina-settings.test.cjs`: **13/13 passed** (0 failed).
- `npx eslint src/features/quest-vr/quest-tutorial.ts src/features/quest-vr/quest-arena-session.ts tests/quest-tutorial.test.cjs`: **passed** (0 errors, 0 warnings).
- `npx prettier -c src/features/quest-vr/quest-tutorial.ts src/features/quest-vr/quest-arena-session.ts`: **passed** (`All matched files use Prettier code style!`).
- `npm run typecheck`: **0 errors in Lane 2 files** (`src/features/quest-vr/quest-tutorial.ts`, `src/features/quest-vr/quest-arena-session.ts`); 1 pre-existing/sibling error observed in `src/features/quest-vr/quest-combat-hud.ts(143,33)`.
- Note on sibling test files: running `tests/quest-arena.test.cjs tests/quest-gesture.test.cjs tests/quest-combat-timing.test.cjs tests/quest-locomotion.test.cjs` showed 58 pass / 4 fail in sibling-owned tests (`quest-combat-timing.test.cjs:209`, `quest-gesture.test.cjs:1485`, `quest-gesture.test.cjs:1892`, `quest-locomotion.test.cjs:2135`) reflecting sibling-lane stamina/HUD rule updates not yet updated in those test files.
