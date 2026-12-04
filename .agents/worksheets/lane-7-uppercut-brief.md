# Lane 7 Brief — Make the Quest uppercut easier to land

## Scope
User-authorized Jam Session task scoped to `neo-rock-em-sock-em-robots-quest-07-solo-playable` and `%TEMP%\nrq-w` (exclude secrets). No `git commit/reset/stash`. Never leave `android/` in the worktree. Phone AR rules/thresholds must stay untouched.

## Problem (user playtest on Quest 3S)
With the uppercut unlocked (3-punch string), only 1 of 5 attempted uppercuts registered.

## Where to look
`src/features/quest-vr/quest-gesture.ts`
- `QUEST_COMBAT_GESTURE_THRESHOLDS` (line ~89): `uppercutUpM: 0.12`, `uppercutMinUpRatio: 1.0` (up must be >= 1.0 x forward), `uppercutMaxLateralM: 0.22`, `startSpeedMps: 0.4`, `settleSpeedMps: 0.32`, `peakReversalM`.
- `classify()` (line ~344): uppercut needs `maxUp.up >= uppercutUpM && up >= ratio*max(forward,0) && |lateral| <= max`. A real uppercut scoops forward-and-up, so the forward component usually beats the up ratio and it is rejected or falls through to a punch.
- Excursion tracking / settle logic (~lines 440-530): check that a short, fast upward scoop ends the excursion and is not discarded (peak reversal, settle speed, travel hold).
- Also check `src/features/quest-vr/quest-arena-session.ts` and `arena-controller.ts` for anything that drops an uppercut attempt (uppercutReady window `uppercutWindow: 1.4` in `quest-tuning.ts`, hand lockouts, pending punch cancelling it).

## Goal
Roughly 4 of 5 deliberate uppercuts register, while normal forward punches do NOT turn into uppercuts. Suggested starting points (tune from the synthetic fixtures, do not guess blindly): `uppercutUpM` ~0.08, `uppercutMinUpRatio` ~0.6, `uppercutMaxLateralM` ~0.30, and let the upward component win when up is clearly rising (e.g. vertical velocity dominant at the peak). Consider also widening `uppercutWindow` modestly (e.g. 1.4 -> 2.0s).

## Tests
Update/add cases in `tests/quest-gesture.test.cjs` (and tutorial test if affected): scooping upward-and-forward uppercuts register; straight punches, chin-level guard raises, and ducks still do not. Keep `tests/quest-tutorial.test.cjs` green (tutorial uppercut step).

## Validate, build, install
`npx prettier --write` edited files; `npm run lint`, `npm run typecheck`, `npm run test:quest`, `npm run build:android` must exit 0. Then sync to `%TEMP%\nrq-w` (copy `git ls-files -co --exclude-standard` plus `native\quest-viro-renderer`), `QUEST_BUILD=1 npx expo prebuild -p android --clean --no-install`, build `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle --console=plain`, `adb install -r` to the connected Quest 3S (`%LOCALAPPDATA%\Android\sdk\platform-tools\adb.exe`), launch once, confirm no FATAL. Write `.agents/worksheets/lane-7-uppercut-report.md` stating the old vs new thresholds and the test results.
