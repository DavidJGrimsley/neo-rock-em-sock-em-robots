# Lane 5 install report

HEAD `1fba454`. No commit, reset, or stash. `android/` is not in the worktree. `metavr` is not on PATH, so device commands used the SDK `adb`.

## Tests

`npx prettier --write` on the six listed files, then `npm test` (lint, `tsc --noEmit`, and every suite) exited 0. Quest suite: 246 passed. `npm run build:android` exported the Android bundle (2482 modules, 103 assets, including the outcome lettering PNGs).

## Repo fixes

- `questCombatHudViewPose` takes `heightM: number`.
- Floating cues `You Lost`, `Draw`, and `You Win …` resolve arcade PNGs.
- `package.json` `android` / `ios` scripts are `expo start --android` and `expo start --ios` again. Prebuild rewrote only the staging copy.
- `.gitignore` and `.prettierignore` ignore `modules/*/native/build/`, `modules/*/native/.gradle/`, and `**/__pycache__/`.
- CPU guard test: unified hold does not drain; two blocked punches at cost 50 exhaust Red before `cpuGuardUntil`; phone AR `staminaUnifiedEnabled: false` with `guardDrain: 300` still drains passively.
- Guard-exit test waits up to 360 frames for a full refill and keeps the hand-drop re-raise and stale-epoch checks. HUD assertions match the 260 / 1080 / 480 layout.
- Directional dash spends `QUEST_ARENA_RULES.dashStaminaCost` (30). Phone AR `dashStaminaCost` stays 0. Post-dash and post-interrupt waits are 360 frames (6.0s). The interrupt wait neutralizes the stick so the refill does not walk Blue into the ropes.

## APK

`C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk`

141,018,903 bytes. `QUEST_BUILD=1 expo prebuild -p android --clean --no-install` registered `ReactViroPackage.ViroPlatform.QUEST`. Gradle `:app:assembleRelease` with `tools/quest/short-cmake.gradle` and `arm64-v8a` succeeded in 5m 8s.

`aapt2` (build-tools 36.0.0) permissions:

- `android.permission.INTERNET`
- `android.permission.MODIFY_AUDIO_SETTINGS`
- `android.permission.VIBRATE`
- `android.permission.ACCESS_NETWORK_STATE`
- `android.permission.WAKE_LOCK`
- `com.djleg.neorobots.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`

Absent: `CAMERA`, `RECORD_AUDIO`, `EYE_TRACKING`, `HEADSET_CAMERA`, `USE_SCENE`, `USE_ANCHOR_API`.

## Headset

Quest 3S (`panther`, serial `3487C10J3706TQ`) was already authorized. OS incremental `4183210021300610`. No 90s wake wait was needed.

`adb install -r` printed `Success`. `monkey` injected the launcher event. After 3 seconds `pidof com.djleg.neorobots` was `17972`. Logcat `*:E` matched no `FATAL`. The only `neorobots` error line was Horizon `LibraryModule` (`Received null app from OCMS`), from pid 7452, not the app process.
