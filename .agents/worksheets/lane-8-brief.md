# Lane 8 Brief — Git Push First, Tutorial & Left-Hand Fix, Pause Occlusion, Hide Options in Ring, Auto-Pause on Headset Off

## Authorization & Scope
- User-authorized Jam Session task scoped to `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable` and `$env:TEMP\nrq-w` / `$env:TEMP\nrq-cxx` (exclude secrets/credentials).
- Never leave `android/` in the worktree. Do NOT run `git reset` or `git stash`.

---

## Step 1 — Commit & Push Current State to Git FIRST
Before editing ANY file:
1. Run `git status --short` in `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable`.
2. Stage all current working changes excluding `.agents/` (`git add -A -- . ":!.agents"`), commit on `feat/quest-07-solo-playable` with a concise message (e.g. `feat(quest-07): add visual HUD, unified stamina, options panel, tutorial, and startup/uppercut fixes`), and run `git push origin feat/quest-07-solo-playable`.
3. Verify `git push` exits 0 before proceeding to Step 2.

---

## Step 2 — Implement All 6 Fixes

### 1. First-Time Tutorial Offer (`tutorialSeen`)
- `modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt`: add `readTutorialSeen` (returns boolean `tutorial_seen` from `quest_preferences`, default `false`) and `writeTutorialSeen(seen: Boolean)`. Declare both on `QuestInputNative` in `modules/quest-input/src/index.ts` and `QuestInputOptionNative` in `src/features/quest-vr/quest-arena-scene.native.tsx`.
- `src/features/quest-vr/quest-arena-session.ts`:
  - Add optional `readTutorialSeen?: () => unknown` and `writeTutorialSeen?: (seen: boolean) => void` to `QuestMovementPreference`.
  - Track `tutorialSeen`: if `movementPreference?.readTutorialSeen` is provided, read it (`=== true`); if absent (e.g. unit tests without the pref), default `true` so existing menu-line tests stay unchanged. Expose `tutorialSeen` on `QuestArenaSnapshot`.
  - When `solo()` or `tutorial()` starts, set `tutorialSeen = true` and call `movementPreference?.writeTutorialSeen?.(true)`.
- `src/features/quest-vr/quest-arena-scene.native.tsx`:
  - Pass `readTutorialSeen` / `writeTutorialSeen` in `movementPreference`.
  - On `view.page === 'menu'`, if `view.tutorialSeen === false` and `lines.length === 0`, add `"First time? Select Tutorial to learn the ropes."` to `menuLines` so the tutorial is offered on first launch while `Solo` / `Tutorial` / `Exit` remain available.

### 2. Tutorial Flow Overhaul (with Dash & Easier Uppercut)
- `src/features/quest-vr/quest-tutorial.ts` & `src/features/quest-vr/quest-combat-hud.ts`:
  - Add `'orientation'` as Step 1 (`TUTORIAL 1/7`) before `'move-in-range'` (`2/7`), `'dash'` (`3/7`), `'punch-combo'` (`4/7`), `'uppercut'` (`5/7`), `'block'` (`6/7`), `'dodge'` (`7/7`), and `'sparring'` (`FINAL DRILL`).
  - During `'orientation'`: CPU disabled, floor health 40, prompt `"LOOK AT YOUR HANDS & BODY — STAY IN THIS CENTER SPOT"`, advances after `3.5s` (or keep it smooth; in `tests/quest-tutorial.test.cjs`, update the tutorial progression test for the new 1/7..7/7 steps).
  - Emphasize the user's exact coaching points in the prompts:
    - `move-in-range`: `"USE LEFT STICK TO MOVE AROUND & STEP INTO RANGE (GREEN GLOVE)"`
    - `dash`: `"TILT LEFT STICK + PRESS A TO DASH (COSTS STAMINA)"`
    - `punch-combo`: `"LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (${clampedProgress}/3)"`
    - `uppercut`: `"AIM FOR THE UPPERCUT! SCOOP UP & FORWARD WHILE RED"`
    - `block`: `"KEEP HANDS UP BY YOUR CHIN (PURPLE SHIELD) & BLOCK A PUNCH"`
    - `dodge`: `"LOWER HANDS & DUCK OR LEAN TO DODGE A PUNCH"`
    - `sparring`: `"FINISH THE FIGHT! HANDS UP, CONCISE HITS & UPPERCUTS"` (show for `4.0s`).
  - Make the final tutorial sparring CPU **really easy**: when `isTutorial === true`, configure gentler CPU rules (`cpuFirstDelay: 1.4, cpuRecovery: 2.2, cpuGuardChance: 0.2, cpuRetreatChance: 0.2, cpuPunchDamage: 6, cpuUppercutDamage: 10`) on the tutorial `ArenaMatch` / `resetFightersForSparring`.
  - Expose `tutorialStep?: QuestTutorialStepId | null` on `QuestCombatHudState` so `QuestArenaScene` can hide Red during `'orientation'` (making the player truly alone in the ring at the start of the tutorial).
  - Double-check that the Lane 7 uppercut gesture improvements (`QUEST_COMBAT_GESTURE_THRESHOLDS`) are active in Tutorial (`QuestArenaSession` uses the same classifier) and `grantUppercutOpeningSafe` keeps `uppercutWindowUntil` open without blocking input.

### 3. Fix Left-Hand Punches Not Landing (`src/features/quest-vr/quest-gesture.ts`)
- Inspect `settledIntoGuard` in `quest-gesture.ts` (lines ~739–755): when a player keeps their right hand up in guard and throws a quick left-hand jab that returns to guard (`<= 0.36m`), `settledIntoGuard` can swallow the left-hand punch!
- Fix `settledIntoGuard` so a completed `uppercut` or a real fast/full `punch` (`excursion` with `fastForwardStreak >= (thresholds.punchFastCaptures ?? 2)` or `maxForward.forward >= thresholds.punchForwardM + 0.02`) is NEVER suppressed by `settledIntoGuard`; only suppress slow/short guard-raise transitions.
- Also tune `QUEST_COMBAT_GESTURE_THRESHOLDS.punchForwardM` from `0.14` to `0.12` so shorter non-dominant left-hand jabs register reliably without breaking any existing `quest-gesture.test.cjs` tests (check all existing `quest-gesture.test.cjs` expectations!).
- Add a test in `tests/quest-gesture.test.cjs` verifying left-hand jabs register cleanly while the right hand is held in guard.

### 4. Fix Pause Menu Occluded by Red Robot's Head (`src/features/quest-vr/quest-arena-scene.native.tsx`)
- In `QuestRing`, pass `redVisible={!view.paused && view.combatHud?.tutorialStep !== 'orientation'}` and `blueVisible={!view.paused}` (keeping the ring ropes/floor visible during pause, while hiding both 3D fighter models so Red's head never blocks the Pause or Pause-Options card, title, or laser pointers).
- Also ensure `QuestMenu` / `QuestRing` tests in `tests/quest-arena.test.cjs` and `tests/quest-first-person.test.cjs` remain green.

### 5. Hide Options Panel After Choosing Solo (`src/features/quest-vr/quest-arena-scene.native.tsx`)
- Show `optionsPanel`, `optionActions`, and `optionsCompositor` ONLY when `view.page === 'menu'` (NOT when `view.page === 'ring'`).
- Update any test in `tests/quest-arena.test.cjs` that checked `options` on `'ring'` if needed.

### 6. Auto-Pause When Headset Is Taken Off & Controllers Put Down (`src/features/quest-vr/quest-arena-session.ts`)
- In `setInputState`:
  - Track `bothHandsLostSinceMs: number | null = null`.
  - When `inputStatus === 'live' && hasFocusedLiveSample && !paused && !leaving && isActiveMatchStage(stageNow)` and BOTH `nextSample.left.tracking === 'lost' && nextSample.right.tracking === 'lost'`:
    - If `bothHandsLostSinceMs === null`, set `bothHandsLostSinceMs = nowFn()`.
    - Else if `nowFn() - bothHandsLostSinceMs >= 1500`, call `pauseActiveMatch()` and clear `bothHandsLostSinceMs = null`.
  - Reset `bothHandsLostSinceMs = null` whenever either hand is not `'lost'`, or on pause/resume/release.
  - Note: do NOT break existing `quest-gesture.test.cjs` tests that test `stale nowNs` without expecting a pause; only trigger `pauseActiveMatch()` on `unfocused` (after `hasFocusedLiveSample`), `appActive === false` (`setAppActive(false)`), or `bothHandsLostSinceMs >= 1500`.
  - Add a regression test in `tests/quest-locomotion.test.cjs` or `tests/quest-combat-iteration.test.cjs` proving that when both controllers remain `'lost'` for >= 1.5s during an active fight, `session` auto-pauses (`paused === true`, `page === 'pause'`).

---

## Step 3 — Validate, Build APK, Install on Quest 3S & Report
1. `npx prettier --write` on all edited files, then run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build:android` in `quest-07-solo-playable` (all must exit 0).
2. Sync to `%TEMP%\nrq-w` (copy `git ls-files -co --exclude-standard` plus `native\quest-viro-renderer`), run `QUEST_BUILD=1 npx expo prebuild -p android --clean --no-install`, and build `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle --console=plain`.
3. Install on the connected Quest 3S via `%LOCALAPPDATA%\Android\sdk\platform-tools\adb.exe install -r "%TEMP%\nrq-w\android\app\build\outputs\apk\release\app-release.apk"`, launch `com.djleg.neorobots/.VRActivity`, confirm process stays up with zero `FATAL` lines.
4. Write `.agents/worksheets/lane-8-report.md` with the git commit SHA + push status, summary of all 6 fixes, test counts, APK size, and Quest 3S install status. Do NOT commit the new Step 2 edits unless asked (only Step 1's pre-edit commit + push).
