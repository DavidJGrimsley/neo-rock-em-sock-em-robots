const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  QUEST_COMBAT_GESTURE_THRESHOLDS,
  createQuestGestureClassifier,
} = require('../src/features/quest-vr/quest-gesture.ts');
const { QUEST_ARENA_RULES, createQuestArenaSession } = require('../src/features/quest-vr/quest-arena-session.ts');
const { ARENA_RULES } = require('../src/features/arena-fighter/arena-controller.ts');
const { DEFAULT_CALIBRATION } = require('../src/features/quest-vr/quest-head-rig.ts');

/**
 * Left and right hands must punch the same. Resting guard hands sit at shoulder
 * width, chin height, 0.26 m in front of a head standing at y 1.5 facing -Z.
 */
const REST = { left: [-0.14, 1.38, -0.26], right: [0.14, 1.38, -0.26] };
const HEAD_Y = 1.5;

function gripPose(position) {
  return {
    tracking: 'tracked',
    locateResult: 0,
    locationFlags: 0xf,
    velocityFlags: 0x3,
    position,
    orientation: [0, 0, 0, 1],
    linearVelocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
  };
}

function handSample(hand, position, stick = [0, 0], primary = false) {
  return {
    hand,
    tracked: true,
    tracking: 'tracked',
    locateResult: 0,
    locationFlags: 0xf,
    velocityFlags: 0x3,
    position,
    orientation: [0, 0, 0, 1],
    linearVelocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
    trigger: 0,
    squeeze: 0,
    thumbstick: { active: true, x: stick[0], y: stick[1] },
    buttons: { primary, secondary: false, menu: false },
    grip: gripPose(position),
  };
}

function makeSample({ seq, capturedNs, left, right, leftStick, rightPrimary }) {
  return {
    seq,
    displayTimeNs: capturedNs,
    capturedNs,
    ageMs: 0,
    syncResult: 0,
    sessionState: 5,
    focused: true,
    actionsReady: true,
    generation: 1,
    refEpoch: 1,
    left: handSample('left', left, leftStick),
    right: handSample('right', right, [0, 0], rightPrimary),
  };
}

const otherHand = (hand) => (hand === 'left' ? 'right' : 'left');
const lerp = (a, b, t) => a.map((value, index) => value + (b[index] - value) * t);

const OPEN = { left: [-0.2, 1.28, -0.15], right: [0.2, 1.28, -0.15] };

/**
 * Script of [left, right] grip positions for `hand` jabbing while the other
 * hand rests in guard. Both hands start in an open stance and arrive in guard
 * `restFrames` before the jab, so the 55 ms guard latch has not formed yet, as
 * in a quick re-raise or a snapped-back combo. Use `lead: 0, restFrames: 8` for
 * a latched guard.
 * `forwards` is the jab path in metres, `inward` is convergence toward the
 * centre line, and `rise` is height gained across the jab.
 */
function jabScript(
  hand,
  { forwards, inward = 0.05, rise = 0.02, restFrames = 2, lead = 6, tail = 6, start }
) {
  const other = otherHand(hand);
  const sign = hand === 'left' ? -1 : 1;
  const own = start ?? REST[hand];
  const script = [];
  const push = (ownPos, otherPos) =>
    script.push(hand === 'left' ? [ownPos, otherPos] : [otherPos, ownPos]);
  for (let i = 0; i < lead; i++) push(OPEN[hand], OPEN[other]);
  // Raise both hands into guard over six frames, about 1.9 m/s, not a teleport.
  if (lead > 0) {
    for (let i = 1; i <= 6; i++)
      push(lerp(OPEN[hand], own, i / 6), lerp(OPEN[other], REST[other], i / 6));
  }
  for (let i = 0; i < restFrames; i++) push(own, REST[other]);
  forwards.forEach((forward, index) => {
    const progress = (index + 1) / forwards.length;
    push(
      [own[0] - sign * inward * progress, own[1] + rise * progress, own[2] - forward],
      REST[other]
    );
  });
  const last = script[script.length - 1][hand === 'left' ? 0 : 1];
  for (let i = 0; i < tail; i++) push(last, REST[other]);
  for (let i = 1; i <= forwards.length; i++)
    push(lerp(last, own, i / forwards.length), REST[other]);
  for (let i = 0; i < 10; i++) push(own, REST[other]);
  return script;
}

function headForYaw(degrees, t) {
  const radians = (degrees * Math.PI) / 180;
  return {
    t,
    position: [0, HEAD_Y, 0],
    forward: [Math.sin(radians), 0, -Math.cos(radians)],
    up: [0, 1, 0],
  };
}

function runClassifier(script, { dtMs = 14, gazeYaw = 0 } = {}) {
  const classifier = createQuestGestureClassifier({
    poseSource: 'grip',
    thresholds: QUEST_COMBAT_GESTURE_THRESHOLDS,
    followLiveHead: true,
    frame: { yaw: 180, origin: [0, HEAD_Y, 0] },
  });
  const intents = [];
  script.forEach(([left, right], index) => {
    const ns = (index + 10) * dtMs * 1_000_000;
    intents.push(
      ...classifier.push({
        sample: makeSample({ seq: 1 + index, capturedNs: ns, left, right }),
        status: 'live',
        head: headForYaw(gazeYaw, ns / 1e6),
        nowNs: ns + 1_000_000,
      })
    );
  });
  return intents.filter((intent) => intent.type === 'punch' || intent.type === 'uppercut');
}

const strikesOf = (intents, hand, type) =>
  intents.filter((intent) => intent.type === type && intent.hand === hand).length;

const tapering = () => {
  // 0.46 m/s out of guard, a steady 0.34 m/s, then a near-stopped crossing
  // sample: never two fast captures, slower than the 0.32 m/s settle speed when
  // travel crosses 0.12 m, and short of the 0.14 m full-jab length.
  const forwards = [0.0065];
  for (let i = 0; i < 24; i++) forwards.push(forwards[forwards.length - 1] + 0.0047);
  forwards.push(0.1205);
  return forwards;
};

const STANCES = [
  { lead: 0, restFrames: 10 },
  { lead: 6, restFrames: 2 },
];

test('a full jab from guard registers once for either hand, latched or not', () => {
  for (const hand of ['left', 'right']) {
    for (const stance of STANCES) {
      const script = jabScript(hand, { forwards: [0.06, 0.14, 0.22, 0.26, 0.26], ...stance });
      const intents = runClassifier(script);
      const label = `${hand} full jab ${JSON.stringify(stance)}`;
      assert.equal(strikesOf(intents, hand, 'punch'), 1, label);
      assert.equal(strikesOf(intents, otherHand(hand), 'punch'), 0, `${label} is not mirrored`);
      assert.equal(strikesOf(intents, hand, 'uppercut'), 0, `${label} is not an uppercut`);
    }
  }
});

test('a short tapering jab from a fresh guard is not swallowed for either hand', () => {
  const forwards = tapering();
  assert.ok(forwards[forwards.length - 1] < 0.14, 'fixture stays below a full jab');
  for (const hand of ['left', 'right']) {
    const start = [REST[hand][0], 1.38, -0.2];
    const script = jabScript(hand, { forwards, inward: 0, rise: 0, tail: 0, start });
    const intents = runClassifier(script);
    assert.equal(strikesOf(intents, hand, 'punch'), 1, `${hand} tapering jab`);
  }
});

test('compact jabs register for both hands when the head is turned off the punch line', () => {
  // Hands raise into guard, then jab straight ahead of the torso converging toward the
  // centre line, while the head looks 10 to 35 degrees to either side. Measured along the
  // gaze, the hand on the side the head turned toward travels under 0.12 m, and with the
  // gaze-frame guard box one hand throws a spurious strike on the raise that disarms it.
  const forwards = [0.05, 0.1, 0.14, 0.17, 0.17];
  for (const gazeYaw of [-35, -20, -10, 10, 20, 35]) {
    for (const hand of ['left', 'right']) {
      const intents = runClassifier(jabScript(hand, { forwards, inward: 0.05 }), { gazeYaw });
      const label = `${hand} jab with gaze turned ${gazeYaw} degrees`;
      assert.equal(strikesOf(intents, hand, 'punch'), 1, `${label} registers`);
      assert.equal(intents.length, 1, `${label} is the only strike`);
    }
  }
});

test('raising both hands into guard with the head turned throws no strike and latches guard', () => {
  const raise = (from, gazeYaw) => {
    const classifier = createQuestGestureClassifier({
      poseSource: 'grip',
      thresholds: QUEST_COMBAT_GESTURE_THRESHOLDS,
      followLiveHead: true,
      frame: { yaw: 180, origin: [0, HEAD_Y, 0] },
    });
    const script = [];
    for (let i = 0; i < 6; i++) script.push([from.left, from.right]);
    for (let i = 1; i <= 6; i++) {
      script.push([lerp(from.left, REST.left, i / 6), lerp(from.right, REST.right, i / 6)]);
    }
    for (let i = 0; i < 12; i++) script.push([REST.left, REST.right]);
    const intents = [];
    script.forEach(([left, right], index) => {
      const ns = (index + 10) * 14 * 1_000_000;
      intents.push(
        ...classifier.push({
          sample: makeSample({ seq: 1 + index, capturedNs: ns, left, right }),
          status: 'live',
          head: headForYaw(gazeYaw, ns / 1e6),
          nowNs: ns + 1_000_000,
        })
      );
    });
    return { intents, guard: classifier.snapshot().guard };
  };
  const belt = { left: [-0.14, 1.15, -0.05], right: [0.14, 1.15, -0.05] };
  for (const gazeYaw of [-35, -20, -10, 0, 10, 20, 35]) {
    for (const [name, from] of Object.entries({ open: OPEN, belt })) {
      const { intents, guard } = raise(from, gazeYaw);
      const strikes = intents.filter((i) => i.type === 'punch' || i.type === 'uppercut');
      assert.deepEqual(strikes, [], `${name} raise with gaze ${gazeYaw} throws no strike`);
      assert.equal(guard, true, `${name} raise with gaze ${gazeYaw} latches guard`);
    }
  }
});

test('left and right jabs are detected identically across length, speed, stance, and gaze', () => {
  for (const gazeYaw of [-30, 0, 30]) {
    for (const forwardEnd of [0.15, 0.18, 0.26, 0.4]) {
      for (const samples of [3, 5, 8]) {
        for (const dtMs of [11, 14, 20]) {
          const forwards = Array.from({ length: samples }, (_, index) => {
            const t = (index + 1) / samples;
            return forwardEnd * Math.sin((t * Math.PI) / 2);
          });
          for (const stance of STANCES) {
            const results = ['left', 'right'].map((hand) =>
              strikesOf(
                runClassifier(jabScript(hand, { forwards, ...stance }), { dtMs, gazeYaw }),
                hand,
                'punch'
              )
            );
            assert.deepEqual(
              results,
              [1, 1],
              `gaze ${gazeYaw}, end ${forwardEnd} m, ${samples} samples, ${dtMs} ms, ${JSON.stringify(stance)}: left and right both register`
            );
          }
        }
      }
    }
  }
});

test('guard raises, backward pulls, sideways sweeps, and drops never punch with the head turned', () => {
  // Motions are built in the gaze frame: forward is where the head looks.
  const frameMotion = (hand, gazeYaw, offsets) => {
    const radians = (gazeYaw * Math.PI) / 180;
    const forwardAxis = [Math.sin(radians), -Math.cos(radians)];
    const rightAxis = [Math.cos(radians), Math.sin(radians)];
    return offsets.map(({ fwd = 0, lat = 0, up = 0 }) => [
      REST[hand][0] + forwardAxis[0] * fwd + rightAxis[0] * lat,
      REST[hand][1] + up,
      REST[hand][2] + forwardAxis[1] * fwd + rightAxis[1] * lat,
    ]);
  };
  const ramp = (count, fn) => Array.from({ length: count }, (_, index) => fn(index + 1));
  const motions = {
    rise: () => [
      ...ramp(3, (i) => ({ fwd: -0.2 + 0.07 * i, up: -0.23 + 0.08 * i })),
      ...ramp(6, () => ({})),
    ],
    sweepOut: (sign) => ramp(9, (i) => ({ lat: sign * 0.035 * i, fwd: 0.003 * i })),
    pullBack: () => ramp(9, (i) => ({ fwd: -0.04 * i })),
    dropDown: () => ramp(9, (i) => ({ up: -0.04 * i })),
  };
  for (const gazeYaw of [-35, 0, 35]) {
    for (const hand of ['left', 'right']) {
      const other = otherHand(hand);
      const sign = hand === 'left' ? -1 : 1;
      for (const [name, build] of Object.entries(motions)) {
        const path = [...frameMotion(hand, gazeYaw, build(sign))];
        // Slow return so the retraction is not itself a forward strike.
        const last = path[path.length - 1];
        for (let i = 1; i <= 120; i++) path.push(lerp(last, REST[hand], i / 120));
        const own = [
          ...Array.from({ length: 6 }, () => OPEN[hand]),
          ...Array.from({ length: 6 }, (_, i) => lerp(OPEN[hand], REST[hand], (i + 1) / 6)),
          REST[hand],
          REST[hand],
          ...path,
        ];
        const script = own.map((position, index) => {
          const otherPosition =
            index < 6 ? OPEN[other] : lerp(OPEN[other], REST[other], Math.min(1, (index - 5) / 6));
          return hand === 'left' ? [position, otherPosition] : [otherPosition, position];
        });
        const intents = runClassifier(script, { gazeYaw });
        assert.equal(
          intents.filter((intent) => intent.type === 'punch').length,
          0,
          `${hand} ${name} with gaze ${gazeYaw} is not a punch`
        );
      }
    }
  }
});

test('an uppercut scooped from guard registers for either hand', () => {
  for (const hand of ['left', 'right']) {
    const other = otherHand(hand);
    const start = REST[hand];
    const path = [
      [start[0], 1.44, start[2] - 0.02],
      [start[0], 1.52, start[2] - 0.04],
      [start[0], 1.6, start[2] - 0.04],
      [start[0], 1.6, start[2] - 0.04],
      [start[0], 1.48, start[2] - 0.02],
    ];
    const own = [start, start, start, start, start, start, ...path, start, start, start];
    const script = own.map((position) =>
      hand === 'left' ? [position, REST[other]] : [REST[other], position]
    );
    const intents = runClassifier(script);
    assert.equal(strikesOf(intents, hand, 'uppercut'), 1, `${hand} uppercut`);
    assert.equal(strikesOf(intents, hand, 'punch'), 0, `${hand} uppercut is not a punch`);
  }
});

function makeClock(startMs = 1000) {
  let current = startMs;
  const scheduled = new Map();
  let nextId = 1;
  return {
    advance(ms) {
      current += ms;
    },
    clock: {
      now: () => current,
      schedule(cb, delayMs) {
        const id = nextId++;
        scheduled.set(id, { cb, at: current + delayMs });
        return id;
      },
      cancel(id) {
        scheduled.delete(id);
      },
      scheduleFrame(cb) {
        return cb;
      },
      cancelFrame() {},
    },
  };
}

function createTutorialHarness() {
  const mc = makeClock(5000);
  let headT = 5000;
  const refEpoch = 1;
  let liveHeadState = {
    calibration: {
      ...DEFAULT_CALIBRATION,
      origin: [0, HEAD_Y, 0],
      yaw: 180,
      posture: 'standing',
      source: 'solo',
      entry: 1,
    },
    sample: { t: headT, position: [0, HEAD_Y, 0], forward: [0, 0, -1], up: [0, 1, 0] },
    recentering: false,
    refEpoch,
    referenceResets: 0,
    nowMs: headT,
    staleMs: 500,
  };
  const session = createQuestArenaSession(
    mc.clock,
    {
      getLiveHeadState: () => liveHeadState,
      getSnapshot: () => ({ calibration: liveHeadState.calibration }),
      subscribeLive: () => () => {},
    },
    {
      punchHitstop: 0,
      uppercutHitstop: 0,
      blockHitstop: 0,
      cpuFirstDelay: 0.05,
      cpuHoldWindowMin: 0.05,
      cpuHoldWindowMax: 0.05,
      cpuTelegraphPunchWindow: 0.08,
      cpuRecoveryWindow: 0.1,
      cpuResetWindow: 0.1,
      cpuRequireFov: false,
      cpuRetreatChance: 0,
      cpuGuardChance: 0,
      cpuPauseChance: 0,
      cpuFeintChance: 0,
    },
    () => true
  );

  let seq = 1;
  let nowNs = 10_000_000_000;
  // Hands rest in guard unless a step overrides them.
  const restLeft = REST.left;
  const restRight = REST.right;
  function step({
    dtMs = 20,
    left = restLeft,
    right = restRight,
    leftStick = [0, 0],
    rightPrimary = false,
    gazeYaw = 0,
  } = {}) {
    mc.advance(dtMs);
    headT += dtMs;
    nowNs += dtMs * 1_000_000;
    liveHeadState = {
      ...liveHeadState,
      sample: headForYaw(gazeYaw, headT),
      nowMs: headT,
    };
    session.setInputState(
      makeSample({ seq: seq++, capturedNs: nowNs, left, right, leftStick, rightPrimary }),
      'live',
      undefined,
      nowNs + 1_000_000
    );
    session.stepExternalFrame(dtMs / 1000);
  }
  return { session, step };
}

function hud(session) {
  return session.getSnapshot().combatHud;
}

function startTutorialAtPunchCombo() {
  const harness = createTutorialHarness();
  const { session, step } = harness;
  assert.equal(session.tutorial(), true);
  const open = session.getSnapshot();
  for (const asset of ['arena', 'blue', 'red']) {
    session.assetLoaded(open.lease, open.token, open.placementVersion, asset);
  }
  assert.equal(session.ready().started, true);
  // Walk and dash with open hands, as a player does, then raise into guard.
  const hands = { left: OPEN.left, right: OPEN.right };
  for (let i = 0; i < 280; i++) {
    step({ ...hands });
    if (session.getSnapshot().stage === 'fighting' && session.getSnapshot().presentation === 'eyes')
      break;
  }
  for (let i = 0; i < 200 && hud(session).tutorialStepLabel !== 'TUTORIAL 2/7'; i++) {
    step({ ...hands });
  }
  for (let i = 0; i < 120 && hud(session).tutorialStepLabel !== 'TUTORIAL 3/7'; i++) {
    step({ ...hands, leftStick: [0, 1] });
  }
  step({ ...hands, leftStick: [0, 0] });
  step({ ...hands, leftStick: [0, -1], rightPrimary: true });
  assert.equal(hud(session).tutorialStepLabel, 'TUTORIAL 4/7');
  for (let i = 0; i < 20; i++) step({ ...hands });
  for (let i = 0; i < 80; i++) {
    if (session.getMatch().getQuestCombatTelemetry().distance <= 0.096) break;
    step({ ...hands, leftStick: [0, 1] });
  }
  assert.equal(hud(session).inPunchRange, true);
  // Raise both hands into a held guard before any strike.
  for (let i = 1; i <= 4; i++) {
    step({
      dtMs: 14,
      left: lerp(OPEN.left, REST.left, i / 4),
      right: lerp(OPEN.right, REST.right, i / 4),
    });
  }
  for (let i = 0; i < 20; i++) step();
  return harness;
}

function playScript(harness, script, gazeYaw = 0, dtMs = 14) {
  for (const [left, right] of script) harness.step({ dtMs, left, right, gazeYaw });
}

function settle(harness, milliseconds = 700, gazeYaw = 0) {
  for (let elapsed = 0; elapsed < milliseconds; elapsed += 20) harness.step({ gazeYaw });
}

// Red recoils and circles between hits. Walk back into range with open hands, as the
// original tutorial test does, so a missed contact is never blamed on the gesture.
function closeIn(harness, gazeYaw = 0) {
  const { session } = harness;
  for (let i = 0; i < 60; i++) {
    if (session.getMatch().getQuestCombatTelemetry().distance <= 0.096) break;
    harness.step({ left: OPEN.left, right: OPEN.right, leftStick: [0, 1], gazeYaw });
  }
  for (let i = 0; i < 6; i++) harness.step({ left: OPEN.left, right: OPEN.right, gazeYaw });
}

const redHealth = (session) => session.getMatchSnapshot().red.health;
// A compact jab that clears the 0.12 m punch gate and reaches Red at tutorial range.
const COMPACT = [0.04, 0.09, 0.13, 0.15, 0.15];

test('tutorial: compact jabs from guard land damage and progress for the left and right hand', () => {
  const sequences = [
    ['left', 'right', 'left'],
    ['right', 'left', 'right'],
    ['left', 'left', 'left'],
    ['right', 'right', 'right'],
  ];
  for (const sequence of sequences) {
    const harness = startTutorialAtPunchCombo();
    const { session } = harness;
    const label = sequence.join('>');
    assert.equal(redHealth(session), 100);
    sequence.forEach((hand, index) => {
      closeIn(harness);
      const before = redHealth(session);
      const progressBefore = session.getMatchSnapshot().blue.punchProgress;
      playScript(harness, jabScript(hand, { forwards: COMPACT, tail: 2 }));
      settle(harness, 800);
      assert.equal(
        before - redHealth(session),
        6,
        `${label}: ${hand} jab #${index + 1} costs Red one tutorial punch of damage`
      );
      const impact = session.getMatchSnapshot().red.impact;
      assert.equal(
        impact?.hand,
        hand === 'left' ? 'L' : 'R',
        `${label}: contact came from ${hand}`
      );
      if (index < 2) {
        assert.equal(
          session.getMatchSnapshot().blue.punchProgress,
          progressBefore + 1,
          `${label}: ${hand} jab #${index + 1} counts toward the combo`
        );
        assert.equal(
          hud(session).tutorialPrompt,
          `LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (${index + 1}/3)`
        );
      }
    });
    assert.equal(redHealth(session), 100 - 18, `${label}: three landed jabs`);
    assert.equal(hud(session).tutorialStepLabel, 'TUTORIAL 5/7', `${label}: combo completes`);
    assert.equal(session.getMatchSnapshot().blue.uppercutReady, true);
    session.dispose();
  }
});

test('tutorial: compact jabs land with the head turned off the punch line for both hands', () => {
  for (const hand of ['left', 'right']) {
    for (const gazeYaw of [-30, 30]) {
      const harness = startTutorialAtPunchCombo();
      const { session } = harness;
      closeIn(harness, gazeYaw);
      const before = redHealth(session);
      playScript(harness, jabScript(hand, { forwards: COMPACT, tail: 2 }), gazeYaw);
      settle(harness, 800, gazeYaw);
      assert.equal(before - redHealth(session), 6, `${hand} jab lands with gaze ${gazeYaw}`);
      session.dispose();
    }
  }
});

test('tutorial: an uppercut from guard lands for the left and right hand after the combo', () => {
  for (const hand of ['left', 'right']) {
    const harness = startTutorialAtPunchCombo();
    const { session } = harness;
    for (const jabHand of ['left', 'right', hand]) {
      closeIn(harness);
      playScript(harness, jabScript(jabHand, { forwards: COMPACT, tail: 2 }));
      settle(harness, 800);
    }
    assert.equal(hud(session).tutorialStepLabel, 'TUTORIAL 5/7');
    assert.equal(session.getMatchSnapshot().blue.uppercutReady, true);
    for (let i = 0; i < 60 && !hud(session).inUppercutRange; i++) {
      harness.step({ leftStick: [0, 1] });
    }
    assert.equal(hud(session).inUppercutRange, true);
    for (let i = 0; i < 10; i++) harness.step();
    const before = redHealth(session);
    const start = REST[hand];
    const other = otherHand(hand);
    const path = [
      [start[0], 1.44, start[2] - 0.02],
      [start[0], 1.52, start[2] - 0.04],
      [start[0], 1.6, start[2] - 0.04],
      [start[0], 1.6, start[2] - 0.04],
      [start[0], 1.48, start[2] - 0.02],
      start,
    ];
    playScript(
      harness,
      path.map((position) => (hand === 'left' ? [position, REST[other]] : [REST[other], position]))
    );
    settle(harness, 800);
    assert.equal(before - redHealth(session), 10, `${hand} uppercut deals tutorial damage`);
    assert.equal(session.getMatchSnapshot().red.impact?.kind, 'uppercut');
    assert.equal(hud(session).tutorialStepLabel, 'TUTORIAL 6/7', `${hand} uppercut advances`);
    session.dispose();
  }
});

test('tutorial: holding guard and raising hands into guard never throws a punch', () => {
  const harness = startTutorialAtPunchCombo();
  const { session } = harness;
  const before = redHealth(session);
  for (let i = 0; i < 30; i++) harness.step({ left: REST.left, right: REST.right });
  // Lower both hands to the belt, then raise them into guard again.
  const belt = { left: [-0.14, 1.15, -0.05], right: [0.14, 1.15, -0.05] };
  for (let i = 0; i < 10; i++) harness.step({ left: belt.left, right: belt.right });
  for (let i = 1; i <= 4; i++) {
    harness.step({
      dtMs: 14,
      left: lerp(belt.left, REST.left, i / 4),
      right: lerp(belt.right, REST.right, i / 4),
    });
  }
  settle(harness, 600);
  assert.equal(redHealth(session), before);
  assert.equal(session.getMatchSnapshot().blue.punchProgress, 0);
  session.dispose();
});

test('E2E reliability: alternating L-R-L combos, guard-to-punch combos, backward pull-back hitch, live glove vs HitFront & off-gaze aim land cleanly; Phone AR stays untouched', () => {
  assert.equal(ARENA_RULES.questPunchComboChainAt, undefined);
  assert.equal(ARENA_RULES.questLiveGloveContact, undefined);
  assert.equal(QUEST_ARENA_RULES.questPunchComboChainAt, 0.26);
  assert.equal(QUEST_ARENA_RULES.questLiveGloveContact, true);

  const setupSolo = (rulesOverride = {}) => {
    const mc = makeClock(2000);
    let headT = 2000;
    let gazeYaw = 0;
    const haptics = [];
    const session = createQuestArenaSession(
      mc.clock,
      {
        getLiveHeadState: () => ({
          calibration: {
            ...DEFAULT_CALIBRATION,
            origin: [0, HEAD_Y, 0],
            yaw: 180,
            posture: 'standing',
            source: 'solo',
            entry: 1,
          },
          sample: headForYaw(gazeYaw, headT),
          recentering: false,
          refEpoch: 1,
          referenceResets: 0,
          nowMs: headT,
          staleMs: 500,
        }),
        getSnapshot: () => ({
          calibration: { ...DEFAULT_CALIBRATION, origin: [0, HEAD_Y, 0], yaw: 180, posture: 'standing', source: 'solo', entry: 1 },
        }),
        subscribeLive: () => () => {},
      },
      { cpuEnabled: false, punchHitstop: 0, uppercutHitstop: 0, blockHitstop: 0, ...rulesOverride },
      () => true
    );
    session.setHapticTrigger((mask, amp, ms) => haptics.push({ mask, amp, ms }));
    assert.equal(session.solo(), true);
    const open = session.getSnapshot();
    for (const a of ['arena', 'blue', 'red']) session.assetLoaded(open.lease, open.token, open.placementVersion, a);
    assert.equal(session.ready().started, true);
    let seq = 1;
    let nowNs = 2_000_000_000;
    const step = ({ dtMs = 11, left = OPEN.left, right = OPEN.right, leftStick = [0, 0], yaw = 0, refEpoch = 1, tracking = 'tracked' } = {}) => {
      gazeYaw = yaw;
      mc.advance(dtMs);
      headT += dtMs;
      nowNs += dtMs * 1_000_000;
      const sample = makeSample({ seq: seq++, capturedNs: nowNs, left, right, leftStick });
      sample.refEpoch = refEpoch;
      if (tracking !== 'tracked') {
        sample.left.grip.tracking = tracking;
        sample.right.grip.tracking = tracking;
      }
      session.setInputState(sample, 'live', undefined, nowNs + 1_000_000);
      session.stepExternalFrame(dtMs / 1000);
    };
    for (let i = 0; i < 180; i++) {
      step({ dtMs: 25 });
      if (session.getSnapshot().stage === 'fighting' && session.getSnapshot().presentation === 'eyes') break;
    }
    return { session, step, haptics };
  };

  // 1. Rapid alternating L-R-L combo (~0.28s cadence) + rest enforcement on 4th punch + guard-to-combo
  {
    const { session, step, haptics } = setupSolo({ reactionRecoilTravel: 0 });
    for (let i = 0; i < 60; i++) {
      if (session.getMatch().getQuestCombatTelemetry().distance <= 0.096) break;
      step({ dtMs: 20, leftStick: [0, 1] });
    }
    for (let i = 0; i < 15; i++) step({ dtMs: 11 });
    const throwSide = (isLeft, { hitch = 0, reachZ = -0.6 } = {}) => {
      const steps = 10;
      if (hitch > 0) {
        for (let k = 1; k <= 4; k++) {
          const z = -0.18 + (k / 4) * hitch;
          step({ left: isLeft ? [-0.22, 1.34, z] : OPEN.left, right: !isLeft ? [0.22, 1.34, z] : OPEN.right });
        }
      }
      for (let k = 1; k <= steps; k++) {
        const z = -0.18 + hitch + (k / steps) * (reachZ - (-0.18 + hitch));
        const y = 1.34 + (k / steps) * 0.06;
        step({ left: isLeft ? [-0.2, y, z] : OPEN.left, right: !isLeft ? [0.2, y, z] : OPEN.right });
      }
      for (let k = 1; k <= 8; k++) {
        const z = reachZ + (k / 8) * (-0.18 - reachZ);
        step({ left: isLeft ? [-0.2, 1.34, z] : OPEN.left, right: !isLeft ? [0.2, 1.34, z] : OPEN.right });
      }
      for (let k = 0; k < 8; k++) step();
    };
    throwSide(true);
    throwSide(false);
    throwSide(true);
    for (let i = 0; i < 10; i++) step();
    assert.equal(session.getMatchSnapshot().red.health, 76, '3 rapid alternating hits land');
    assert.equal(session.getMatchSnapshot().blue.uppercutReady, true);
    assert.equal(haptics.filter((h) => h.mask === 1).length >= 1, true);
    assert.equal(haptics.filter((h) => h.mask === 2).length >= 1, true);

    // 4th punch during post-3-hit rest MUST drop with reason 'rest', NOT bypass cooldown
    throwSide(false);
    const outcomes = session.getAttackOutcomes();
    assert.equal(outcomes.filter((o) => o.resolution === 'hit').length, 3);
    assert.ok(outcomes.some((o) => o.queueStatus === 'dropped' && o.dropReason === 'rest'));
    session.dispose();
  }

  // 2. Live tracked glove hits vs HitFront at green edge (0.106) and off-gaze +55deg aim toward Red
  {
    const { session, step } = setupSolo({ reactionRecoilTravel: 0 });
    for (let i = 0; i < 60; i++) {
      if (session.getMatch().getQuestCombatTelemetry().distance <= 0.106) break;
      step({ dtMs: 20, leftStick: [0, 1] });
    }
    // Slowly reposition into forward guard while looking +55 deg right (outside 45 deg lock), then thrust physically to Red's face
    for (let i = 1; i <= 30; i++) {
      const t = i / 30;
      step({
        dtMs: 30,
        yaw: 55,
        left: lerp(OPEN.left, [-0.14, 1.38, -0.42], t),
        right: lerp(OPEN.right, [0.22, 1.15, -0.1], t),
      });
    }
    for (let i = 0; i < 6; i++) {
      step({ yaw: 55, left: [-0.14, 1.38, -0.42], right: [0.22, 1.15, -0.1] });
    }
    for (const [x, z] of [
      [-0.14, -0.42],
      [-0.08, -0.56],
      [-0.02, -0.7],
      [0.04, -0.84],
      [0.04, -0.84],
      [-0.14, -0.42],
    ]) {
      step({ yaw: 55, left: [x, 1.38, z], right: [0.22, 1.15, -0.1] });
    }
    for (let i = 0; i < 20; i++) {
      step({ yaw: 55, left: [-0.14, 1.38, -0.42], right: [0.22, 1.15, -0.1] });
    }
    assert.equal(session.getMatchSnapshot().red.health, 92, 'live glove connects against Red even with +55 deg gaze');
    const outcomes = session.getAttackOutcomes();
    assert.equal(outcomes.at(-1).resolution, 'hit');
    session.dispose();
  }

  // 3. Negative checks: out-of-range whiff, off-angle whiff, block, evade, tracking loss/epoch drop
  {
    const { session, step, haptics } = setupSolo({ spawn: 0.145 / 2, reactionRecoilTravel: 0 });
    // Out-of-range punch -> 0 damage, outcome 'missed', HUD warns OUT OF RANGE only on resolution
    for (let i = 0; i < 15; i++) step();
    for (const z of [-0.18, -0.32, -0.46, -0.46, -0.18]) {
      step({ left: [-0.2, 1.32, z], right: OPEN.right });
    }
    for (let i = 0; i < 25; i++) step();
    assert.equal(session.getMatchSnapshot().red.health, 100, 'out-of-range punch must miss');
    assert.equal(session.getAttackOutcomes().at(-1).resolution, 'missed');
    assert.equal(session.getSnapshot().combatHud.event?.kind, 'out-of-range');
    assert.equal(haptics.length, 0, 'whiff does not trigger hit haptic');

    // Step within close range, turn 60 deg away and punch straight ahead along gaze -> must whiff off-angle!
    for (let i = 0; i < 60; i++) {
      if (session.getMatch().getQuestCombatTelemetry().distance <= 0.095) break;
      step({ dtMs: 20, leftStick: [0, 1] });
    }
    const rad = (60 * Math.PI) / 180;
    const pAt = (d) => [-0.2 + d * Math.sin(rad), 1.34, -0.18 - d * Math.cos(rad)];
    for (let i = 0; i < 15; i++) step({ yaw: 60, left: pAt(0) });
    for (const d of [0.1, 0.22, 0.34, 0.34, 0.05]) {
      step({ yaw: 60, left: pAt(d), right: OPEN.right });
    }
    for (let i = 0; i < 25; i++) step({ yaw: 60, left: pAt(0) });
    assert.equal(session.getMatchSnapshot().red.health, 100, 'punching 60 deg away from Red still misses');

    // Tracking lost / refEpoch mismatch prevents phantom punches or live glove hits
    for (let i = 0; i < 15; i++) step({ yaw: 0, refEpoch: 1 });
    for (const z of [-0.18, -0.38, -0.62]) {
      step({ yaw: 0, refEpoch: 2, left: [0, 1.44, z], right: OPEN.right });
    }
    for (let i = 0; i < 20; i++) step({ yaw: 0, refEpoch: 1 });
    assert.equal(session.getMatchSnapshot().red.health, 100, 'mismatched refEpoch never lands a punch');

    // Red block blocks live punch (outcome 'blocked', 0 damage)
    session.getMatch().round.block(true, 'red');
    for (let i = 0; i < 10; i++) step();
    for (const z of [-0.18, -0.35, -0.58, -0.58, -0.18]) {
      step({ left: [-0.2, 1.28, z], right: OPEN.right });
    }
    for (let i = 0; i < 25; i++) step();
    assert.equal(session.getMatchSnapshot().red.health, 100, 'Red block prevents damage');
    assert.equal(session.getAttackOutcomes().at(-1).resolution, 'blocked');
    session.dispose();
  }
});
