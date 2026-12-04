const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  ArenaController,
  ARENA_RULES,
} = require('../src/features/arena-fighter/arena-controller.ts');
const { QUEST_ARENA_RULES } = require('../src/features/quest-vr/quest-arena-session.ts');
const { distance } = require('../src/features/arena-fighter/arena-combat-motion.ts');

function boot(rules = {}, random = () => 0.99) {
  const c = new ArenaController(
    {
      ...QUEST_ARENA_RULES,
      cpuEnabled: true,
      punchHitstop: 0,
      uppercutHitstop: 0,
      blockHitstop: 0,
      cpuFirstDelay: 0,
      cpuRequireFov: false,
      cpuFeintChance: 0,
      cpuRetreatChance: 0,
      cpuGuardChance: 0,
      cpuPauseChance: 0,
      ...rules,
    },
    random
  );
  const token = c.attachSession(1);
  c.setLandscape(true);
  c.setVirtualReady(token, true);
  for (const asset of ['arena', 'blue', 'red']) {
    c.assetLoaded(token, c.getSnapshot().placementVersion, asset);
  }
  assert.equal(c.ready(), true);
  return { c, token };
}

test('quest cpu closes into the hold band inside punch reach', () => {
  const { c, token } = boot({ spawn: 0.11 });
  const band = QUEST_ARENA_RULES.cpuPreferredRange + QUEST_ARENA_RULES.cpuHoldRangeTolerance;
  let telegraphDistance = null;
  for (let i = 0; i < 900 && telegraphDistance === null; i++) {
    if (c.cpuAiState === 'approach') {
      c.redLocoCandidate = 'WalkForward';
      c.redLocoCandidateSeconds = 0.4;
    }
    c.tick(token, 1 / 60);
    if (c.cpuAiState === 'telegraph') {
      assert.equal(c.redLocoCandidate, null);
      assert.equal(c.redLocoCandidateSeconds, 0);
      telegraphDistance = distance(c.fighters.red, c.fighters.blue);
    }
  }
  assert.ok(telegraphDistance !== null, 'cpu should telegraph after closing');
  assert.ok(
    telegraphDistance <= QUEST_ARENA_RULES.reach + 0.004,
    `telegraph distance ${telegraphDistance} outside reach`
  );

  const blue = c.fighters.blue;
  c.fighters.red.x = blue.x + 0.115;
  c.fighters.red.z = blue.z;
  c.fighters.red.mode = 'idle';
  c.fighters.red.attack = null;
  c.cpuTelegraph = null;
  c.cpuAiState = 'hold-range';
  c.cpuStateUntil = c.clock + 5;
  let minD = Infinity;
  for (let i = 0; i < 180; i++) {
    c.tick(token, 1 / 60);
    minD = Math.min(minD, distance(c.fighters.red, c.fighters.blue));
  }
  assert.ok(minD <= band + 0.004, `closed to ${minD}, hold band ${band}`);
  assert.ok(minD <= QUEST_ARENA_RULES.reach, `still outside reach at ${minD}`);
  assert.ok(minD >= QUEST_ARENA_RULES.cpuMinimumRange - 0.004, `overshot minimum at ${minD}`);
  c.dispose();
});

test('hold-range retreats when inside the minimum gap', () => {
  const { c, token } = boot({ separation: 0.05, spawn: 0.08 });
  const blue = c.fighters.blue;
  c.fighters.red.x = blue.x + 0.07;
  c.fighters.red.z = blue.z;
  c.fighters.red.mode = 'idle';
  c.fighters.red.attack = null;
  c.cpuAiState = 'hold-range';
  c.cpuStateUntil = c.clock + 5;
  let maxD = 0;
  for (let i = 0; i < 180; i++) {
    c.tick(token, 1 / 60);
    maxD = Math.max(maxD, distance(c.fighters.red, c.fighters.blue));
  }
  assert.ok(maxD >= QUEST_ARENA_RULES.cpuMinimumRange - 0.004, `retreated only to ${maxD}`);
  c.dispose();
});

test('quest visual attacks use _Q clips while phone rules stay on stock names', () => {
  assert.equal(Object.hasOwn(ARENA_RULES, 'questAttackClipSuffix'), false);
  assert.equal(Object.hasOwn(ARENA_RULES, 'uppercutContactPadding'), false);
  const phone = boot(
    {
      cpuEnabled: false,
      questAttackClipSuffix: undefined,
      uppercutContactPadding: undefined,
      spawn: 0.04,
      separation: ARENA_RULES.separation,
      reach: ARENA_RULES.reach,
      combatFeelEnabled: false,
      cpuStateMachineEnabled: false,
    },
    () => 0
  );
  assert.equal(phone.c.attack('punch'), true);
  assert.equal(phone.c.getSnapshot().blue.clip, 'Combo_PunchL');
  assert.equal(phone.c.questAttackClipSuffix, undefined);
  assert.equal(phone.c.uppercutContactPadding, 0);
  phone.c.dispose();

  const quest = boot({ cpuEnabled: false, spawn: QUEST_ARENA_RULES.separation / 2 }, () => 0);
  assert.equal(quest.c.attack('punch'), true);
  assert.equal(quest.c.getSnapshot().blue.clip, 'Combo_PunchL_Q');
  for (let i = 0; i < 40; i++) quest.c.tick(quest.token, 0.02);
  const afterPunch = quest.c.getSnapshot().red.health;
  assert.ok(afterPunch < 100, 'stock punch sweep connects at quest separation');
  quest.c.fighters.blue.punchProgress = ARENA_RULES.punchStringLength;
  quest.c.fighters.blue.uppercutWindowUntil = quest.c.clock + 2;
  assert.equal(quest.c.attack('uppercut'), true);
  assert.equal(quest.c.getSnapshot().blue.clip, 'Combo_UppercutL_Q');
  for (let i = 0; i < 50; i++) quest.c.tick(quest.token, 0.02);
  assert.ok(
    quest.c.getSnapshot().red.health < afterPunch,
    'uppercut connects with _Q samples or the stock fallback'
  );
  quest.c.dispose();
});
