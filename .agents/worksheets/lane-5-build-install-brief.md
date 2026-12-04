# Lane 5 Brief — Integration Cleanup, Full-Suite Verification, Quest APK Build & Headset Install

## Authorization & Data Scope
- User-authorized Jam Session task (`"yes and install it"`) scoped to `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable` and the short-path Android build staging directory `$env:TEMP\nrq-w` / `$env:TEMP\nrq-cxx`.
- Exclude secrets, credentials, `.env*`, signing keys, and unrelated directories.
- Do NOT run `git commit`, `git reset`, `git stash`, or delete untracked user assets.
- Never create or leave `android/` inside the `quest-07-solo-playable` worktree.

---

## Part A — Six Exact Repo Fixes in `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable`

1. **`src/features/quest-vr/quest-combat-hud.ts` (line 132):**
   - Widen the parameter type on `questCombatHudViewPose` from inferred literal `0.234` to `number`:
     ```ts
     export function questCombatHudViewPose(heightM: number = QUEST_COMBAT_HUD_SIZE.heightM) {
     ```
   - This resolves both `tsc --noEmit` errors (`quest-combat-hud.ts(143,33)` and `quest-arena-scene.native.tsx(2850,50)`).

2. **`src/features/quest-vr/quest-arena-scene.native.tsx` (lines 2152–2158):**
   - Update `cueArtworkPhrase` so floating outcome announcements (`'You Lost'`, `'Draw'`, `'You Win X-Y'`) also resolve their arcade PNGs from `quest-lettering-assets.ts` (`letteringUris` + `QUEST_LETTERING_ASPECT`), not just `Round `, `Ready`, and `Fight!`:
     ```ts
     const cueArtworkPhrase =
       announcementPhrase &&
       (announcementPhrase.startsWith('Round ') ||
         announcementPhrase === 'Ready' ||
         announcementPhrase === 'Fight!' ||
         announcementPhrase === 'You Lost' ||
         announcementPhrase === 'Draw' ||
         announcementPhrase.startsWith('You Win '))
         ? announcementPhrase
         : null;
     ```

3. **Worktree Hygiene (`package.json`, `.gitignore`, `.prettierignore`):**
   - In `package.json`, restore lines 7–8 back to `"android": "expo start --android"` and `"ios": "expo start --ios"` (an earlier `expo prebuild` rewrote them to `expo run:*`; see `docs/quest-01-dev-build.md` line 56).
   - Append `modules/*/native/build/`, `modules/*/native/.gradle/`, and `**/__pycache__/` to BOTH `.gitignore` and `.prettierignore` so generated Gradle/Python caches in `modules/quest-input/native/` and `modules/quest-panel/native/` are excluded from `prettier -c` and `git ls-files -co --exclude-standard`.

4. **`tests/quest-combat-timing.test.cjs` (around line 209):**
   - Update `'Quest CPU guard still exhausts and releases before the hold deadline'` to reflect unified Quest stamina (`QUEST_ARENA_RULES.staminaUnifiedEnabled === true`, where holding guard costs `0` stamina and blocked punches cost `guardPunchCost: 30`):
     - Verify that with `staminaUnifiedEnabled: true`, CPU holding guard does NOT passively drain stamina (`guardState === 'holding'`, `guardStamina === 100`), AND when Blue lands blocked punches that deplete Red's stamina (e.g. `guardPunchCost: 50` with two Blue punches, or default `30` with four Blue punches while Red holds guard), Red's guard breaks into `'exhausted'` (`guardStamina === 0`, `red.staminaExhausted === true`, `guardHeld === false`) before `cpuGuardUntil`.
     - Also keep a sub-check with `staminaUnifiedEnabled: false, guardDrain: 300` confirming phone AR passive hold-drain behavior stays intact.

5. **`tests/quest-gesture.test.cjs` (two places: around line 1485 and lines 2016–2048):**
   - **Test at line 1485 (`requires physical hand exit after guard-exhausted break...`):**
     - Pass `punchDamage: 2, uppercutDamage: 4` into `setupStage06EyesFight({...})` so Blue survives CPU hits while waiting out the new `3.0s` recharge delay + full refill to `100` (`~5.86s` total = up to `360` frames at `20ms`, instead of the old `120` frames / `2.4s`).
     - In the stationary-hands loop, step up to `360` frames asserting `blue.guardHeld === false` on every frame until `blue.guardState === 'off' && blue.guardStamina === QUEST_ARENA_RULES.guardCapacity && !blue.staminaExhausted && blue.guardRecoveryRemaining === 0`. Keep the physical hand drop + re-raise check (`blue.guardHeld === true`) and the 25-sample mismatched-epoch batch check intact.
   - **Test at lines 2016–2048 (`presentingKo`, `countdownHud`, `countdownFallbackHud`):**
     - Under the new HUD spec, bottom indicator rows are off by default (`fightIndicatorsEnabled: false` -> `heightPx === 260`, no `'KNOCKOUT'` or `'GET READY'` text inside the card) and announcements float below (`expanded === true`, `heightPx === 1080`).
     - Update those assertions so:
       - `presentingKo` (default `fightIndicatorsEnabled: false`) has `heightPx === 260`, includes `'You'` and `'CPU'`, and has NO `'KNOCKOUT'` or `'DRAW'` text ops;
       - `countdownHud` (`announcement: { id: 'round-1', key: 'round1' }`) has `expanded === true`, `heightPx === 1080`, and includes `'Round 1'`;
       - `buildQuestCombatHud({ ...session.getSnapshot().combatHud, fightIndicatorsEnabled: true })` has `heightPx === 480`, `ops.length <= 160`, and includes the bottom indicator row text.

6. **`tests/quest-locomotion.test.cjs` (around line 2135):**
   - Update the A-button directional dash test for unified Quest dash stamina (`QUEST_ARENA_RULES.dashStaminaCost === 30`, `guardRegenDelay === 3.0`, lockout on `0` until `100%` refill):
     - Assert that a Quest dash spends `QUEST_ARENA_RULES.dashStaminaCost` (`30`) from `blue.guardStamina` while Phone AR `ARENA_RULES.dashStaminaCost` remains `0`.
     - Increase the post-dash wait in `runDash` (line 2233) and post-interruption wait (line 2358) from `20`/`30` frames to `360` frames of `16.6667ms` (`6.0s`) so unified stamina finishes its `3.0s` delay and refills to `100%` before the next directional/diagonal/interruption dash case runs.

---

## Part B — Full Repository Validation (Must Pass Before Native Build)
Run in `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable`:
1. `npx prettier --write src/features/quest-vr/quest-arena-scene.native.tsx src/features/quest-vr/quest-menu-layout.ts src/features/quest-vr/quest-combat-hud.ts tests/quest-combat-timing.test.cjs tests/quest-gesture.test.cjs tests/quest-locomotion.test.cjs`
2. `npm run lint`
3. `npm run typecheck`
4. `npm test` (note: `quest-guard-pose.test.cjs` takes ~60–90s of 120Hz GLB skinning math; allow `npm test` ~3 minutes to finish!)
5. `npm run build:android` (verifies Metro bundles all new PNGs/modules cleanly for Android).

---

## Part C — Short-Path Quest Release APK Build (`docs/quest-01-dev-build.md`)
Follow `docs/quest-01-dev-build.md` carefully in `$env:TEMP\nrq-w` (never inside the long worktree path):
1. Sync tracked + untracked non-ignored files from `$wt = "f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable"` into `$stage = "$env:TEMP\nrq-w"`:
   - Remove stale `$stage\src`, `$stage\assets`, `$stage\modules`, `$stage\scripts`, `$stage\tests`, `$stage\tools` first (preserve `$stage\node_modules` if `package-lock.json` matches to save time, or run `npm ci` if needed), then copy every file returned by `git -C $wt ls-files -co --exclude-standard` into `$stage`.
   - **CRITICAL:** Also copy gitignored `$wt\native\quest-viro-renderer` to `$stage\native\quest-viro-renderer` (`Copy-Item -Recurse -Force "$wt\native\quest-viro-renderer" "$stage\native\quest-viro-renderer"`), because `tools/quest/with-quest-viro-renderer.cjs` requires `native/quest-viro-renderer/viro_renderer-release.aar` + `provenance.json`!
   - Ensure `$stage\node_modules` is valid (if missing or postinstall needed, run `npm ci` in `$stage`).
2. In `$stage`, run:
   ```powershell
   $env:QUEST_BUILD = '1'
   npx expo prebuild -p android --clean --no-install
   Remove-Item Env:QUEST_BUILD -ErrorAction SilentlyContinue
   Select-String -Path "$stage\android\app\src\main\java\com\djleg\neorobots\MainApplication.kt" -Pattern 'ReactViroPackage\('
   ```
   Confirm `MainApplication.kt` contains `ReactViroPackage.ViroPlatform.QUEST`.
3. In `$stage\android`, build the standalone Quest release APK (bundles JS + all PNG/TTF/GLB assets, signed for sideloading, runs untethered on Quest):
   ```powershell
   .\gradlew.bat :app:processReleaseManifest :app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle --console=plain
   ```
4. Verify `$apk = "$stage\android\app\build\outputs\apk\release\app-release.apk"` exists and inspect permissions with `$env:LOCALAPPDATA\Android\sdk\build-tools\36.0.0\aapt2.exe dump permissions $apk` (if `36.0.0` differs, pick the installed `build-tools\*\aapt2.exe`), confirming forbidden permissions (`CAMERA`, `RECORD_AUDIO`, `EYE_TRACKING`, `HEADSET_CAMERA`, `USE_SCENE`, `USE_ANCHOR_API`) are absent.

---

## Part D — Install & Launch on Connected Quest Headset + Handoff Report
1. Check for a connected Quest headset using `metavr` (if on PATH) or `$adb = "$env:LOCALAPPDATA\Android\sdk\platform-tools\adb.exe"`:
   - Run `& $adb start-server` and `& $adb devices -l`.
   - If no `device` is listed yet, wait up to **90 seconds** (poll `adb devices -l` every 5s up to 18 times, or bounded `Start-Job { & $using:adb wait-for-device } | Wait-Job -Timeout 90`) in case the user plugs in or wakes the Quest while Gradle builds.
   - If a Quest device IS connected and authorized (`device` state):
     - Record device model (`ro.product.model`) and OS incremental (`ro.build.version.incremental`).
     - Install APK: `& $adb install -r "$stage\android\app\build\outputs\apk\release\app-release.apk"` (must print `Success`).
     - Launch app: `& $adb shell monkey -p com.djleg.neorobots -c android.intent.category.LAUNCHER 1`.
     - Wait 3 seconds and check `& $adb shell pidof com.djleg.neorobots` + check `& $adb logcat -d -v time *:E | Select-String 'neorobots|FATAL'` for zero startup crashes.
   - If NO Quest device is connected or if it shows `unauthorized` after waiting 90s:
     - Do NOT fail the session; keep `$apk` intact on disk and clearly report the exact APK path (`$stage\android\app\build\outputs\apk\release\app-release.apk`) and one-line install command (`& "$env:LOCALAPPDATA\Android\sdk\platform-tools\adb.exe" install -r "$env:TEMP\nrq-w\android\app\build\outputs\apk\release\app-release.apk"`) so it can be installed immediately once plugged in.
2. Write a concise summary of test results, APK path/size/permissions, and Quest install/launch status to `.agents/worksheets/lane-5-install-report.md`.
