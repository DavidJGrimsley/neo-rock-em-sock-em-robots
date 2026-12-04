# Lane 7 uppercut report

Status: COMPLETE. HEAD `1fba454`. No commit, reset, or stash. `android/` is not in the worktree. Prebuild and the release APK stayed in `%TEMP%\nrq-w`.

## What changed

Quest combat uppercuts were rejected when a scoop traveled forward as well as up. `classify()` required `up >= 1.0 * forward` and `up >= 0.12 m`, so a normal forward-and-up arc missed the uppercut gate and also missed the punch gate (`up <= 0.6 * forward`). A fast punch could also commit before the rise finished.

Phone AR `ARENA_RULES` and the provisional corpus thresholds are unchanged. Punch travel, punch up-ratio, guard, and duck thresholds are unchanged.

| Threshold | Old | New |
|---|---|---|
| `QUEST_COMBAT_GESTURE_THRESHOLDS.uppercutUpM` | 0.12 | 0.08 |
| `QUEST_COMBAT_GESTURE_THRESHOLDS.uppercutMinUpRatio` | 1.0 | 0.6 |
| `QUEST_COMBAT_GESTURE_THRESHOLDS.uppercutMaxLateralM` | 0.22 | 0.3 |
| `QUEST_TUNING.cpu.uppercutWindow` (`QUEST_ARENA_RULES.uppercutWindow`) | 1.4 | 2 |
| `PROVISIONAL_QUEST_GESTURE_THRESHOLDS.uppercutUpM` | 0.12 | 0.12 |
| `PROVISIONAL_QUEST_GESTURE_THRESHOLDS.uppercutMinUpRatio` | 1.2 | 1.2 |
| `PROVISIONAL_QUEST_GESTURE_THRESHOLDS.uppercutMaxLateralM` | 0.1 | 0.1 |
| `ARENA_RULES.uppercutWindow` (phone) | 0.45 | 0.45 |
| `punchForwardM` / `punchMaxUpRatio` / `punchMaxLateralM` | 0.14 / 0.6 / 0.28 | 0.14 / 0.6 / 0.28 |

A crest still counts as an uppercut when two samples set a new height while upward speed beat forward speed, the rise is at least half of `uppercutUpM`, and up is at least `0.45 * forward`. While that climb is still short of `uppercutUpM`, punch early-dispatch waits. Straight punches, whose forward speed stays ahead of the rise, still dispatch on the fast-capture path.

## Files

- `src/features/quest-vr/quest-gesture.ts`
- `src/features/quest-vr/quest-tuning.ts`
- `tests/quest-gesture.test.cjs`

## Tests

`npx prettier --write` on those three files left them unchanged. Then:

- `npm run lint` exit 0
- `npm run typecheck` exit 0
- `npm run test:quest` exit 0. 250 passed, 0 failed (`duration_ms` 83806). Includes the synthetic corpus, the tutorial uppercut drill, and `combat thresholds register scooping uppercuts without turning punches, guard raises, or ducks into uppercuts`.
- `npm run build:android` exit 0. Exported `dist` (`index-3afa388edd2f3fde8f06aa88f4372933.hbc`).

The new gesture cases cover a 0.14 m up / 0.18 m forward scoop, a 0.09 m short scoop, a 0.04 m peak reversal without a zero-speed hold, an upward-dominant crest whose forward travel beats the 0.6 ratio, a straight punch, a rising punch (0.09 m up / 0.24 m forward), a two-hand chin guard raise, a duck, a 0.28 m lateral uppercut, and a 0.36 m lateral miss.

## APK

`C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk`

141,019,655 bytes. Written 2026-12-02 10:35:11. Staged with `git ls-files -co --exclude-standard` (334 files) plus `native\quest-viro-renderer`. `QUEST_BUILD=1 npx expo prebuild -p android --clean --no-install` ran only in the stage. `MainApplication.kt` has `ReactViroPackage.ViroPlatform.QUEST`. `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle` printed `BUILD SUCCESSFUL in 3m 8s` (908 tasks: 876 executed, 32 up-to-date). `GRADLE=0`.

## Headset

Quest 3S (`panther`, serial `3487C10J3706TQ`, incremental `4183210021300610`). `adb install -r` printed `Success`.

Launch after `force-stop` and `logcat -c`: `monkey` injected 1 event, pid `13700` was still alive 10 seconds later and on a second `pidof`. That process's logcat (133,106 bytes) contains no `FATAL`.
