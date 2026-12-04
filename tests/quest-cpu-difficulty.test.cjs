const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  ArenaController,
  ARENA_RULES,
} = require('../src/features/arena-fighter/arena-controller.ts');
const {
  QUEST_ARENA_RULES,
  createQuestArenaSession,
} = require('../src/features/quest-vr/quest-arena-session.ts');
const {
  DEFAULT_QUEST_SETTINGS,
  QUEST_TUNING,
  normalizeQuestCpuDifficulty,
  questCpuRuleOverlay,
} = require('../src/features/quest-vr/quest-tuning.ts');
const {
  QUEST_OPTIONS_TEXTURE,
  buildQuestOptionsPanel,
  questMenuButtons,
  questOptionsButtons,
  questOptionsHit,
  readQuestOptionFields,
} = require('../src/features/quest-vr/quest-menu-layout.ts');

function fakeClock() {
  const pending = new Map();
  return {
    schedule(callback, delay) {
      const handle = Symbol('timer');
      pending.set(handle, { callback, delay });
      return handle;
    },
    cancel: (handle) => pending.delete(handle),
  };
}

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
    token,
    snapshot: () => arena.getSnapshot(),
    step(count = 1, dt = 0.01) {
      for (let i = 0; i < count; i++) arena.tick(token, dt);
    },
  };
}

function unlockUppercut(arena, id) {
  arena.fighters[id].punchProgress = ARENA_RULES.punchStringLength;
  arena.fighters[id].uppercutWindowUntil = arena.clock + 1;
}

function rectanglesOverlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function reactionFight(overlay, threatsBefore, random = () => 1) {
  const fight = combat(
    {
      ...overlay,
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      cpuRetreatChance: 0,
      cpuPauseChance: 0,
      cpuGuardChance: 0,
      cpuFeintChance: 0,
      questImmediateBlueContact: false,
      punchHitstop: 0,
      blockHitstop: 0,
      cpuShellChance: 0,
      cpuSidestepChance: 0,
      cpuCoverChance: 0,
    },
    random
  );
  fight.arena.cpuThreats = threatsBefore;
  fight.arena.setCombatYaw(-90);
  assert.equal(fight.arena.attack('punch'), true);
  fight.step();
  const reactAt = fight.arena.cpuReactAt;
  for (let i = 0; i < 40 && fight.arena.clock < reactAt + 0.04; i++) fight.step();
  return fight;
}

test('cpu difficulty normalizes to easy and keeps three presets', () => {
  for (const value of [undefined, null, '', 'easy', 'Expert', 'nightmare', 1, true]) {
    assert.equal(normalizeQuestCpuDifficulty(value), 'easy');
  }
  assert.equal(normalizeQuestCpuDifficulty('normal'), 'normal');
  assert.equal(normalizeQuestCpuDifficulty('hard'), 'hard');
  assert.equal(DEFAULT_QUEST_SETTINGS.cpuDifficulty, 'easy');
  assert.equal(QUEST_TUNING.cpu.maxSpeedRatio, 0.78);
  assert.equal(QUEST_TUNING.cpu.telegraphPunchWindow, 0.42);
  assert.equal(QUEST_TUNING.cpu.telegraphUppercutWindow, 0.62);
  assert.equal(QUEST_TUNING.cpu.guardHoldSeconds, 0.8);
  assert.deepEqual(questCpuRuleOverlay('nightmare'), questCpuRuleOverlay('easy'));
  assert.notDeepEqual(questCpuRuleOverlay('easy'), questCpuRuleOverlay('normal'));
  assert.notDeepEqual(questCpuRuleOverlay('normal'), questCpuRuleOverlay('hard'));
});

test('profiles change cadence and defense without touching health, damage, or stamina costs', () => {
  const easy = questCpuRuleOverlay('easy');
  const normal = questCpuRuleOverlay('normal');
  const hard = questCpuRuleOverlay('hard');
  assert.equal(easy.cpuMaxSpeedRatio, 0.78);
  assert.equal(easy.cpuWalkSlowChance, 1);
  assert.equal(easy.cpuTelegraphPunchWindow, 0.48);
  assert.equal(easy.cpuTelegraphUppercutWindow, 0.7);
  assert.equal(easy.cpuRecovery, 0.68);
  assert.equal(easy.cpuRecoveryWindow, 0.68);
  assert.equal(easy.cpuBlockThreatStride, 4);
  assert.equal(easy.cpuDashOnRetreat, 0);
  assert.equal(easy.cpuReactiveDashChance, 0);
  assert.equal(normal.cpuWalkSlowChance, 0.35);
  assert.equal(normal.cpuWalkSlowRatio, 0.78);
  assert.equal(normal.cpuWalkFastRatio, 0.88);
  assert.equal(normal.cpuTelegraphPunchWindow, 0.42);
  assert.equal(normal.cpuTelegraphUppercutWindow, 0.62);
  assert.equal(normal.cpuBlockThreatStride, 3);
  assert.equal(normal.cpuEvadeThreatStride, 3);
  assert.equal(normal.cpuGuardHoldSeconds, 1.15);
  assert.equal(normal.cpuRecovery, 0.4);
  assert.equal(normal.cpuRecoveryWindow, 0.4);
  assert.equal(normal.cpuDashOnRetreat, 0);
  assert.ok(hard.cpuMaxSpeedRatio < 1);
  assert.equal(hard.cpuMaxSpeedRatio, 0.96);
  assert.equal(hard.cpuWalkSlowChance, 0);
  assert.equal(hard.cpuTelegraphPunchWindow, 0.42);
  assert.equal(hard.cpuTelegraphUppercutWindow, 0.62);
  assert.equal(hard.cpuBlockThreatStride, 2);
  assert.equal(hard.cpuEvadeThreatStride, 2);
  assert.equal(hard.cpuGuardHoldSeconds, 1.35);
  assert.ok(hard.cpuGuardHoldSeconds <= 1.5);
  assert.equal(hard.cpuRecovery, 0.34);
  assert.equal(hard.cpuRecoveryWindow, 0.34);
  assert.equal(hard.cpuDashOnRetreat, 0.55);
  assert.equal(hard.cpuReactiveDashChance, 0.35);
  assert.ok(easy.cpuGuardReaction >= 0.15);
  assert.ok(normal.cpuHoldWindowMin >= 0.1);
  assert.ok(hard.cpuHoldWindowMin >= 0.1);
  for (const overlay of [easy, normal, hard]) {
    assert.ok(overlay.cpuTelegraphPunchWindow >= 0.42);
    assert.ok(overlay.cpuTelegraphUppercutWindow >= 0.62);
    assert.ok(overlay.cpuBlockThreatStride >= 2);
    assert.ok(overlay.cpuEvadeThreatStride >= 2);
    const arena = new ArenaController({ ...QUEST_ARENA_RULES, ...overlay });
    assert.equal(arena.rules.health, 100);
    assert.equal(arena.rules.punchDamage, ARENA_RULES.punchDamage);
    assert.equal(arena.rules.uppercutDamage, ARENA_RULES.uppercutDamage);
    assert.equal(arena.rules.guardPunchCost, 30);
    assert.equal(arena.rules.dashStaminaCost, 30);
    assert.equal(arena.rules.guardCapacity, 100);
  }
  assert.ok(easy.cpuRecovery * 0.7 > normal.cpuRecovery * 0.7);
  assert.ok(normal.cpuRecovery * 0.7 > hard.cpuRecovery * 0.7);
});

test('walk scale latches on state entry and does not roll when the chance is fixed', () => {
  const easyRolls = [];
  const easy = combat(questCpuRuleOverlay('easy'), () => {
    easyRolls.push(1);
    return 0.2;
  });
  assert.equal(easy.arena.cpuWalkScale, 0.78);
  assert.equal(easyRolls.length, 0);
  easy.arena.pause();
  assert.equal(easy.arena.resume(), true);
  assert.equal(easy.arena.cpuWalkScale, 0.78);
  assert.equal(easyRolls.length, 0);

  const hardRolls = [];
  const hard = combat(questCpuRuleOverlay('hard'), () => {
    hardRolls.push(1);
    return 0.2;
  });
  assert.equal(hard.arena.cpuWalkScale, 0.96);
  assert.equal(hardRolls.length, 0);

  const normalRolls = [0, 0.99];
  let index = 0;
  const normal = combat(questCpuRuleOverlay('normal'), () => normalRolls[index++]);
  assert.equal(normal.arena.cpuWalkScale, 0.78);
  assert.equal(index, 1);
  normal.arena.pause();
  assert.equal(normal.arena.resume(), true);
  assert.equal(normal.arena.cpuWalkScale, 0.88);
  assert.equal(index, 2);
});

test('whiff recovery uses the full window and a post-exchange gap uses 0.7', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const overlay = questCpuRuleOverlay(level);
    const fight = combat({ ...overlay, cpuEnabled: true, cpuFirstDelay: 10 });
    fight.arena.recoverCPU();
    assert.equal(fight.arena.cpuAiState, 'recover');
    assert.ok(Math.abs(fight.arena.cpuStateUntil - fight.arena.clock - overlay.cpuRecovery) < 1e-9);
    fight.arena.cpuAiState = 'hit-react';
    fight.arena.fighters.red.mode = 'idle';
    fight.step();
    assert.equal(fight.arena.cpuAiState, 'recover');
    assert.ok(
      Math.abs(fight.arena.cpuStateUntil - fight.arena.clock - overlay.cpuRecovery * 0.7) < 1e-9
    );
  }
});

test('reactive blocks follow the preset stride and never a stride of 1', () => {
  for (const threatsBefore of [0, 1, 2]) {
    const fight = reactionFight(questCpuRuleOverlay('easy'), threatsBefore);
    assert.equal(fight.arena.fighters.red.guardHeld, false);
    assert.equal(fight.arena.isDashing('red'), false);
  }
  const easyBlock = reactionFight(questCpuRuleOverlay('easy'), 3);
  assert.equal(easyBlock.arena.fighters.red.guardHeld, true);

  assert.equal(reactionFight(questCpuRuleOverlay('normal'), 0).arena.fighters.red.guardHeld, false);
  assert.equal(reactionFight(questCpuRuleOverlay('normal'), 1).arena.fighters.red.guardHeld, false);
  assert.equal(reactionFight(questCpuRuleOverlay('normal'), 2).arena.fighters.red.guardHeld, true);

  assert.equal(reactionFight(questCpuRuleOverlay('hard'), 0).arena.fighters.red.guardHeld, false);
  assert.equal(reactionFight(questCpuRuleOverlay('hard'), 1).arena.fighters.red.guardHeld, true);

  const clamped = reactionFight({ ...questCpuRuleOverlay('hard'), cpuBlockThreatStride: 1 }, 0);
  assert.equal(clamped.arena.fighters.red.guardHeld, false);
  const clampedBlock = reactionFight(
    { ...questCpuRuleOverlay('hard'), cpuBlockThreatStride: 1 },
    1
  );
  assert.equal(clampedBlock.arena.fighters.red.guardHeld, true);
});

test('absent stride and dash fields keep today and phone behavior without extra random rolls', () => {
  let questRolls = 0;
  const quest = combat(
    {
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      questImmediateBlueContact: false,
    },
    () => {
      questRolls += 1;
      return 1;
    }
  );
  assert.equal(questRolls, 0);
  assert.equal(quest.arena.rules.cpuBlockThreatStride, undefined);
  assert.equal(quest.arena.rules.cpuEvadeThreatStride, undefined);
  assert.equal(quest.arena.rules.cpuDashOnRetreat, undefined);
  assert.equal(quest.arena.rules.cpuReactiveDashChance, undefined);
  assert.equal(quest.arena.cpuWalkScale, QUEST_TUNING.cpu.maxSpeedRatio);
  quest.arena.cpuThreats = 0;
  quest.arena.setCombatYaw(-90);
  assert.equal(quest.arena.attack('punch', 'blue', undefined, 'R'), true);
  quest.step();
  for (let i = 0; i < 40 && quest.arena.clock < quest.arena.cpuReactAt + 0.04; i++) quest.step();
  assert.equal(quest.arena.fighters.red.guardHeld, false);
  assert.equal(quest.arena.isDashing('red'), false);
  assert.equal(questRolls, 0);

  const blocked = combat(
    {
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      questImmediateBlueContact: false,
    },
    () => 1
  );
  blocked.arena.cpuThreats = 2;
  blocked.arena.setCombatYaw(-90);
  assert.equal(blocked.arena.attack('punch'), true);
  blocked.step();
  for (let i = 0; i < 40 && blocked.arena.clock < blocked.arena.cpuReactAt + 0.04; i++) {
    blocked.step();
  }
  assert.equal(blocked.arena.fighters.red.guardHeld, true);

  let phoneRolls = 0;
  const phone = new ArenaController({}, () => {
    phoneRolls += 1;
    return 1;
  });
  load(phone);
  assert.equal(phoneRolls, 0);
  assert.equal(phone.rules.cpuStateMachineEnabled, false);
  assert.equal(phone.rules.cpuDashOnRetreat, undefined);
  assert.equal(phone.rules.cpuReactiveDashChance, undefined);
  assert.equal(phone.rules.cpuBlockThreatStride, undefined);
  assert.equal(phone.rules.cpuEvadeThreatStride, undefined);
  assert.equal(phone.cpuWalkScale, phone.rules.cpuMaxSpeedRatio);
  assert.equal(phone.rules.cpuStateMachineEnabled, false);
});

test('hard retreat dash spends stamina, and an empty bar cannot dash or block', () => {
  const fight = combat(
    {
      ...questCpuRuleOverlay('hard'),
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      cpuShellChance: 0,
      cpuSidestepChance: 0,
      cpuCoverChance: 0,
    },
    () => 0
  );
  const arena = fight.arena;
  arena.cpuAttacks = 2;
  arena.cpuNonAttackStreak = 0;
  arena.cpuAiState = 'hold-range';
  arena.cpuStateUntil = 0;
  const origin = { x: arena.fighters.red.x, z: arena.fighters.red.z };
  const stamina = arena.fighters.red.guardStamina;
  fight.step();
  assert.equal(arena.isDashing('red'), true);
  assert.equal(arena.fighters.red.guardStamina, stamina - 30);
  assert.equal(arena.cpuAiState, 'reset');
  assert.ok(arena.cpuStateUntil > arena.clock);
  assert.equal(arena.cpuNonAttackStreak, 1);
  fight.step(20);
  assert.ok(Math.hypot(arena.fighters.red.x - origin.x, arena.fighters.red.z - origin.z) > 0.01);

  const drain = combat({ cpuEnabled: false });
  const red = drain.arena.fighters.red;
  const home = { x: red.x, z: red.z };
  const spent = [];
  for (let i = 0; i < 4; i++) {
    red.x = home.x;
    red.z = home.z;
    red.dash = null;
    red.mode = 'idle';
    red.dashReadyAt = 0;
    const before = red.guardStamina;
    assert.equal(
      drain.arena.dash({ advance: 0, strafe: i % 2 === 0 ? 1 : -1 }, undefined, 'red'),
      true
    );
    spent.push(before - red.guardStamina);
  }
  assert.deepEqual(spent, [30, 30, 30, 10]);
  assert.equal(red.guardStamina, 0);
  assert.equal(red.staminaExhausted, true);
  red.x = home.x;
  red.z = home.z;
  red.dash = null;
  red.mode = 'idle';
  red.dashReadyAt = 0;
  assert.equal(drain.arena.dash({ advance: 0, strafe: 1 }, undefined, 'red'), false);
  assert.equal(drain.arena.command('block-down', 'red'), false);
});

test('the fourth blocked punch still guard-breaks, and an uppercut ignores a long hold', () => {
  const fight = combat({ punchHitstop: 0, blockHitstop: 0, cpuEnabled: false });
  assert.equal(fight.arena.command('block-down', 'red'), true);
  fight.step(12);
  assert.equal(fight.snapshot().red.guardState, 'holding');
  for (let punch = 0; punch < 4; punch++) {
    for (let i = 0; i < 90 && fight.arena.fighters.blue.attack; i++) fight.step();
    assert.equal(fight.arena.fighters.blue.attack, null);
    assert.equal(fight.arena.attack('punch'), true);
    fight.step();
    assert.equal(fight.snapshot().red.impact?.outcome, punch < 3 ? 'blocked' : 'guard-break');
  }
  assert.equal(fight.snapshot().red.guardStamina, 0);
  assert.equal(fight.arena.fighters.red.staminaExhausted, true);

  const upper = combat({ cpuEnabled: false, punchHitstop: 0, uppercutHitstop: 0 });
  assert.equal(upper.arena.command('block-down', 'red'), true);
  upper.step(12);
  assert.equal(upper.snapshot().red.guardState, 'holding');
  unlockUppercut(upper.arena, 'blue');
  const health = upper.snapshot().red.health;
  assert.equal(upper.arena.attack('uppercut'), true);
  for (let i = 0; i < 80 && !upper.arena.fighters.blue.attack?.hitChecked; i++) upper.step();
  assert.equal(upper.snapshot().red.impact?.kind, 'uppercut');
  assert.equal(upper.snapshot().red.impact?.outcome, 'hit');
  assert.ok(upper.snapshot().red.health < health);
});

test('a dash or hop inside reach is a hit, and spacing that leaves reach can miss', () => {
  const inside = combat({ cpuEnabled: false, punchHitstop: 0 });
  const health = inside.snapshot().red.health;
  assert.equal(inside.arena.dash({ advance: 0, strafe: 1 }, undefined, 'red'), true);
  assert.equal(inside.arena.isDashing('red'), true);
  assert.equal(inside.arena.isEvading('red'), false);
  assert.equal(inside.arena.attack('punch'), true);
  inside.step();
  assert.equal(inside.snapshot().red.impact?.outcome, 'hit');
  assert.equal(inside.snapshot().red.impact?.outcome === 'evaded', false);
  assert.equal(inside.arena.isDashing('red'), false);
  assert.equal(inside.arena.fighters.red.dash, null);
  assert.ok(inside.snapshot().red.health < health);
  assert.equal(inside.arena.getAttackOutcomes().at(-1).resolution, 'hit');

  const hopped = combat({ cpuEnabled: false, punchHitstop: 0 });
  const hopHealth = hopped.snapshot().red.health;
  assert.equal(hopped.arena.command('jump-back', 'red'), true);
  assert.equal(hopped.arena.fighters.red.mode, 'hop');
  assert.equal(hopped.arena.attack('punch'), true);
  hopped.step();
  assert.equal(hopped.snapshot().red.impact?.outcome, 'hit');
  assert.equal(hopped.arena.getAttackOutcomes().at(-1).resolution, 'hit');
  assert.equal(hopped.arena.fighters.red.hop, null);
  assert.ok(hopped.snapshot().red.health < hopHealth);

  const spaced = combat({ cpuEnabled: false, punchHitstop: 0 });
  const blue = spaced.arena.fighters.blue;
  const red = spaced.arena.fighters.red;
  blue.x = 0;
  blue.z = 0;
  red.x = 0.112;
  red.z = 0;
  assert.equal(spaced.arena.dash({ advance: 0, strafe: 1 }, undefined, 'red'), true);
  spaced.step(30);
  assert.equal(spaced.arena.isDashing('red'), false);
  const gap = Math.hypot(red.x - blue.x, red.z - blue.z);
  assert.ok(gap > spaced.arena.rules.reach);
  const spacedHealth = spaced.snapshot().red.health;
  assert.equal(spaced.arena.attack('punch'), true);
  spaced.step();
  assert.equal(spaced.snapshot().red.impact, null);
  assert.equal(spaced.snapshot().red.health, spacedHealth);
  assert.equal(spaced.arena.getAttackOutcomes().at(-1).resolution, 'missed');
});

test('a reactive dash rolls once per clip and the same tick does not start a telegraph', () => {
  let rolls = 0;
  const fight = combat(
    {
      ...questCpuRuleOverlay('hard'),
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      questImmediateBlueContact: false,
      punchHitstop: 0,
      cpuShellChance: 0,
      cpuSidestepChance: 0,
      cpuCoverChance: 0,
    },
    () => {
      rolls += 1;
      return 0;
    }
  );
  assert.equal(rolls, 0);
  fight.arena.cpuThreats = 0;
  fight.arena.setCombatYaw(-90);
  assert.equal(fight.arena.attack('punch'), true);
  let dashed = false;
  for (let i = 0; i < 30; i++) {
    const before = rolls;
    fight.step();
    if (fight.arena.isDashing('red')) {
      dashed = true;
      assert.equal(rolls, before + 1);
      assert.equal(fight.arena.cpuAiState, 'reset');
      assert.ok(fight.arena.cpuStateUntil > fight.arena.clock);
      assert.equal(fight.arena.cpuReactiveDashRolled, true);
      assert.equal(fight.arena.cpuTelegraph, null);
      break;
    }
  }
  assert.equal(dashed, true);
  const frozen = rolls;
  fight.step(4);
  assert.equal(rolls, frozen);
  assert.equal(fight.arena.cpuReactiveDashRolled, true);
  assert.equal(fight.arena.cpuTelegraph, null);
});

test('controller rematch keeps the baked profile', () => {
  const fight = combat({ ...questCpuRuleOverlay('hard'), cpuEnabled: true });
  const rules = fight.arena.rules;
  fight.arena.phase = 'ended';
  assert.equal(fight.arena.rematch(), true);
  assert.equal(fight.arena.rules, rules);
  assert.equal(fight.arena.rules.cpuMaxSpeedRatio, 0.96);
  assert.equal(fight.arena.rules.cpuReactiveDashChance, 0.35);
});

test('solo bakes difficulty on the next match, and an override or tutorial still wins', () => {
  let stored = null;
  const pref = {
    read: () => 'view-relative',
    write() {},
    readCpuDifficulty: () => stored,
    writeCpuDifficulty(value) {
      stored = value;
    },
  };
  const session = createQuestArenaSession(fakeClock(), undefined, undefined, undefined, pref);
  assert.equal(session.getSettings().cpuDifficulty, 'easy');
  session.updateSettings({ cpuDifficulty: 'hard' });
  assert.equal(stored, 'hard');
  assert.equal(session.solo(), true);
  const match = session.getMatch();
  assert.equal(match.round.rules.cpuMaxSpeedRatio, 0.96);
  assert.equal(match.round.rules.cpuReactiveDashChance, 0.35);
  assert.equal(match.round.rules.cpuTelegraphPunchWindow, 0.42);
  session.updateSettings({ cpuDifficulty: 'easy' });
  assert.equal(stored, 'easy');
  assert.equal(session.getMatch(), match);
  assert.equal(match.round.rules.cpuMaxSpeedRatio, 0.96);
  assert.equal(session.back(), 'menu');
  assert.equal(session.solo(), true);
  const next = session.getMatch();
  assert.notEqual(next, match);
  assert.equal(next.round.rules.cpuMaxSpeedRatio, 0.78);
  assert.equal(next.round.rules.cpuTelegraphPunchWindow, 0.48);
  assert.equal(next.round.rules.cpuDashOnRetreat, 0);
  assert.equal(next.round.rules.cpuReactiveDashChance, 0);
  session.dispose();

  const reopened = createQuestArenaSession(fakeClock(), undefined, undefined, undefined, pref);
  assert.equal(reopened.getSettings().cpuDifficulty, 'easy');
  reopened.dispose();

  const garbage = createQuestArenaSession(fakeClock(), undefined, undefined, undefined, {
    read: () => 'view-relative',
    write() {},
    readCpuDifficulty: () => 'nightmare',
    writeCpuDifficulty(value) {
      stored = value;
    },
  });
  assert.equal(garbage.getSettings().cpuDifficulty, 'easy');
  garbage.updateSettings({ cpuDifficulty: 'ultra' });
  assert.equal(garbage.getSettings().cpuDifficulty, 'easy');
  assert.equal(stored, 'easy');
  garbage.dispose();

  const missing = createQuestArenaSession(fakeClock());
  assert.equal(missing.getSettings().cpuDifficulty, 'easy');
  missing.dispose();

  const thrown = createQuestArenaSession(fakeClock(), undefined, undefined, undefined, {
    read: () => 'view-relative',
    write() {},
    readCpuDifficulty() {
      throw new Error('corrupt');
    },
    writeCpuDifficulty() {},
  });
  assert.equal(thrown.getSettings().cpuDifficulty, 'easy');
  thrown.dispose();

  const overridden = createQuestArenaSession(fakeClock(), undefined, {
    cpuEnabled: false,
    cpuMaxSpeedRatio: 0.5,
  });
  overridden.updateSettings({ cpuDifficulty: 'hard' });
  assert.equal(overridden.solo(), true);
  assert.equal(overridden.getMatch().round.rules.cpuEnabled, false);
  assert.equal(overridden.getMatch().round.rules.cpuMaxSpeedRatio, 0.5);
  assert.equal(overridden.getMatch().round.rules.cpuReactiveDashChance, 0.35);
  overridden.dispose();

  const tutorial = createQuestArenaSession(fakeClock(), undefined, undefined, undefined, pref);
  tutorial.updateSettings({ cpuDifficulty: 'hard' });
  assert.equal(tutorial.tutorial(), true);
  const tutorialRules = tutorial.getMatch().round.rules;
  assert.equal(tutorialRules.cpuEnabled, false);
  assert.equal(tutorialRules.punchDamage, 6);
  assert.equal(tutorialRules.uppercutDamage, 10);
  assert.equal(tutorialRules.cpuMaxSpeedRatio, QUEST_TUNING.cpu.maxSpeedRatio);
  assert.equal(tutorialRules.cpuDashOnRetreat, undefined);
  tutorial.dispose();
});

test('options show Easy, Normal, and Hard inside the locked card, with Indicators last', () => {
  const standing = buildQuestOptionsPanel({ posture: 'standing' });
  assert.equal(standing.widthPx, QUEST_OPTIONS_TEXTURE.widthPx);
  assert.equal(standing.heightPx, QUEST_OPTIONS_TEXTURE.heightPx);
  assert.equal(QUEST_OPTIONS_TEXTURE.widthPx, 960);
  assert.equal(QUEST_OPTIONS_TEXTURE.heightPx, 640);
  assert.deepEqual(
    standing.buttons.map((button) => button.action),
    [
      'posture',
      'rounds-1',
      'rounds-3',
      'rounds-5',
      'cpu-easy',
      'cpu-normal',
      'cpu-hard',
      'fight-indicators',
    ]
  );
  assert.equal(standing.buttons.at(-1).label, 'Indicators: Off');
  assert.equal(readQuestOptionFields(null).cpuDifficulty, 'easy');
  const cpuLabel = standing.ops.find((op) => op.op === 'text' && op.text === 'CPU');
  assert.ok(cpuLabel);
  for (const button of standing.buttons) {
    assert.ok(button.x >= 0 && button.y >= 0);
    assert.ok(button.x + button.width <= 960);
    assert.ok(button.y + button.height <= 640);
  }
  for (let index = 0; index < standing.buttons.length; index++) {
    for (let other = index + 1; other < standing.buttons.length; other++) {
      assert.equal(rectanglesOverlap(standing.buttons[index], standing.buttons[other]), false);
    }
    assert.equal(
      rectanglesOverlap(
        { x: cpuLabel.x, y: cpuLabel.y, width: cpuLabel.maxWidth, height: cpuLabel.size },
        standing.buttons[index]
      ),
      false
    );
  }
  const easy = standing.buttons.find((button) => button.action === 'cpu-easy');
  assert.equal(
    standing.ops.find((op) => op.op === 'roundRect' && op.x === easy.x && op.y === easy.y).color,
    '#075985'
  );
  const hard = standing.buttons.find((button) => button.action === 'cpu-hard');
  assert.equal(
    standing.ops.find((op) => op.op === 'roundRect' && op.x === hard.x && op.y === hard.y).color,
    '#1e293b'
  );
  const selected = buildQuestOptionsPanel({
    settings: { ...DEFAULT_QUEST_SETTINGS, cpuDifficulty: 'hard' },
  });
  const hardSelected = selected.buttons.find((button) => button.action === 'cpu-hard');
  assert.equal(
    selected.ops.find(
      (op) => op.op === 'roundRect' && op.x === hardSelected.x && op.y === hardSelected.y
    ).color,
    '#075985'
  );
  assert.equal(questOptionsHit(0, 0, { settings: DEFAULT_QUEST_SETTINGS }) !== 'cpu-hard', true);
  const frameButtons = questOptionsButtons({ settings: DEFAULT_QUEST_SETTINGS });
  assert.equal(frameButtons.at(-1).action, 'fight-indicators');

  const pause = questMenuButtons('settings', { settings: DEFAULT_QUEST_SETTINGS });
  assert.equal(pause.length, 7);
  assert.equal(
    pause.some((button) => String(button.action).startsWith('cpu-')),
    false
  );
});

const { simulateQuestFight, runDifficulty } = require('./support/quest-cpu-sim.cjs');

test('easy keeps the measured Quest immediate-contact baseline', () => {
  const easy = questCpuRuleOverlay('easy');
  for (const key of [
    'cpuShellChance',
    'cpuSidestepChance',
    'cpuCounterChance',
    'cpuComboChance',
    'cpuArmorCounter',
    'cpuStunChainMax',
  ]) {
    assert.equal(easy[key], undefined);
  }
  const aggressive = runDifficulty('easy', { seeds: 12, style: 'aggressive' });
  assert.equal(aggressive.seconds, 8.94);
  assert.equal(aggressive.damageTaken, 0);
  assert.equal(aggressive.playerBlocked, 0);
  assert.equal(aggressive.cpuAttacks, 0);
  assert.equal(aggressive.cpuHits, 0);
  assert.equal(aggressive.cpuHops, 0);
  assert.equal(aggressive.cpuDashes, 0);
  assert.equal(aggressive.cpuGuardRaises, 0);
  assert.equal(aggressive.playerWins, 12);
  assert.equal(aggressive.cpuWins, 0);
  assert.equal(aggressive.timeouts, 0);
  const defensive = runDifficulty('easy', { seeds: 12, style: 'defensive' });
  assert.equal(defensive.seconds, 9.52);
  assert.equal(defensive.damageTaken, 0);
  assert.equal(defensive.playerBlocked, 0);
  assert.equal(defensive.cpuAttacks, 0);
  assert.equal(defensive.cpuHops, 0);
  assert.equal(defensive.playerWins, 12);
  const plain = simulateQuestFight({ difficulty: 'easy', seed: 1, style: 'aggressive' });
  const explicit = simulateQuestFight({
    difficulty: 'easy',
    seed: 1,
    style: 'aggressive',
    rules: { cpuShellChance: 0, cpuSidestepChance: 0, cpuCounterChance: 0 },
  });
  assert.deepEqual(explicit, plain);
});

test('normal and hard differ from easy under Quest immediate contact', () => {
  const styles = ['aggressive', 'defensive'];
  const runs = {};
  for (const style of styles) {
    runs[style] = {
      easy: runDifficulty('easy', { seeds: 12, style }),
      normal: runDifficulty('normal', { seeds: 12, style }),
      hard: runDifficulty('hard', { seeds: 12, style }),
    };
  }
  for (const style of styles) {
    const easy = runs[style].easy;
    const normal = runs[style].normal;
    const hard = runs[style].hard;
    assert.equal(easy.playerBlocked, 0);
    assert.equal(easy.cpuHops + easy.cpuDashes, 0);
    assert.equal(easy.cpuAttacks, 0);
    assert.equal(easy.damageTaken, 0);
    assert.ok(normal.playerBlocked >= 5, `${style} normal blocks ${normal.playerBlocked}`);
    assert.ok(hard.playerBlocked >= 5, `${style} hard blocks ${hard.playerBlocked}`);
    assert.ok(normal.cpuHops + normal.cpuDashes >= 3);
    assert.ok(hard.cpuHops + hard.cpuDashes >= normal.cpuHops + normal.cpuDashes);
    assert.ok(normal.cpuAttacks >= 1);
    assert.ok(hard.cpuAttacks > normal.cpuAttacks, `${style} attacks ${hard.cpuAttacks} vs ${normal.cpuAttacks}`);
    assert.ok(normal.damageTaken >= 8);
    assert.ok(hard.damageTaken >= 8);
    assert.equal(normal.timeouts, 0);
    assert.equal(hard.timeouts, 0);
    assert.equal(normal.playerWins, 12);
    assert.equal(hard.playerWins, 12);
    assert.ok(normal.seconds > easy.seconds);
    assert.ok(hard.seconds > easy.seconds);
  }
  assert.ok(runs.aggressive.hard.playerBlocked >= runs.aggressive.normal.playerBlocked);
  assert.ok(runs.defensive.hard.damageTaken > runs.defensive.normal.damageTaken);
  assert.ok(runs.defensive.hard.cpuAttacks > runs.defensive.normal.cpuAttacks + 0.5);
});

test('a style shell blocks a Quest immediate punch and a stuck shell still breaks', () => {
  const fight = combat(
    {
      ...questCpuRuleOverlay('normal'),
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      cpuSidestepChance: 0,
      punchHitstop: 0,
      blockHitstop: 0,
      questImmediateBlueContact: true,
    },
    () => 0
  );
  fight.arena.cpuShellRollAt = 0;
  let holding = false;
  for (let i = 0; i < 120 && !holding; i++) {
    fight.step();
    holding = fight.snapshot().red.guardState === 'holding';
  }
  assert.equal(holding, true);
  assert.equal(fight.arena.attack('punch'), true);
  fight.step();
  assert.equal(fight.snapshot().red.impact?.outcome, 'blocked');

  const stuck = combat(
    {
      ...questCpuRuleOverlay('hard'),
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      cpuCounterChance: 0,
      cpuShellSeconds: 5,
      punchHitstop: 0,
      blockHitstop: 0,
      questImmediateBlueContact: true,
    },
    () => 0
  );
  let raised = false;
  for (let i = 0; i < 120 && !raised; i++) {
    stuck.step();
    raised = stuck.snapshot().red.guardState === 'holding';
  }
  assert.equal(raised, true);
  for (let punch = 0; punch < 4; punch++) {
    for (let i = 0; i < 90 && stuck.arena.fighters.blue.attack; i++) stuck.step();
    assert.equal(stuck.arena.attack('punch'), true);
    stuck.step();
    assert.equal(stuck.snapshot().red.impact?.outcome, punch < 3 ? 'blocked' : 'guard-break');
  }
});

test('a queued counter keeps a readable tell and a punch cancels it', () => {
  const fight = combat(
    {
      ...questCpuRuleOverlay('normal'),
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      cpuSidestepChance: 0,
      punchHitstop: 0,
      blockHitstop: 0,
      questImmediateBlueContact: true,
    },
    () => 0
  );
  fight.arena.cpuShellRollAt = 999;
  fight.arena.cpuCounterQueued = true;
  fight.arena.fighters.red.hyperArmorUntil = 10;
  fight.step();
  const telegraph = fight.arena.cpuTelegraph;
  assert.ok(telegraph);
  assert.ok(telegraph.until - fight.arena.clock >= 0.22);
  assert.equal(fight.arena.fighters.red.mode, 'idle');
  fight.arena.fighters.red.hyperArmorUntil = 0;
  assert.equal(fight.arena.attack('punch'), true);
  fight.step();
  assert.equal(fight.arena.cpuTelegraph, null);
  assert.equal(fight.snapshot().red.impact?.outcome, 'hit');
});

function styleFight(difficulty) {
  return combat(
    {
      ...questCpuRuleOverlay(difficulty),
      cpuEnabled: true,
      cpuFirstDelay: 10,
      cpuRequireFov: false,
      cpuSidestepChance: 0,
      punchHitstop: 0,
      blockHitstop: 0,
      questImmediateBlueContact: true,
    },
    () => 0
  );
}

test('a shell ends in a real punch when the player only walks in or holds block', () => {
  for (const difficulty of ['normal', 'hard']) {
    const walker = styleFight(difficulty);
    let sawTell = false;
    let sawPunch = false;
    for (let i = 0; i < 800 && walker.arena.fighters.blue.health === 100; i++) {
      walker.step();
      if (walker.arena.cpuTelegraph) sawTell = true;
      if (walker.arena.fighters.red.attack?.kind === 'punch') sawPunch = true;
    }
    assert.equal(sawTell, true, difficulty);
    assert.equal(sawPunch, true, difficulty);
    assert.equal(walker.arena.fighters.blue.health < 100, true, difficulty);
    const dropped = walker.arena
      .getAttackOutcomes()
      .filter((outcome) => outcome.fighter === 'red' && outcome.dropReason === 'buffer-full');
    assert.equal(dropped.length, 0, difficulty);

    const blocker = styleFight(difficulty);
    assert.equal(blocker.arena.command('block-down', 'blue'), true);
    let blockedPunch = false;
    for (let i = 0; i < 800 && !blockedPunch; i++) {
      blocker.step();
      const impact = blocker.snapshot().blue.impact;
      if (impact?.kind === 'punch' && impact.outcome === 'blocked') blockedPunch = true;
    }
    assert.equal(blockedPunch, true, difficulty);
    const fakeTells = blocker.arena
      .getAttackOutcomes()
      .filter((outcome) => outcome.fighter === 'red' && outcome.dropReason === 'buffer-full');
    assert.equal(fakeTells.length, 0, difficulty);
  }
});
