# Left/right punch report (Claude)

Scope: tutorial punches. Reported symptom: LEFT punch did not damage Red while RIGHT worked. After the previous assistant's edit, RIGHT stopped working. No commit, stage, push, reset, stash, clean, or branch switch. Existing untracked worksheets untouched. No other models or agents used.

## Diagnosis

The previous hypothesis (the `settledIntoGuard` veto swallowing left jabs) was a real but minor effect. It does not explain a left/right flip. Its uncommitted edit (`maxFastForwardStreak`, `startedInGuard`) keeps a strict superset of the strikes HEAD kept, so it cannot have broken the right hand by itself.

Everything downstream of the classifier is hand-symmetric. I checked this, I did not assume it:
- Session maps `left` to `L` and `right` to `R`, `ArenaMatch.attack` and `ArenaController.startAttack` pass the hand through, and the tutorial controller is not hand-specific.
- Swept contact (`glove_l`/`glove_r`) with `QUEST_ARENA_RULES` and aim applied: identical hit windows for L and R at every tested distance and lateral offset (0.07 to 0.125 m, red offset up to +/-0.12).

The asymmetry is inside `quest-gesture.ts`, and it depends on **which way the head is turned relative to the hands**. The live classifier measures everything in a body frame whose yaw is the head's gaze:
1. **Guard region is gaze-framed.** Guard is a box with `|lateral| <= 0.19` around hands resting at about +/-0.14. That is roughly 11 degrees of tolerance. With the head 10 degrees off the hands, raising into guard throws a spurious uppercut for ONE hand only (left at -10, right at +10). Past about 20 degrees guard never latches. The spurious strike disarms that hand, so its next real jab is consumed re-arming and does nothing. The failing side flips when the head turns the other way, which matches "left fails, then right fails".
2. **Jab length is gaze-framed.** Forward travel shrinks by cos(angle), and hands converging toward the centre shorten it further for the hand on the turned side, so compact jabs miss the 0.12 m gate for one hand.
3. **Suppression and started-in-guard checks depended on the resting hand's pose,** so they fire for one hand more than the other.

Simulation on the realistic subset (re-raise into guard, then compact jab, stagger 0/+/-6 cm, widths 12 to 17 cm, forward 20/26 cm), HEAD classifier: jab detected 100% at gaze 0, **0% at +/-10, +/-20, +/-30, +/-40 degrees** for both hands. With the fix: 100% at 0, 89% at +/-10, 83% at +/-20 to 40, left and right equal in every case. These sweeps were run in throwaway scripts under `%TEMP%\lp-fuzz` and `%TEMP%\lp-verify`, outside the repo.

## Changes (exact files)

- `src/features/quest-vr/quest-gesture.ts` (modified)
  - Strike suppression: a punch that started in guard is never vetoed as a guard raise. Fast streak is recorded as the maximum over the excursion (the previous edit's `maxFastForwardStreak` is kept) and no longer needs `startedInGuard`.
  - `gazeAlignedTravel`: in head-following mode, forward travel inside 45 degrees of the gaze counts by its full horizontal length, fading to plain forward at 70 degrees. Lateral and up unchanged.
  - `stanceFrameFor`: with both hands tracked, 0.12 to 0.7 m apart, within 55 degrees of the gaze, the line between them gives a torso-heading frame. `inGuardBox` accepts a hand that either the gaze frame or the stance frame places in guard. `startedInGuard` and the settled-forward check use the stance frame (the latter takes the max of both), so a wide open stance seen from a turned head is not mistaken for guard. Gaze is the fallback.
  - Non-head-following (synthetic corpus) paths are unchanged.
- `tests/quest-punch-hands.test.cjs` (new, 11 tests): left and right classifier tests (full jab latched and unlatched, tapering jab, compact jab with gaze +/-10, 20, 35 degrees, a symmetry sweep over length, speed, stance and gaze, guard raise latches with no strike at seven gaze angles from two start poses, guard raises/backward pulls/sideways sweeps/drops never punch, uppercut from guard for both hands) and four tutorial session tests (landed damage 6 and impact hand for left>right>left, right>left>right, left x3, right x3 with combo progress `(1/3)`, `(2/3)` and advance to step 5; jabs with gaze +/-30; uppercut damage 10 and advance to step 6 per hand; holding/raising guard never punches).
- `tests/quest-gesture.test.cjs` (modified earlier by the previous assistant, kept unchanged by me): one test for compact jabs from guard.

Regression power, checked by running the new test file against other classifier versions in a throwaway copy: against HEAD and against the previous assistant's edit, 4 tests FAIL (compact jab with gaze turned, raise latches with no strike, symmetry sweep, tutorial jab with gaze +/-30). Against the fix, 11/11 pass. The gaze-0 tests (full jab, tapering jab, tutorial sequences, uppercut, guard hold) pass on every version; they are invariants guarding against regressing the straight-ahead case, not bug detectors.

## Verification evidence

- `npm test` (eslint + prettier check, `tsc --noEmit`, all suites): exit 0. test:ar 14, test:app 385, test:quest 264, test:ui 16, test:dependencies 3, 0 failures.
- Staging `%TEMP%\nrq-w` verified before use: `src`, `assets`, `modules`, `tools`, `scripts`, `tests`, `package-lock.json` identical to the worktree except the files below; only `package.json` differed (prebuild's `expo run:*` script rewrite, left alone). I copied only `src/features/quest-vr/quest-gesture.ts`, `tests/quest-gesture.test.cjs`, `tests/quest-punch-hands.test.cjs` into staging. JS-only change, so I did not re-run `expo prebuild --clean`. Incremental `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle`: `BUILD SUCCESSFUL in 1m 3s`.
- APK: `C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk`, 141,022,983 bytes, written 2026-12-02 16:28:58. Backups kept in `C:\Users\DJLeg\AppData\Local\Temp\neo-left-punch-20261202-backup`: `app-release.before.apk` and `quest-gesture.before.ts` (pre-existing, equals HEAD), plus `app-release.prev-edit.apk` and `quest-gesture.prev-edit.ts` (the build you tested last).
- Install: Quest 3S (`panther`, serial `3487C10J3706TQ`, incremental `4183210021300610`) was connected and authorized. `adb install -r` printed `Success`. `firstInstallTime` still 2026-11-18 19:01:45, so the install replaced the package and kept app data. `monkey` launch injected 1 event, `pidof com.djleg.neorobots` returned 31832 after 4 s. `adb logcat -d *:E` showed no `FATAL`; the only match is an old (16:01) system ActivityTaskManager log line, not from the app.
- I did not run `npm run build:android` (expo export) this time. Gradle's own JS bundle step succeeded.

## Limitations and physical verification still needed

- No headset gameplay was observed. All evidence is simulation, unit tests, and session tests with synthetic hand paths. The thresholds remain `provisional-unmeasured`.
- The root cause is inferred from a reproducible mechanism, not from a recording of your failing session. I could not capture on-device gesture traces (no JS gesture logging exists in the build).
- Residual gaps: head turned more than about 50 degrees off the hands still loses compact jabs on the turned-side hand (about 33% in the sweep). Guard-region tolerance is slightly wider than before when the head is turned. A mostly sideways hand sweep inside the 45 to 70 degree cone can now count as a forward punch if it is fast; the lateral cap of 0.28 m still applies.
- Tutorial tests lean on the Red CPU staying in reach; I added a walk-back-into-range step before each jab so a contact miss is never blamed on the gesture.

Physical checks to do on the Quest 3S, in the tutorial punch-combo step:
1. Face Red, raise hands to guard, throw 3 compact punches alternating L, R, L, then R, L, R. Each should cost Red 6 and advance `(1/3)`, `(2/3)`, then step 5.
2. Repeat with your head deliberately turned about 15 to 30 degrees left, then right, while the hands stay square. Both hands should still land.
3. Raise your hands into guard from the open stance with your head turned each way. You should not see `UPPERCUT LOCKED` flashes, and the block shield should appear.
4. Uppercut once with each hand during the uppercut step.
If any hand still fails, note the head direction and whether the guard shield was showing; that points at the remaining residual cases above.

COMPLETE
