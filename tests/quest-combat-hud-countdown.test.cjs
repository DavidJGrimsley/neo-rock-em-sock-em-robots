const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  QUEST_COMBAT_HUD_HEIGHT_M,
  buildQuestCombatHud,
  questAnnouncementText,
  questCombatHudCueViewPose,
  questCombatHudViewPose,
} = require('../src/features/quest-vr/quest-combat-hud.ts');
const {
  DEFAULT_QUEST_SETTINGS,
  QUEST_TUNING,
} = require('../src/features/quest-vr/quest-tuning.ts');

function hud(patch = {}) {
  return {
    stage: 'countdown',
    outcome: null,
    playerHealth: 80,
    playerMaxHealth: 100,
    playerMode: 'idle',
    playerGuardStamina: 100,
    playerGuardMaxStamina: 100,
    playerGuardState: 'ready',
    playerGuardHeld: false,
    playerPunchProgress: 0,
    playerUppercutReady: false,
    playerUppercutWindowRemaining: 0,
    opponentHealth: 80,
    opponentMaxHealth: 100,
    opponentGuardState: 'ready',
    opponentMode: 'idle',
    inPunchRange: true,
    inUppercutRange: true,
    evadeStatus: 'armed',
    evadeKind: null,
    evadeRemaining: 0,
    evadeCooldownRemaining: 0,
    incomingAttack: null,
    event: null,
    ...patch,
  };
}

function textOps(state) {
  const spec = buildQuestCombatHud(state);
  assert.ok(spec.ops.length <= 160);
  return spec.ops.filter((op) => op.op === 'text');
}

test('countdown lettering matches Round N, Ready, Fight! and 3-2-1', () => {
  const round = hud({
    announcement: { id: 'round', key: 'round1' },
    countdown: 3,
    roundNumber: 1,
    wins: { blue: 0, red: 0 },
    countdownActive: true,
  });
  assert.equal(questAnnouncementText(round), 'Round 1');
  const roundText = textOps(round).find((op) => op.text === 'Round 1');
  assert.ok(roundText);
  assert.ok(roundText.size > 30);
  assert.equal(
    textOps(round).some((op) => /GET READY/.test(op.text)),
    false
  );

  const ready = hud({ announcement: { id: 'ready', key: 'ready' }, countdownActive: true });
  assert.equal(questAnnouncementText(ready), 'Ready');
  const readyText = textOps(ready).find((op) => op.text === 'Ready!');
  assert.ok(readyText);
  assert.ok(readyText.size > 30);

  for (const numeral of [3, 2, 1]) {
    const counting = hud({ announcement: null, countdown: numeral });
    assert.equal(questAnnouncementText(counting), String(numeral));
    const numeralText = textOps(counting).find((op) => op.text === String(numeral));
    assert.ok(numeralText);
    assert.ok(numeralText.size >= 60);
  }
  assert.equal(questAnnouncementText(hud({ announcement: null, countdown: 0.4 })), '1');

  const fight = hud({
    stage: 'fighting',
    inPunchRange: true,
    announcement: { id: 'fight', key: 'fight' },
    countdown: 0,
  });
  assert.equal(questAnnouncementText(fight), 'Fight!');
  const fightText = textOps(fight).find((op) => op.text === 'Fight!');
  assert.ok(fightText);
  assert.ok(fightText.size > 30);
  assert.equal(
    textOps(fight).some((op) => /THROW PUNCHES/.test(op.text)),
    false
  );
});

test('missing announcement falls back to the generic countdown banner', () => {
  const absent = hud({ announcement: null, countdown: 0 });
  assert.equal(questAnnouncementText(absent), null);
  assert.ok(textOps(absent).some((op) => /GET READY/.test(op.text)));

  const result = hud({
    announcement: { id: 'result', key: 'result' },
    countdown: 0,
    wins: { blue: 1, red: 0 },
  });
  assert.equal(questAnnouncementText(result), null);
  assert.ok(textOps(result).some((op) => /GET READY/.test(op.text)));

  const numbered = hud({ announcement: null, countdown: 0, roundNumber: 4, countdownActive: true });
  assert.equal(questAnnouncementText(numbered), 'Round 4');
});

test('raised combat HUD pose keeps the fixed panel height', () => {
  assert.equal(DEFAULT_QUEST_SETTINGS.turnMode, 'smooth');
  assert.equal(DEFAULT_QUEST_SETTINGS.snapTurnAngleDeg, 30);
  assert.equal(DEFAULT_QUEST_SETTINGS.smoothTurnDegPerSec, 120);
  assert.equal(QUEST_COMBAT_HUD_HEIGHT_M, 0.72);
  const pose = questCombatHudViewPose();
  assert.deepEqual(pose.position, [...QUEST_TUNING.hud.position]);
  assert.deepEqual(pose.rotation, [QUEST_TUNING.hud.pitchDeg, 0, 0]);
  assert.equal(pose.widthM, QUEST_TUNING.hud.widthM);
  assert.equal(pose.heightM, QUEST_TUNING.hud.heightM);
  assert.equal(pose.pose[0], QUEST_TUNING.hud.position[0]);
  assert.equal(pose.pose[1], QUEST_TUNING.hud.position[1]);
  assert.equal(pose.pose[2], QUEST_TUNING.hud.position[2]);
});

test('Round Ready Fight artwork extends the HUD downward under the health bars', () => {
  const spec = buildQuestCombatHud(
    hud({
      announcement: { id: 'round', key: 'round1' },
      countdown: 3,
      roundNumber: 1,
      countdownActive: true,
    }),
    {},
    { cueUri: 'file:///round-1.png', cueAspect: 333 / 106 }
  );
  assert.equal(spec.widthPx, 1280);
  assert.equal(spec.heightPx, 960);
  assert.equal(spec.heightM, 0.72);
  assert.equal(spec.expanded, true);
  assert.equal(spec.widthM, QUEST_TUNING.hud.widthM);
  assert.equal(
    spec.ops.some((op) => op.op === 'text' && op.text === 'Round 1'),
    false
  );
  const image = spec.ops.find((op) => op.op === 'image');
  assert.ok(image);
  assert.equal(image.uri, 'file:///round-1.png');
  assert.ok(image.y >= 360);
  const panel = spec.ops.find((op) => op.op === 'roundRect' || op.op === 'rect');
  assert.ok(panel);
  assert.equal(panel.height, 360);

  const base = questCombatHudViewPose();
  const cue = questCombatHudCueViewPose();
  const pitch = (base.rotation[0] * Math.PI) / 180;
  assert.equal(cue.widthM, base.widthM);
  assert.equal(cue.heightM, 0.72);
  assert.ok(Math.abs(cue.position[0] - base.position[0]) < 1e-9);
  assert.ok(Math.abs(cue.position[1] - (base.position[1] - 0.225 * Math.cos(pitch))) < 1e-9);
  assert.ok(Math.abs(cue.position[2] - (base.position[2] - 0.225 * Math.sin(pitch))) < 1e-9);
  assert.deepEqual(cue.rotation, base.rotation);
});
