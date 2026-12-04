# Lane 8 report

Status: COMPLETE. Step 1 commit `50f4fe2b1199807721086c21cc8985632466baf5` is on `origin/feat/quest-07-solo-playable` (`1fba454..50f4fe2`). `git status -sb` shows the branch matches origin. Step 2 edits are uncommitted, as the brief requires. No reset or stash. `android/` is not in the worktree. Prebuild and the release APK stayed in `%TEMP%\nrq-w`.

## Step 1

Commit message: `feat(quest-07): add visual HUD, unified stamina, options panel, tutorial, and startup/uppercut fixes`. Push exited 0. `.agents/` was not staged.

## Six fixes

### 1. First-time tutorial offer

`QuestInputModule` stores `tutorial_seen` in `quest_preferences` (`readTutorialSeen` defaults to false; `writeTutorialSeen` writes the boolean). The JS native type, `QuestMovementPreference`, and the scene preference object pass both methods through.

`tutorialSeen` starts true when the reader is absent, throws, or returns a non-boolean, so menu tests without the preference stay free of the offer line. A real `false` shows it. On the menu, when `tutorialSeen === false` and there are no other lines, the card adds `First time? Select Tutorial to learn the ropes.` Solo, Tutorial, and Exit stay available. A successful solo or tutorial start sets `tutorialSeen` and writes `true`.

### 2. Tutorial overhaul

Steps are orientation `1/7`, move-in-range `2/7`, dash `3/7`, punch-combo `4/7`, uppercut `5/7`, block `6/7`, dodge `7/7`, then sparring `FINAL DRILL`. Orientation keeps the CPU off, floors health at 40, shows `LOOK AT YOUR HANDS & BODY — STAY IN THIS CENTER SPOT`, and advances after 3.5s. Prompts:

- move-in-range: `USE LEFT STICK TO MOVE AROUND & STEP INTO RANGE (GREEN GLOVE)`
- dash: `TILT LEFT STICK + PRESS A TO DASH (COSTS STAMINA)`
- punch-combo: `LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (n/3)`
- uppercut: `AIM FOR THE UPPERCUT! SCOOP UP & FORWARD WHILE RED`
- block: `KEEP HANDS UP BY YOUR CHIN (PURPLE SHIELD) & BLOCK A PUNCH`
- dodge: `LOWER HANDS & DUCK OR LEAN TO DODGE A PUNCH`
- sparring: `FINISH THE FIGHT! HANDS UP, CONCISE HITS & UPPERCUTS` for 4.0s

Tutorial sparring uses `cpuFirstDelay: 1.4`, `cpuRecovery: 2.2`, `cpuRecoveryWindow: 2.2`, `cpuGuardChance: 0.2`, `cpuRetreatChance: 0.2`, `punchDamage: 6`, `uppercutDamage: 10`. The recovery window is raised with the recovery because the state machine uses the minimum of the two. Those fields are the shared arena damage values. `grantUppercutOpeningSafe` still opens the window without blocking input. `tutorialStep` is on the combat HUD. Red is hidden for the whole orientation step. Reset and rematch start again at orientation.

### 3. Left-hand punches

`QUEST_COMBAT_GESTURE_THRESHOLDS.punchForwardM` is 0.12 (provisional stays 0.18). `settledIntoGuard` no longer swallows a fast or full punch (`fastForwardStreak >= punchFastCaptures`, or `maxForward >= punchForwardM + 0.02`). A completed uppercut that started inside the guard box is also kept.

A chin-level guard raise still classifies as an uppercut and still starts outside the box. Suppressing every completed uppercut would fail that existing test, so an uppercut that begins outside the box and settles into guard stays suppressed. Fast-streak punch completion also requires `punchForwardM + 0.02`, so a 0.13 m forward chamber does not close before an uppercut scoop rises. A short jab still registers at 0.12 m when it slows, reverses, or holds. `tests/quest-gesture.test.cjs` covers a left jab while the right hand stays in guard.

### 4. Pause occlusion

`QuestRing` keeps ropes and floor. Blue is visible only when not paused. Red is visible only when not paused and `tutorialStep !== 'orientation'`. The pause card is not covered by either fighter.

### 5. Options panel after Solo

`optionActions`, `optionsPanel`, the options compositor, and the options pose render only when `view.page === 'menu'`. `QUEST_OPTIONS_POSE.ring` remains for the layout test. Ring navigation no longer draws an options window or options hit targets.

### 6. Auto-pause when the headset sits idle

During a live, focused, active match, both aim controllers `tracking === 'lost'` for 1.5s calls `pauseActiveMatch()`. The timer resets when either hand is not lost, and on pause, resume, and release. Stale `nowNs` does not start or clear it. Grip-only loss does not count. Existing unfocus and `setAppActive(false)` paths are unchanged.

## Files

- `modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt`
- `modules/quest-input/src/index.ts`
- `src/features/quest-vr/quest-tuning.ts`
- `src/features/quest-vr/quest-gesture.ts`
- `src/features/quest-vr/quest-tutorial.ts`
- `src/features/quest-vr/quest-combat-hud.ts`
- `src/features/quest-vr/quest-arena-session.ts`
- `src/features/quest-vr/quest-arena-scene.native.tsx`
- `tests/quest-tutorial.test.cjs`
- `tests/quest-gesture.test.cjs`
- `tests/quest-first-person.test.cjs`
- `tests/quest-locomotion.test.cjs`

## Tests

`npx prettier --write` on the edited TypeScript and test files. Then `npm test` exit 0 (lint, typecheck, and every suite):

| Suite | Pass | Fail |
|---|---:|---:|
| test:ar | 14 | 0 |
| test:app | 385 | 0 |
| test:quest | 252 | 0 |
| test:ui | 16 | 0 |
| test:dependencies | 3 | 0 |
| Total | 670 | 0 |

`npm run build:android` exit 0. Exported `dist` (`index-7a284f66dbd956419bcd96764e7d35e7.hbc`, 2482 modules).

## APK

`C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk`

141,021,815 bytes. Written 2026-12-02 12:39:15. Staged with `git ls-files -co --exclude-standard` (336 files, lockfile hash matched, `node_modules` kept) plus `native\quest-viro-renderer`. `QUEST_BUILD=1 npx expo prebuild -p android --clean --no-install` ran only in the stage. `MainApplication.kt` has `ReactViroPackage.ViroPlatform.QUEST`. `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle` printed `BUILD SUCCESSFUL in 4m 15s` (908 tasks: 876 executed, 32 up-to-date). `GRADLE=0`.

## Headset

Quest 3S (`panther`, serial `3487C10J3706TQ`, incremental `4183210021300610`). `adb install -r` printed `Success`.

Launch after `force-stop` and `logcat -c`: `am start -n com.djleg.neorobots/.VRActivity` started `cmp=com.djleg.neorobots/.VRActivity`. Pid `28745` was still that pid after 10 seconds and again 2 seconds later. Error-priority logcat (128 lines) contains no `FATAL`.
