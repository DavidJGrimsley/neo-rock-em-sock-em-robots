const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildQuestCombatHud,
  questAnnouncementText,
  questCombatHudViewPose,
  questCombatHudCueViewPose,
} = require('../src/features/quest-vr/quest-combat-hud.ts');
function hud(patch = {}) {
  return {
    stage: 'fighting',
    outcome: null,
    playerHealth: 80,
    playerMaxHealth: 100,
    playerMode: 'idle',
    playerGuardStamina: 50,
    playerGuardMaxStamina: 100,
    playerGuardState: 'ready',
    playerGuardHeld: false,
    playerPunchProgress: 1,
    playerUppercutReady: false,
    playerUppercutWindowRemaining: 0,
    opponentHealth: 80,
    opponentMaxHealth: 100,
    opponentGuardState: 'ready',
    opponentMode: 'idle',
    opponentGuardStamina: 25,
    opponentGuardMaxStamina: 100,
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
test('announcement phrases and result scores', () => {
  for (let n = 1; n <= 5; n++)
    assert.equal(questAnnouncementText(hud({ announcement: { key: `round${n}` } })), `Round ${n}`);
  assert.equal(questAnnouncementText(hud({ announcement: { key: 'ready' } })), 'Ready');
  assert.equal(questAnnouncementText(hud({ announcement: { key: 'fight' } })), 'Fight!');
  assert.equal(questAnnouncementText(hud({ countdown: 2 })), null);
  assert.equal(questAnnouncementText(hud({ countdownActive: true, roundNumber: 4 })), 'Round 4');
  assert.equal(questAnnouncementText(hud({ finisherRemaining: 3.01 })), null);
  assert.equal(questAnnouncementText(hud({ finisherRemaining: 3 })), 'Finish with uppercut');
  assert.equal(questAnnouncementText(hud({ finisherRemaining: 0 })), null);
  assert.equal(
    questAnnouncementText(hud({ stage: 'finished', outcome: 'blue', wins: { blue: 8, red: -1 } })),
    'You Win 3-0'
  );
  assert.equal(questAnnouncementText(hud({ stage: 'intermission', outcome: 'red' })), 'You Lost');
  assert.equal(
    questAnnouncementText(hud({ announcement: { key: 'result' }, outcome: 'draw' })),
    'Draw'
  );
});
test('compact cards, icon states and stamina colors', () => {
  const icons = Object.fromEntries(
    ['punchGray', 'punchGreen', 'uppercutGray', 'uppercutRed', 'shieldGray', 'shieldPurple'].map(
      (k) => [k, k]
    )
  );
  const spec = buildQuestCombatHud(
    hud({ playerUppercutReady: true, playerGuardState: 'holding', opponentStaminaExhausted: true }),
    {},
    { icons }
  );
  assert.equal(spec.widthPx, 1600);
  assert.equal(spec.heightPx, 260);
  assert.equal(spec.heightM, 0.234);
  assert.ok(spec.ops.length <= 160);
  assert.ok(spec.ops.every((op) => ['roundRect', 'text', 'image'].includes(op.op)));
  assert.deepEqual(
    spec.ops.filter((op) => op.op === 'image').map((op) => op.uri),
    ['punchGreen', 'uppercutRed', 'shieldPurple']
  );
  assert.ok(
    spec.ops.some(
      (op) => op.op === 'roundRect' && op.x === 994 && op.y === 118 && op.color === '#fff97316'
    )
  );
  assert.ok(!spec.ops.some((op) => op.y >= 260));
  assert.deepEqual(
    spec.ops
      .filter((op) => op.op === 'text' && (op.text === 'You' || op.text === 'CPU'))
      .map((op) => op.text),
    ['You', 'CPU', 'You', 'CPU']
  );
  const fallback = buildQuestCombatHud(hud({ inPunchRange: false, playerStaminaExhausted: true }));
  assert.ok(
    fallback.ops.some((op) => op.op === 'roundRect' && op.x === 136 && op.color === '#ff64748b')
  );
  assert.ok(
    fallback.ops.some(
      (op) => op.op === 'roundRect' && op.x === 44 && op.y === 118 && op.color === '#fff97316'
    )
  );
});
test('round squares have one, three or two-over-three layout per side', () => {
  for (const n of [1, 3, 5]) {
    const spec = buildQuestCombatHud(hud({ totalRounds: n, wins: { blue: 1, red: 2 } }));
    const squares = spec.ops.filter(
      (op) => op.op === 'roundRect' && op.width === 24 && op.height === 24
    );
    assert.equal(squares.length, n * 2);
    if (n === 5) {
      assert.equal(squares.filter((op) => op.y === 136).length, 4);
      assert.equal(squares.filter((op) => op.y === 170).length, 6);
    }
  }
});
test('optional indicator rows keep result phrases out and right pill fits', () => {
  const spec = buildQuestCombatHud(
    hud({
      isTutorial: true,
      tutorialStepLabel: 'Step 1',
      tutorialPrompt: 'Raise hands',
      playerStaminaExhausted: true,
      stage: 'finished',
      outcome: 'draw',
    })
  );
  assert.ok(spec.ops.some((op) => op.op === 'text' && op.text === 'Step 1 \u2022 Raise hands'));
  const pill = spec.ops.find((op) => op.op === 'text' && op.text === 'STAMINA RECHARGING');
  assert.equal(pill.x, 1195);
  assert.equal(pill.maxWidth, 730);
  assert.ok(
    spec.ops
      .filter((op) => op.op === 'text' && op.y >= 272 && op.y < 480)
      .every(
        (op) =>
          !/round|ready|fight|win|lost|draw|victory|defeat|paused/i.test(op.text) ||
          /DODGE READY|DASH READY|UPPERCUT READY/.test(op.text)
      )
  );
});
test('cues float over transparent extended area and preserve top edge', () => {
  for (const withArt of [false, true]) {
    const spec = buildQuestCombatHud(
      hud({ announcement: { key: 'fight' } }),
      {},
      withArt ? { cueUri: 'file:///cue.png', cueAspect: 4 } : {}
    );
    assert.equal(spec.heightPx, 1080);
    assert.equal(spec.heightM, 0.972);
    assert.equal(spec.ops[0].height, 260);
    assert.ok(
      spec.ops.some(
        (op) =>
          op.op === (withArt ? 'image' : 'text') &&
          op.y >= 260 &&
          (withArt ? op.uri === 'file:///cue.png' : op.text === 'Fight!')
      )
    );
    assert.ok(!spec.ops.some((op) => op.op === 'roundRect' && op.y + op.height > 260));
  }
  const base = questCombatHudViewPose();
  const cue = questCombatHudCueViewPose();
  const pitch = (16 * Math.PI) / 180;
  const shift = (0.972 - 0.234) / 2;
  assert.ok(Math.abs(cue.position[1] - (base.position[1] - shift * Math.cos(pitch))) < 1e-9);
  assert.ok(Math.abs(cue.position[2] - (base.position[2] - shift * Math.sin(pitch))) < 1e-9);
  assert.equal(cue.widthM, 1.44);
});
