# Lane 1 Handoff — Unified Stamina Engine, Tuning & Native Preferences

- **Status:** `COMPLETE`
- **Lane:** 1 (`grok` / `grok-4.6`)
- **Worktree:** `neo-rock-em-sock-em-robots-quest-07-solo-playable`
- **Commit authority:** none (no git write)

## Verdict

Lane 1 is complete and safe to integrate. Phone AR `ARENA_RULES` stay unchanged except for the new `staminaUnifiedEnabled: false` flag. Quest-only unified stamina, tutorial helpers, HUD/stamina tuning, and native match-rounds / fight-indicator preferences are in place.

## Files changed

- `src/features/arena-fighter/arena-controller.ts`
- `src/features/quest-vr/quest-tuning.ts`
- `modules/quest-input/src/index.ts`
- `modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt`
- `tests/quest-stamina-settings.test.cjs` (new)
- `.agents/worksheets/lane-1-stamina-report.md` (this file)

## Engine (`staminaUnifiedEnabled`)

Phone AR default: `ARENA_RULES.staminaUnifiedEnabled = false` (hold-drain 15/s, regen delay 0.6s, `dashStaminaCost = 0`, `guardMinimum = 25`).

When `staminaUnifiedEnabled === true`:

- Holding block does not drain stamina and does not reset `guardRegenAt`.
- `block(true/false)` and unblocked hits do not reset `guardRegenAt`.
- Blocked punch subtracts `guardPunchCost` (30), starts `guardRegenDelay`, and at 0 sets `staminaExhausted` then `exhaustGuard`.
- Dash requires `!staminaExhausted && guardStamina > epsilon`, then subtracts `dashStaminaCost` from `guardStamina` (dash still executes if this spend hits 0).
- Exhaustion lockout: `canRaiseGuard`, `canAcceptBlock`, and `dash` return false until stamina refills to `guardCapacity`.
- Regen runs whenever `clock > guardRegenAt` (including while holding guard). Exhaustion and `guardNeedsRelease` clear only at 100%.

Public tutorial helpers: `setCpuEnabled`, `setTutorialFloorHealth`, `resetFightersForSparring`, `grantUppercutOpening`.

Views: `FighterView.staminaExhausted`; telemetry `blueStaminaExhausted`, `redStaminaExhausted`, `redGuardStamina`.

## Tuning & native prefs

- `QuestMatchRounds = 1 | 3 | 5`
- `normalizeQuestMatchRounds` / `normalizeQuestFightIndicators`
- `QuestUserSettings.rounds` default `3`, `fightIndicatorsEnabled` default `false`
- `QuestMovementPreference` optional `readRounds` / `writeRounds` / `readFightIndicators` / `writeFightIndicators`
- `QUEST_TUNING.hud`: `[0, 0.56, -1.8]`, pitch 16, `1.44 × 0.234`
- `QUEST_TUNING.stamina`: `{ blockAndDashCost: 30, regenDelaySeconds: 3.0, regenPerSecond: 35 }`
- Native `quest_preferences`: `match_rounds` int (1/3/5, default 3), `fight_indicators` boolean (default false)

## Validation

```
npx prettier --write src/features/arena-fighter/arena-controller.ts src/features/quest-vr/quest-tuning.ts modules/quest-input/src/index.ts tests/quest-stamina-settings.test.cjs
npx eslint src/features/arena-fighter/arena-controller.ts src/features/quest-vr/quest-tuning.ts modules/quest-input/src/index.ts tests/quest-stamina-settings.test.cjs
node --experimental-strip-types --test tests/quest-stamina-settings.test.cjs tests/arena-defense.test.cjs tests/arena-combat.test.cjs
```

- prettier: clean
- eslint: clean
- tests: **113 pass, 0 fail** (13 stamina/settings + arena-defense + arena-combat)

## Sibling follow-ups

Lane 2 should opt Quest into the engine via `QUEST_ARENA_RULES`:

```
staminaUnifiedEnabled: true
dashStaminaCost: QUEST_TUNING.stamina.blockAndDashCost
guardDrain: 0
guardRegenDelay: QUEST_TUNING.stamina.regenDelaySeconds
```

and wire tutorial helpers (`setCpuEnabled`, `setTutorialFloorHealth`, `resetFightersForSparring`, `grantUppercutOpening`).

Lane 3/4 should read `QUEST_TUNING.hud` / `stamina`, persist `rounds` and `fightIndicatorsEnabled` through `QuestMovementPreference` + `questInputNative.readMatchRounds/writeMatchRounds/readFightIndicators/writeFightIndicators`.
