/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  ArenaController,
  ARENA_RULES,
} = require('../src/features/arena-fighter/arena-controller.ts');
const {
  DEFAULT_QUEST_SETTINGS,
  QUEST_TUNING,
  normalizeQuestFightIndicators,
  normalizeQuestMatchRounds,
} = require('../src/features/quest-vr/quest-tuning.ts');

const UNIFIED = {
  staminaUnifiedEnabled: true,
  dashEnabled: true,
  dashStaminaCost: QUEST_TUNING.stamina.blockAndDashCost,
  guardRegenDelay: QUEST_TUNING.stamina.regenDelaySeconds,
};

function harness(rules = {}) {
  const c = new ArenaController(
    {
      cpuEnabled: false,
      spawn: 0.04,
      punchHitstop: 0,
      uppercutHitstop: 0,
      blockHitstop: 0,
      ...rules,
    },
    () => 0
  );
  const token = c.attachSession(1);
  c.setLandscape(true);
  c.setTracking(token, true);
  c.setPlacement(token, true);
  for (const a of ['arena', 'blue', 'red'])
    c.assetLoaded(token, c.getSnapshot().placementVersion, a);
  const step = (s) => {
    while (s > 1e-8) {
      const dt = Math.min(s, 1 / 60);
      c.tick(token, dt);
      s -= dt;
    }
  };
  step(0.5);
  assert.equal(c.ready(), true);
  return {
    c,
    token,
    step,
    s: () => c.getSnapshot(),
    cmd: (kind, id = 'blue') => c.command(kind, id),
  };
}

function near(actual, expected, tolerance = 1e-6) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} != ${expected} (tol=${tolerance})`
  );
}

test('Phone AR ARENA_RULES keep unified stamina off and original drain/dash defaults', () => {
  assert.equal(ARENA_RULES.staminaUnifiedEnabled, false);
  assert.equal(ARENA_RULES.guardDrain, 15);
  assert.equal(ARENA_RULES.guardPunchCost, 30);
  assert.equal(ARENA_RULES.guardRegen, 35);
  assert.equal(ARENA_RULES.guardRegenDelay, 0.6);
  assert.equal(ARENA_RULES.guardMinimum, 25);
  assert.equal(ARENA_RULES.dashEnabled, false);
  assert.equal(ARENA_RULES.dashStaminaCost, 0);
  assert.equal(ARENA_RULES.cpuEnabled, true);
});

test('Phone AR still drains stamina while holding block and rejects sub-minimum raises', () => {
  const h = harness();
  assert.equal(h.s().blue.staminaExhausted, false);
  h.cmd('block-down');
  h.step(1);
  near(h.c.fighters.blue.guardStamina, 85);
  h.cmd('block-up');
  h.step(0.59);
  near(h.c.fighters.blue.guardStamina, 85);
  h.step(0.11);
  near(h.c.fighters.blue.guardStamina, 88.5);
  h.c.fighters.blue.guardStamina = 24;
  assert.equal(h.cmd('block-down'), false);
});

test('unified stamina does not drain while holding block even if guardDrain remains 15', () => {
  const h = harness({ ...UNIFIED, guardDrain: 15 });
  h.cmd('block-down');
  h.step(0.1);
  assert.equal(h.s().blue.guardState, 'holding');
  const heldAt = h.c.fighters.blue.guardRegenAt;
  h.step(1.5);
  near(h.c.fighters.blue.guardStamina, 100);
  assert.equal(h.s().blue.guardStamina, 100);
  assert.equal(h.c.fighters.blue.guardRegenAt, heldAt);
  assert.equal(h.s().blue.staminaExhausted, false);
});

test('unified blocked punch and dash both cost 30 and start the same 3.0s recharge delay', () => {
  const blocked = harness(UNIFIED);
  blocked.cmd('block-down');
  blocked.step(0.1);
  blocked.cmd('punch', 'red');
  blocked.step(0.3);
  assert.equal(blocked.s().blue.impact.outcome, 'blocked');
  assert.equal(blocked.s().blue.health, 100);
  near(blocked.c.fighters.blue.guardStamina, 70);
  assert.equal(blocked.s().blue.guardStamina, 70);
  const blockRegenAt = blocked.c.fighters.blue.guardRegenAt;
  near(blockRegenAt, blocked.c.clock + 3, 1 / 60 + 1e-6);

  const dashed = harness(UNIFIED);
  assert.equal(dashed.c.dash({ advance: -1, strafe: 0 }), true);
  near(dashed.c.fighters.blue.guardStamina, 70);
  assert.equal(dashed.s().blue.guardStamina, 70);
  const dashRegenAt = dashed.c.fighters.blue.guardRegenAt;
  near(dashRegenAt, dashed.c.clock + 3, 1e-9);
  dashed.step(0.5);
  near(dashed.c.fighters.blue.guardStamina, 70);
});

test('unified recharge waits 3.0s after spending and then regenerates at 35/s even while holding guard', () => {
  const h = harness(UNIFIED);
  assert.equal(h.c.dash({ advance: -1, strafe: 0 }), true);
  near(h.c.fighters.blue.guardStamina, 70);
  h.step(0.5);
  h.cmd('block-down');
  h.step(0.1);
  assert.equal(h.s().blue.guardState, 'holding');
  h.step(2.4);
  near(h.c.fighters.blue.guardStamina, 70);
  h.step(0.2);
  assert.ok(h.c.fighters.blue.guardStamina > 70);
  h.step(0.2);
  near(h.c.fighters.blue.guardStamina, 70 + 35 * 0.4, 1);
  assert.equal(h.s().blue.guardHeld, true);
});

test('raising, lowering, and unblocked hits do not reset the unified recharge timer', () => {
  const h = harness(UNIFIED);
  assert.equal(h.cmd('block-down'), true);
  h.step(0.1);
  assert.equal(h.cmd('punch', 'red'), true);
  h.step(0.3);
  assert.equal(h.s().blue.impact.outcome, 'blocked');
  near(h.c.fighters.blue.guardStamina, 70);
  const regenAt = h.c.fighters.blue.guardRegenAt;
  h.cmd('block-up');
  h.step(0.15);
  assert.equal(h.s().blue.guardHeld, false);
  assert.equal(h.c.fighters.blue.guardRegenAt, regenAt);
  assert.equal(h.cmd('block-down'), true);
  h.step(0.1);
  assert.equal(h.s().blue.guardHeld, true);
  assert.equal(h.c.fighters.blue.guardRegenAt, regenAt);
  h.cmd('block-up');
  h.step(0.15);
  assert.equal(h.cmd('punch', 'red'), true);
  h.step(0.3);
  assert.equal(h.s().blue.impact.outcome, 'hit');
  assert.ok(h.s().blue.health < 100);
  assert.equal(h.c.fighters.blue.guardRegenAt, regenAt);
  const remaining = regenAt - h.c.clock;
  assert.ok(remaining > 0);
  h.step(Math.max(0, remaining - 1 / 60));
  near(h.c.fighters.blue.guardStamina, 70, 0.05);
  h.step(0.25);
  assert.ok(h.c.fighters.blue.guardStamina > 70.5);
});

test('unblocked Quest combat-feel hits also leave the unified recharge timer alone', () => {
  const h = harness({ ...UNIFIED, combatFeelEnabled: true });
  assert.equal(h.cmd('block-down'), true);
  h.step(0.1);
  assert.equal(h.cmd('punch', 'red'), true);
  h.step(0.3);
  assert.equal(h.s().blue.impact.outcome, 'blocked');
  const regenAt = h.c.fighters.blue.guardRegenAt;
  h.cmd('block-up');
  h.step(0.5);
  assert.equal(h.cmd('punch', 'red'), true);
  h.step(0.3);
  assert.equal(h.s().blue.impact.outcome, 'hit');
  assert.equal(h.c.fighters.blue.guardRegenAt, regenAt);
});

test('unified stamina at 0 exhausts block and dash until the bar refills to 100', () => {
  const h = harness(UNIFIED);
  h.c.fighters.blue.guardStamina = 30;
  assert.equal(h.c.dash({ advance: -1, strafe: 0 }), true);
  near(h.c.fighters.blue.guardStamina, 0);
  assert.equal(h.c.fighters.blue.staminaExhausted, true);
  assert.equal(h.s().blue.staminaExhausted, true);
  assert.equal(h.c.getQuestCombatTelemetry().blueStaminaExhausted, true);
  h.step(0.5);
  assert.equal(h.c.dash({ advance: -1, strafe: 0 }), false);
  assert.equal(h.cmd('block-down'), false);
  assert.equal(h.s().blue.canBlock, false);
  h.step(2.5);
  near(h.c.fighters.blue.guardStamina, 0, 0.6);
  assert.equal(h.c.fighters.blue.staminaExhausted, true);
  h.step(1);
  assert.ok(h.c.fighters.blue.guardStamina > 20);
  assert.ok(h.c.fighters.blue.guardStamina < 100);
  assert.equal(h.c.fighters.blue.staminaExhausted, true);
  assert.equal(h.cmd('block-down'), false);
  assert.equal(h.c.dash({ advance: -1, strafe: 0 }), false);
  h.step(3);
  near(h.c.fighters.blue.guardStamina, 100);
  assert.equal(h.c.fighters.blue.staminaExhausted, false);
  assert.equal(h.s().blue.staminaExhausted, false);
  assert.equal(h.cmd('block-down'), true);
  h.cmd('block-up');
  h.step(0.2);
  assert.equal(h.c.dash({ advance: -1, strafe: 0 }), true);
});

test('unified mode allows any stamina above epsilon until exhaustion, ignoring guardMinimum', () => {
  const h = harness(UNIFIED);
  h.c.fighters.blue.guardStamina = 10;
  assert.equal(h.cmd('block-down'), true);
  h.cmd('block-up');
  h.step(0.2);
  assert.equal(h.c.dash({ advance: -1, strafe: 0 }), true);
  near(h.c.fighters.blue.guardStamina, 0);
  assert.equal(h.c.fighters.blue.staminaExhausted, true);
});

test('CPU uses the same unified stamina costs, hold-drain exemption, and telemetry', () => {
  const h = harness({ ...UNIFIED, cpuEnabled: true, cpuFirstDelay: 10 });
  h.c.cpuThreats = 2;
  h.cmd('punch');
  h.step(0.15);
  assert.equal(h.s().red.guardHeld, false);
  h.step(0.05);
  assert.equal(h.s().red.guardState, 'raising');
  h.step(0.1);
  assert.equal(h.s().red.health, 100);
  assert.equal(h.s().red.impact.outcome, 'blocked');
  near(h.c.fighters.red.guardStamina, 70);
  assert.equal(h.s().red.guardStamina, 70);
  const tel = h.c.getQuestCombatTelemetry();
  assert.equal(tel.redGuardStamina, 70);
  assert.equal(tel.redStaminaExhausted, false);
  const regenAt = h.c.fighters.red.guardRegenAt;
  h.step(0.4);
  near(h.c.fighters.red.guardStamina, 70);
  assert.equal(h.c.fighters.red.guardRegenAt, regenAt);
});

test('tutorial helpers freeze CPU, floor health, restore sparring, and grant an uppercut', () => {
  const h = harness({ cpuEnabled: true, cpuFirstDelay: 0 });
  h.c.setCpuEnabled(false);
  assert.equal(h.c.cpuAttackAt, null);
  assert.equal(h.c.cpuTelegraph, null);
  assert.equal(h.c.cpuLockedAttackYaw, null);
  const blueHealth = h.s().blue.health;
  h.step(1.5);
  assert.equal(h.s().blue.health, blueHealth);

  h.cmd('block-down', 'red');
  h.step(0.1);
  assert.equal(h.s().red.guardHeld, true);
  h.c.setCpuEnabled(false);
  assert.equal(h.s().red.guardHeld, false);

  h.c.setTutorialFloorHealth(40);
  for (let i = 0; i < 40 && h.s().red.health > 40; i++) {
    h.cmd('punch');
    h.step(0.65);
  }
  assert.equal(h.s().red.health, 40);
  assert.equal(h.s().phase, 'fighting');

  h.step(0.5);
  h.c.fighters.blue.guardStamina = 12;
  h.c.fighters.blue.staminaExhausted = true;
  h.c.fighters.blue.guardNeedsRelease = true;
  h.c.grantUppercutOpening('blue', 2);
  assert.equal(h.s().blue.uppercutReady, true);
  assert.equal(h.s().blue.punchProgress, 3);
  assert.equal(h.s().blue.canUppercut, true);

  h.c.resetFightersForSparring();
  assert.equal(h.s().blue.health, 100);
  assert.equal(h.s().red.health, 100);
  assert.equal(h.s().blue.guardStamina, 100);
  assert.equal(h.s().red.guardStamina, 100);
  assert.equal(h.s().blue.staminaExhausted, false);
  assert.equal(h.s().blue.uppercutReady, false);
  assert.equal(h.c.fighters.blue.guardNeedsRelease, false);
  assert.equal(h.c.fighters.blue.guardRegenAt, 0);
  assert.equal(h.c.fighters.blue.poise, ARENA_RULES.poiseMax);
  h.step(1);
  h.c.fighters.red.health = 8;
  for (let i = 0; i < 8 && h.s().red.health > 0; i++) {
    h.cmd('punch');
    h.step(0.65);
  }
  assert.equal(h.s().red.health, 0);
  h.step(8);
  assert.equal(h.s().phase, 'ended');
});

test('Quest settings normalize rounds and fight indicators and expose HUD/stamina tuning', () => {
  assert.equal(normalizeQuestMatchRounds(1), 1);
  assert.equal(normalizeQuestMatchRounds(3), 3);
  assert.equal(normalizeQuestMatchRounds(5), 5);
  assert.equal(normalizeQuestMatchRounds('1'), 1);
  assert.equal(normalizeQuestMatchRounds('3'), 3);
  assert.equal(normalizeQuestMatchRounds('5'), 5);
  assert.equal(normalizeQuestMatchRounds(2), 3);
  assert.equal(normalizeQuestMatchRounds('4'), 3);
  assert.equal(normalizeQuestMatchRounds(null), 3);
  assert.equal(normalizeQuestMatchRounds(undefined), 3);

  assert.equal(normalizeQuestFightIndicators(true), true);
  assert.equal(normalizeQuestFightIndicators('true'), true);
  assert.equal(normalizeQuestFightIndicators(1), true);
  assert.equal(normalizeQuestFightIndicators('1'), true);
  assert.equal(normalizeQuestFightIndicators(false), false);
  assert.equal(normalizeQuestFightIndicators('false'), false);
  assert.equal(normalizeQuestFightIndicators(0), false);
  assert.equal(normalizeQuestFightIndicators('0'), false);
  assert.equal(normalizeQuestFightIndicators(null), false);

  assert.equal(DEFAULT_QUEST_SETTINGS.rounds, 3);
  assert.equal(DEFAULT_QUEST_SETTINGS.fightIndicatorsEnabled, false);
  assert.deepEqual(QUEST_TUNING.hud.position, [0, 0.56, -1.8]);
  assert.equal(QUEST_TUNING.hud.pitchDeg, 16);
  assert.equal(QUEST_TUNING.hud.widthM, 1.44);
  assert.equal(QUEST_TUNING.hud.heightM, 0.234);
  assert.equal(QUEST_TUNING.stamina.blockAndDashCost, 30);
  assert.equal(QUEST_TUNING.stamina.regenDelaySeconds, 3);
  assert.equal(QUEST_TUNING.stamina.regenPerSecond, 35);
});

test('native QuestInput preferences persist match rounds and fight indicators', () => {
  const repo = path.join(__dirname, '..');
  const js = fs.readFileSync(path.join(repo, 'modules/quest-input/src/index.ts'), 'utf8');
  const kt = fs.readFileSync(
    path.join(
      repo,
      'modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt'
    ),
    'utf8'
  );
  assert.match(js, /readMatchRounds\?\(\): number \| null;/);
  assert.match(js, /writeMatchRounds\?\(rounds: 1 \| 3 \| 5\): boolean;/);
  assert.match(js, /readFightIndicators\?\(\): boolean \| null;/);
  assert.match(js, /writeFightIndicators\?\(enabled: boolean\): boolean;/);
  assert.match(js, /readCpuDifficulty\?\(\): string \| null;/);
  assert.match(js, /writeCpuDifficulty\?\(difficulty: 'easy' \| 'normal' \| 'hard'\): boolean;/);
  assert.match(kt, /Function\("readMatchRounds"\)/);
  assert.match(kt, /Function\("writeMatchRounds"\)/);
  assert.match(kt, /Function\("readFightIndicators"\)/);
  assert.match(kt, /Function\("writeFightIndicators"\)/);
  assert.match(kt, /Function\("readCpuDifficulty"\)/);
  assert.match(kt, /Function\("writeCpuDifficulty"\)/);
  assert.match(kt, /getString\("cpu_difficulty", "easy"\)/);
  assert.match(kt, /putString\("cpu_difficulty", difficulty\)/);
  assert.match(kt, /difficulty != "easy" && difficulty != "normal" && difficulty != "hard"/);
  assert.match(kt, /getSharedPreferences\("quest_preferences"/);
  assert.match(kt, /getInt\("match_rounds", 3\)/);
  assert.match(kt, /putInt\("match_rounds", rounds\)/);
  assert.match(kt, /getBoolean\("fight_indicators", false\)/);
  assert.match(kt, /putBoolean\("fight_indicators", enabled\)/);
  assert.match(kt, /rounds != 1 && rounds != 3 && rounds != 5/);
});
