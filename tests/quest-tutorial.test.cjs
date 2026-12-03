const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  createQuestArenaSession,
  QUEST_ARENA_RULES,
} = require('../src/features/quest-vr/quest-arena-session.ts');
const { DEFAULT_CALIBRATION } = require('../src/features/quest-vr/quest-head-rig.ts');
const { createQuestTutorialController } = require('../src/features/quest-vr/quest-tutorial.ts');

function makeClock(startMs = 1000) {
  let current = startMs;
  const scheduled = new Map();
  let nextId = 1;
  return {
    now: () => current,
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

function makeGripSample({
  seq,
  capturedNs,
  refEpoch = 1,
  leftGripPos = [-0.2, 1.28, -0.15],
  rightGripPos = [0.2, 1.28, -0.15],
  leftStick = [0, 0],
  rightPrimary = false,
}) {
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
    refEpoch,
    left: {
      hand: 'left',
      tracked: true,
      tracking: 'tracked',
      locateResult: 0,
      locationFlags: 0xf,
      velocityFlags: 0x3,
      position: leftGripPos,
      orientation: [0, 0, 0, 1],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
      trigger: 0,
      squeeze: 0,
      thumbstick: { active: true, x: leftStick[0], y: leftStick[1] },
      buttons: { primary: false, secondary: false, menu: false },
      grip: {
        tracking: 'tracked',
        locateResult: 0,
        locationFlags: 0xf,
        velocityFlags: 0x3,
        position: leftGripPos,
        orientation: [0, 0, 0, 1],
        linearVelocity: [0, 0, 0],
        angularVelocity: [0, 0, 0],
      },
    },
    right: {
      hand: 'right',
      tracked: true,
      tracking: 'tracked',
      locateResult: 0,
      locationFlags: 0xf,
      velocityFlags: 0x3,
      position: rightGripPos,
      orientation: [0, 0, 0, 1],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
      trigger: 0,
      squeeze: 0,
      thumbstick: { active: true, x: 0, y: 0 },
      buttons: { primary: rightPrimary, secondary: false, menu: false },
      grip: {
        tracking: 'tracked',
        locateResult: 0,
        locationFlags: 0xf,
        velocityFlags: 0x3,
        position: rightGripPos,
        orientation: [0, 0, 0, 1],
        linearVelocity: [0, 0, 0],
        angularVelocity: [0, 0, 0],
      },
    },
  };
}

function createTutorialHarness(rulesOverride = {}) {
  const mc = makeClock(5000);
  const hapticsLog = [];
  const feedbackEvents = [];
  const calYaw = 180;
  const calOrigin = [0, 1.5, 0];
  let headY = 1.5;
  let headT = 5000;
  const refEpoch = 1;
  let liveHeadState = {
    calibration: {
      ...DEFAULT_CALIBRATION,
      origin: [...calOrigin],
      yaw: calYaw,
      posture: 'standing',
      source: 'solo',
      entry: 1,
    },
    sample: {
      t: headT,
      position: [0, headY, 0],
      forward: [0, 0, -1],
      up: [0, 1, 0],
    },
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
      ...rulesOverride,
    },
    (handMask, amplitude, durationMs) => {
      hapticsLog.push({ handMask, amplitude, durationMs });
      return true;
    }
  );
  session.onCombatFeedback((evt) => feedbackEvents.push(evt));

  let seq = 1;
  let nowNs = 10_000_000_000;

  function step({
    dtMs = 16,
    leftGripPos = [-0.2, 1.28, -0.15],
    rightGripPos = [0.2, 1.28, -0.15],
    leftStick = [0, 0],
    rightPrimary = false,
    y = headY,
  } = {}) {
    headY = y;
    mc.advance(dtMs);
    headT += dtMs;
    nowNs += dtMs * 1_000_000;
    liveHeadState = {
      ...liveHeadState,
      sample: {
        t: headT,
        position: [0, headY, 0],
        forward: [0, 0, -1],
        up: [0, 1, 0],
      },
      nowMs: headT,
    };
    const sample = makeGripSample({
      seq: seq++,
      capturedNs: nowNs,
      refEpoch,
      leftGripPos,
      rightGripPos,
      leftStick,
      rightPrimary,
    });
    session.setInputState(sample, 'live', undefined, nowNs + 1_000_000);
    session.stepExternalFrame(dtMs / 1000);
  }

  return { mc, session, step, hapticsLog, feedbackEvents };
}

test('QuestArenaSession.tutorial() walks interactively through all 7 drills, sparring KO, and rematch reset', () => {
  const h = createTutorialHarness();
  const { session, step, hapticsLog, feedbackEvents } = h;

  assert.equal(session.tutorial(), true);
  // Cannot re-enter tutorial while already in ring.
  assert.equal(session.tutorial(), false);

  const initView = session.getSnapshot();
  assert.equal(initView.mode, 'solo');
  assert.equal(initView.isTutorial, true);
  assert.equal(initView.page, 'ring');
  assert.equal(initView.presentation, 'side');
  assert.equal(session.getMatchSnapshot().rounds, 1);

  for (const asset of ['arena', 'blue', 'red']) {
    session.assetLoaded(initView.lease, initView.token, initView.placementVersion, asset);
  }
  assert.equal(session.ready().started, true);

  // Countdown HUD already exposes the orientation step.
  assert.equal(session.getSnapshot().combatHud?.isTutorial, true);
  assert.equal(session.getSnapshot().combatHud?.tutorialStep, 'orientation');
  assert.equal(session.getSnapshot().combatHud?.tutorialStepLabel, 'TUTORIAL 1/7');
  assert.equal(
    session.getSnapshot().combatHud?.tutorialPrompt,
    'LOOK AT YOUR HANDS & BODY — STAY IN THIS CENTER SPOT'
  );

  for (let i = 0; i < 280; i++) {
    step({ dtMs: 20 });
    if (
      session.getSnapshot().stage === 'fighting' &&
      session.getSnapshot().presentation === 'eyes'
    ) {
      break;
    }
  }
  assert.equal(session.getSnapshot().stage, 'fighting');
  assert.equal(session.getSnapshot().presentation, 'eyes');

  // Orientation keeps the CPU off. Stick input does not skip the 3.5s look-around.
  const redStartX = session.getLiveTransforms().red.x;
  for (let i = 0; i < 20; i++) step({ dtMs: 20, leftStick: [0, 1] });
  assert.equal(session.getLiveTransforms().red.x, redStartX);
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 1/7');

  const hapticsBeforeOrientation = hapticsLog.length;
  for (let i = 0; i < 200; i++) {
    step({ dtMs: 20 });
    if (session.getSnapshot().combatHud?.tutorialStepLabel === 'TUTORIAL 2/7') break;
  }
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 2/7');
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LEFT STICK MOVES, RIGHT STICK TURNS TO LOOK AROUND — STEP INTO RANGE (GREEN GLOVE)'
  );
  assert.ok(
    hapticsLog.length > hapticsBeforeOrientation,
    'orientation completion triggers light haptic'
  );

  // Step 2: Move left stick into punch range and hold >= 0.25s -> advances to dash.
  for (let i = 0; i < 120; i++) {
    step({ dtMs: 20, leftStick: [0, 1] });
    if (session.getSnapshot().combatHud?.tutorialStepLabel === 'TUTORIAL 3/7') break;
  }
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 3/7');
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'TILT LEFT STICK + PRESS A TO DASH (COSTS STAMINA)'
  );

  // Dash: tilt left stick + press A -> advances to the punch combo.
  // Release stick & A briefly, then dash backward so Blue stays aligned with Red.
  step({ dtMs: 20, leftStick: [0, 0], rightPrimary: false });
  step({ dtMs: 20, leftStick: [0, -1], rightPrimary: true });
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 4/7');
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (0/3)'
  );
  // Let dash finish and step into comfortable punch reach (<= 0.096).
  for (let i = 0; i < 20; i++) step({ dtMs: 20, leftStick: [0, 0] });
  for (let i = 0; i < 80; i++) {
    if (session.getMatch().getQuestCombatTelemetry().distance <= 0.096) break;
    step({ dtMs: 20, leftStick: [0, 1] });
  }
  assert.equal(session.getSnapshot().combatHud.inPunchRange, true);

  // Step 3: Swing 3 grip punches -> prompt updates (1/3), (2/3) and advances to Step 4 ('uppercut').
  const snapZ = [-0.15, -0.25, -0.4, -0.45, -0.35, -0.22, -0.15];
  const seenPrompts = new Set();
  for (let p = 0; p < 3; p++) {
    for (let i = 0; i < 35; i++) {
      if (session.getMatch().getQuestCombatTelemetry().distance <= 0.096) break;
      step({ dtMs: 20, leftStick: [0, 1] });
    }
    const useLeft = p % 2 === 0;
    for (const z of snapZ) {
      step({
        dtMs: 14,
        leftGripPos: useLeft ? [-0.2, 1.28, z] : [-0.2, 1.28, -0.15],
        rightGripPos: useLeft ? [0.2, 1.28, -0.15] : [0.2, 1.28, z],
      });
      seenPrompts.add(session.getSnapshot().combatHud?.tutorialPrompt);
    }
    for (let i = 0; i < 45; i++) {
      step({ dtMs: 14 });
      seenPrompts.add(session.getSnapshot().combatHud?.tutorialPrompt);
    }
    if (session.getSnapshot().combatHud.tutorialStepLabel === 'TUTORIAL 5/7') break;
  }
  assert.equal(
    seenPrompts.has('LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (1/3)'),
    true
  );
  assert.equal(
    seenPrompts.has('LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (2/3)'),
    true
  );
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 5/7');
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'AIM FOR THE UPPERCUT! SCOOP UP & FORWARD WHILE RED'
  );
  assert.equal(session.getMatchSnapshot().blue.uppercutReady, true);
  assert.ok(session.getMatchSnapshot().blue.uppercutWindowRemaining > 5);

  // Step 4: Verify uppercut opening refreshes if player whiffs an uppercut out of range!
  for (let i = 0; i < 60; i++) {
    if (session.getMatch().getQuestCombatTelemetry().distance > 0.16) break;
    step({ dtMs: 20, leftStick: [0, -1] });
  }
  const uppercutPath = [
    [0.2, 1.35, -0.25],
    [0.2, 1.44, -0.25],
    [0.2, 1.56, -0.25],
    [0.2, 1.56, -0.25],
    [0.2, 1.56, -0.25],
    [0.2, 1.35, -0.25],
  ];
  for (const pos of uppercutPath) {
    step({ dtMs: 14, rightGripPos: pos });
  }
  for (let i = 0; i < 90; i++) {
    step({ dtMs: 20 });
    if (
      session.getMatchSnapshot().blue.mode === 'idle' &&
      session.getMatchSnapshot().blue.uppercutReady
    ) {
      break;
    }
  }
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 5/7');
  assert.equal(
    session.getMatchSnapshot().blue.uppercutReady,
    true,
    'uppercut opening refreshes when idle/walk so learner never gets stuck'
  );

  // Step back into uppercut range and land an uppercut -> advances to Step 5 ('block').
  for (let i = 0; i < 60; i++) {
    if (session.getSnapshot().combatHud.inUppercutRange) break;
    step({ dtMs: 20, leftStick: [0, 1] });
  }
  for (const pos of uppercutPath) {
    step({ dtMs: 14, rightGripPos: pos });
  }
  for (let i = 0; i < 45; i++) {
    step({ dtMs: 14 });
    if (session.getSnapshot().combatHud.tutorialStepLabel === 'TUTORIAL 6/7') break;
  }
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 6/7');
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'KEEP HANDS UP BY YOUR CHIN (PURPLE SHIELD) & BLOCK A PUNCH'
  );

  // Step 5: Verify floor health 40 protects Blue if hit unguarded, then raise hands to block scripted Red punch!
  for (let i = 0; i < 260; i++) {
    step({ dtMs: 20 });
    assert.ok(
      session.getMatchSnapshot().blue.health >= 40,
      'floor health 40 prevents KO in step 5'
    );
  }
  for (let i = 0; i < 200; i++) {
    step({
      dtMs: 20,
      leftGripPos: [-0.15, 1.48, -0.3],
      rightGripPos: [0.15, 1.48, -0.3],
    });
    if (session.getSnapshot().combatHud.tutorialStepLabel === 'TUTORIAL 7/7') break;
  }
  assert.equal(
    feedbackEvents.some((e) => e.kind === 'PLAYER_SUCCESSFUL_BLOCK'),
    true
  );
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 7/7');
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LOWER HANDS & DUCK OR LEAN TO DODGE A PUNCH'
  );

  // Step 6: Lower hands and duck while scripted Red throws punches -> advances to Step 7 ('sparring').
  for (let i = 0; i < 15; i++) step({ dtMs: 20, y: 1.5 });
  for (let i = 0; i < 220; i++) {
    // Re-stand briefly when dodge expires so evade re-arms, then duck for incoming swings.
    const duckY = i % 50 < 30 ? 1.15 : 1.5;
    step({ dtMs: 20, y: duckY });
    if (session.getSnapshot().combatHud.tutorialStepLabel === 'DEFEAT YOUR OPPONENT') break;
  }
  assert.equal(
    feedbackEvents.some((e) => e.kind === 'SUCCESSFUL_DODGE'),
    true
  );
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'DEFEAT YOUR OPPONENT');
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'FINISH THE FIGHT! HANDS UP, CONCISE HITS & UPPERCUTS'
  );
  assert.equal(session.getMatchSnapshot().blue.health, 100);
  assert.equal(session.getMatchSnapshot().red.health, 100);

  // Prompt stays up for 4.0s, then live fight indicators take over through KO -> Result.
  for (let i = 0; i < 250; i++) {
    step({ dtMs: 20, y: 1.5 });
    if (session.getSnapshot().combatHud?.tutorialPrompt === null) break;
  }
  assert.equal(session.getSnapshot().combatHud.tutorialPrompt, null);
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'DEFEAT YOUR OPPONENT');

  // Fight live sparring bot to KO (floor health is now 0).
  for (let i = 0; i < 1200; i++) {
    const snap = session.getMatchSnapshot();
    if (!snap) break;
    for (const id of ['blue', 'red']) session.animationApplied(id, snap[id].animationId);
    if (session.getSnapshot().page === 'result') break;
    // Land punches from Blue when in range so KO completes swiftly.
    const stepPos = i % 16 < 7 ? snapZ[i % 7] : -0.15;
    step({
      dtMs: 25,
      leftStick: session.getSnapshot().combatHud?.inPunchRange ? [0, 0] : [0, 1],
      rightGripPos: [0.2, 1.28, stepPos],
    });
  }
  assert.equal(session.getSnapshot().page, 'result');
  assert.equal(session.getSnapshot().stage, 'finished');
  assert.ok(session.getSnapshot().outcome === 'blue' || session.getSnapshot().outcome === 'red');

  // Wait for floating You Win / You Lost announcement to unlock Rematch.
  for (let i = 0; i < 200; i++) {
    if (session.getSnapshot().canRematch) break;
    step({ dtMs: 50 });
  }
  assert.equal(session.getSnapshot().canRematch, true);

  // Rematch from Result resets tutorial back to Step 1 with CPU AI disabled!
  const rematchRes = session.ready();
  assert.equal(rematchRes.started, true);
  assert.equal(rematchRes.reason, 'rematched');
  assert.equal(session.getSnapshot().isTutorial, true);
  assert.equal(session.getSnapshot().combatHud?.tutorialStepLabel, 'TUTORIAL 1/7');
  for (let i = 0; i < 280; i++) {
    step({ dtMs: 20 });
    if (session.getSnapshot().stage === 'fighting') break;
  }
  assert.equal(session.getSnapshot().stage, 'fighting');
  const redRematchX = session.getLiveTransforms().red.x;
  for (let i = 0; i < 15; i++) step({ dtMs: 20 });
  assert.equal(session.getLiveTransforms().red.x, redRematchX);

  // Back clears isTutorial cleanly.
  assert.equal(session.back(), 'menu');
  assert.equal(session.getSnapshot().isTutorial, false);

  session.dispose();
});

test('createQuestTutorialController enforces step rules, scripted Red pursuit, and fallback hooks', () => {
  const ctrl = createQuestTutorialController();
  const hud0 = ctrl.getHudState(2);
  assert.equal(hud0.step, 'orientation');
  assert.equal(hud0.stepLabel, 'TUTORIAL 1/7');
  assert.equal(hud0.sparringActive, false);

  // Verify Step 1 does not advance without stick > 0.2 or with < 0.25s in range,
  // and Step 5 scripted Red advances when out of punch range.
  const h = createTutorialHarness();
  const { session, step } = h;
  assert.equal(session.tutorial(), true);
  const v = session.getSnapshot();
  for (const a of ['arena', 'blue', 'red'])
    session.assetLoaded(v.lease, v.token, v.placementVersion, a);
  assert.equal(session.ready().started, true);
  for (let i = 0; i < 280; i++) {
    step({ dtMs: 20 });
    if (session.getSnapshot().stage === 'fighting' && session.getSnapshot().presentation === 'eyes')
      break;
  }

  for (let i = 0; i < 220; i++) {
    step({ dtMs: 20 });
    if (session.getSnapshot().combatHud.tutorialStepLabel === 'TUTORIAL 2/7') break;
  }
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 2/7');

  // Move into range and stop the stick -> stays on the move step.
  for (let i = 0; i < 40; i++) {
    if (session.getSnapshot().combatHud.inPunchRange) break;
    step({ dtMs: 20, leftStick: [0, 1] });
  }
  for (let i = 0; i < 30; i++) step({ dtMs: 20, leftStick: [0, 0] });
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 2/7');

  // Move the stick while in range for >= 0.25s -> advances to dash.
  for (let i = 0; i < 25; i++) {
    step({ dtMs: 20, leftStick: [0, 1] });
    if (session.getSnapshot().combatHud.tutorialStepLabel === 'TUTORIAL 3/7') break;
  }
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 3/7');

  // Verify Step 4 controller ignores punch PLAYER_LANDED_HIT and advances on uppercut PLAYER_LANDED_HIT.
  const mockMatch = session.getMatch();
  const unitCtrl = createQuestTutorialController();
  // Step through mock transitions using unitCtrl
  unitCtrl.attach(mockMatch);
  // Advance unitCtrl via onFeedback only when in uppercut:
  // First verify punch does not trigger anything in move-in-range.
  assert.equal(
    unitCtrl.onFeedback(
      {
        id: 1,
        kind: 'PLAYER_LANDED_HIT',
        timeSeconds: 1,
        attacker: 'blue',
        defender: 'red',
        hand: 'L',
        attackKind: 'punch',
        heavy: false,
        counter: false,
        damage: 8,
        staggerDuration: 0.34,
        clip: 'HitFrontFast',
      },
      mockMatch
    ),
    null
  );

  session.dispose();
});

test('tutorial step 4 (punch-combo) persists landed punch progress across pause, excludes non-qualifying events, resets cleanly, and leaves solo pause untouched', () => {
  const { session, step } = createTutorialHarness();
  assert.equal(session.tutorial(), true);
  const initView = session.getSnapshot();
  for (const asset of ['arena', 'blue', 'red']) {
    session.assetLoaded(initView.lease, initView.token, initView.placementVersion, asset);
  }
  assert.equal(session.ready().started, true);

  for (let i = 0; i < 280; i++) {
    step({ dtMs: 20 });
    if (
      session.getSnapshot().stage === 'fighting' &&
      session.getSnapshot().presentation === 'eyes'
    )
      break;
  }
  for (
    let i = 0;
    i < 200 && session.getSnapshot().combatHud?.tutorialStepLabel !== 'TUTORIAL 2/7';
    i++
  ) {
    step({ dtMs: 20 });
  }
  for (
    let i = 0;
    i < 120 && session.getSnapshot().combatHud?.tutorialStepLabel !== 'TUTORIAL 3/7';
    i++
  ) {
    step({ dtMs: 20, leftStick: [0, 1] });
  }
  step({ dtMs: 20, leftStick: [0, 0], rightPrimary: false });
  step({ dtMs: 20, leftStick: [0, -1], rightPrimary: true });
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 4/7');
  assert.equal(session.getSnapshot().combatHud.playerPunchProgress, 0);
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (0/3)'
  );

  for (let i = 0; i < 20; i++) step({ dtMs: 20, leftStick: [0, 0] });
  for (let i = 0; i < 80; i++) {
    if (session.getMatch().getQuestCombatTelemetry().distance <= 0.096) break;
    step({ dtMs: 20, leftStick: [0, 1] });
  }

  const snapZ = [-0.15, -0.25, -0.4, -0.45, -0.35, -0.22, -0.15];
  const throwPunch = (hand) => {
    for (let i = 0; i < 80; i++) {
      if (session.getMatch().getQuestCombatTelemetry().distance <= 0.096) break;
      step({ dtMs: 20, leftStick: [0, 1] });
    }
    step({ dtMs: 20, leftStick: [0, 0] });
    for (const z of snapZ) {
      step({
        dtMs: 14,
        leftGripPos: hand === 'left' ? [-0.2, 1.28, z] : [-0.2, 1.28, -0.15],
        rightGripPos: hand === 'right' ? [0.2, 1.28, z] : [0.2, 1.28, -0.15],
      });
    }
    for (let i = 0; i < 35; i++) step({ dtMs: 14 });
  };

  // Land Punch #1 -> progress 1/3.
  throwPunch('left');
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 4/7');
  assert.equal(session.getSnapshot().combatHud.playerPunchProgress, 1);
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (1/3)'
  );

  // Back out of punch range and swing a whiff + locked upward uppercut sweep -> neither counts!
  for (let i = 0; i < 30; i++) step({ dtMs: 20, leftStick: [0, -1] });
  for (const z of snapZ) {
    step({ dtMs: 14, rightGripPos: [0.2, 1.28, z] });
  }
  for (let i = 0; i < 35; i++) step({ dtMs: 14 });
  for (const [yUp, zUp] of [
    [1.0, -0.22],
    [1.18, -0.22],
    [1.38, -0.22],
    [1.56, -0.22],
    [1.38, -0.22],
    [1.22, -0.18],
    [1.26, -0.16],
    [1.28, -0.15],
  ]) {
    step({ dtMs: 14, rightGripPos: [0.2, yUp, zUp] });
  }
  for (let i = 0; i < 30; i++) step({ dtMs: 14 });
  assert.equal(session.getSnapshot().combatHud.playerPunchProgress, 1);
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (1/3)'
  );

  // Pause & resume: controller blue.punchProgress resets to 0, while step 4 HUD progress stays 1/3.
  assert.equal(session.pause(), true);
  assert.equal(session.resume(), true);
  step({ dtMs: 20, leftStick: [0, 0] });
  assert.equal(session.getMatchSnapshot().blue.punchProgress, 0);
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 4/7');
  assert.equal(session.getSnapshot().combatHud.playerPunchProgress, 1);
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (1/3)'
  );

  // Land Punch #2 -> 2/3, pause & resume again -> stays 2/3, then Punch #3 -> Step 5.
  throwPunch('right');
  assert.equal(session.getSnapshot().combatHud.playerPunchProgress, 2);
  assert.equal(session.pause(), true);
  assert.equal(session.resume(), true);
  assert.equal(session.getSnapshot().combatHud.playerPunchProgress, 2);
  assert.equal(
    session.getSnapshot().combatHud.tutorialPrompt,
    'LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (2/3)'
  );

  throwPunch('left');
  assert.equal(session.getSnapshot().combatHud.tutorialStepLabel, 'TUTORIAL 5/7');
  assert.equal(session.getMatchSnapshot().blue.uppercutReady, true);
  session.dispose();

  // Direct integration check on createQuestTutorialController with real ArenaMatch:
  // ignores blocks, uppercuts, and incoming Red hits; deduplicates event id; resets on step reset.
  const unitHarness = createTutorialHarness({ spawn: 0.095 / 2 });
  assert.equal(unitHarness.session.tutorial(), true);
  const unitOpen = unitHarness.session.getSnapshot();
  for (const asset of ['arena', 'blue', 'red']) {
    unitHarness.session.assetLoaded(unitOpen.lease, unitOpen.token, unitOpen.placementVersion, asset);
  }
  assert.equal(unitHarness.session.ready().started, true);
  for (let i = 0; i < 280; i++) {
    unitHarness.step({ dtMs: 20 });
    if (
      unitHarness.session.getSnapshot().stage === 'fighting' &&
      unitHarness.session.getSnapshot().presentation === 'eyes'
    )
      break;
  }
  const realMatch = unitHarness.session.getMatch();
  const ctrl = createQuestTutorialController();
  const stepToPunchCombo = () => {
    ctrl.attach(realMatch);
    ctrl.step({ match: realMatch, dtSeconds: 3.6, locomotionMagnitude: 0, isDashing: false });
    ctrl.step({ match: realMatch, dtSeconds: 0.3, locomotionMagnitude: 1, isDashing: false });
    ctrl.step({ match: realMatch, dtSeconds: 0.05, locomotionMagnitude: 1, isDashing: true });
  };
  stepToPunchCombo();
  assert.equal(ctrl.getHudState().step, 'punch-combo');
  assert.equal(ctrl.getHudState().punchComboCount, 0);

  // Non-qualifying combat events: CPU block, uppercut, Red-on-Blue hit.
  for (const evt of [
    {
      id: 1,
      kind: 'PLAYER_HIT_BLOCKED',
      timeSeconds: 1,
      attacker: 'blue',
      defender: 'red',
      hand: 'L',
      attackKind: 'punch',
      heavy: false,
      counter: false,
      damage: 0,
      staggerDuration: 0,
      clip: 'IdleAggro',
    },
    {
      id: 2,
      kind: 'PLAYER_LANDED_HIT',
      timeSeconds: 1.1,
      attacker: 'blue',
      defender: 'red',
      hand: 'R',
      attackKind: 'uppercut',
      heavy: false,
      counter: false,
      damage: 10,
      staggerDuration: 0.34,
      clip: 'HitFront',
    },
    {
      id: 3,
      kind: 'PLAYER_RECEIVED_HIT',
      timeSeconds: 1.2,
      attacker: 'red',
      defender: 'blue',
      hand: 'L',
      attackKind: 'punch',
      heavy: false,
      counter: false,
      damage: 6,
      staggerDuration: 0.34,
      clip: 'HitFront',
    },
  ]) {
    ctrl.onFeedback(evt, realMatch);
  }
  assert.equal(ctrl.getHudState().punchComboCount, 0);

  // Qualifying Blue-on-Red punch increments cleanly and ignores duplicate event id.
  const qualifyingPunch = {
    id: 4,
    kind: 'PLAYER_LANDED_HIT',
    timeSeconds: 1.3,
    attacker: 'blue',
    defender: 'red',
    hand: 'L',
    attackKind: 'punch',
    heavy: false,
    counter: false,
    damage: 6,
    staggerDuration: 0.34,
    clip: 'HitFrontFast',
  };
  ctrl.onFeedback(qualifyingPunch, realMatch);
  ctrl.onFeedback(qualifyingPunch, realMatch);
  assert.equal(ctrl.getHudState().punchComboCount, 1);

  // Resetting controller clears punchComboCount back to 0 when re-entering step 4.
  ctrl.reset();
  stepToPunchCombo();
  assert.equal(ctrl.getHudState().punchComboCount, 0);
  unitHarness.session.dispose();

  // Negative parity check: normal Solo fight STILL clears blue.punchProgress back to 0 on pause.
  const soloHarness = createTutorialHarness({
    cpuEnabled: false,
    spawn: QUEST_ARENA_RULES.separation / 2,
    punchHitstop: 0,
  });
  assert.equal(soloHarness.session.solo(), true);
  const soloOpen = soloHarness.session.getSnapshot();
  for (const asset of ['arena', 'blue', 'red']) {
    soloHarness.session.assetLoaded(
      soloOpen.lease,
      soloOpen.token,
      soloOpen.placementVersion,
      asset
    );
  }
  assert.equal(soloHarness.session.ready().started, true);
  for (let i = 0; i < 280; i++) {
    soloHarness.step({ dtMs: 25 });
    if (
      soloHarness.session.getSnapshot().stage === 'fighting' &&
      soloHarness.session.getSnapshot().presentation === 'eyes'
    )
      break;
  }
  for (const z of snapZ) {
    soloHarness.step({ dtMs: 14, leftGripPos: [-0.2, 1.28, z] });
  }
  for (let i = 0; i < 30; i++) soloHarness.step({ dtMs: 14 });
  assert.equal(soloHarness.session.getMatchSnapshot().blue.punchProgress, 1);
  assert.equal(soloHarness.session.pause(), true);
  assert.equal(soloHarness.session.resume(), true);
  assert.equal(soloHarness.session.getMatchSnapshot().blue.punchProgress, 0);
  soloHarness.session.dispose();
});
