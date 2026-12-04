const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ArenaMatch } = require('../src/features/arena-fighter/arena-match.ts');
const { contactBoxes } = require('../src/features/arena-fighter/arena-contact.ts');
const { QUEST_ARENA_RULES } = require('../src/features/quest-vr/quest-arena-session.ts');
const combatManifest = require('../assets/arena/combat-animation-manifest.json');
const collision = require('../assets/arena/combat-collision-data.json');

const DAZED = 'HitFrontDazed';
const directory = path.resolve(__dirname, '../assets/arena');

function readGLB(file) {
  const bytes = fs.readFileSync(path.join(directory, file));
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  const binHeader = 20 + jsonLength;
  const binary = bytes.subarray(binHeader + 8, binHeader + 8 + bytes.readUInt32LE(binHeader));
  const width = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const read = (index) => {
    const a = json.accessors[index],
      v = json.bufferViews[a.bufferView],
      w = width[a.type],
      offset = (v.byteOffset || 0) + (a.byteOffset || 0);
    return Array.from({ length: a.count }, (_, i) =>
      Array.from({ length: w }, (_, k) => binary.readFloatLE(offset + (i * w + k) * 4))
    );
  };
  return { json, read };
}

const degrees = (a, b) => {
  const d = Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0));
  return (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI;
};

for (const file of ['Mike_Player1_Blue_Combat_AR.glb', 'Mike_Player2_RedOrange_Combat_AR.glb']) {
  test(`${file}: dazed loop is seamless, smooth and blends a HitFront reel onto Idle`, () => {
    const { json, read } = readGLB(file);
    const clip = (name) => json.animations.find((a) => a.name === name);
    const dazed = clip(DAZED),
      idle = clip('Idle'),
      hit = clip('HitFront');
    assert.ok(dazed && idle && hit);
    assert.equal(dazed.channels.length, idle.channels.length);
    const entry = combatManifest.clips.find((c) => c.name === DAZED);
    assert.equal(entry.loopRecommended, true);
    assert.equal(entry.durationSeconds, 3);
    // One shared 30 Hz timeline drives every lane.
    assert.ok(dazed.samplers.every((s) => s.input === dazed.samplers[0].input));
    const timeline = read(dazed.samplers[0].input).map(([t]) => t);
    assert.equal(timeline.length, 91);
    assert.ok(Math.abs(timeline.at(-1) - 3) < 1e-6);
    const outputs = (animation) =>
      new Map(
        animation.channels.map((c) => [
          `${json.nodes[c.target.node].name}:${c.target.path}`,
          read(animation.samplers[c.sampler].output),
        ])
      );
    const dazedTracks = outputs(dazed),
      idleTracks = outputs(idle),
      hitTracks = outputs(hit);
    let largestStep = 0,
      largestHitStep = 0,
      largestEyeStep = 0,
      reel = 0;
    for (const [key, values] of dazedTracks) {
      const rotation = key.endsWith(':rotation');
      // Seam: the last key repeats the first, which is Idle's first frame.
      assert.deepEqual(values.at(-1), values[0], key);
      const idleStart = idleTracks.get(key)[0];
      for (let k = 0; k < values[0].length; k++)
        assert.ok(Math.abs(Math.abs(values[0][k]) - Math.abs(idleStart[k])) < 1e-5, key);
      if (!rotation) continue;
      // HitFront rolls the eyes about 95 degrees between two keys. The slowed reel spreads
      // that roll over several frames, so the eyes get their own bound.
      const eye = /^eye_[lr]:/.test(key);
      for (let i = 1; i < values.length; i++) {
        const step = degrees(values[i - 1], values[i]);
        if (eye) largestEyeStep = Math.max(largestEyeStep, step);
        else largestStep = Math.max(largestStep, step);
      }
      const source = hitTracks.get(key);
      for (let i = 1; i < source.length; i++)
        largestHitStep = Math.max(largestHitStep, degrees(source[i - 1], source[i]));
      // Mid-loop (1.5 s) holds the deepest reel. Idle is back at its first frame there.
      reel = Math.max(reel, degrees(values[45], idleStart));
    }
    // The original HitFront snapped through large per-key changes; the loop stays gentle.
    assert.ok(largestStep < 5, `largest dazed key step ${largestStep}`);
    assert.ok(largestStep < largestHitStep / 2, `${largestStep} vs ${largestHitStep}`);
    assert.ok(largestEyeStep < 15, `largest eye key step ${largestEyeStep}`);
    assert.ok(reel > 10, `reel ${reel}`);
  });
}

test('dazed collision bake loops without a seam and follows the visible reel', () => {
  const bake = collision.clips[DAZED];
  assert.equal(bake.frames.length, 181);
  const head = collision.groups.indexOf('head_01');
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let largest = 0;
  for (let i = 1; i < bake.frames.length; i++)
    for (let j = 0; j < collision.groups.length; j++)
      largest = Math.max(largest, distance(bake.frames[i - 1][j], bake.frames[i][j]));
  assert.ok(largest < 0.003, `largest 60 Hz box step ${largest}`);
  for (let j = 0; j < collision.groups.length; j++)
    assert.deepEqual(bake.frames.at(-1)[j], bake.frames[0][j]);
  // At the reel peak the head box sits behind its Idle position, as rendered.
  assert.ok(bake.frames[90][head][2] < collision.clips.Idle.frames[0][head][2] - 0.01);
  const pose = (elapsed) => ({ x: 0, z: 0, lift: 0, yaw: -90, clip: DAZED, elapsed });
  for (const elapsed of [0.25, 1.5, 2.9]) {
    const a = contactBoxes(pose(elapsed)),
      b = contactBoxes(pose(elapsed + 3));
    for (let j = 0; j < a.length; j++)
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[j].center[k] - b[j].center[k]) < 1e-9);
  }
  // Contact keeps cycling after the first loop instead of freezing on the last frame.
  const early = contactBoxes(pose(1.5))[head].center,
    later = contactBoxes(pose(3))[head].center;
  assert.ok(distance(early, later) > 0.01);
});

function harness() {
  const match = new ArenaMatch(
    'solo',
    1,
    () => 0,
    {
      ...QUEST_ARENA_RULES,
      health: 8,
      spawn: 0.05,
      cpuEnabled: false,
      punchHitstop: 0,
      uppercutHitstop: 0,
      blockHitstop: 0,
    },
    undefined,
    undefined,
    true
  );
  const token = match.attachSession(1);
  const tick = (seconds) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      for (const id of ['blue', 'red'])
        match.animationApplied(id, match.getSnapshot()[id].animationId);
      match.tick(token, 1 / 60);
    }
  };
  match.setLandscape(true);
  match.setTracking(token, true);
  match.setPlacement(token, true);
  for (const asset of ['arena', 'blue', 'red'])
    match.assetLoaded(token, match.getSnapshot().placementVersion, asset);
  tick(0.5);
  assert.equal(match.ready(), true);
  for (let i = 0; i < 8 && match.getSnapshot().stage !== 'fighting'; i++) tick(0.5);
  assert.equal(match.attack('punch'), true);
  for (let i = 0; i < 180 && !match.getSnapshot().finisherRemaining; i++) tick(1 / 60);
  assert.ok(match.getSnapshot().finisherRemaining > 4.9);
  return { match, tick, snapshot: () => match.getSnapshot() };
}

test('finisher plays one continuous dazed loop until the five-second timeout', () => {
  const h = harness();
  const { animationId } = h.snapshot().red;
  assert.equal(h.snapshot().red.clip, DAZED);
  assert.equal(h.snapshot().red.mode, 'hit');
  for (let i = 0; i < 4; i++) {
    h.tick(1);
    assert.equal(h.snapshot().red.clip, DAZED);
    assert.equal(h.snapshot().red.animationId, animationId);
  }
  h.tick(1.1);
  assert.equal(h.snapshot().finisherRemaining, 0);
  assert.equal(h.snapshot().red.clip, 'Defeat');
  h.tick(3);
  assert.deepEqual(h.snapshot().wins, { blue: 1, red: 0 });
});

for (const at of [0, 0.75, 1.5, 2.25, 3.4]) {
  test(`finisher uppercut connects with the dazed pose ${at}s into the window`, () => {
    const h = harness();
    h.tick(at);
    assert.equal(h.snapshot().red.clip, DAZED);
    assert.equal(h.match.attack('uppercut'), true);
    for (let i = 0; i < 60 && h.snapshot().red.mode !== 'launch'; i++) h.tick(1 / 60);
    assert.equal(h.snapshot().red.mode, 'launch');
    assert.equal(h.snapshot().stage, 'presenting');
    assert.equal(h.snapshot().finisherRemaining, 0);
  });
}
