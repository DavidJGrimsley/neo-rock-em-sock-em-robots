# Solo difficulty: Quest build and install report

status: COMPLETE (installed and launched; headset asleep, no human playtest)

Date: 2026-12-03. Owner: Claude Opus 5.5 (build/install only; no source edits). No commit, push, stash, reset, uninstall, data clear, logcat clear or settings change.

## Source state

- Branch `feat/quest-07-solo-playable`, HEAD `bc8d26fb4a1654ec1ba5b01cd2dd9ad20a8ea8f3`, plus uncommitted solo-difficulty work from `agent-worksheet-2026-12-02-solo-difficulty.md`.
- `git diff HEAD --binary | sha256sum` = `751c486b634451257f9dc2487ca9fc4ba037ba198af68a05a3d3f879e5198c69`.
- New untracked `tests/quest-cpu-difficulty.test.cjs` sha256 `c84456f90922acefb5bdae3dde7af877d67e0e412e3f581bf6ea188985b3bbf3`.
- Kotlin bridge `QuestInputModule.kt` blob `bb786f38e8aa`, sha256 `a639f8d3…0fcfb` (adds `readCpuDifficulty` / `writeCpuDifficulty` on `quest_preferences` `cpu_difficulty`).
- Pre-build checks in the worktree: `npx tsc --noEmit` exit 0. `quest-cpu-difficulty` and `quest-stamina-settings` tests passed 26 of 26. Full `npm test` was not run.

## Staging

- Short-path staging `%TEMP%\nrq-w` (existing prebuilt Quest `android/`, `MainApplication.kt` has `ReactViroPackage.ViroPlatform.QUEST`, renderer in `native/quest-viro-renderer/`, `package-lock.json` identical).
- Before the sync, every committed or unignored non-`.agents` file (325) was compared with staging. Staging matched HEAD except the 11 modified files, the missing new test, and the expected prebuild `package.json` script rewrite. The staging `package.json` was left as is.
- The 11 staging files it replaced, and the previous staging APK, are backed up in `%TEMP%\nrq-w-presync-solo-difficulty-20261203\`. The 12 files were then copied and checked with `cmp`.
- No prebuild was needed (no config or plugin change). The incremental build recompiled `:quest-input:compileReleaseKotlin` and rebundled JS.

## Build

`QUEST_BUILD=1 gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle` gave `BUILD SUCCESSFUL in 2m 2s`. It reported `Android Bundled … index.ts (2482 modules)` and `Copying 105 asset files`. The log is at `%TEMP%\nrq-solo-difficulty-gradle.log`.

## APK

`C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk`

- 141,040,367 bytes, built 2026-12-03 07:46:14 -05:00, sha256 `c9c7d5a78a50122a4b89d994d243c7be5c9b5c076a304edaef23f8c7f307572b`.
- `com.djleg.neorobots` versionCode 1 / 1.0.0, launchable `.VRActivity`, native-code `arm64-v8a` only (40 libs), not debuggable.
- Signed with the v2 scheme by the template Android Debug key (cert SHA-256 `fac61745…3b9c`); `apksigner verify` passes. It can be sideloaded but is not a store build.
- Permissions: INTERNET, MODIFY_AUDIO_SETTINGS, VIBRATE, ACCESS_NETWORK_STATE, WAKE_LOCK, and the app-private DYNAMIC_RECEIVER permission only.
- Identity checks: `classes5.dex` contains `readCpuDifficulty`, `writeCpuDifficulty` and `cpu_difficulty`. `index.android.bundle` contains `readCpuDifficulty`, `writeCpuDifficulty`, `normalizeQuestCpuDifficulty`, `cpuReactiveDashChance` and the `cpu=` options label.

## Device and install

- Quest 3S `panther`, serial `3487C10J3706TQ`, Horizon OS 2.10.0 (UP1A.231005.007.A1, incremental 4183210021300610), on AC power.
- `metavr -d 3487C10J3706TQ app install -r` succeeded. First install stayed 2026-11-18 19:01:45, so app data was preserved. Last update changed from 2026-12-02 23:36:31 to 2026-12-03 07:47:04.
- The installed `base.apk` sha256 on the device matches the local APK (`c9c7d5a7…572b`).

## Launch

- `metavr app launch com.djleg.neorobots --cold-start --verify --verify-window 12` reported no crash signal. pid 26556 was still alive afterwards.
- App-process logcat since 07:47:30 is at `%TEMP%\nrq-solo-difficulty-launch.log` (620 lines). It shows `Running "VRQuestScene"`, `VRTMaterialManager lookup: FOUND`, `QuestMenu options layer draw options menu standing 5 ind=0 cpu=easy` (the new label; saved rounds and indicators prefs survived, and difficulty falls back to the Easy default), and `[QuestAudio] initialized … failed=none`.
- No FATAL, AndroidRuntime or JS errors. The only E lines were the benign `OpenGLRenderer swap behavior` and Viro `AnimationManager constructor`.

## Limitations

- The headset was asleep (`mWakefulness=Asleep`), so VRActivity was paused after startup. No one viewed the scene, and the options CPU row, a solo match, persistence of a non-default difficulty, and difficulty feel were not tested on the device.
- The remaining human checks are in the handoff section of the solo-difficulty worksheet.
- The build was incremental in the existing staging, not a fresh `npm ci` / prebuild. Identity was confirmed by recompiled Kotlin and bundle markers, and by the on-device hash.
