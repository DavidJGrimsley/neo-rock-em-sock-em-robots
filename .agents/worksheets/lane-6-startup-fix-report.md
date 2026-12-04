# Lane 6 startup fix report

Status: COMPLETE. HEAD `1fba454`. No commit, reset, or stash. `android/` is not in the worktree. Prebuild and the release APK stayed in `%TEMP%\nrq-w`.

## Cause

A warm launch in the same process missed `destroyed` because `QuestVRSceneRoot` removed the VRActivity and AppState listeners on unmount. The store stayed `returned` / `stopped` / `appActive: false`. The next mount ran `syncRuntimeActive` before `sceneMounted`, so all three OpenXR menu quads hid and the frame submitted `layerCount=1`.

## Fixes

- `sceneMounted` from a non-immersive status now sets `status: 'immersive'`, `appActive: true`, and `vrActivityState: 'unknown'` unless the persistent listener already delivered `'resumed'`. Entry counting (`launched`) is unchanged.
- `registerQuestVRScene` pins one lifecycle subscription for the process. Surface unmount no longer drops `questVRActivityState` or AppState. Every `attachQuestRuntimeLifecycle` refreshes `appActive` from the live `AppState.currentState`.
- `QuestArenaScene` calls `sceneMounted` before `syncRuntimeActive`, so the first snapshot is immersive and the menu, options, and title compositors are not hidden on mount.
- A new live OpenXR `generation` replays all three compositors. `getLiveState()` returns `generation`. Options replay calls `invalidateDiagnostics`, which clears `drawnDiagPixelsKey` without bumping the owner.

## Tests

`npx prettier --write` on the edited files, then `npm run lint`, `npm run typecheck`, `npm run test:quest`, and `npm run build:android` all exited 0.

Quest suite: 249 passed, 0 failed (`duration_ms` 83152). New cases:

- `a fresh scene mount clears a wedged Home+Quit lifecycle when destroyed was missed`
- `registerQuestVRScene keeps VRActivity and AppState listeners after the surface unmounts`
- `QuestArenaScene mounts immersive before syncRuntimeActive and keeps the three menu layers drawn`

`npm run build:android` bundled `index.ts` (2482 modules) and exported `dist`.

## APK

`C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk`

141,019,283 bytes. Written 2026-12-01 19:58:23. `QUEST_BUILD=1 npx expo prebuild -p android --clean --no-install` ran only in the stage. `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle` printed `BUILD SUCCESSFUL in 2m 46s` (908 tasks: 876 executed, 32 up-to-date). `GRADLE_EXIT=0`.

`adb install -r` printed `Success`.

## Headset

Quest 3S (`panther`, serial `3487C10J3706TQ`, incremental `4183210021300610`). Filtered logs: `%TEMP%\nrq-lane6\cold.txt` and `warm.txt`.

Cold start after `force-stop` and `logcat -c`: pid `28227`. Menu, options, and title each logged `QuestMenu layer draw` at 19:59:37.291–.299, then `xrEndFrame` with `viewsValid=1 layerCount=4` from 19:59:37.768. Later draws were not followed by a hide. `FATAL_COLD=0`.

Warm Home + relaunch: pid stayed `28227` (`PID1=28227`, `PID2=28227`). After `onPause` / `onStop` / `onStart` / `onResume`, menu, options, and title drew again at 19:59:42.883–.884 and 19:59:43.030–.031. `xrEndFrame` at 19:59:43.861 and 19:59:45.111 was `state=5 shouldRender=1 viewsValid=1 layerCount=4`. `FATAL_WARM=0`.
