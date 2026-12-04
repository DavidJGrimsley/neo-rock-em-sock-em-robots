# CPU challenge, rematch round label, KO-to-results timing

status: COMPLETE (installed on Quest 3S; headset feel not playtested)

## Task

Quest 07 on `feat/quest-07-solo-playable` at `bc8d26f` plus the uncommitted solo-difficulty work. Claude Opus 5.5 started the task and stopped at its 5-hour limit. Grok 4.7 is the sole writer from that handoff. No commit, push, stage, reset, or stash. Ping-pong planning did not run: Claude was unavailable and no second writer was started.

User headset report (2026-12-03):

1. After a one-round match, each rematch shows the next round number (Round 4 after three rematches).
2. After a KO, the fallen opponent stays on screen several seconds too long before results and Rematch.
3. Easy, Normal, and Hard felt identical: one hit taken in each match, almost no CPU blocks or dodges.

Requirements: leave Easy gameplay exactly as it is. Normal should feel about 2× Easy and Hard about 4× (experience goals, not verified ratios). Investigate the live pipeline, demonstrate measured behavior across seeded fights, add end-to-end and deterministic tests, run the full suites and typecheck, review independently, then build, install, and record evidence.

Authorization: Anthropic may read task-relevant repo code (no secrets or unrelated data). JamSession ping-pong planning was requested. A read-only reviewer is allowed, with no concurrent writers. Prefer Claude; use Grok only as a fallback. No OpenAI or Gemini.

## Jam Session log

## Findings (before changes)

- Round label: `quest-arena-session.ts` HUD `roundNumber` falls back to `snapshot.roundId`. That is the controller's lifetime generation counter, and every rematch's `prepareRound()` increments it. After three 1-round rematches it reads 4.
- KO timing: `ArenaPresentation` and `ArenaController.tickEnding` play `Victory` twice plus `VictoryUppercut` (2.3 + 2.3 + 2.0 s) after launch (0.8 s) or Defeat (0.9 s). In first person the player cannot see Blue's celebration, so the fallen Red holds for about 7 s. Then `finished` adds a 2 s countdown plus the result voice before Rematch unlocks, about 9.5 s in total.
- CPU: the live selection and persistence path is correct (`readCpuDifficulty` → settings → `startRingMatch` overlay → `ArenaMatch` rules; rematch reuses the controller). The difficulty is applied, but the CPU's defense cannot act:
  - Quest Blue punches use `questImmediateBlueContact`, so contact resolves on the first tick.
  - `defendCPU` reactive block, uppercut hop, and reactive dash all wait for `cpuReactAt = start + 0.16–0.22 s`, so they never fire in Quest. The existing difficulty tests set `questImmediateBlueContact: false`, which hid this.
  - Variety guard or retreat needs `cpuAttacks >= 2`, but a steadily punching player cancels every invisible 0.42–0.48 s idle telegraph, so the CPU rarely completes an attack.
- Baseline simulation (`tests/support/quest-cpu-sim.cjs`, real controller with Quest rules, 12 seeds, aggressive scripted player), the same on all three tiers: the player wins 12/12 in about 8–9 s with 0 damage, and the CPU throws about 0.3 attacks, 0 blocks, and 0 dashes or hops.

## Plan (v1, pre-review)

1. Add a `matchRound` (per-match round index, reset on a new match or rematch) to `MatchSnapshot` and use it for the HUD round and the round cue. Guest uses `wins + 1`. The protocol is unchanged.
2. Make the KO presentation rule-driven: `victoryRepeats`, an optional `victoryFinisher`, and `hiddenVictor` (first-person Blue celebrations are skipped, plus a short `koHoldSeconds`) in both the controller and `ArenaPresentation`. Add an optional `resultUnlockSeconds` (Quest 0.75, default 2). Phone AR rules stay unchanged.
3. Add proactive CPU behavior through optional rule fields that the Easy overlay never sets. Easy then uses the same code path and the same random-call sequence.
   - Proactive shell guard while the player is in reach.
   - Cover-up after a light hit.
   - Block→counter, plus a guaranteed counter when any shell ends (anti-turtle: every shell ends in an attack attempt).
   - Combo strings with a shorter follow-up windup.
   - A sidestep dash when the player's uppercut is ready (guard cannot stop uppercuts) and after CPU strings.
   - Whiff punish.
   - A CPU-only anti-stunlock chain length, and armor counters.
   - Stamina-aware shell floor.
   Counterplay is kept: four blocked punches break the guard (unified stamina, lockout until full), uppercuts ignore the guard, counters keep a visible 0.30 s clip windup plus a ≥ 0.22 s idle tell, and windups remain interruptible.
4. Measure with the simulator across seeds and two player styles. Assert monotonic increases in blocks, evasions, CPU attacks, damage to the player, and fight length. Assert the Easy metrics are identical to the baseline.
5. Tests: the rematch round label (session end to end), multi-round numbering including draws, KO-to-results time bounds, and Phone AR presentation parity.

## Decisions

- HUD `roundNumber` uses `snapshot.matchRound` (latched from wins at countdown, reset on rematch). `roundId` stays the unique internal id and is not shown. Guest still derives the label from `wins + 1`. `matchRound` is not in packets.
- A first-person Blue win skips Victory and VictoryUppercut. The KO holds `koHoldSeconds` 0.35 after Red is down, then results unlock after `resultUnlockSeconds` 0.75 plus the win cue.
- Superseded by the Claude follow-up (2026-12-03): Red wins were still slow (two Victory plays plus VictoryUppercut, results about 7.8 s after the KO). Quest now sets `victoryRepeats: 1`, `victoryFinisher: false`, and the new optional `victoryRevealSeconds: 1.2` in both `ArenaController.tickEnding` and `ArenaPresentation`. Results appear after 1.2 s of visible Red celebration with Blue down. The Victory clip keeps playing behind the result card (`ArenaMatch` ticks the presentation in intermission and finished only when the reveal rule is set), then settles to IdleAggro instead of popping. Draws need no new rule: Quest draws were already short (Defeat plus the 0.75 s unlock).
- Phone AR and multiplayer leave `victoryRevealSeconds` unset. They keep two Victory plays, the finisher, and the 2 s unlock. Guest presentation is still constructed without Quest rules.
- Easy has no style fields. New rolls return before `random()` when the chance is 0, so Easy RNG stays on the old sequence. Phone and tutorial do not enter the style path (`cpuStateMachineEnabled` false, or `cpuEnabled` false).
- Normal and Hard raise a shell before the first immediate punch, hop when they cannot hold, and counter only while armor, while Blue is guarding, or after a 0.48 s quiet gap. The tell stays at least 0.22 s and a punch after armor ends cancels it. Four blocked punches still guard-break. Uppercuts ignore the guard. CPU contact is not immediate.
- Hard's measured edge is more attacks, more evasions, and more damage against a defensive player. Block counts are similar to Normal. This is not a proven 2× or 4× headset feel.

## Measured 12-seed Quest immediate contact

Live outcome counting (the old 32-entry ring under-counted blocks). Easy aggressive: 8.94 s, 0 damage, 0 blocks, 0 attacks, 0 hops, 12 player wins. Easy defensive: 9.52 s, same zeros, 12 player wins. The passing test locks those Easy numbers.

The same test requires, for both player styles: Normal and Hard at least 5 blocks, at least one CPU attack, at least 8 damage, at least 3 Normal evasions, Hard evasions at least Normal, Hard attacks above Normal, no timeouts, 12 player wins, and longer fights than Easy. Aggressive Hard blocks are at least Normal. Defensive Hard damage is above Normal and Hard attacks are more than Normal + 0.5.

Recorded run that those bounds passed: aggressive Normal 14.28 s, damage 8, blocks 6, attacks 1.92, evasions 4.33. Aggressive Hard 15.33 s, damage 8, blocks 6.5, attacks 2.75, evasions 4.92. Defensive Normal 16.86 s, damage 8.67, blocks 7.42, attacks 1.75, evasions 4.33. Defensive Hard 17.34 s, damage 12.67, blocks 6.83, attacks 3.42, evasions 4.58. Dashes stayed near 0. Hops are the visible evasion. Every seed was a player win.

## Validation

- `npx tsc --noEmit` exit 0 after the stall fix (re-run 2026-12-03). The earlier `combatRules` widening still only makes the prediction constructor accept the merged rules. Runtime values are unchanged.
- `npm run test:quest` 289 passed, 0 failed (87s) after the stall fix. That includes rematch round 1 with new round ids, multi-round advance, draw repeat, Blue KO skip under 6 s, Red Victory still shown, phone finisher and countdown 2, Easy baseline, Normal/Hard immediate-contact inequalities, and the shell-end punch test (a walker takes damage, a walking blocker gets a blocked punch, zero `buffer-full` drops, Normal and Hard).
- `npm run test:app` 385 passed, 0 failed, after the stall fix. Earlier `test:ar` (14), `test:ui` (16), and `test:dependencies` (3) passed before that fix and were not re-run.
- Full `npm test` lint step was not run. Exact 2×/4× headset feel is not claimed.
- Independent read-only review found two must-fix stalls. A shell end queued a counter and then hopped, and the release rule still required Blue to have punched or be blocking, so a player who only walked in was shelled again and never punched. A hop buffered during BlockExit also survived the idle tell, so `canAcceptAttack` dropped the punch as `buffer-full`. The release rule now treats "Blue has not punched yet" as an open window, a finished shell does not hop when that window is open, and a style tell clears a buffered jump-back. Easy still returns before those rolls. A new test walks in with no punch and holds block, on Normal and Hard, and requires a real punch, damage or a blocked impact, and zero `buffer-full` drops.

## Install

Superseded: the 11:43 APK below was never installed. The final 13:43 build was installed. See "Final build and install".

The stall-fix release APK is built. Install is blocked: no headset was attached. Status stays IN PROGRESS until that install is recorded. Do not install the 07:46 APK or the superseded 11:18 APK.

- Staging `%TEMP%\nrq-w` already had the Quest `android/` tree. The earlier pass copied the 8 files whose hashes differed. `package.json` and `package-lock.json` were not replaced. Before this rebuild, SHA-256 of the staged `arena-controller.ts`, `arena-match.ts`, `arena-presentation.ts`, `quest-arena-session.ts`, and `quest-tuning.ts` matched the worktree.
- The first package of the stall-fix bundle failed. `QUEST_BUILD=1` `gradlew :app:assembleRelease` exited 1 in 46s at `:app:packageRelease` (`IncrementalSplitterRunnable`, no stacktrace). Log: `%TEMP%\nrq-cpu-ko-gradle.log`. That run deleted the 11:18 APK. That APK was never installed: 141,049,655 bytes, 2026-12-03 11:18:43 -05:00, sha256 `0abe99bb54f77169da10d222dfbe1697db9bd5e07c8635c025c1a6cc6f274e6a`.
- Cleared `%TEMP%\nrq-w\android\app\build\intermediates\incremental\packageRelease` and reran the same assembleRelease with `--stacktrace`. `BUILD SUCCESSFUL in 45s`. Log: `%TEMP%\nrq-cpu-ko-gradle-2.log`. `createBundleReleaseJsAndAssets`, `mergeReleaseAssets`, and `compressReleaseAssets` were UP-TO-DATE. `packageRelease` ran.
- APK `%TEMP%\nrq-w\android\app\build\outputs\apk\release\app-release.apk`: 141,049,783 bytes, 2026-12-03 11:43:06 -05:00, sha256 `4071b7c8ae4851e8d9c9745c0abe49a60c5700694b80887a565e618367b0d2cd`. This is not `c9c7d5a78a50122a4b89d994d243c7be5c9b5c076a304edaef23f8c7f307572b` and not `0abe99bb54f77169da10d222dfbe1697db9bd5e07c8635c025c1a6cc6f274e6a`.
- The Hermes bundle inside the APK (`assets/index.android.bundle`) contains `cpuShellChance`, `hiddenVictor`, `koHoldSeconds`, `resultUnlockSeconds`, `matchRound`, and `cpuArmorCounter`. Its sourcemap (`index.android.bundle.map`, 11:38:25, from the stall-fix bundle) contains the comments "has not punched yet", "A retreat buffered during BlockExit", and "finish the shell".
- Source hash of `git diff HEAD --binary`, cmd redirection of the raw bytes, then SHA-256: `cf951d916ebaa98e6f5b2ea9e2660273beb277de1f0c873522684f4d82f03e6b` (77,033 bytes). This replaces the pre-fix hash `5744b713efd24fad3d2144a4dba494066c8c185c09cd6275e0f5d384028ef7f1`. The worksheet and the untracked tests are not in that hash.
- `npx metavr docs search` did not document sideload data preservation. `npx metavr app install --help` does: `-r, --replace` is "Replace existing application (keep data)".
- `npx metavr device list` and `npx metavr adb devices -l` reported no devices again after this APK existed (`No devices connected`, empty `adb devices -l`). No install, uninstall, launch, or data clear was run. Next step: connect Quest 3S `3487C10J3706TQ`, then `npx metavr app install -r` the 11:43 APK only, confirm `firstInstallTime` is unchanged, match the on-device `base.apk` sha256 to `4071b7c8ae4851e8d9c9745c0abe49a60c5700694b80887a565e618367b0d2cd`, and `npx metavr app launch com.djleg.neorobots --cold-start --verify` with no FATAL in logcat.

## Outcome timing follow-up (Claude, 2026-12-03)

Measured from the KO frame at 60 Hz with `ArenaMatch` and animations applied each frame. "Results" is the result card. "Next" is Rematch, or the next-round countdown.

| Outcome | Quest results / next | Phone results / next |
| --- | --- | --- |
| Blue (player) KO win | 1.28 s / 2.97 s | 7.83 s / 9.83 s |
| Red (CPU) KO win | 2.43 s / 4.12 s (lose cue 1.52 s) | 7.83 s / 9.83 s |
| Draw | 1.22 s / 1.97 s | 1.22 s / 3.22 s |
| Red round win, best of three | 2.43 s / 4.12 s to the round 2 countdown | not changed |

New tests in `tests/quest-round-result.test.cjs` (8 in total, all passing):
- Blue KO: no Blue celebration, Red's Defeat stays visible, results in 1.2–1.6 s, rematch within 3.5 s.
- Red KO: exactly one Victory animation and no VictoryUppercut. At least 1.2 s of Victory shows before results, results arrive in 1.9–2.8 s, and rematch within 4.5 s. The clip keeps playing behind the card, then ends on IdleAggro. Rematch then starts at round 1.
- Quest draw: next round within 2.4 s.
- Best-of-three Red round win: round 2 countdown within 4.5 s, then `matchRound` 2 with wins 0–1.
- Pause during Red's Victory freezes its animation id for 3 s, and resume finishes on finished/canRematch.
- Phone parity: Blue and Red wins keep two Victory plays, the finisher, results at 7.5 s or later, and an unlock of at least 2 s. A phone draw keeps the 2 s unlock.
- The KO helpers step at 1/60 s so the timings start at the KO frame.

Validation after the final edit: the full `npm test` exited 0 (eslint and prettier, `tsc --noEmit`, `test:ar` 14, `test:app` 385, `test:quest` 294, `test:ui` 16, `test:dependencies` 3). Before install, `tsc --noEmit` was re-run (exit 0) along with `quest-round-result` and `quest-cpu-difficulty` (26/26).

## Final build and install (Claude, 2026-12-03)

- Source: HEAD `bc8d26fb4a1654ec1ba5b01cd2dd9ad20a8ea8f3` plus the uncommitted tree. `git diff HEAD --binary | sha256sum` gives `25a916c0c4f473c889b071015fe704463c73a15d9dbb93cbadd8a8d2ae7ee4df`. The untracked tests are not in that hash:
  - `quest-round-result.test.cjs` `f924fd8a…b796`
  - `quest-cpu-difficulty.test.cjs` `61736f42…c7b5`
  - `support/quest-cpu-sim.cjs` `8c7cc3e7…36fd`
- Key file sha256:
  - `arena-controller.ts` `a9c39f68…db3f`
  - `arena-match.ts` `735fa88f…0914`
  - `arena-presentation.ts` `6d537a6b…9085`
  - `quest-arena-session.ts` `42983dbb…93d4`
- Staging `%TEMP%\nrq-w`:
  - Before the sync, the 5 replaced staging files and the 11:43 APK (`4071b7c8…d2cd`) were backed up to `%TEMP%\nrq-w-presync-ko-reveal-20261203\`.
  - After the build, every committed or unignored non-`.agents` file matches the worktree byte for byte, except the expected prebuild `package.json` script rewrite. No source file is newer than the APK.
- Build: `QUEST_BUILD=1 gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle --stacktrace` gave `BUILD SUCCESSFUL in 1m 6s` and EXIT=0. `createBundleReleaseJsAndAssets` re-ran (2482 modules). Log: `%TEMP%\nrq-ko-reveal-gradle.log`.
- APK `C:\Users\DJLeg\AppData\Local\Temp\nrq-w\android\app\build\outputs\apk\release\app-release.apk`:
  - 141,050,303 bytes, 2026-12-03 13:43:02 -05:00, sha256 `90e6a980943843fb0152be57496fc2a7571b3c855a3bf6306338a2bfdaa83301`.
  - `com.djleg.neorobots` 1.0.0 (versionCode 1), arm64-v8a only.
  - Signed with the debug key; `apksigner verify` passes. It can be sideloaded but is not a store build.
  - The bundle contains `victoryRevealSeconds`, `victoryFinisher`, `hiddenVictor`, `koHoldSeconds`, `resultUnlockSeconds`, `matchRound`, `cpuShellChance`, `cpuArmorCounter`, and `readCpuDifficulty`. `classes5.dex` contains `cpu_difficulty`.
  - The release sourcemap contains the new comments "visible winner has celebrated long enough", "A capped celebration keeps playing", and "A visible Red win plays one Victory".
- Device: Quest 3S `panther`, serial `3487C10J3706TQ`.
  - `npx metavr -d 3487C10J3706TQ app install -r` reported "Installation successful".
  - First install stayed 2026-11-18 19:01:45, so app data was preserved. Last update went from 2026-12-03 07:47:04 to 14:18:21. The 11:43 build was never installed.
  - The installed `base.apk` sha256 on the device is `90e6a980…3301`, matching the local APK.
- Launch: `npx metavr app launch com.djleg.neorobots --cold-start --verify --verify-window 12` reported no crash signal. pid 32763 was alive.
  - App-process logcat since 14:18:43 is at `%TEMP%\nrq-ko-reveal-launch.log` (619 lines).
  - It shows `Running "VRQuestScene"` and `QuestMenu options layer draw options menu standing 1 ind=0 cpu=hard`. That means the saved 1-round and Hard preferences survived the update. It also shows `[QuestAudio] initialized … failed=none`.
  - No FATAL, AndroidRuntime, or JS errors. The only E lines are the benign `OpenGLRenderer` swap-behavior line and Viro's `AnimationManager constructor`.
- No uninstall, data clear, logcat clear, settings change, commit, push, stage, reset, or stash.

## Limitations

- The headset was asleep (`mWakefulness=Asleep`) during launch, so only startup was verified. No one watched a KO, a Red celebration, a rematch label, or the CPU tiers on the device.
- The Normal/Hard challenge ratios (about 2× and 4×) are design targets backed by seeded simulator inequalities. A human headset playtest has not confirmed them. Some recorded simulator margins between Normal and Hard are modest (see "Measured 12-seed Quest immediate contact"), so a headset pass may call for further Hard tuning.
- The planned JamSession ping-pong did not complete as a two-family council (see Task). The final opponent-win timing change was checked by tests and the full suite, not by a second reviewer.
