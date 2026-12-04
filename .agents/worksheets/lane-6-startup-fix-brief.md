# Lane 6 Brief — Fix Startup Black-Screen / Wedged Lifecycle Race, Rebuild & Verify on Quest 3S

## Authorization & Scope
- User-authorized Jam Session task scoped to `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable` and `$env:TEMP\nrq-w` / `$env:TEMP\nrq-cxx` (exclude secrets/credentials).
- Do NOT run `git commit`, `git reset`, or `git stash`, and never leave `android/` in the worktree.

---

## Part A — Exact Code & Test Fixes

1. **`src/features/quest-vr/quest-runtime-store.ts` (`sceneMounted`, lines 108–133):**
   - When `state.status !== 'immersive'` (a fresh VR scene is mounting from `'idle'`, `'launching'`, `'returned'`, or `'error'`), any leftover `'paused'`, `'stopped'`, `'finishing'`, or `'destroyed'` state and `appActive: false` from a previous `VRActivity` instance are stale.
   - Keep `launched` unchanged (so StrictMode and entry-count tests in `tests/quest-runtime.test.cjs` stay green), and update the `set({...})` call in `sceneMounted()` to:
     ```ts
     set({
       status: 'immersive',
       vrActivityState: state.vrActivityState === 'resumed' ? 'resumed' : 'unknown',
       appActive: true,
       sceneMounts,
       entries: state.entries + (launched ? 1 : 0),
       exitRequest: null,
       lastError: null,
     });
     ```

2. **`src/features/quest-vr/quest-xr-navigator.native.tsx` (`attachQuestRuntimeLifecycle` & `registerQuestVRScene`):**
   - Inside `attachQuestRuntimeLifecycle()` (around lines 158–190), move the initial `questRuntime.appStateChanged?.(AppState?.currentState !== 'background' && AppState?.currentState !== 'inactive')` check OUTSIDE `if (!removeLifecycleListeners)` so every call refreshes `appActive` from live `AppState.currentState`.
   - Inside `registerQuestVRScene()` (around lines 279–290), pin a persistent module-level subscription (`let bootstrapLifecycleAttached = false; if (!bootstrapLifecycleAttached) { bootstrapLifecycleAttached = true; attachQuestRuntimeLifecycle(); }`) so `vrStateSub` (`'questVRActivityState'`) and `appStateSub` stay permanently subscribed across `VRActivity` surface unmounts (`unloadApp()`) and NEVER miss `'destroyed'` during teardown or `'resumed'` during `VRActivity.onResume()` before `QuestVRSceneRoot`'s `useEffect` runs.

3. **`modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt` & `modules/quest-input/src/index.ts`:**
   - Add `Function("invalidateDiagnostics") { id: Int -> synchronized(diagDrawLock) { if (id == diagOwner) drawnDiagPixelsKey = null } }` right next to `drawDiagnostics` / `hideDiagnostics` in `QuestInputModule.kt`, and declare `invalidateDiagnostics?: (owner: number) => void;` on the native interface in `modules/quest-input/src/index.ts` (and `QuestInputOptionNative` in `quest-arena-scene.native.tsx`), wiring `invalidate: (owner) => questInputOptionNative()?.invalidateDiagnostics?.(owner)` into `optionsCompositor`.

4. **`src/features/quest-vr/quest-arena-scene.native.tsx` (mount effect order & OpenXR generation replay):**
   - **Fix mount effect order (around lines 2247–2336):** Ensure `questRuntime.sceneMounted()`, `questHeadTracker.setRefSpaceEpochSource(...)`, and `input.start()` run BEFORE `syncRuntimeActive()` evaluates `questRuntime.getSnapshot()`! Place the `sceneMounted` `useEffect` ABOVE the `syncRuntimeActive` `useEffect` (or merge `sceneMounted` setup before `syncRuntimeActive()`) so initial mount NEVER sees `rt.status !== 'immersive'` or stale `vrActivityState` and NEVER calls `compositor.hide()` / `optionsCompositor.hide()` / `titleCompositor.hide()` / `session.setAppActive(false)` on mount!
   - **Replay compositors on OpenXR session generation transition:** Track `lastLiveGenRef = useRef(0)` inside `QuestArenaScene`; inside `input.onSample`, when `status === 'live'` and `batch?.generation` (or `input.getLiveState?.().generation`) is a positive number `gen`: if `lastLiveGenRef.current > 0 && gen !== lastLiveGenRef.current && appActiveRef.current`, call `compositor.replay()`, `optionsCompositor.replay()`, and `titleCompositor.replay()`, and update `lastLiveGenRef.current = gen` whenever `gen > 0`.

5. **Regression Tests (`tests/quest-runtime.test.cjs` & `tests/quest-arena.test.cjs`):**
   - Add a focused test in `tests/quest-runtime.test.cjs` proving the exact device bug cannot regress:
     1) After `sceneMounted()` -> `vrActivityStateChanged('paused')` -> `vrActivityStateChanged('stopped')` -> `appStateChanged(false)` -> `sceneUnmounted()` (simulating Horizon OS Home + Quit where `'destroyed'` was missed), a subsequent `sceneMounted()` resets `status === 'immersive'`, `vrActivityState === 'unknown'`, and `appActive === true`.
     2) After `registerQuestVRScene()`, unmounting `QuestVRSceneRoot` (running its effect cleanups) does NOT detach the persistent `questVRActivityState` or `AppState` listeners — emitting `{ state: 'destroyed', finishing: true }` and then `{ state: 'resumed', finishing: false }` still updates `questRuntime`.
   - Add/verify in `tests/quest-arena.test.cjs` that mounting `QuestArenaScene` when `questRuntime` starts in `{ status: 'returned', vrActivityState: 'stopped', appActive: false }` transitions `questRuntime` to `'immersive'` BEFORE `syncRuntimeActive` runs, keeping `menu`, `options`, and `title` compositors drawn (never hidden on mount).

---

## Part B — Validation, Rebuild & Live Quest 3S Verification

1. Format edited files with `npx prettier --write`, then run `npm run lint`, `npm run typecheck`, `npm run test:quest`, and `npm run build:android` in `quest-07-solo-playable` (all must exit 0).
2. Sync updated files from `$wt` into `$stage = "$env:TEMP\nrq-w"` (preserving `$stage\native\quest-viro-renderer`), run `$env:QUEST_BUILD = '1'; npx expo prebuild -p android --clean --no-install; Remove-Item Env:QUEST_BUILD`, and build `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle --console=plain`.
3. **Install & Live Hardware Verification on Quest 3S (`$adb = "$env:LOCALAPPDATA\Android\sdk\platform-tools\adb.exe"`):**
   - Run `& $adb install -r "$stage\android\app\build\outputs\apk\release\app-release.apk"` (must print `Success`).
   - **Test 1 (Cold Launch):**
     - `& $adb shell am force-stop com.djleg.neorobots`
     - `& $adb logcat -c`
     - `& $adb shell am start -n com.djleg.neorobots/.VRActivity -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`
     - Wait 4 seconds; check `pidof com.djleg.neorobots` and inspect `adb logcat -d` for `QuestPanel`, `QuestInput`, `QuestMenu`, and `VRORendererOpenXR` (`layerCount=4` when headset `viewsValid=1`, `QuestMenu layer draw` NOT followed by immediate hide, zero `FATAL`/`AndroidRuntime` errors).
   - **Test 2 (Warm Stop + Relaunch in Same PID — the exact crash/black-screen repro!):**
     - Record `$pid1 = (& $adb shell pidof com.djleg.neorobots).Trim()`.
     - Send Home (`& $adb shell input keyevent KEYCODE_HOME`), wait 2 seconds, then relaunch `& $adb shell am start -n com.djleg.neorobots/.VRActivity -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`, wait 3 seconds, confirm `pidof` is alive and `VRORendererOpenXR` / `QuestMenu` shows active layers (`layerCount=4` if `viewsValid=1`) with zero crashes.
4. Write a concise summary of all fixes, test counts, APK build, and both Quest 3S launch verifications to `.agents/worksheets/lane-6-startup-fix-report.md`.
