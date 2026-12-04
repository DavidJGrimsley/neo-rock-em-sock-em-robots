const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ArenaMatch } = require('../src/features/arena-fighter/arena-match.ts');
const { QUEST_ARENA_RULES } = require('../src/features/quest-vr/quest-arena-session.ts');

function harness(rounds, rules, questVictoryFinisher = false) {
  const match = new ArenaMatch(
    'solo',
    rounds,
    () => 0,
    {
      cpuEnabled: false,
      punchHitstop: 0,
      uppercutHitstop: 0,
      blockHitstop: 0,
      ...rules,
    },
    undefined,
    undefined,
    questVictoryFinisher
  );
  let token = match.attachSession(1);
  function tick(seconds, applied = true) {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      if (applied) {
        for (const id of ['blue', 'red']) {
          match.animationApplied(id, match.getSnapshot()[id].animationId);
        }
      }
      match.tick(token, 1 / 60);
    }
  }
  match.setLandscape(true);
  match.setTracking(token, true);
  match.setPlacement(token, true);
  for (const asset of ['arena', 'blue', 'red']) {
    match.assetLoaded(token, match.getSnapshot().placementVersion, asset);
  }
  tick(0.5);
  return { match, tick, snapshot: () => match.getSnapshot() };
}

function questRules(extra = {}) {
  return { ...QUEST_ARENA_RULES, health: 8, cpuEnabled: false, spawn: 0.04, ...extra };
}

function fight(h) {
  assert.equal(h.match.ready(), true);
  for (let i = 0; i < 8 && h.snapshot().stage !== 'fighting'; i++) h.tick(0.5);
  assert.equal(h.snapshot().stage, 'fighting');
}

test('Quest victory finisher times out into one normal win', () => {
  const h = harness(1, questRules(), true);
  fight(h);
  assert.equal(h.match.attack('punch'), true);
  for (let i = 0; i < 180 && !h.snapshot().finisherRemaining; i++) h.tick(1 / 60);
  assert.ok(h.snapshot().finisherRemaining > 4.9);
  assert.equal(h.snapshot().blue.uppercutReady, true);
  assert.equal(h.snapshot().red.mode, 'hit');
  assert.equal(h.snapshot().red.clip, 'HitFrontDazed');
  const animationId = h.snapshot().red.animationId;
  const initialYaw = h.match.getTransform('red').yaw;
  h.tick(0.7);
  assert.equal(h.snapshot().red.animationId, animationId);
  assert.notEqual(h.match.getTransform('red').yaw, initialYaw);
  h.tick(3.3);
  assert.ok(h.snapshot().finisherRemaining > 0);
  h.tick(1.1);
  assert.equal(h.snapshot().finisherRemaining, 0);
  assert.equal(h.snapshot().stage, 'presenting');
  assert.equal(h.snapshot().red.clip, 'Defeat');
  h.tick(3);
  assert.equal(h.snapshot().stage, 'finished');
  assert.deepEqual(h.snapshot().wins, { blue: 1, red: 0 });
});

test('Quest victory finisher launches on an uppercut', () => {
  const h = harness(1, questRules(), true);
  fight(h);
  assert.equal(h.match.attack('punch'), true);
  for (let i = 0; i < 180 && !h.snapshot().finisherRemaining; i++) h.tick(1 / 60);
  assert.ok(h.snapshot().finisherRemaining > 0);
  assert.equal(h.match.attack('uppercut'), true);
  for (let i = 0; i < 120 && h.snapshot().stage === 'fighting'; i++) h.tick(1 / 60);
  assert.equal(h.snapshot().stage, 'presenting');
  assert.equal(h.snapshot().red.mode, 'launch');
  assert.equal(h.snapshot().finisherRemaining, 0);
  h.tick(4);
  assert.equal(h.snapshot().stage, 'finished');
  assert.deepEqual(h.snapshot().wins, { blue: 1, red: 0 });
});

test('a missed finisher uppercut can be retried within the same window', () => {
  const h = harness(1, questRules(), true);
  fight(h);
  assert.equal(h.match.attack('punch'), true);
  for (let i = 0; i < 180 && !h.snapshot().finisherRemaining; i++) h.tick(1 / 60);
  h.match.setAnalogMovement({ advance: -1, strafe: 0 });
  h.tick(1);
  h.match.setAnalogMovement(null);
  assert.equal(h.match.attack('uppercut'), true);
  h.tick(1);
  assert.equal(h.snapshot().stage, 'fighting');
  assert.ok(h.snapshot().finisherRemaining < 3.1);
  assert.equal(h.snapshot().blue.uppercutReady, true);
  h.match.setAnalogMovement({ advance: 1, strafe: 0 });
  h.tick(1);
  h.match.setAnalogMovement(null);
  assert.equal(h.match.attack('uppercut'), true);
  for (let i = 0; i < 60 && h.snapshot().stage === 'fighting'; i++) h.tick(1 / 60);
  assert.equal(h.snapshot().red.mode, 'launch');
});

test('pausing the finisher freezes the window and resumes it', () => {
  const h = harness(1, questRules(), true);
  fight(h);
  assert.equal(h.match.attack('punch'), true);
  for (let i = 0; i < 180 && !h.snapshot().finisherRemaining; i++) h.tick(1 / 60);
  h.tick(1);
  h.match.interrupt();
  const remaining = h.snapshot().finisherRemaining;
  h.tick(3);
  assert.equal(h.snapshot().finisherRemaining, remaining);
  assert.equal(h.match.resume(), true);
  h.tick(1);
  assert.ok(h.snapshot().finisherRemaining < remaining);
});

test('a match-winning uppercut goes straight to the launch', () => {
  const h = harness(1, questRules(), true);
  fight(h);
  h.match.round.grantUppercutOpening('blue', 2);
  assert.equal(h.match.attack('uppercut'), true);
  for (let i = 0; i < 120 && h.snapshot().stage === 'fighting'; i++) h.tick(1 / 60);
  assert.equal(h.snapshot().stage, 'presenting');
  assert.equal(h.snapshot().red.mode, 'launch');
  assert.equal(h.snapshot().finisherRemaining, 0);
});

function koBlue(h) {
  assert.equal(h.match.attack('punch'), true);
  for (let i = 0; i < 300 && h.snapshot().stage === 'fighting'; i++) h.tick(1 / 60);
  assert.equal(h.snapshot().stage, 'presenting');
}

test('one-round rematches keep round 1 and still mint a new round id', () => {
  const h = harness(1, questRules());
  const ids = [];
  fight(h);
  assert.equal(h.snapshot().matchRound, 1);
  ids.push(h.snapshot().roundId);
  for (let rematch = 0; rematch < 3; rematch++) {
    koBlue(h);
    for (let i = 0; i < 40 && !h.snapshot().canRematch; i++) h.tick(0.25);
    assert.equal(h.snapshot().canRematch, true);
    assert.equal(h.snapshot().matchRound, 1);
    assert.equal(h.match.rematch(), true);
    fight(h);
    assert.equal(h.snapshot().matchRound, 1);
    ids.push(h.snapshot().roundId);
  }
  assert.equal(new Set(ids).size, ids.length);
});

test('a multi-round match advances the label and a draw repeats it', () => {
  const series = harness(3, questRules());
  fight(series);
  const firstId = series.snapshot().roundId;
  assert.equal(series.snapshot().matchRound, 1);
  koBlue(series);
  for (let i = 0; i < 40 && series.snapshot().stage !== 'fighting'; i++) series.tick(0.25);
  assert.equal(series.snapshot().stage, 'fighting');
  assert.equal(series.snapshot().matchRound, 2);
  assert.notEqual(series.snapshot().roundId, firstId);

  const draw = harness(3, questRules({ questImmediateBlueContact: false }));
  fight(draw);
  assert.equal(draw.match.round.attack('punch', 'red'), true);
  assert.equal(draw.match.attack('punch'), true);
  for (let i = 0; i < 20 && draw.snapshot().outcome !== 'draw'; i++) draw.tick(0.25);
  assert.equal(draw.snapshot().outcome, 'draw');
  assert.equal(draw.snapshot().matchRound, 1);
  for (let i = 0; i < 40 && draw.snapshot().stage !== 'fighting'; i++) draw.tick(0.25);
  assert.equal(draw.snapshot().stage, 'fighting');
  assert.equal(draw.snapshot().matchRound, 1);
});

function koRed(h) {
  assert.equal(h.match.round.attack('punch', 'red'), true);
  for (let i = 0; i < 300 && h.snapshot().stage === 'fighting'; i++) h.tick(1 / 60);
  assert.equal(h.snapshot().stage, 'presenting');
}

function koDraw(h) {
  assert.equal(h.match.round.attack('punch', 'red'), true);
  assert.equal(h.match.attack('punch'), true);
  for (let i = 0; i < 300 && h.snapshot().stage === 'fighting'; i++) h.tick(1 / 60);
  assert.equal(h.snapshot().stage, 'presenting');
}

/** Steps 1/60 s from the KO until the next round or rematch is available. */
function timeline(h) {
  const frames = [];
  let t = 0;
  let results = null;
  let next = null;
  for (let i = 0; i < 60 * 20; i++) {
    const s = h.snapshot();
    frames.push({
      t,
      stage: s.stage,
      blue: s.blue.clip,
      red: s.red.clip,
      blueAnim: s.blue.animationId,
      redAnim: s.red.animationId,
    });
    if (results === null && ['intermission', 'finished'].includes(s.stage) && s.outcome)
      results = t;
    if (results !== null && (s.canRematch || s.stage === 'countdown')) {
      next = t;
      break;
    }
    h.tick(1 / 60);
    t += 1 / 60;
  }
  assert.notEqual(results, null, 'results never appeared');
  assert.notEqual(next, null, 'rematch or next round never unlocked');
  return { frames, results, next };
}

const victoryAnimations = (frames, side) =>
  new Set(frames.filter((f) => f[side] === 'Victory').map((f) => f[`${side}Anim`])).size;

test('Quest Blue KO skips the hidden celebration and unlocks rematch within 3.5 s', () => {
  const quest = harness(1, questRules());
  fight(quest);
  koBlue(quest);
  const { frames, results, next } = timeline(quest);
  assert.equal(
    frames.some((f) => f.blue === 'Victory' || f.blue === 'VictoryUppercut'),
    false
  );
  // The KO stays readable: Red's Defeat clip (0.9 s) plus the 0.35 s hold come first.
  assert.ok(frames.some((f) => f.red === 'Defeat'));
  assert.ok(results >= 1.2 && results <= 1.6, `Blue KO results at ${results.toFixed(2)} s`);
  assert.ok(next <= 3.5, `Blue KO rematch at ${next.toFixed(2)} s`);
  assert.equal(quest.snapshot().matchRound, 1);
});

test('Quest Red KO shows one Victory, no finisher, and results within 2.8 s', () => {
  const quest = harness(1, questRules());
  fight(quest);
  koRed(quest);
  const { frames, results, next } = timeline(quest);
  const victory = frames.filter((f) => f.red === 'Victory');
  assert.ok(victory.length > 0, 'Red celebration was not visible');
  assert.equal(victoryAnimations(frames, 'red'), 1, 'Red played more than one Victory');
  assert.equal(
    frames.some((f) => f.red === 'VictoryUppercut'),
    false
  );
  // At least 1.2 s of Victory is visible before the result card.
  const celebrationStart = victory[0].t;
  assert.ok(results - celebrationStart >= 1.2 - 1e-6, 'celebration cut short');
  assert.ok(results >= 1.9 && results <= 2.8, `Red KO results at ${results.toFixed(2)} s`);
  assert.ok(next <= 4.5, `Red KO rematch at ${next.toFixed(2)} s`);
  // The clip keeps playing behind the card, then settles to idle instead of popping.
  const behindCard = frames.filter((f) => f.t >= results && f.t < celebrationStart + 2.2);
  assert.ok(behindCard.length > 0 && behindCard.every((f) => f.red === 'Victory'));
  assert.equal(frames.at(-1).red, 'IdleAggro');
  assert.equal(quest.match.rematch(), true);
  fight(quest);
  assert.equal(quest.snapshot().matchRound, 1);
});

test('Quest draw reaches the next round within 2.4 s', () => {
  const quest = harness(3, questRules({ questImmediateBlueContact: false }));
  fight(quest);
  koDraw(quest);
  const { frames, results, next } = timeline(quest);
  assert.equal(quest.snapshot().stage, 'countdown');
  assert.ok(frames.some((f) => f.red === 'Defeat' && f.blue === 'Defeat'));
  assert.ok(results <= 1.6, `draw results at ${results.toFixed(2)} s`);
  assert.ok(next <= 2.4, `draw next round at ${next.toFixed(2)} s`);
  assert.equal(quest.snapshot().matchRound, 1);
});

test('Quest Red round win in best of three advances to round 2 within 4.5 s', () => {
  const quest = harness(3, questRules());
  fight(quest);
  koRed(quest);
  const { frames, next } = timeline(quest);
  assert.equal(victoryAnimations(frames, 'red'), 1);
  assert.ok(next <= 4.5, `round 2 countdown at ${next.toFixed(2)} s`);
  for (let i = 0; i < 40 && quest.snapshot().stage !== 'fighting'; i++) quest.tick(0.25);
  assert.equal(quest.snapshot().stage, 'fighting');
  assert.equal(quest.snapshot().matchRound, 2);
  assert.deepEqual(quest.snapshot().wins, { blue: 0, red: 1 });
});

test('pausing during the Red celebration freezes it and resume still finishes the KO', () => {
  const quest = harness(1, questRules());
  fight(quest);
  koRed(quest);
  for (let i = 0; i < 120 && quest.snapshot().red.clip !== 'Victory'; i++) quest.tick(1 / 60);
  assert.equal(quest.snapshot().red.clip, 'Victory');
  quest.tick(0.3);
  quest.match.interrupt();
  assert.equal(quest.snapshot().stage, 'paused');
  const frozen = quest.snapshot().red.animationId;
  quest.tick(3);
  assert.equal(quest.snapshot().stage, 'paused');
  assert.equal(quest.snapshot().red.animationId, frozen);
  assert.equal(quest.match.resume(), true);
  for (let i = 0; i < 40 && quest.snapshot().stage !== 'finished'; i++) quest.tick(0.1);
  assert.equal(quest.snapshot().stage, 'finished');
  assert.equal(quest.snapshot().outcome, 'red');
  for (let i = 0; i < 60 && !quest.snapshot().canRematch; i++) quest.tick(0.1);
  assert.equal(quest.snapshot().canRematch, true);
});

test('phone AR keeps the full celebration arc and 2 s unlock for every outcome', () => {
  for (const [label, ko] of [
    ['blue', koBlue],
    ['red', koRed],
  ]) {
    const phone = harness(1, { health: 8, spawn: 0.035 });
    fight(phone);
    ko(phone);
    const { frames, results, next } = timeline(phone);
    assert.ok(
      frames.some((f) => f[label] === 'VictoryUppercut'),
      `${label} phone finisher missing`
    );
    assert.equal(victoryAnimations(frames, label), 2);
    assert.ok(results >= 7.5, `${label} phone results at ${results.toFixed(2)} s`);
    assert.ok(next - results >= 2 - 1e-6, `${label} phone unlock after ${next - results} s`);
  }
  const phone = harness(1, { health: 8, spawn: 0.035 });
  fight(phone);
  koBlue(phone);
  for (let i = 0; i < 120 && phone.snapshot().stage !== 'finished'; i++) phone.tick(0.1);
  assert.equal(phone.snapshot().stage, 'finished');
  assert.equal(phone.snapshot().countdown, 2);
  const draw = harness(3, { health: 8, spawn: 0.035 });
  fight(draw);
  koDraw(draw);
  const drawTimes = timeline(draw);
  assert.ok(
    drawTimes.next - drawTimes.results >= 2 - 1e-6,
    `phone draw unlock after ${(drawTimes.next - drawTimes.results).toFixed(2)} s`
  );
});
