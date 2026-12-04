# Lane 4 — Right-side Options window, Tutorial, developer view

Status: COMPLETE
Worker: Lane 4 (scene, menu layout, menu compositor)
Commit: not created (brief does not authorize a commit)

## Verdict

The live app no longer mounts Quest Developer View. The main card is Solo / Tutorial / Exit (and Ready / Back / Exit on the ring page). Posture, match length, and fight indicators live on a separate right-hand Options compositor quad. In-fight Pause → Options keeps all seven settings buttons inside the existing card. Tutorial, rounds, and fight-indicator clicks are wired through the session.

## What changed

- `QUEST_DEVELOPER_VIEW_ENABLED` is `false`. `QuestDiagnosticsPanel` stays in source, between the input markers and `QuestMenu`, and renders only when that flag is true. Diagnostics layout and the visualizer file were not deleted.
- Main card actions: menu is Solo, Tutorial, Exit; ring is Ready/Set, Back, Exit. Posture left both cards. Settings adds `fight-indicators` as a 4+3 grid. Narrow buttons use 32px type so `Opponent-relative` (286px) and `Smooth turn` (197px) stay inside their max width.
- Options window: 960×640 px, 0.75×0.50 m, menu pose `[0.94, -0.18, -1.32]`, ring pose `[0.92, -0.72, -1.2]`, yaw −24°. Card, header `Options`, divider, posture row, `Rounds` plus `1`/`3`/`5` (default 3 selected `#075985`), and fight indicators (default Off). Draw ops are only `roundRect` and `text` (14 ops).
- `questOptionsPanelPose` builds the OpenXR pose from `menuFrame` plus that local yaw. `questOptionsLayerMask` is registered beside the existing menu masks.
- The scene's third compositor uses `openDiagnostics` / `drawDiagnostics` / `statusDiagnostics` / `hideDiagnostics`, only when the developer view is off and the menu layer is `compositor`. It presents on menu and ring, and hides otherwise. Its effect runs before the title/HUD effect. The Viro fallback is a backing quad, the word `Options`, and fallback buttons when that layer is off.
- Tutorial calls `session.tutorial()` and calibrates when it starts. Rounds and fight indicators go through `updateSettings` and the optional native writers. HUD icons load with `try { require('./quest-hud-icons.ts') } catch { null }` and are passed into `buildQuestCombatHud`. The combat quad uses `questCombatHudViewPose(heightM)`.

## Validation

| Command | Result |
| --- | --- |
| `node --test tests/quest-arena.test.cjs tests/quest-first-person.test.cjs tests/quest-input.test.cjs` | 48 pass, 0 fail |
| `node --test tests/quest-menu-compositor.test.cjs tests/quest-locomotion.test.cjs tests/quest-damage-vignette-scene.test.cjs tests/quest-first-person-body.test.cjs tests/quest-combat-iteration.test.cjs tests/quest-fighter-animation.test.cjs` | 54 pass, 1 fail (see below) |
| `node --test --test-name-pattern "Tutorial calibrates" tests/quest-first-person.test.cjs` | 1 pass |

`tests/quest-input.test.cjs` needed no edit. The diagnostics source regex still matches, and the panel is not mounted.

Scene tests that share this file and are outside Lane 4 ownership also passed: menu compositor (including the ring posture redraw count, because the panel label still changes), damage vignette poses, locomotion scene/HUD handoff, first-person body with its partial layout mock, combat iteration, and fighter animation.

`metavr` is not on PATH, so these poses were taken from the lane brief rather than a fresh Meta docs lookup.

## Blocker outside this lane

`tests/quest-locomotion.test.cjs` → `QuestArenaSession executes Quest A-button directional dash...` fails at `session.isDashing()` (`false !== true`) in `runDash`. That test drives `quest-arena-session.ts`, which Lane 4 did not edit. The scene locomotion test in the same file passed.

## Files

Edited:

- `src/features/quest-vr/quest-menu-layout.ts`
- `src/features/quest-vr/quest-menu-compositor.ts`
- `src/features/quest-vr/quest-arena-scene.native.tsx`
- `tests/quest-arena.test.cjs`
- `tests/quest-first-person.test.cjs`

Created:

- `.agents/worksheets/lane-4-scene-options-report.md`

Not edited: `tests/quest-input.test.cjs`, `quest-diagnostics-layout.ts`, `quest-input-visualizer.native.tsx`, and every other repository file.

## Safe to integrate

Yes, for the five implementation/test files above. Set `QUEST_DEVELOPER_VIEW_ENABLED` back to `true` to mount the diagnostics panel again; that also turns the Options compositor off, because both use the diagnostics quad.

## Follow-ups

- The A-button dash failure belongs to the session lane, not this window.
- Viro fallback shows `Options` and the five buttons. The word `Rounds` is drawn on the compositor image only.
