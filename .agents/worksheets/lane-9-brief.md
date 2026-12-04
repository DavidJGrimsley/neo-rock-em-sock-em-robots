# Lane 9 Brief — Tutorial Copy Tweaks, APK Rebuild/Install, Commit & Push

## Authorization & Scope
- User-authorized Jam Session task scoped to `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable` and `$env:TEMP\nrq-w` / `$env:TEMP\nrq-cxx` (exclude secrets/credentials).
- Never leave `android/` in the worktree. Do NOT run `git reset` or `git stash`.

## Changes
1. **`src/features/quest-vr/quest-tutorial.ts`:**
   - Line 131: change `sparring: 'FINAL DRILL'` to `sparring: 'DEFEAT YOUR OPPONENT'`.
   - Line 381: change `move-in-range` prompt to `'LEFT STICK MOVES, RIGHT STICK TURNS TO LOOK AROUND — STEP INTO RANGE (GREEN GLOVE)'`.
2. **`tests/quest-tutorial.test.cjs`:**
   - Update the `move-in-range` prompt assertion (line ~268) and the 3 `'FINAL DRILL'` assertions (lines ~424, ~430, ~444) to `'DEFEAT YOUR OPPONENT'`.

## Validate, Rebuild & Install
1. `npx prettier --write src/features/quest-vr/quest-tutorial.ts tests/quest-tutorial.test.cjs`
2. Run `npm test` and `npm run build:android` in `quest-07-solo-playable` (both must exit 0).
3. Sync to `%TEMP%\nrq-w` (copy `git ls-files -co --exclude-standard` plus `native\quest-viro-renderer`), run `QUEST_BUILD=1 npx expo prebuild -p android --clean --no-install`, build `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a -I ..\tools\quest\short-cmake.gradle --console=plain`, and install on the connected Quest 3S via `%LOCALAPPDATA%\Android\sdk\platform-tools\adb.exe install -r "%TEMP%\nrq-w\android\app\build\outputs\apk\release\app-release.apk"`.

## Commit & Push
1. Stage all changes in `f:\ReactNativeApps\neo-rock-em-sock-em-robots-i2Workspace\neo-rock-em-sock-em-robots-quest-07-solo-playable` excluding `.agents/` (`git add -A -- . ":!.agents"`).
2. Commit on `feat/quest-07-solo-playable` with a clear message (e.g. `feat(quest-07): refine tutorial prompts, left-hand jabs, pause visibility, options scope, and idle auto-pause`).
3. Run `git push origin feat/quest-07-solo-playable` and confirm exit 0.
4. Write `.agents/worksheets/lane-9-report.md` with the commit SHA, push result, test count, APK path/size, and Quest 3S install status.
