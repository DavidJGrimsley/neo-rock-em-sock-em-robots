// Regression tests for the Quest A-button dash "does not always work" report (2026-12-03).
// Each session case replays an input sequence that dropped the dash before the fix.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { evaluateQuestDashInput } = require('../src/features/quest-vr/quest-locomotion.ts');
const { QUEST_TUNING } = require('../src/features/quest-vr/quest-tuning.ts');
const {
  QUEST_ARENA_RULES,
  createQuestArenaSession,
} = require('../src/features/quest-vr/quest-arena-session.ts');
const { createQuestHeadTracker } = require('../src/features/quest-vr/quest-head-tracker.ts');
const { ARENA_RULES } = require('../src/features/arena-fighter/arena-controller.ts');

const FRAME_NS = 13_900_000; // 72 Hz OpenXR frame
const FRAME_MS = FRAME_NS / 1e6;
const MS = 1_000_000;

let captureClockNs = 5_000_000_000;

function sample({ stick = [0, 0], a = false, capturedNs, seq = 1, refEpoch = 1 } = {}) {
  const cap = capturedNs ?? (captureClockNs += FRAME_NS);
  const hand = (name, position) => ({
    hand: name,
    position,
    orientation: [0, 0, 0, 1],
    positionValid: true,
    positionTracked: true,
    orientationTracked: true,
    tracking: 'tracked',
    linearVelocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
    thumbstick: { active: true, x: 0, y: 0 },
    trigger: { active: true, value: 0 },
    squeeze: { active: true, value: 0 },
    buttons: { primary: false, secondary: false, menu: false },
  });
  // Hands low at the sides: no guard, no punch.
  const left = hand('left', [0, 1.0, -0.2]);
  left.thumbstick = { active: true, x: stick[0], y: stick[1] };
  const right = hand('right', [0.2, 1.0, -0.2]);
  right.buttons = { primary: a, secondary: false, menu: null };
  return {
    seq,
    generation: 1,
    refEpoch,
    timestampNs: cap,
    displayTimeNs: cap,
    capturedNs: cap,
    focused: true,
    actionsReady: true,
    left,
    right,
  };
}

function headPose(yawDeg) {
  const r = (yawDeg * Math.PI) / 180;
  return { position: [0, 1.5, 0], forward: [Math.sin(r), 0, Math.cos(r)], up: [0, 1, 0] };
}

// ---------------------------------------------------------------------------------------------
// Evaluator

const evalHead = () => ({
  sample: { t: 1000, ...headPose(180) },
  calibration: { yaw: 180 },
  nowMs: 1005,
  refEpoch: 1,
});
const evalBase = () => ({
  status: 'live',
  inActiveFight: true,
  menuFocused: false,
  appActive: true,
  recenterNeutral: false,
  head: evalHead(),
});

test('dash press window is 150 ms on the capture clock', () => {
  assert.equal(QUEST_TUNING.dash.pressWindowMs, 150);
});

test('A pressed one frame before the stick leaves the deadzone still dashes once', () => {
  const t0 = 1_000 * MS;
  let state = { armed: true };
  // Press edge with the stick still inside the deadzone.
  let ev = evaluateQuestDashInput(state, {
    ...evalBase(),
    sample: sample({ stick: [0.12, 0], a: true, capturedNs: t0 }),
  });
  assert.equal(ev.triggered, false);
  assert.equal(ev.neutralized, false);
  assert.equal(ev.nextState.armed, false);
  assert.equal(ev.nextState.pressNs, t0);
  state = ev.nextState;

  // Next frame the stick is out: the same press dashes.
  ev = evaluateQuestDashInput(state, {
    ...evalBase(),
    sample: sample({ stick: [-1, 0], a: true, capturedNs: t0 + FRAME_NS }),
  });
  assert.equal(ev.triggered, true);
  assert.ok(ev.direction.strafe > 0.99);
  assert.equal(ev.nextState.pressNs, null);
  state = ev.nextState;

  // Holding A never repeats.
  for (let i = 2; i < 40; i++) {
    ev = evaluateQuestDashInput(state, {
      ...evalBase(),
      sample: sample({ stick: [-1, 0], a: true, capturedNs: t0 + i * FRAME_NS }),
    });
    assert.equal(ev.triggered, false);
    state = ev.nextState;
  }
});

test('a press never outlives its window, so A held on a neutral stick does not buffer', () => {
  const t0 = 2_000 * MS;
  const first = evaluateQuestDashInput(
    { armed: true },
    { ...evalBase(), sample: sample({ stick: [0, 0], a: true, capturedNs: t0 }) }
  );
  assert.equal(first.triggered, false);
  const inside = evaluateQuestDashInput(first.nextState, {
    ...evalBase(),
    sample: sample({ stick: [0, 1], a: true, capturedNs: t0 + 150 * MS }),
  });
  assert.equal(inside.triggered, true, 'stick at exactly the window edge still dashes');

  const late = evaluateQuestDashInput(first.nextState, {
    ...evalBase(),
    sample: sample({ stick: [0, 1], a: true, capturedNs: t0 + 151 * MS }),
  });
  assert.equal(late.triggered, false);
  assert.equal(late.nextState.pressNs, null);
  // A re-press is required after expiry.
  const still = evaluateQuestDashInput(late.nextState, {
    ...evalBase(),
    sample: sample({ stick: [0, 1], a: true, capturedNs: t0 + 170 * MS }),
  });
  assert.equal(still.triggered, false);
});

test('a quick tap released before the stick moves dashes inside the window only', () => {
  const t0 = 3_000 * MS;
  let s = evaluateQuestDashInput(
    { armed: true },
    { ...evalBase(), sample: sample({ stick: [0, 0], a: true, capturedNs: t0 }) }
  ).nextState;
  s = evaluateQuestDashInput(s, {
    ...evalBase(),
    sample: sample({ stick: [0, 0], a: false, capturedNs: t0 + 30 * MS }),
  }).nextState;
  assert.equal(s.armed, true);
  const ev = evaluateQuestDashInput(s, {
    ...evalBase(),
    sample: sample({ stick: [0, -1], a: false, capturedNs: t0 + 60 * MS }),
  });
  assert.equal(ev.triggered, true);
  assert.ok(ev.direction.advance < -0.99);
});

test('a controller rejection keeps the press live until accepted, then consumes it', () => {
  const t0 = 4_000 * MS;
  let accept = false;
  let attempts = 0;
  const tryDash = () => {
    attempts += 1;
    return accept;
  };
  let state = { armed: true };
  let fired = 0;
  for (let i = 0; i < 20; i++) {
    if (i === 6) accept = true; // e.g. cooldown or guard-exit ends ~83 ms after the press
    const ev = evaluateQuestDashInput(state, {
      ...evalBase(),
      tryDash,
      sample: sample({ stick: [1, 0], a: true, capturedNs: t0 + i * FRAME_NS }),
    });
    if (ev.triggered) fired += 1;
    state = ev.nextState;
  }
  assert.equal(fired, 1);
  assert.equal(attempts, 7, 'retries stop once the dash is accepted');

  // A rejection that outlasts the window drops the press.
  state = { armed: true };
  attempts = 0;
  for (let i = 0; i < 30; i++) {
    const ev = evaluateQuestDashInput(state, {
      ...evalBase(),
      tryDash: () => {
        attempts += 1;
        return false;
      },
      sample: sample({ stick: [1, 0], a: true, capturedNs: t0 + i * FRAME_NS }),
    });
    assert.equal(ev.triggered, false);
    state = ev.nextState;
  }
  assert.equal(attempts, Math.floor(150 / FRAME_MS) + 1);
  assert.equal(state.pressNs, null);
});

test('observe-only backlog samples track A edges without dashing or neutralizing', () => {
  const t0 = 5_000 * MS;
  let state = { armed: false };
  // Release then press inside a stalled batch.
  let ev = evaluateQuestDashInput(state, {
    ...evalBase(),
    observeOnly: true,
    sample: sample({ stick: [-1, 0], a: false, capturedNs: t0 }),
  });
  assert.equal(ev.nextState.armed, true);
  ev = evaluateQuestDashInput(ev.nextState, {
    ...evalBase(),
    observeOnly: true,
    sample: sample({ stick: [-1, 0], a: true, capturedNs: t0 + FRAME_NS }),
  });
  assert.equal(ev.triggered, false);
  assert.equal(ev.neutralized, false);
  assert.equal(ev.nextState.pressNs, t0 + FRAME_NS);
  // First fresh sample of the batch fires the recorded press.
  ev = evaluateQuestDashInput(ev.nextState, {
    ...evalBase(),
    sample: sample({ stick: [-1, 0], a: true, capturedNs: t0 + 8 * FRAME_NS }),
  });
  assert.equal(ev.triggered, true);
});

test('safety gates still clear a pending press', () => {
  const t0 = 6_000 * MS;
  const pending = evaluateQuestDashInput(
    { armed: true },
    { ...evalBase(), sample: sample({ stick: [0, 0], a: true, capturedNs: t0 }) }
  ).nextState;
  assert.equal(pending.pressNs, t0);
  for (const blocked of [
    { inActiveFight: false },
    { menuFocused: true },
    { appActive: false },
    { recenterNeutral: true },
    { status: 'stale' },
  ]) {
    const ev = evaluateQuestDashInput(pending, {
      ...evalBase(),
      ...blocked,
      sample: sample({ stick: [0, 1], a: true, capturedNs: t0 + FRAME_NS }),
    });
    assert.equal(ev.triggered, false, JSON.stringify(blocked));
    assert.equal(ev.neutralized, true);
    assert.equal(ev.nextState.pressNs, null);
  }
});

// ---------------------------------------------------------------------------------------------
// Real session + controller

function fightingSession() {
  let t = 1000;
  const frames = new Map();
  const timers = new Map();
  let nextId = 1;
  const clock = {
    now: () => t,
    schedule: (cb) => {
      const id = nextId++;
      timers.set(id, cb);
      return id;
    },
    cancel: (id) => timers.delete(id),
    scheduleFrame: (cb) => {
      const id = nextId++;
      frames.set(id, cb);
      return id;
    },
    cancelFrame: (id) => frames.delete(id),
  };
  const step = (ms = FRAME_MS) => {
    t += ms;
    const queued = [...frames.values()];
    frames.clear();
    for (const cb of queued) cb();
  };
  const tracker = createQuestHeadTracker({
    now: () => t,
    schedule: clock.schedule,
    cancel: clock.cancel,
    entries: () => 1,
    refSpaceEpoch: () => 1,
  });
  const session = createQuestArenaSession(clock, tracker, { cpuEnabled: false });
  for (let i = 0; i < 10; i++) {
    tracker.onCameraTransform(headPose(180));
    step(16);
  }
  assert.equal(session.solo(), true);
  const open = session.getSnapshot();
  tracker.calibrateForSolo(open.transforms.blue);
  for (const asset of ['arena', 'blue', 'red'])
    session.assetLoaded(open.lease, open.token, open.placementVersion, asset);
  assert.equal(session.ready().reason, 'started');
  for (let i = 0; i < 80 && session.getSnapshot().stage !== 'fighting'; i++) {
    step(120);
    tracker.onCameraTransform(headPose(180));
  }
  assert.equal(session.getSnapshot().stage, 'fighting');

  let seq = 1;
  const feed = (input, frames_ = 1) => {
    for (let i = 0; i < frames_; i++) {
      tracker.onCameraTransform(headPose(180));
      session.setInputState(sample({ ...input, seq: seq++ }), 'live');
      step();
    }
  };
  // Native kept sampling while the JS poll stalled; one late batch arrives.
  const feedBatch = (inputs, nowLagNs = 5 * MS) => {
    const base = captureClockNs;
    const batch = inputs.map((input, i) =>
      sample({ ...input, seq: seq++, capturedNs: base + (i + 1) * FRAME_NS })
    );
    captureClockNs = base + inputs.length * FRAME_NS;
    tracker.onCameraTransform(headPose(180));
    session.setInputState(batch.at(-1), 'live', batch, captureClockNs + nowLagNs);
    step();
  };
  /** Counts dash starts over `n` frames of `input`. */
  const countDashes = (input, n) => {
    let count = 0;
    let was = session.isDashing();
    for (let i = 0; i < n; i++) {
      feed(input);
      const now = session.isDashing();
      if (now && !was) count += 1;
      was = now;
    }
    return count;
  };
  const stamina = () => session.getMatchSnapshot().blue.guardStamina;
  feed({ stick: [0, 0] }, 5); // stick neutral clears the round-start carry latch
  return { session, feed, feedBatch, countDashes, stamina };
}

test('session: A one frame before the stick tilt dashes once and spends stamina once', () => {
  const h = fightingSession();
  const before = h.stamina();
  h.feed({ stick: [0, 0], a: true });
  assert.equal(h.session.isDashing(), false);
  assert.equal(h.countDashes({ stick: [-1, 0], a: true }, 1), 1);
  assert.equal(h.stamina(), before - QUEST_ARENA_RULES.dashStaminaCost);
  // Hold A and the stick for 3 s: still exactly that one dash.
  assert.equal(h.countDashes({ stick: [-1, 0], a: true }, 216), 0);
});

test('session: a press just before post-dash cooldown ends dashes when it ends', () => {
  const h = fightingSession();
  h.feed({ stick: [-1, 0], a: true });
  assert.equal(h.session.isDashing(), true);
  // dashDuration + dashRecovery = 0.49 s; press ~100 ms early and hold.
  h.feed({ stick: [-1, 0] }, 27);
  assert.equal(h.countDashes({ stick: [1, 0], a: true }, 20), 1);
});

test('session: a press far too early in cooldown is still refused (cooldown kept)', () => {
  const h = fightingSession();
  h.feed({ stick: [-1, 0], a: true });
  h.feed({ stick: [-1, 0] }, 20); // ~0.28 s: 0.21 s of cooldown left, beyond the window
  assert.equal(h.countDashes({ stick: [1, 0], a: true }, 40), 0);
});

test('session: a press during a JS stall is kept, and backlog never cancels a dash', () => {
  // Press lands in the stale head of the batch and A stays held.
  let h = fightingSession();
  h.feedBatch(
    Array.from({ length: 11 }, (_, i) => ({ stick: [-1, 0], a: i >= 2 })),
    5 * MS
  );
  assert.equal(h.session.isDashing(), true);

  // A dash in flight survives a 125 ms catch-up batch.
  h = fightingSession();
  h.feed({ stick: [-1, 0], a: true });
  assert.equal(h.session.isDashing(), true);
  h.feedBatch(Array.from({ length: 9 }, () => ({ stick: [-1, 0], a: true })));
  assert.equal(h.session.isDashing(), true);

  // A batch whose newest sample is itself stale is a dead source: still neutralized.
  h = fightingSession();
  h.feed({ stick: [-1, 0], a: true });
  h.feedBatch(
    Array.from({ length: 3 }, () => ({ stick: [-1, 0], a: true })),
    300 * MS
  );
  assert.equal(h.session.isDashing(), false);
});

test('session: stamina lockout, wall/opponent collision and phone rules are unchanged', () => {
  const h = fightingSession();
  let dashes = 0;
  for (let k = 0; k < 5; k++) {
    h.feed({ stick: [k % 2 ? 1 : -1, 0] });
    dashes += h.countDashes({ stick: [k % 2 ? 1 : -1, 0], a: true }, 12);
    h.feed({ stick: [0, 0] }, 30);
  }
  assert.equal(dashes, 4, '100 stamina at 30 per dash: the 4th empties it, the 5th is locked');
  assert.equal(h.stamina(), 0);

  // Flush against the opponent: a forward dash is refused even inside the window.
  const g = fightingSession();
  g.feed({ stick: [0, 1] }, 200);
  const before = g.session.getLiveTransforms();
  assert.equal(g.countDashes({ stick: [0, 1], a: true }, 12), 0);
  const after = g.session.getLiveTransforms();
  const sep = Math.hypot(after.blue.x - after.red.x, after.blue.z - after.red.z);
  assert.ok(sep + 1e-9 >= QUEST_ARENA_RULES.separation);
  assert.ok(Math.hypot(after.blue.x - before.blue.x, after.blue.z - before.blue.z) < 0.01);

  assert.equal(ARENA_RULES.dashEnabled, false);
  assert.equal(ARENA_RULES.dashStaminaCost, 0);
});
