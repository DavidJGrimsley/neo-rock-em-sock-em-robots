const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_CALIBRATION } = require('../src/features/quest-vr/quest-head-rig.ts');
const { createQuestArenaSession } = require('../src/features/quest-vr/quest-arena-session.ts');

function manualClock(startMs = 1000) {
  let current = startMs;
  return {
    now: () => current,
    advance(ms) {
      current += ms;
    },
    clock: {
      now: () => current,
      schedule(cb, delayMs) {
        return { cb, at: current + delayMs };
      },
      cancel() {},
      scheduleFrame(cb) {
        return cb;
      },
      cancelFrame() {},
    },
  };
}

function hand(side, position) {
  return {
    hand: side,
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
    thumbstick: { active: true, x: 0, y: 0 },
    buttons: { primary: false, secondary: false, menu: false },
    grip: {
      tracking: 'tracked',
      locateResult: 0,
      locationFlags: 0xf,
      velocityFlags: 0x3,
      position,
      orientation: [0, 0, 0, 1],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
    },
  };
}

function makeSample(seq, overrides = {}) {
  return {
    seq,
    displayTimeNs: seq * 13_888_889,
    capturedNs: seq * 13_888_889 + 500,
    ageMs: 0,
    syncResult: 0,
    sessionState: 5,
    focused: true,
    actionsReady: true,
    generation: 1,
    refEpoch: 1,
    left: hand('left', [-0.2, 1.2, -0.1]),
    right: hand('right', [0.2, 1.2, -0.1]),
    ...overrides,
  };
}

function createHead(sample) {
  const listeners = new Set();
  let reanchors = 0;
  const state = {
    calibration: {
      origin: [0, 0, 0],
      yaw: 180,
      posture: 'standing',
      source: 'default',
      entry: 0,
    },
    sample,
    recentering: false,
    refEpoch: 1,
    nowMs: sample.t,
    referenceResets: 0,
  };
  return {
    state,
    reanchors: () => reanchors,
    look(position, forward, t) {
      state.sample = { t, position, forward, up: [0, 1, 0] };
      state.nowMs = t;
    },
    emit(event) {
      for (const listener of listeners) listener(event);
    },
    source: {
      getLiveHeadState: () => state,
      getSnapshot: () => ({ calibration: state.calibration }),
      subscribeLive(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      reanchorForRound() {
        reanchors += 1;
        return true;
      },
    },
  };
}

function nearYaw(actual, expected) {
  const delta = Math.abs(((((actual - expected) % 360) + 540) % 360) - 180);
  assert.ok(delta < 1e-6, `yaw ${actual} != ${expected}`);
}

test('menu anchor stays upright across menus, steep looks, recenter, and focus return', () => {
  const mc = manualClock(2000);
  const head = createHead({
    t: 2000,
    position: [0.3, 1.62, -0.2],
    forward: [0, -1, 0],
    up: [0, 1, 0],
  });
  const session = createQuestArenaSession(mc.clock, head.source);
  const opened = session.getSnapshot();
  assert.equal(opened.page, 'menu');
  assert.equal(opened.menuVisible, true);
  assert.ok(opened.menuAnchor);
  nearYaw(opened.menuAnchor.yaw, DEFAULT_CALIBRATION.yaw);
  assert.equal(opened.menuAnchor.origin[1], 1.62);
  assert.equal(opened.pauseCalibration, null);

  head.look([0.2, 1.6, -0.4], [1, 0, 0], 2100);
  session.setInputState(
    makeSample(1, { capturedNs: 2_100_000_000 }),
    'live',
    undefined,
    2_100_000_000
  );
  assert.equal(session.getSnapshot().menuAnchor.origin[1], 1.62);
  nearYaw(session.getSnapshot().menuAnchor.yaw, DEFAULT_CALIBRATION.yaw);

  head.look([0.15, 1.7, -0.1], [0.05, -0.99, 0.02], 2200);
  head.state.referenceResets += 1;
  head.emit('recenter');
  const recentered = session.getSnapshot();
  assert.equal(recentered.paused, false);
  assert.equal(head.state.calibration.source, 'default');
  assert.equal(recentered.pauseCalibration, null);
  assert.equal(recentered.menuAnchor.origin[0], 0.15);
  assert.equal(recentered.menuAnchor.origin[1], 1.7);
  assert.equal(recentered.menuAnchor.origin[2], -0.1);
  nearYaw(recentered.menuAnchor.yaw, 90);
  assert.equal(head.reanchors(), 0);

  head.look([0.05, 1.58, 0.2], [0, 0, -1], 2300);
  session.setInputState(
    makeSample(2, { focused: false, actionsReady: false, capturedNs: 2_300_000_000 }),
    'unfocused'
  );
  session.setInputState(
    makeSample(3, { refEpoch: 9, capturedNs: 2_400_000_000 }),
    'live',
    undefined,
    2_400_000_000
  );
  nearYaw(session.getSnapshot().menuAnchor.yaw, 90);
  assert.deepEqual(session.getSnapshot().menuAnchor.origin, [0.15, 1.7, -0.1]);
  head.look([0.05, 1.58, 0.2], [0, 0, -1], 2500);
  session.setInputState(
    makeSample(4, { refEpoch: 1, capturedNs: 2_500_000_000 }),
    'live',
    undefined,
    2_500_000_000
  );
  assert.deepEqual(session.getSnapshot().menuAnchor.origin, [0.05, 1.58, 0.2]);
  nearYaw(session.getSnapshot().menuAnchor.yaw, 180);

  assert.equal(session.solo(), true);
  const ring = session.getSnapshot();
  assert.equal(ring.page, 'ring');
  assert.equal(ring.menuVisible, true);
  assert.equal(ring.menuAnchor.origin[1], 1.58);
  for (const asset of ['arena', 'blue', 'red']) {
    const view = session.getSnapshot();
    session.assetLoaded(view.lease, view.token, view.placementVersion, asset);
  }
  assert.equal(session.ready().started, true);
  assert.equal(session.pause(), true);
  const pause = session.getSnapshot();
  assert.equal(pause.page, 'pause');
  assert.equal(pause.paused, true);
  assert.ok(pause.menuAnchor);
  assert.ok(pause.pauseCalibration);
  assert.equal(pause.menuAnchor.origin[1], 1.58);
  session.showPauseSettings(true);
  assert.equal(session.getSnapshot().page, 'settings');
  assert.equal(session.getSnapshot().menuVisible, true);
  assert.equal(session.getSnapshot().menuAnchor.origin[1], 1.58);
  assert.equal(head.reanchors(), 0);
  session.dispose();
});

test('result menu captures an upright anchor and a hidden fight clears it', () => {
  const mc = manualClock(3000);
  const head = createHead({
    t: 3000,
    position: [0.1, 1.55, -0.25],
    forward: [1, 0, 0],
    up: [0, 1, 0],
  });
  // Match calibration yaw to the +X look so combat yaw stays on Red. The anchor still reads the eye forward.
  head.state.calibration = { ...head.state.calibration, yaw: 90 };
  const session = createQuestArenaSession(mc.clock, head.source, {
    cpuEnabled: false,
    health: 8,
    spawn: 0.04,
    punchHitstop: 0,
    uppercutHitstop: 0,
    blockHitstop: 0,
    punchRest: 0,
  });
  assert.equal(session.solo(), true);
  for (const asset of ['arena', 'blue', 'red']) {
    const view = session.getSnapshot();
    session.assetLoaded(view.lease, view.token, view.placementVersion, asset);
  }
  assert.equal(session.ready().started, true);
  const match = session.getMatch();
  for (let i = 0; i < 4000 && session.getSnapshot().page !== 'result'; i++) {
    mc.advance(50);
    const snap = match.getSnapshot();
    for (const id of ['blue', 'red']) session.animationApplied(id, snap[id].animationId);
    if (snap.stage === 'fighting' && snap.red.health > 0 && snap.blue.mode === 'idle') {
      match.attack('punch', snap.roundId, 'L');
    }
    session.stepExternalFrame(0.05);
    if (session.getSnapshot().stage === 'fighting') {
      assert.equal(session.getSnapshot().menuVisible, false);
      assert.equal(session.getSnapshot().menuAnchor, null);
    }
  }
  const result = session.getSnapshot();
  assert.equal(result.page, 'result');
  assert.equal(result.menuVisible, true);
  assert.ok(result.menuAnchor);
  assert.equal(result.menuAnchor.origin[1], 1.55);
  nearYaw(result.menuAnchor.yaw, 90);
  assert.equal(head.reanchors() > 0, true);
  session.dispose();
});

test('menus wait for the first fresh upright head pose before latching', () => {
  const mc = manualClock(5000);
  const head = createHead({
    t: 4000,
    position: [0.4, 1.5, 0.1],
    forward: [0, 0, -1],
    up: [0, 1, 0],
  });
  head.state.nowMs = 5000;
  const session = createQuestArenaSession(mc.clock, head.source);
  assert.equal(session.getSnapshot().page, 'menu');
  assert.equal(session.getSnapshot().menuAnchor, null);

  head.look([0.4, 1.5, 0.1], [0, -1, 0], 5000);
  session.setInputState(
    makeSample(1, { capturedNs: 5_000_000_000 }),
    'live',
    undefined,
    5_000_000_000
  );
  assert.equal(session.getSnapshot().menuAnchor, null);

  head.look([0.2, 1.48, -0.3], [0, 0, -1], 5100);
  session.setInputState(
    makeSample(2, { capturedNs: 5_100_000_000 }),
    'live',
    undefined,
    5_100_000_000
  );
  const latched = session.getSnapshot().menuAnchor;
  assert.ok(latched);
  assert.deepEqual(latched.origin, [0.2, 1.48, -0.3]);
  nearYaw(latched.yaw, 180);
  session.dispose();
});
