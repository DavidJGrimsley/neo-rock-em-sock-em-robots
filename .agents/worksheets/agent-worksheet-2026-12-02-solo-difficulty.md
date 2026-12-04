# Solo CPU difficulty

status: COMPLETE

## Task

Quest 07 solo difficulty on `feat/quest-07-solo-playable` at `bc8d26fb4a1654ec1ba5b01cd2dd9ad20a8ea8f3`.

Owner: `a3d6ec37-80ed-4a51-9e04-49be51fc7ca4` (xAI Grok 4.7). Sole writer in this checkout. No concurrent writer. No commit, push, merge, deploy, install, or reset.

User requirements that bind the design:

- Easy slightly easier than current while keeping roughly current movement.
- Normal: fewer openings and longer blocks, variable speed including some slow walk.
- Hard: strongly defensive, faster walking, more dashes and dodges, active combat.
- Preserve readable attacks, fair player counterplay, stamina, and guard-break.
- Avoid unwinnable passive turtling and impossible reactions.
- Evaluate on evidence whether an extra higher level is worthwhile. Document the rationale.
- Discoverable solo selection and persistence where suitable.
- Quest solo scope. Preserve phone and multiplayer behavior.
- Deterministic tests for settings, behavior differences, collision, lifecycle, and regressions.
- Run relevant tests and typecheck. Document any headset playtest not performed.
- Preserve pre-existing untracked worksheets.

Authorization: JamSession agents may edit and xAI may read task-relevant repo code. Secrets and unrelated private data stay excluded. OpenAI and Gemini are prohibited. Claude Opus and Sonnet refused on the five-hour limit, so Grok is the authorized fallback.

## Panel

Not a three-family council. OpenAI and Gemini were prohibited, and Claude was unavailable. One Grok-only challenge round used the two existing read-only planning sessions. No second revision round.

- Seat A: Grok `8ade06f9-b590-4132-ba67-ca401a8f6dd0`, grok-4.7, read-only, draft complete.
- Seat B: Grok `152e0735-f9f8-4622-a07b-68ca78af0085`, draft completed on grok-4.6, read-only, draft complete.
- Decision owner and sole writer: `a3d6ec37-80ed-4a51-9e04-49be51fc7ca4`.

`jamsession recall` failed on Windows (`ModuleNotFoundError: fcntl`). Transcripts were read from the session `chat_history.jsonl` paths reported by `jamsession which`. Challenge runs did not use `--worksheet`.

Challenge corrections that replaced the first candidate: Normal block stride stays 3 (today's reactive rate) so Hard stride 2 is the defensive step; Normal fast walk is 0.88, not 0.90; Hard walk is 0.96, not 0.92. Both recovery fields are set on every profile. Dash and hop are spacing, not invulnerability. The profile is spread before `rulesOverride`.

## Sources

- Smeddinck, Mandryk, Birk, Gerling, Barsilowski, Malaka. CHI 2016. How to Present Game Difficulty Choices? https://doi.org/10.1145/2858036.2858574 and https://www.smeddinck.com/files/papers/a_03_HowToPresentGameDifficultyChoices.pdf. The fetched PDF text was mostly garbled. Usable claim: players prefer explicit manual difficulty choices. Automated adjustment did not improve the measured experience as hypothesized. Do not invent page quotes.
- IEEE 11027638 abstract only (paywalled): https://ieeexplore.ieee.org/document/11027638/. Human-centered fighting-game agents are judged on performance, human likeness, and behavior diversity, including human-like reaction time.
- Meta locomotion comfort, fetched 2026-12-02 via `npx metavr docs fetch design/locomotion-comfort-usability.md`. Page last_updated 2025-12-17. https://developers.meta.com/vr/design/locomotion-comfort-usability. Opponent dashes stay on the existing 0.24s dash. This change does not move the wearer camera or player locomotion speeds.
- Xbox Accessibility Guideline 108, cited by both seats and not re-fetched in full: four or more presets or an ultra-low mode. A mode that changes the mechanics does not count as another preset.
- Expo SDK 57: https://docs.expo.dev/versions/v57.0.0/. Project `expo` is `~57.0.33`. Persistence stays on the existing `quest_preferences` SharedPreferences bridge. No new Expo package. The options card is a custom world-space texture, not an `@expo/ui` form.

## Decisions

Ship three presets. Default Easy. Do not ship a fourth tier.

Fourth-tier rationale: a higher tier is the unwinnable one. Stride 1 or a tell under 0.42s would make defense or reactions unfair. The user request and the IEEE human-likeness constraint reject that. XAG 108's extra slot is an ultra-low or story mode. Tutorial turns the CPU off and changes damage (6/10), so it is a different mechanic, not a fourth version of the same fight. Smeddinck supports an explicit manual preset, not hidden rubber-banding. A Warm-up below Easy is out of scope.

No HP, damage, or stamina-cost changes. No dynamic difficulty. No CPU head evasion. No camera or player-locomotion changes. `QUEST_TUNING.cpu` stays today's table so direct-rule tests stay true. New fields default to today when absent: block stride 3, evade stride 4, no dash, no extra walk roll. Phone state machine stays off; `move()` applies the walk scale only when `cpu && cpuStateMachineEnabled`.

Profiles overlay only in non-tutorial `startRingMatch`, spread before `rulesOverride`, so `{ cpuEnabled: false }` still disables CPU. Tutorial override order is unchanged. Rematch keeps the constructed controller. A change during a match applies on the next new Solo. Persist `cpu_difficulty` immediately. Missing, corrupt, or throwing reader maps to easy. Kotlin rejects values other than easy, normal, and hard.

| Knob | Easy (default) | Normal | Hard |
| --- | --- | --- | --- |
| Walk | 0.78 always. Slow chance 1, no extra random | 0.78 on 35% of approach/hold/reset entries, else 0.88 | 0.96 always, never >= 1. Chance 0, no extra random |
| Punch / uppercut tell | 0.48 / 0.70 | 0.42 / 0.62 | 0.42 / 0.62 |
| Recovery and recovery window / reset / first delay | 0.68 / 0.42 / 1.05 | 0.40 / 0.28 / 0.70 | 0.34 / 0.24 / 0.55 |
| Guard hold | 0.65 | 1.15 | 1.35, cap 1.50 |
| Guard / retreat / pause / feint | 0.18 / 0.18 / 0.28 / 0.08 | 0.42 / 0.16 / 0.10 / 0.10 | 0.55 / 0.20 / 0.06 / 0.08 |
| Block stride / evade stride | 4 / 5 | 3 / 3 | 2 / 2, floor 2 |
| Guard / uppercut reaction | 0.22 / 0.36 | 0.18 / 0.32 | 0.16 / 0.28, guard floor 0.15 |
| Hold window | 0.28–0.50 | 0.16–0.30 | 0.12–0.20, min >= 0.10 |
| Dash on retreat roll | 0 | 0 | 0.55 strafe dash, else hop-back |
| Reactive punch dash | 0 | 0 | 0.35 when the punch is not a block tick |

`recoverCPU` uses `min(cpuRecoveryWindow, cpuRecovery)`. Post-hit recovery multiplies that minimum by 0.7, so the order stays Easy 0.476, Normal 0.28, Hard 0.238. The anti-turtle gate stays: variety only when `cpuAttacks >= 2` and `cpuNonAttackStreak === 0`. A successful reactive dash sets defense-done and enters reset inside `defendCPU`, before `decideCPU`. One reactive-dash roll per observed clip, and only when the chance is above 0. Retreat dash spends stamina and counts as a non-attack, then reset; a failed dash falls through to hop-back. Empty bar cannot dash or block. Four blocked punches still guard-break. Uppercuts ignore guard. In-range dash and hop still resolve as hits.

UI: four rows inside the locked 960×640 options texture. Order: posture, rounds, CPU Easy/Normal/Hard, Indicators last. Selected chip uses `#075985`. Pause settings stays 7 buttons. Labels are "CPU" plus Easy, Normal, and Hard. Options are visible only on the main menu.

## Files

- `src/features/quest-vr/quest-tuning.ts` — difficulty type, normalize, default easy, overlays.
- `src/features/arena-fighter/arena-controller.ts` — strides, latched walk, retreat and reactive dash, recovery.
- `src/features/quest-vr/quest-arena-session.ts` — load, save, overlay before override.
- `src/features/quest-vr/quest-menu-layout.ts` — four-row options, CPU chips.
- `src/features/quest-vr/quest-arena-scene.native.tsx` — preference wiring and CPU actions.
- `modules/quest-input/src/index.ts` — `readCpuDifficulty` / `writeCpuDifficulty`.
- `modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt` — `cpu_difficulty` in `quest_preferences`.
- `tests/quest-cpu-difficulty.test.cjs` — new deterministic coverage.
- `tests/quest-arena.test.cjs`, `tests/quest-first-person.test.cjs`, `tests/quest-stamina-settings.test.cjs` — menu, layout, and native contracts.
- `tests/quest-gesture.test.cjs` — duck and haptic checks wait for the Easy punch windup. The physical guard-release check disables further CPU swings after stamina recovers so a live Easy punch cannot land during the re-raise.

Pre-existing untracked worksheets were left in place.

## Validation

- `npx tsc --noEmit` — exit 0.
- `npm run test:quest` — 281 pass, 0 fail.
- `npm run test:app` — 385 pass, 0 fail.
- `npx prettier --write` on `arena-controller.ts` and `tests/quest-cpu-difficulty.test.cjs` only. Later `--check` on those files and on `tests/quest-gesture.test.cjs` was clean.
- Full `npm test` (lint included) was not run.
- Headset playtest was not performed. No device was driven. No install and no APK.

One gesture failure appeared after formatting when Easy's live CPU hit the player during the short physical re-raise window. The test now calls `setCpuEnabled(false)` after the exhaust-and-recover phase and waits until the fighter can block. Two immediate reruns passed, and the later full `test:quest` run passed.

## Handoff

Implementation and the requested validation are in this checkout, uncommitted. Another session should not retune the three profiles or add a fourth tier without new playtest evidence. A headset playtest is the remaining human check: Easy should feel slightly more open at the current walk speed, Normal should mix a slow walk with longer blocks, and Hard should defend, dash, and still leave readable tells at or above 0.42s / 0.62s. Confirm the main-menu CPU row persists across a fresh launch and that a mid-match change waits for the next Solo.
