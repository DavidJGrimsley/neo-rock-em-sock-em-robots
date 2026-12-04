# Quest Menu Layout & VR Punch Reliability Report (Hydrogen)

Repository: `neo-rock-em-sock-em-robots-quest-07-solo-playable`  
Branch: `feat/quest-07-solo-playable`  
Base Commit: `c04c7b9`  
Head Commit: `214d10b6abb593541a45a155d234c94271d8cc8b` (`214d10b`)  

---

## 1. User Media & Root-Cause Diagnosis

Inspected user-supplied visual evidence:
- Menu screenshot `C:/Users/DJLeg/AppData/Local/Temp/codex-clipboard-dab316df-2b46-4646-8e80-613b9fa6565e.png`: showed `"Outside bounds: return toward the stance ring center."` wrapped to 2 lines high near the top of the card, overlapping the bottom of the `"Robots"` title lettering (`"Robots"` intersecting line 1) with large blank navy space between line 2 and the horizontal divider above `Solo` / `Tutorial` / `Exit`.
- Recording contact sheet `C:/Users/DJLeg/AppData/Local/Temp/neo-hit-video-contact.jpg` (paired with `.agents/worksheets/agent-worksheet-2026-12-02-menu-punch-reliability.md` describing the 22s recording `C:/Users/DJLeg/AppData/Roaming/odh/captures/com.djleg.neorobots-20261202-164539-0.mp4`): showed initial pause screen (`0/3`), followed by visible extended Blue glove thrusts in front of/overlapping Red with the green fist icon active while the tutorial counter stayed at `0/3` and later reached `1/3` and `2/3`. (Raw `.mp4` playback was not run directly; analysis combined the contact sheet frames with full deterministic pipeline tracing.)

### Verified Root Causes
1. **Menu card sizing, message placement & title overlap**:
   - Alert menu panels expanded to a fixed `720px` (`288px` extra) regardless of `1–4` wrapped lines, leaving unused blank space (`170–224px`) above the divider while drawing message text near the top padding edge.
   - Because `questMenuPanelPose` centered the taller card upward by `+shiftM` (`extraM / 2`), the top edge of the card rose by `2 * shiftM` (`extraM`), whereas `questMenuTitlePose` only raised non-ring titles by `1 * shiftM`, causing `"Robots"` to collide with 2+ message lines.
   - The Viro fallback path did not apply full dynamic card/title offsets (`titlePose` vs hardcoded title coordinates) and lacked per-line-count SDF masks.
2. **VR punch contact & cue-to-hit losses across the input -> gesture -> controller -> tutorial pipeline**:
   - **Authored clip reach vs visible OpenXR glove**: `QUEST_ARENA_RULES.reach` (`0.114`) exceeds stock `Combo_PunchL/R` swept contact reach against `HitFront@0.1` (`0.106`/`0.108`) and `HitFrontFast` (`0.100`) and off-gaze shots (`>45 deg`), while `questImmediateBlueContact` only swept full extension on tick 1 (`0.011s`) (`canRetry = false` afterward), dropping hits while real fists finished extending or before Red exited reaction clips. `ArenaController` had no live tracked OpenXR glove intersection path.
   - **Combo cadence, guard exit & hyper-armor drops**: Fixed `0.65s` lock + single buffer slot dropped fast alternating 1-2-3 VR punches (`~0.25–0.38s` cadence); `advanceDefense` `'guard-exit'` promotion omitted `nextOutcomeId` and `counterpunchBuffered`; the `hyperArmored` branch returned early (`continue`) without resolving `ArenaAttackOutcome` (`'hit'`); and `ArenaMatch.command` lacked aligned queue-capacity and drop-reason accounting.
   - **Gesture hitch & rearm**: Pre-punch backward pull-back ("hitch") triggered undirected `startSpeedMps` early and stole forward punch travel; uncapped `rearmRetreatM = max(0.06, travel * 0.45)` required `18cm+` retraction on full punches.
   - **Tutorial step 4 progress & HUD feedback timing**: `quest-tutorial.ts` step 4 (`punch-combo`) previously derived progress from `snap.blue.punchProgress`, which `ArenaController.pause()` resets to `0`. Combat HUD range warnings were tied to queue time rather than resolved attack outcomes.

---

## 2. Changes Implemented (16 Committed Files)

### Menu Layout, Compositor Masks & Scene Alignment
- [quest-menu-layout.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/quest-vr/quest-menu-layout.ts): Added `QuestMenuMessages` (`boolean | number`), `QUEST_MENU_TEXT_LINE_STEP_PX = 48`, `QUEST_MENU_MESSAGE_BASE_EXTRA_PX = 48`, `resolveQuestMenuLineCount`, `wrapQuestMenuLines`, `questMenuCardExtraPx/M`, `questMenuCardShiftM`, `questMenuTitleShiftM`, and `lineCount` on `QuestMenuModel`. Scaled card heights dynamically for `0..4` lines (`432px / 0.3375m`, `528px / 0.4125m`, `576px / 0.45m`, `624px / 0.4875m`, `672px / 0.525m`; tightened `QUEST_MENU_ALERT_TEXTURE` to `1216x672`, `shiftM = 0.09375`), kept a uniform `28px` clearance from bottom message line to divider, and adjusted `buttonRowsY`, `questMenuButtons`, `questMenuButtonFrame`, and `questMenuHit` to preserve world button hit coordinates.
- [quest-menu-compositor.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/quest-vr/quest-menu-compositor.ts): Updated `questMenuPanelPose` (`questMenuCardShiftM`), updated `questMenuTitlePose` (`questMenuTitleShiftM`, raising non-`ring` titles by full `extraM` to maintain constant clearance above the card top), added `QUEST_MENU_ALERT_LAYER_MASK_FRAGMENTS` `1..4`, `questMenuLayerMaskMaterial`, `questMenuLayerMaterials()` entries `questMenuLayerMaskAlert1..4`, and optional `lineCount?: number` on `QuestMenuPanelFrame`.
- [quest-arena-scene.native.tsx](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/quest-vr/quest-arena-scene.native.tsx): Wired `wrapQuestMenuLines`, dynamic card/title shifts, `questMenuLayerMaskMaterial(messageLines)`, dynamic `<QuestMenuText>` positioning above buttons, mock-safe fallbacks, and passed `lineCount: menu.lineCount` in `compositor.present` plus `menu.lineCount` to `titleCompositor.present`.

### Punch Pipeline Reliability, Outcome Tracking & Tutorial Step 4 Persistence
- [arena-contact.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/arena-fighter/arena-contact.ts): Factored shared `sweepGloveAgainstDefender` and added `sweptPointContact` to sweep bounded tracked OpenXR glove segments against defender body hitboxes without touching Phone AR `sweptContact`.
- [quest-head-rig.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/quest-vr/quest-head-rig.ts): Added `questOpenXrPointToArenaContact` as the exact inverse of `questRigTransform` into arena collision space (`QUEST_WORLD_SCALE = 16`).
- [quest-gesture.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/quest-vr/quest-gesture.ts): Re-anchored excursion start on pre-punch backward pull-back hitches (`delta.forward < -0.012 && delta.up <= 0.01 && maxForward < 0.02 && maxUp < 0.02`) and capped `rearmRetreatM = Math.min(0.11, Math.max(0.06, travel * thresholds.rearmRetreatRatio))`.
- [arena-controller.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/arena-fighter/arena-controller.ts): Added opt-in Quest rules `questPunchComboChainAt`, `questLiveGloveContact`, and `questGloveContactRadius` (leaving Phone AR `ARENA_RULES` untouched). Added `ArenaAttackOutcome` tracking (`applied`/`buffered`/`dropped` -> `hit`/`blocked`/`guard-break`/`evaded`/`missed`) with `getAttackOutcomes` and `recordDroppedAttack`; added bounded `recordQuestGlovePose`/`clearQuestGlovePoses`, `checkBlueLiveGloveContact`, and `hasBlueLiveGloveMotion` (<= `0.22s`, same hand, same round, same `refEpoch`); fixed active-punch contact retry, `guard-exit` `nextOutcomeId` promotion, `hyperArmored` outcome resolution (`'hit'`), Quest combo chaining, and cleanup in `pause`/`endRound`/`clearInput`.
- [arena-match.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/arena-fighter/arena-match.ts): Aligned `command()` buffer slot checks with `ArenaController`, recorded drop reasons on rejected commands, and exposed `getAttackOutcomes`, `recordQuestGlovePose`, and `clearQuestGlovePoses`.
- [quest-tutorial.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/quest-vr/quest-tutorial.ts): Added persistent step-4 `punchComboCount` and `countedPunchImpactIds` (tracking qualifying Blue-on-Red `punch` `PLAYER_LANDED_HIT` and red `HEAVY_STAGGER` events once per `evt.id`, excluding blocks/uppercuts/incoming hits), surviving pause, resetting on `reset()`, step transitions, and rematch, and exposed on `QuestTutorialHudState`.
- [quest-arena-session.ts](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/src/features/quest-vr/quest-arena-session.ts): Configured `QUEST_ARENA_RULES` with `questPunchComboChainAt: 0.26`, `questLiveGloveContact: true`, `questGloveContactRadius: 0.0125`; fed tracked OpenXR grip poses validated through `fullCalibrationFromHeadState(head)` via `questOpenXrPointToArenaContact` (clearing on tracking/focus/stale/epoch/recenter loss); added `syncAttackOutcomeHud` so HUD warnings reflect real outcomes (`out-of-range` on missed resolution beyond reach, `uppercut-locked`/`drop-guard`/`recovering` on drops); synced tutorial step-4 `playerPunchProgress` with HUD pips; exposed `getAttackOutcomes`.

### Tests Added & Updated
- [tests/quest-arena.test.cjs](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/tests/quest-arena.test.cjs): Verified `0..4` line card heights, `28px` divider spacing, and 2-line `"Outside bounds..."` (`576px` / `0.45m`) layout and button hit consistency.
- [tests/quest-menu-compositor.test.cjs](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/tests/quest-menu-compositor.test.cjs): Verified title rise across all 5 pages (`0..4` + overflow lines) with constant clearance above the top of the card, plus `questMenuLayerMaskAlert1..4`.
- [tests/quest-damage-vignette-scene.test.cjs](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/tests/quest-damage-vignette-scene.test.cjs): Updated `settings` panel pose assertion to compare using exact `lineCount`.
- [tests/quest-first-person.test.cjs](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/tests/quest-first-person.test.cjs): Updated VM layout mock, 2-line `questMenuLayerMaskAlert2` / `panelNode` checks across `0..4` line shifts, wrapped fallback notice check, and added E2E compositor + Viro fallback layout/title/hover alignment test across recenter.
- [tests/quest-punch-hands.test.cjs](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/tests/quest-punch-hands.test.cjs): Added E2E and negative test covering rapid alternating L-R-L combos with rest drop (`dropped`, `'rest'`), live glove contact at green edge + `+55 deg` off-gaze aim, out-of-range whiff (`missed` + `out-of-range` HUD event), `+60 deg` off-angle whiff, `refEpoch` mismatch drop, Red block (`blocked`), and `ARENA_RULES` Phone AR parity.
- [tests/quest-tutorial.test.cjs](file:///F:/ReactNativeApps/neo-rock-em-sock-em-robots-i2Workspace/neo-rock-em-sock-em-robots-quest-07-solo-playable/tests/quest-tutorial.test.cjs): Added E2E and negative tests proving step-4 `punch-combo` survives pause (`1/3`, `2/3`), excludes whiffs/locked uppercuts/blocks/incoming Red hits, deduplicates by `evt.id`, resets on step reset/rematch, and leaves standard Solo pause (`blue.punchProgress === 0`) untouched.

---

## 3. Verification Results (Run After Final Code Edit)

`npm test` exited `0` (`eslint`, `prettier -c`, `tsc --noEmit`, and all 5 test suites):

| Check / Suite | Pass | Fail | Skipped | Notes |
|---|---:|---:|---:|---|
| `npm run lint` (`eslint` + `prettier -c`) | - | 0 | - | Exited `0` |
| `npm run typecheck` (`tsc --noEmit`) | - | 0 | - | Exited `0` |
| `test:ar` (`tests/ar-session.test.cjs`) | 14 | 0 | 0 | Exited `0` |
| `test:app` (`tests/arena-*.test.cjs`) | 385 | 0 | 0 | Exited `0` |
| `test:quest` (`tests/quest-*.test.cjs`) | 268 | 0 | 0 | Exited `0` |
| `test:ui` | 16 | 0 | 0 | Exited `0` |
| `test:dependencies` | 3 | 0 | 0 | Exited `0` |
| **Total Tests** | **686** | **0** | **0** | **All green after last edit** |

---

## 4. Quest APK Build, Verification & Device Install

- Staging directory `C:\Users\DJLeg\AppData\Local\Temp\nrq-w`: Synced all `207` differing/missing tracked files (out of `323`, excluding `.agents/` and preserving stage `package.json` prebuild scripts, `node_modules/`, `native/quest-viro-renderer/` with patches `0001..0012` + `javaBridge`, and prebuilt `android/`).
- Gradle release build (`$env:QUEST_BUILD = '1'; .\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle`): `BUILD SUCCESSFUL in 56s` (`Android Bundled 9293ms index.ts (2482 modules)`, `Copying 105 asset files`, `908 actionable tasks: 289 executed, 619 up-to-date`).
- Output APK: `C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk` (`141,036,551` bytes).
- Release asset check (`QUEST_RELEASE_APK=... node --experimental-strip-types --test tests/quest-menu-release-assets.test.cjs`): **2 pass, 0 fail**.
- Bundle inspection of `assets/index.android.bundle` inside `app-release.apk`: verified presence of `questMenuLayerMaskAlert2`, `questLiveGloveContact`, `questPunchComboChainAt`, `punchComboCount`, and `out-of-range`.
- Device install on Quest 3S (`panther`, serial `3487C10J3706TQ`):
  - Pre-install: `versionCode=1`, `versionName=1.0.0`, `firstInstallTime=2026-11-18 19:01:45`, `lastUpdateTime=2026-12-02 16:42:00`.
  - `adb -s 3487C10J3706TQ install -r`: `Performing Streamed Install` -> `Success`.
  - Post-install: `firstInstallTime=2026-11-18 19:01:45` (app data preserved), `lastUpdateTime=2026-12-02 22:17:24`.
- Launch & logcat check (`am force-stop com.djleg.neorobots` + `am start -n com.djleg.neorobots/.VRActivity`):
  - Running pid: `26291` (`pidof com.djleg.neorobots`).
  - Logcat confirmed `Running "VRQuestScene"`, `VRTMaterialManager lookup: FOUND`, `QuestPanel: drawn menu menu ack=false standing 1216x432 ops=7 canvas=5ms total=9ms`, `QuestPanel: drawn title title menu 1024x400 ops=3 canvas=12ms total=14ms`, `QuestMenu options layer draw options menu standing 5 ind=0` (confirming saved user preferences persisted across update), and `[QuestAudio] initialized pools={"punch_01":1,"punch_02":1,"punch_03":1} failed=none`. Zero `FATAL` or JS exceptions for `com.djleg.neorobots`.

---

## 5. Git & PR #8 Status

- Committed ONLY the 16 in-scope tracked files on `feat/quest-07-solo-playable` as commit `214d10b` (`214d10b6abb593541a45a155d234c94271d8cc8b`). Unrelated untracked `.agents/worksheets/` files remain untouched in the working tree.
- Pushed `c04c7b9..214d10b` cleanly via SSH to `origin/feat/quest-07-solo-playable`, updating the PR #8 head branch without merging.
- `gh pr view 8 --json number,url,state,title,headRefName,headRefOid` failed on corporate/proxy HTTPS TLS inspection (`Post "https://api.github.com/graphql": tls: failed to verify certificate: x509: certificate signed by unknown authority`), so PR #8 web metadata/body was not edited via `gh` CLI.

---

## 6. Remaining Physical-Device Limitations & Honest Boundaries

- During APK launch verification, the Quest 3S reported `mWakefulness=Asleep`; `VRQuestScene` and initial `QuestPanel` layers (`menu` `1216x432`, `title` `1024x400`, `options`) drew cleanly without crashes, while **live awake human headset rendering, visual alert card spacing on-HMD, and physical dual-controller punching gameplay were not executed or observed in this session**.
- Notice on off-gaze ergonomics: at extreme sideways head turns (`>= 55 deg`) where long forward punches (`> 0.45 m`) exceed `QUEST_COMBAT_GESTURE_THRESHOLDS.punchMaxLateralM` (`0.28 m`) relative to gaze, punches starting close to the torso with wide gaze-lateral projection remain gated unless started slightly forward or thrown closer to the gaze cone; left unchanged intentionally to preserve existing sideways-sweep negative guarantees.

COMPLETE
