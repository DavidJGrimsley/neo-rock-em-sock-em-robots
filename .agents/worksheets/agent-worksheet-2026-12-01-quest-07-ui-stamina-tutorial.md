# Agent Worksheet — Quest 07 UI, Stamina, Options & Interactive Tutorial

- **Status:** `ACTIVE`
- **Task Source:** User request in `neo-rock-em-sock-em-robots-quest-07-solo-playable`
- **Starting Commit:** `bd0fffd88520b843184e00365929c01d59b48d50` (`branch: feat/quest-07-solo-playable`)
- **Authorization:** User requested multi-provider Jam Session execution across 1 Gemini Hydrogen (`agy`/Google), OpenAI efficient (`codex`/OpenAI `gpt-6.1-terra`), and Grok (`grok`/xAI `grok-4.6` & `grok-4.7`), scoped strictly to `neo-rock-em-sock-em-robots-quest-07-solo-playable`. Credentials, secrets, and unrelated workspace data remain excluded.

## Accepted Requirements
1. **Scrap Quest Developer View from the live app (preserve code):** Gate `<QuestDiagnosticsPanel />` off via `QUEST_DEVELOPER_VIEW_ENABLED = false` in `quest-arena-scene.native.tsx`; keep `quest-diagnostics-layout.ts` and `quest-input-visualizer.native.tsx` intact for future re-enablement.
2. **Unified Quest Stamina System (Quest-only via `staminaUnifiedEnabled: true`, preserving Phone AR `ARENA_RULES`):**
   - Holding block costs 0 stamina (`guardDrain: 0`).
   - Dash and a blocked punch cost equal stamina (`30`).
   - Stamina begins recharging `3.0s` after running out or performing a stamina-spending action (dash or blocked punch); raising/lowering guard or taking unblocked hits does not reset the timer.
   - When stamina reaches `0`, `staminaExhausted = true` locks out both Block and Dash until stamina refills to `100%` (`guardCapacity`).
   - During exhaustion recharge, stamina bar is **orange**; any other time it is **green**; no text label on stamina bars.
3. **Enlarged Visual HUD & Icons (`1600×260` compact / `1600×480` indicators / `1600×1080` floating cue):**
   - Labels simplified to `'You'` and `'CPU'` with **no health numbers** (`80 / 100` removed).
   - CPU's unlabeled stamina bar (green/orange) replaces the old active-punch/guard prose.
   - Replace center `IN RANGE` / `STREAK` view with `'Round <x>'` and left/right sets of `1`, `3`, or `5` (2-over-3 pyramid) win squares.
   - Player icon row under `'You'` bars: Punch icon (gray out of range / green in range), Uppercut icon (gray / red when ready + 3 streak blocks underneath, no words), Shield icon (gray / purple when blocking).
   - Bottom two HUD rows hidden by default; shown ONLY in Tutorial or when `fightIndicatorsEnabled` (`Indicators: On`) is enabled in Options, with concise text that never truncates on the bottom-right.
   - Round/Ready/Fight/Win/Lost/Draw messages NEVER appear inside the HUD card or indicator rows — they float transparently below the HUD using the iOS lettering assets.
4. **Interactive VR Tutorial:**
   - Real step-by-step interactive VR boxing tutorial (`quest-tutorial.ts` + `session.tutorial()`) covering movement into range, dash, 3-punch combo, uppercut, scripted block drill, scripted dodge drill, and a 1-round live sparring bout through KO/rematch.
5. **Right-Side `"Options"` Compositor Window on Main Menu & Ring:**
   - Main menu buttons: `Solo`, `Tutorial`, `Exit` (and `Ready`, `Back`, `Exit` on Ring).
   - Separate compositor quad window to the right of Main Menu / Ring titled `Options` with `Mode: Standing` / `Mode: Seated`, `Rounds: 1 / 3 / 5` (default `3`), and `Indicators: Off` / `On` (default `Off`).

## Strict Disjoint File-Ownership Lanes
- **Lane 1 (`grok` / `grok-4.6` / `high`):** `src/features/arena-fighter/arena-controller.ts`, `src/features/quest-vr/quest-tuning.ts`, `modules/quest-input/src/index.ts`, `modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt`, `tests/quest-stamina-settings.test.cjs`, `.agents/worksheets/lane-1-stamina-report.md`
- **Lane 2 (`agy` / `gemini-4-hydrogen` / `high`):** `src/features/quest-vr/quest-tutorial.ts`, `src/features/quest-vr/quest-arena-session.ts`, `tests/quest-tutorial.test.cjs`, `tests/quest-combat-iteration.test.cjs`, `.agents/worksheets/lane-2-tutorial-report.md`
- **Lane 3 (`codex` / `gpt-6.1-terra` / `high`):** `scripts/quest-hud-icons.cjs`, `assets/arena/ui/quest-icons/*.png`, `src/features/quest-vr/quest-hud-icons.ts`, `src/features/quest-vr/quest-combat-hud.ts`, `tests/quest-combat-hud-countdown.test.cjs`, `.agents/worksheets/lane-3-hud-report.md`
- **Lane 4 (`grok` / `grok-4.7` / `high`):** `src/features/quest-vr/quest-menu-layout.ts`, `src/features/quest-vr/quest-menu-compositor.ts`, `src/features/quest-vr/quest-arena-scene.native.tsx`, `tests/quest-arena.test.cjs`, `tests/quest-input.test.cjs`, `tests/quest-first-person.test.cjs`, `.agents/worksheets/lane-4-scene-options-report.md`

## Jam Session log

- **Lane 5 (`grok` / `grok-4.7` / `high` / `edit`):** Integration cleanup (`quest-combat-hud.ts`, `quest-arena-scene.native.tsx`, `package.json`, `.gitignore`, `.prettierignore`, `tests/quest-combat-timing.test.cjs`, `tests/quest-gesture.test.cjs`, `tests/quest-locomotion.test.cjs`), full `npm test` + `npm run build:android`, short-path staging in `%TEMP%\nrq-w`, Quest release APK build, and `adb install -r` onto connected Quest per `.agents/worksheets/lane-5-build-install-brief.md` → `.agents/worksheets/lane-5-install-report.md`.
- **Lane 6 (`grok` / `grok-4.7` / `high` / `edit`):** Fix wedged `questRuntime` lifecycle + `QuestArenaScene` mount-order race causing black-screen void on warm launch (`layerCount=1`), add regression tests, pass `lint`/`typecheck`/`test:quest`/`build:android`, rebuild `app-release.apk` in `%TEMP%\nrq-w`, install on Quest 3S (`adb install -r`), and verify cold + warm relaunch in `logcat` per `.agents/worksheets/lane-6-startup-fix-brief.md` → `.agents/worksheets/lane-6-startup-fix-report.md`.
- **Lane 8 (`grok` / `grok-4.7` / `high` / `edit`):** Push current state to `origin/feat/quest-07-solo-playable` first, then implement first-time tutorial offer + tutorial overhaul (solo orientation, concise/uppercut/hands-up coaching, easy CPU, dash kept, uppercut parity), fix left-hand jabs, hide fighters on Pause, hide Options panel on Ring, auto-pause when both controllers are lost >= 1.5s, pass `npm test` + `build:android`, rebuild APK, and install on Quest 3S per `.agents/worksheets/lane-8-brief.md` → `.agents/worksheets/lane-8-report.md`.
- **Lane 9 (`grok` / `grok-4.7` / `high` / `edit`):** Update `move-in-range` tutorial prompt to mention right-stick turning and change `FINAL DRILL` to `DEFEAT YOUR OPPONENT`, pass `npm test` + `build:android`, rebuild/install APK on Quest 3S, and commit + push `feat/quest-07-solo-playable` per `.agents/worksheets/lane-9-brief.md` → `.agents/worksheets/lane-9-report.md`.
