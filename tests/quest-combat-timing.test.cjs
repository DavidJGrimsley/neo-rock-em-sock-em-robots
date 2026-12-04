const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  ArenaController,
  ARENA_RULES,
} = require('../src/features/arena-fighter/arena-controller.ts');
const { ArenaMatch } = require('../src/features/arena-fighter/arena-match.ts');
const { QUEST_ARENA_RULES } = require('../src/features/quest-vr/quest-arena-session.ts');
const { QUEST_TUNING } = require('../src/features/quest-vr/quest-tuning.ts');

function load(arena) {
  const token = arena.attachSession(1);
  arena.setLandscape(true);
  arena.setVirtualReady(token, true);
  for (const asset of ['arena', 'blue', 'red']) {
    arena.assetLoaded(token, arena.getSnapshot().placementVersion, asset);
  }
  assert.equal(arena.ready(), true);
  return token;
}

function combat(rules = {}, random = () => 0) {
  const arena = new ArenaController(
    {
      ...QUEST_ARENA_RULES,
      questImmediateBlueContact: true,
      spawn: QUEST_ARENA_RULES.separation / 2,
      cpuEnabled: false,
      ...rules,
    },
    random
  );
  const token = load(arena);
  return {
    arena,
    snapshot: arena.getSnapshot,
    step(count = 1) {
      for (let i = 0; i < count; i++) arena.tick(token, 0.01);
    },
  };
}

function unlockUppercut(arena, id) {
  arena.fighters[id].punchProgress = ARENA_RULES.punchStringLength;
  arena.fighters[id].uppercutWindowUntil = arena.clock + 1;
}

for (const kind of ['punch', 'uppercut']) {
  test(`Quest Blue ${kind} hits on its first simulation step without hitstop`, () => {
    const { arena, snapshot, step } = combat();
    if (kind === 'uppercut') unlockUppercut(arena, 'blue');
    assert.equal(arena.attack(kind), true);
    assert.equal(snapshot().red.impact, null);
    arena.setCombatYaw(-90); // Turn away after the attack has locked its yaw.
    step();
    const { red, impactPauseRemaining } = snapshot();
    assert.equal(red.impact?.kind, kind);
    assert.ok(red.health < 100);
    assert.match(red.clip, /^Hit/);
    assert.equal(impactPauseRemaining, 0);
    assert.equal(arena.fighters.blue.attack.hitChecked, true);
    step(55);
    assert.equal(snapshot().red.health, red.health);
  });
}

test('a Quest Blue uppercut can reach Red during the lunge after three punches push Red back', () => {
  const { arena, snapshot, step } = combat();
  const { punchStringLength, uppercutLunge, uppercutStepStart, uppercutStepEnd } = ARENA_RULES;
  for (let i = 0; i < punchStringLength; i++) {
    assert.equal(arena.attack('punch', 'blue', undefined, 'R'), true);
    step(72);
  }
  assert.equal(snapshot().blue.uppercutReady, true);
  const { distance: recoilGap, uppercutReach } = arena.getQuestCombatTelemetry();
  assert.ok(recoilGap > uppercutReach && recoilGap < uppercutReach + uppercutLunge);
  const healthAfterPunches = snapshot().red.health;

  assert.equal(arena.attack('uppercut', 'blue', undefined, 'R'), true);
  const uppercut = arena.fighters.blue.attack;
  step();
  assert.equal(snapshot().red.health, healthAfterPunches);
  assert.equal(uppercut.hitChecked, false);

  for (let i = 0; i < 40 && !uppercut.hitChecked; i++) step();
  assert.ok(uppercut.elapsed > uppercutStepStart && uppercut.elapsed <= uppercutStepEnd);
  assert.ok(arena.getQuestCombatTelemetry().distance < recoilGap);
  assert.equal(uppercut.hitChecked, true);
  assert.equal(snapshot().red.impact?.kind, 'uppercut');
  assert.equal(snapshot().red.health, healthAfterPunches - ARENA_RULES.uppercutDamage);
  assert.equal(snapshot().impactPauseRemaining, 0);
});

test('a Quest Blue punch miss is checked once even if Red moves into range during the animation', () => {
  const { arena, snapshot, step } = combat({ spawn: 0.09 });
  assert.equal(arena.attack('punch'), true);
  step();
  assert.equal(arena.fighters.blue.attack.hitChecked, true);
  assert.equal(snapshot().red.impact, null);
  arena.fighters.red.x = arena.fighters.blue.x + QUEST_ARENA_RULES.separation;
  step(40);
  assert.equal(snapshot().red.impact, null);
});

test('a Quest Blue punch against an established guard starts BlockHit on the first step', () => {
  const { arena, snapshot, step } = combat();
  assert.equal(arena.command('block-down', 'red'), true);
  step(12);
  assert.equal(snapshot().red.guardState, 'holding');
  assert.equal(arena.attack('punch'), true);
  step();
  assert.equal(snapshot().red.impact?.outcome, 'blocked');
  assert.equal(snapshot().red.clip, 'BlockHit');
  assert.equal(snapshot().red.health, 100);
  assert.equal(snapshot().impactPauseRemaining, 0);
});

test('Quest Red telegraphs before its punch and keeps the 0.30s contact clock and 0.035s hitstop', () => {
  const { arena, snapshot, step } = combat({ cpuEnabled: true, cpuFirstDelay: 0 });
  step();
  const windup = arena.getQuestCombatTelemetry().redTelegraph;
  assert.equal(windup?.kind, 'punch');
  assert.equal(snapshot().red.clip, 'IdleAggro');
  assert.ok(windup.remaining >= QUEST_TUNING.cpu.telegraphPunchWindow - 1e-7);
  step(Math.ceil(windup.remaining * 100) - 1);
  assert.equal(arena.getQuestCombatTelemetry().redAiState, 'telegraph');
  assert.equal(snapshot().blue.impact, null);
  step();
  assert.equal(arena.getQuestCombatTelemetry().redAttacking?.hitAt, 0.3);
  assert.equal(arena.getQuestCombatTelemetry().redAttacking?.elapsed, 0);
  step(29);
  assert.equal(snapshot().blue.impact, null);
  step();
  assert.equal(snapshot().blue.impact?.kind, 'punch');
  assert.equal(snapshot().impactPauseRemaining, 0.035);
});

test('Quest Red keeps the 0.48s uppercut contact clock and 0.07s hitstop', () => {
  const { arena, snapshot, step } = combat();
  unlockUppercut(arena, 'red');
  assert.equal(arena.attack('uppercut', 'red'), true);
  assert.equal(arena.getQuestCombatTelemetry().redAttacking?.hitAt, 0.48);
  step(47);
  assert.equal(snapshot().blue.impact, null);
  step();
  assert.equal(snapshot().blue.impact?.kind, 'uppercut');
  assert.equal(snapshot().impactPauseRemaining, 0.07);
});

test('a trade with a confirmed Quest Blue punch suppresses hitstop for both fighters', () => {
  const { arena, snapshot, step } = combat();
  assert.equal(arena.attack('punch', 'red'), true);
  step(29);
  assert.equal(arena.attack('punch', 'blue'), true);
  step();
  assert.equal(snapshot().blue.impact?.outcome, 'hit');
  assert.equal(snapshot().red.impact?.outcome, 'hit');
  assert.equal(snapshot().impactPauseRemaining, 0);
});

test('the default Blue punch still waits for the authored hit clock and applies hitstop', () => {
  const arena = new ArenaController({ cpuEnabled: false, spawn: 0.04 }, () => 0);
  const token = load(arena);
  assert.equal(arena.attack('punch'), true);
  for (let i = 0; i < 29; i++) arena.tick(token, 0.01);
  assert.equal(arena.getSnapshot().red.impact, null);
  arena.tick(token, 0.01);
  assert.equal(arena.getSnapshot().red.impact?.kind, 'punch');
  assert.equal(arena.getSnapshot().impactPauseRemaining, 0.035);
});

for (const trigger of ['reactive', 'feint', 'discretionary']) {
  test(`Quest CPU ${trigger} guard honors the 0.80s hold`, () => {
    assert.equal(QUEST_TUNING.cpu.guardHoldSeconds, 0.8);
    const { arena, snapshot, step } = combat({
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      cpuRetreatChance: 0,
      cpuPauseChance: 0,
      cpuGuardChance: trigger === 'discretionary' ? 1 : 0,
      cpuFeintChance: trigger === 'feint' ? 1 : 0,
      cpuGuardHoldSeconds: QUEST_TUNING.cpu.guardHoldSeconds,
      questImmediateBlueContact: false,
    });
    if (trigger === 'reactive') {
      arena.cpuThreats = 2;
      arena.setCombatYaw(-90);
      assert.equal(arena.attack('punch'), true);
    } else {
      arena.cpuAttacks = 2;
      arena.cpuAiState = 'hold-range';
      arena.cpuStateUntil = 0;
    }
    for (let i = 0; i < 100 && !arena.fighters.red.guardHeld; i++) step();
    assert.equal(snapshot().red.clip, 'BlockEnter');
    const guardStart = arena.clock;
    assert.ok(Math.abs(arena.cpuGuardUntil - guardStart - 0.8) < 1e-7);

    step(79);
    assert.equal(snapshot().red.guardState, 'holding');
    assert.equal(arena.fighters.red.guardHeld, true);
    step(2);
    assert.equal(snapshot().red.guardState, 'lowering');
    assert.equal(arena.fighters.red.guardHeld, false);
  });
}

test('Quest CPU guard still exhausts and releases before the hold deadline', () => {
  const { arena, snapshot, step } = combat({
    cpuEnabled: true,
    cpuGuardChance: 1,
    cpuGuardHoldSeconds: QUEST_TUNING.cpu.guardHoldSeconds,
    cpuRetreatChance: 0,
    cpuPauseChance: 0,
    guardPunchCost: 50,
    punchHitstop: 0,
    blockHitstop: 0,
  });
  assert.equal(QUEST_ARENA_RULES.staminaUnifiedEnabled, true);
  arena.cpuAttacks = 2;
  arena.cpuAiState = 'hold-range';
  arena.cpuStateUntil = 0;
  for (let i = 0; i < 100 && !arena.fighters.red.guardHeld; i++) step();
  assert.equal(snapshot().red.clip, 'BlockEnter');
  const holdDeadline = arena.cpuGuardUntil;
  step(8);
  assert.ok(arena.clock < holdDeadline);
  assert.equal(snapshot().red.guardState, 'holding');
  assert.equal(snapshot().red.guardStamina, 100);
  assert.equal(arena.fighters.red.staminaExhausted, false);

  for (let punch = 0; punch < 2; punch++) {
    for (let i = 0; i < 90 && arena.fighters.blue.attack; i++) step();
    assert.equal(arena.fighters.blue.attack, null);
    assert.ok(arena.clock < holdDeadline, 'second punch still inside the CPU hold');
    assert.equal(arena.attack('punch'), true);
    step();
    assert.equal(snapshot().red.impact?.outcome, punch === 0 ? 'blocked' : 'guard-break');
  }
  assert.ok(arena.clock < holdDeadline);
  assert.equal(snapshot().red.guardState, 'exhausted');
  assert.equal(snapshot().red.guardStamina, 0);
  assert.equal(arena.fighters.red.staminaExhausted, true);
  assert.equal(arena.fighters.red.guardHeld, false);

  const passive = combat({
    cpuEnabled: true,
    cpuGuardChance: 1,
    cpuGuardHoldSeconds: QUEST_TUNING.cpu.guardHoldSeconds,
    cpuRetreatChance: 0,
    cpuPauseChance: 0,
    staminaUnifiedEnabled: false,
    guardDrain: 300,
  });
  passive.arena.cpuAttacks = 2;
  passive.arena.cpuAiState = 'hold-range';
  passive.arena.cpuStateUntil = 0;
  passive.step();
  assert.equal(passive.snapshot().red.clip, 'BlockEnter');
  passive.step(40);
  assert.ok(passive.arena.clock < passive.arena.cpuGuardUntil);
  assert.equal(passive.snapshot().red.guardState, 'exhausted');
  assert.equal(passive.snapshot().red.guardStamina, 0);
  assert.equal(passive.arena.fighters.red.guardHeld, false);
  assert.equal(passive.arena.fighters.red.guardNeedsRelease, false);
});

test('a held Round cue survives pause and starts at elapsed zero before Ready and Fight', () => {
  const match = new ArenaMatch('solo', 3, () => 0, { cpuEnabled: false });
  const token = load(match);
  const snapshot = match.getSnapshot;
  const hold = { holdRoundCue: true };
  match.tick(token, 0.1, hold);
  assert.equal(snapshot().stage, 'countdown');
  assert.equal(snapshot().announcement, null);
  const fullCountdown = snapshot().countdown;

  for (let i = 0; i < 50; i++) match.tick(token, 0.1, hold);
  assert.equal(snapshot().stage, 'countdown');
  assert.equal(snapshot().countdown, fullCountdown);
  assert.equal(snapshot().announcement, null);

  match.setAppActive(false);
  assert.equal(snapshot().stage, 'paused');
  match.tick(token, 0.1);
  assert.equal(snapshot().announcement, null);
  match.setAppActive(true);
  match.tick(token, 0.1);
  assert.equal(snapshot().stage, 'paused');
  assert.equal(snapshot().announcement, null);
  assert.equal(match.resume(), true);

  match.tick(token, 0.1, { holdRoundCue: false });
  assert.equal(snapshot().stage, 'countdown');
  assert.equal(snapshot().countdown, fullCountdown);
  assert.equal(snapshot().announcement?.key, 'round1');
  assert.equal(snapshot().announcement.elapsed, 0);
  const cues = new Set();
  for (let i = 0; i < 100 && snapshot().stage !== 'fighting'; i++) {
    cues.add(snapshot().announcement?.key);
    match.tick(token, 0.1);
  }
  cues.add(snapshot().announcement?.key);
  assert.deepEqual([...cues], ['round1', 'ready', 'fight']);
  assert.equal(snapshot().stage, 'fighting');
});
