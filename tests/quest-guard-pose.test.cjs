const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const { compileFunction } = require('node:vm');
const { sweptContact } = require('../src/features/arena-fighter/arena-contact.ts');
const {
  QUEST_WORLD_SCALE,
  ROBOT_EYE_MODEL,
} = require('../src/features/quest-vr/quest-head-rig.ts');
const { fighterScale } = require('../assets/arena/combat-collision-data.json');
const { files, questCombo } = require('../assets/arena/fighter-animation-manifest.json');
const { clips: combatClips } = require('../assets/arena/combat-animation-manifest.json');

// Reuse the mesh reader and pose math without running the asset-writing CLI.
const extractor = require.resolve('../scripts/quest-first-person-extract.cjs');
const helpers = fs.readFileSync(extractor, 'utf8').split(/\r?\nfunction main\(/)[0];
const { readGlb, readElements, nodeWorlds, localMatrix, multiply, slerpQuat } = compileFunction(
  helpers + '\nreturn { readGlb, readElements, nodeWorlds, localMatrix, multiply, slerpQuat };',
  ['require', '__dirname'],
  { filename: extractor }
)(createRequire(extractor), path.dirname(extractor));

const arena = path.resolve(__dirname, '../assets/arena');
const sampleRate = 120;
const minimumHeadGap = 0.02;
const guardStartup = 0.05;
const separation = 0.09;
const eyePlane = separation - ROBOT_EYE_MODEL[2] * fighterScale;
const guardLoops = ['BlockHold', 'BlockAdvance', 'BlockStrafeLeft', 'BlockStrafeRight'];
const guardClips = ['BlockEnter', 'BlockExit', 'BlockHit', ...guardLoops];
const locomotion = ['IdleAggro', 'WalkForward', 'WalkBackward', 'StrafeLeft', 'StrafeRight'];
const lerp = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const offset = (a, b) => a.map((value, i) => value - b[i]);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const unit = (v) => v.map((value) => value / Math.hypot(...v));
const guardPlanes = [
  [0, -0.2, 1],
  [0, -0.4, 1],
  [0.2, -0.2, 1],
  [0.4, -0.2, 1],
  [0.4, 0, 1],
  [0.65, 0.13, 1],
  [0, -1, 0.5],
  [0.25, -1, 0.5],
  [0.5, -1, 0.5],
  [1, 0, 0.75],
  [1, -0.25, 0.5],
  [1, -0.75, 0.25],
  [1, -1, 0.25],
  [0.75, -1, 0.25],
  [1, -0.75, 0.5],
  [1, -1, 0.5],
];

function sampleTimes(duration) {
  const steps = Math.ceil(duration * sampleRate - 1e-5);
  return Array.from({ length: steps }, (_, i) => i / sampleRate).concat(duration);
}

function bracket(times, time) {
  const after = times.findIndex((key) => key > time);
  if (after < 0) return [times.length - 1, times.length - 1, 0];
  if (after === 0) return [0, 0, 0];
  const before = after - 1;
  return [before, after, (time - times[before]) / (times[after] - times[before])];
}

function readPose(glb) {
  const { json } = glb;
  const { joints } = json.skins[0];
  const inverseBind = readElements(glb, json.skins[0].inverseBindMatrices);
  const cache = new Map();
  const read = (i) => {
    if (!cache.has(i)) cache.set(i, readElements(glb, i));
    return cache.get(i);
  };
  const clips = new Map(
    json.animations.map((animation) => {
      const channels = animation.channels.map(({ target, sampler }) => {
        const { input, output } = animation.samplers[sampler];
        return { ...target, times: read(input), values: read(output) };
      });
      const timeline = [...new Set(channels.flatMap(({ times }) => times))].sort((a, b) => a - b);
      return [animation.name, { channels, timeline, keyPoses: new Map() }];
    })
  );

  const names = joints.map((index) => json.nodes[index].name);
  const skeletonRoot = names.indexOf('root');
  const neck = names.indexOf('neck_01');
  const leftClavicle = names.indexOf('clavicle_l');
  const leftHand = names.indexOf('hand_l');
  const rightClavicle = names.indexOf('clavicle_r');
  const rightHand = names.indexOf('hand_r');
  const backProp = names.indexOf('PropBack');
  const groups = { head: [], hand_l: [], hand_r: [], forearm_l: [], forearm_r: [] };
  for (const mesh of json.meshes) {
    if (mesh.name.startsWith('Mike_Body_LED')) continue;
    for (const primitive of mesh.primitives) {
      const attrs = primitive.attributes;
      const weights = read(attrs.WEIGHTS_0),
        skinJoints = read(attrs.JOINTS_0);
      read(attrs.POSITION).forEach(([x, y, z], i) => {
        const w = weights[i],
          js = skinJoints[i],
          dominant = js[w.indexOf(Math.max(...w))];
        const name = names[dominant];
        const group =
          dominant >= neck && dominant < leftClavicle
            ? 'head'
            : dominant >= leftHand && dominant < rightClavicle
              ? 'hand_l'
              : dominant >= rightHand && dominant < backProp
                ? 'hand_r'
                : name.replace(/^lowerarm_/, 'forearm_');
        if (!groups[group]) return;
        groups[group].push({ x, y, z, joints: js, weights: w });
      });
    }
  }
  assert.ok(Object.values(groups).every((group) => group.length > 500));

  function keyPose(clip, index) {
    if (clip.keyPoses.has(index)) return clip.keyPoses.get(index);
    const nodes = json.nodes.map((node) => ({ ...node }));
    for (const { node, path: prop, times, values } of clip.channels) {
      const [before, after, fraction] = bracket(times, clip.timeline[index]);
      nodes[node][prop] =
        prop === 'rotation'
          ? slerpQuat(values[before], values[after], fraction)
          : lerp(values[before], values[after], fraction);
    }
    const worlds = nodeWorlds(nodes);
    const pose = joints.map((node) => worlds[node]);
    clip.keyPoses.set(index, pose);
    return pose;
  }

  function poseAt(name, time) {
    const clip = clips.get(name);
    const [before, after, fraction] = bracket(clip.timeline, time);
    const a = keyPose(clip, before);
    if (fraction <= 1e-8) return a;
    const b = keyPose(clip, after);
    // Viro interpolates the baked skeletal matrices between keys.
    return a.map((matrix, i) => lerp(matrix, b[i], fraction));
  }

  const skinnedPoses = new WeakMap();
  function renderedVertices(pose, name) {
    if (!skinnedPoses.has(pose)) {
      skinnedPoses.set(pose, {
        matrices: pose.map((world, i) => multiply(world, inverseBind[i])),
        vertices: {},
      });
    }
    const { matrices, vertices } = skinnedPoses.get(pose);
    if (vertices[name]) return vertices[name];
    const points = new Float64Array(groups[name].length * 3);
    let index = 0;
    for (const { x, y, z, joints: js, weights } of groups[name]) {
      let px = 0,
        py = 0,
        pz = 0;
      for (let i = 0; i < js.length; i++) {
        const weight = weights[i];
        if (!weight) continue;
        const m = matrices[js[i]];
        px += weight * (m[0] * x + m[4] * y + m[8] * z + m[12]);
        py += weight * (m[1] * x + m[5] * y + m[9] * z + m[13]);
        pz += weight * (m[2] * x + m[6] * y + m[10] * z + m[14]);
      }
      points[index++] = px;
      points[index++] = py;
      points[index++] = pz;
    }
    vertices[name] = points;
    return points;
  }

  function bounds(pose, name) {
    const points = renderedVertices(pose, name);
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points.length; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], points[i + axis]);
        max[axis] = Math.max(max[axis], points[i + axis]);
      }
    }
    return { min, max };
  }

  function extent(pose, name, [x, y, z], reduce, initial) {
    const points = renderedVertices(pose, name);
    let edge = initial;
    for (let i = 0; i < points.length; i += 3) {
      edge = reduce(edge, points[i] * x + points[i + 1] * y + points[i + 2] * z);
    }
    return edge;
  }

  const clavicleAnchors = Object.fromEntries(
    ['l', 'r'].map((side) => {
      const node = joints[names.indexOf(`clavicle_${side}`)];
      const parent = json.nodes.findIndex(({ children }) => children?.includes(node));
      return [side, [joints.indexOf(parent), localMatrix(json.nodes[node])]];
    })
  );

  return {
    bounds,
    extent,
    poseAt,
    bone: (pose, name) => pose[names.indexOf(name)],
    clavicleAnchor: (pose, side) => {
      const [parent, bindLocal] = clavicleAnchors[side];
      return multiply(pose[parent], bindLocal).slice(12, 15);
    },
    duration: (name) => clips.get(name).timeline.at(-1),
    rootHeight: (pose) => pose[skeletonRoot][13],
  };
}

function matrixTrs(m) {
  const scale = [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]));
  const [xx, yx, zx] = m.slice(0, 3).map((v) => v / scale[0]);
  const [xy, yy, zy] = m.slice(4, 7).map((v) => v / scale[1]);
  const [xz, yz, zz] = m.slice(8, 11).map((v) => v / scale[2]);
  const candidates = [1 + xx - yy - zz, 1 - xx + yy - zz, 1 - xx - yy + zz, 1 + xx + yy + zz];
  const index = candidates.indexOf(Math.max(...candidates));
  const s = 2 * Math.sqrt(candidates[index]);
  const rotation = [
    [s / 4, (xy + yx) / s, (xz + zx) / s, (zy - yz) / s],
    [(xy + yx) / s, s / 4, (yz + zy) / s, (xz - zx) / s],
    [(xz + zx) / s, (yz + zy) / s, s / 4, (yx - xy) / s],
    [(zy - yz) / s, (xz - zx) / s, (yx - xy) / s, s / 4],
  ][index];
  const norm = Math.hypot(...rotation);
  return { translation: m.slice(12, 15), scale, rotation: rotation.map((q) => q / norm) };
}

function blendWorld(fromPose, toPose, fraction) {
  const weight = fraction * fraction * (3 - 2 * fraction);
  return fromPose.map((matrix, i) => {
    const from = matrixTrs(matrix);
    const to = matrixTrs(toPose[i]);
    return localMatrix({
      translation: lerp(from.translation, to.translation, weight),
      rotation: slerpQuat(from.rotation, to.rotation, weight),
      scale: lerp(from.scale, to.scale, weight),
    });
  });
}

const headGapScale = fighterScale * QUEST_WORLD_SCALE;
const sidePlanes = {
  l: guardPlanes.map(unit),
  r: guardPlanes.map(([x, y, z]) => unit([-x, y, z])),
};

function checkGuard(reader, pose, label) {
  const head = reader.bounds(pose, 'head');
  return Math.min(
    ...['l', 'r'].flatMap((side) =>
      ['hand', 'forearm'].map((region) => {
        const name = `${region}_${side}`;
        const arm = reader.bounds(pose, name);
        let gap = Math.max(
          ...head.min.map((value, i) => value - arm.max[i]),
          ...arm.min.map((value, i) => value - head.max[i])
        );
        // Diagonal planes can separate the cheek and glove at the edge of
        // the face, even when their axis-aligned bounds overlap.
        for (const axis of sidePlanes[side]) {
          if (gap * headGapScale >= minimumHeadGap) break;
          const nearest = reader.extent(pose, name, axis, Math.min, Infinity);
          const farthest = reader.extent(pose, 'head', axis, Math.max, -Infinity);
          gap = Math.max(gap, nearest - farthest);
        }
        // A gap between all skinned vertices bounds the rendered surface clearance.
        const meters = gap * headGapScale;
        assert.ok(meters >= minimumHeadGap, `${label}, ${name}: ${(meters * 1000).toFixed(1)} mm`);
        return meters;
      })
    )
  );
}

function checkArmPose(reader, pose, name, time, duration, raised) {
  const label = `${name} at ${time}s`;
  const front = reader.bounds(pose, 'head').max[2];
  const [headX, headY] = reader.bone(pose, 'head_01').slice(12, 15);
  for (const [side, sign] of [
    ['l', 1],
    ['r', -1],
  ]) {
    const bone = (name) => reader.bone(pose, `${name}_${side}`);
    const position = (name) => bone(name).slice(12, 15);
    const shoulder = position('upperarm');
    const elbow = position('lowerarm');
    const wrist = position('hand');
    const upper = offset(elbow, shoulder);
    assert.ok(upper[1] < -0.045, `${label} ${side} elbow below shoulder`);
    assert.ok(Math.abs(upper[0]) < 0.16 && upper[2] < 0.185, `${label} ${side} elbow tuck`);
    const clavicleShift = offset(position('clavicle'), reader.clavicleAnchor(pose, side));
    assert.ok(
      clavicleShift[2] >= -1e-5 && Math.hypot(...clavicleShift) <= 0.28001,
      `${label} ${side} clavicle protraction`
    );

    const fingers = unit(bone('hand').slice(8, 11)).map((v) => -v);
    const dorsum = unit(bone('hand').slice(4, 7));
    const forearmBack = unit(bone('lowerarm').slice(4, 7));
    assert.ok(dot(fingers, unit(offset(wrist, elbow))) > 0.98, `${label} ${side} wrist line`);
    assert.ok(dot(dorsum, forearmBack) > 0.97, `${label} ${side} wrist roll`);
    if (raised) {
      const anchorZ = shoulder[2] - clavicleShift[2];
      const depth = Math.max(0, Math.min(1, (front - anchorZ - 0.31) / 0.15));
      const rear = depth * depth * (3 - 2 * depth);
      const phase = time / duration;
      const recoil = name === 'BlockHit' ? Math.sin(Math.PI * phase) ** 2 : 0;
      const sway = name === 'BlockHold' ? Math.sin(2 * Math.PI * phase) * 0.003 : 0;
      const target = [
        headX + sign * (0.145 + 0.025 * rear),
        headY - 0.035 - 0.025 * rear + 0.010 * recoil + sway,
        front + 0.090 - 0.010 * recoil,
      ];
      assert.ok(Math.hypot(...offset(wrist, target)) <= 0.001, `${label} ${side} face guard target`);
      assert.ok(fingers[1] > 0.55 && fingers[2] > 0, `${label} ${side} knuckles raised forward`);
      assert.ok(dorsum[0] * sign > 0 && dorsum[2] > 0, `${label} ${side} palm faces the jaw`);
    }
    for (const finger of ['index', 'pinky']) {
      const curl = offset(position(`${finger}_03`), position(`${finger}_02`));
      assert.ok(dot(curl, dorsum) < -0.03, `${label} ${side} ${finger} curls into palm`);
    }
  }
}

for (const { file } of files) {
  const combatFile = file.replace('_AR.glb', '_Combat_AR.glb');
  test(`${combatFile}: 120 Hz rendered guard, transition and Quest strike clearances`, (t) => {
    const reader = readPose(readGlb(path.join(arena, combatFile)));
    let minimumGap = Infinity;
    for (const name of guardClips) {
      const duration = reader.duration(name);
      assert.equal(duration, combatClips.find((clip) => clip.name === name).durationSeconds);
      for (const time of sampleTimes(duration)) {
        const raised =
          guardLoops.includes(name) ||
          name === 'BlockHit' ||
          (name === 'BlockEnter' && time === duration) ||
          (name === 'BlockExit' && time === 0);
        const pose = reader.poseAt(name, time);
        const label = `${name} at ${time}s`;
        minimumGap = Math.min(minimumGap, checkGuard(reader, pose, label));
        checkArmPose(reader, pose, name, time, duration, raised);
      }
    }

    const active = [...guardLoops, 'BlockHit'];
    const transitions = [
      ...active.flatMap((from) =>
        [...active, 'BlockExit'].filter((to) => from !== to).map((to) => [from, to])
      ),
      ...[...locomotion, 'HitFrontFast'].map((name) => [name, 'BlockEnter']),
      ...locomotion.map((name) => ['BlockExit', name, true]),
      ['BlockEnter', 'BlockHold', true],
      ['BlockEnter', 'BlockHit'],
      ['BlockEnter', 'BlockExit'],
    ];
    for (const [from, to, atEnd] of transitions) {
      const duration = reader.duration(from);
      const completesBeforeSwitch = atEnd || (from === 'BlockHit' && to !== 'BlockExit');
      const departure = completesBeforeSwitch
        ? [duration]
        : sampleTimes(duration).filter(
            (time) => from !== 'BlockEnter' || to !== 'BlockHit' || time >= guardStartup
          );
      const blendDuration = Math.min(0.14, 0.18 * reader.duration(to));
      for (const leftAt of departure) {
        const source = reader.poseAt(from, leftAt);
        for (const time of sampleTimes(blendDuration)) {
          const pose = blendWorld(source, reader.poseAt(to, time), time / blendDuration);
          minimumGap = Math.min(
            minimumGap,
            checkGuard(reader, pose, `${from} at ${leftAt}s → ${to} at ${time}s`)
          );
        }
      }
    }
    t.diagnostic(`Minimum guard clearance ${(minimumGap * 1000).toFixed(1)} mm`);

    for (const { clip, hand, hitCheckSeconds } of questCombo) {
      const punch = clip.includes('Punch');
      const limit = punch ? 0.068 : 0.07;
      let maxExtent = -Infinity;
      for (const time of sampleTimes(reader.duration(clip))) {
        const pose = reader.poseAt(clip, time);
        for (const side of ['l', 'r']) {
          for (const region of ['hand', 'forearm']) {
            const extent = reader.bounds(pose, `${region}_${side}`).max[2] * fighterScale;
            assert.ok(extent <= limit, `${clip} at ${time}s, ${region}_${side}: ${extent} sim`);
            maxExtent = Math.max(maxExtent, extent);
          }
        }
      }
      if (punch) {
        const atContact = reader.poseAt(clip, hitCheckSeconds);
        const fist = reader.bounds(atContact, `hand_${hand[0]}`);
        const height = (fist.min[1] + fist.max[1]) / 2 - reader.rootHeight(atContact);
        assert.ok(Math.abs(height - 0.7) <= 0.045, `${clip} strike height ${height}`);
        assert.ok((eyePlane - maxExtent) * QUEST_WORLD_SCALE >= 0.12, `${clip} eye clearance`);
      } else assert.ok(maxExtent < eyePlane, `${clip} stays short of the eye plane`);
      t.diagnostic(`${clip} maximum forward extent ${maxExtent.toFixed(5)} sim`);
    }
  });
}

test('both Quest uppercuts connect in the live sweep window at 0.090 and 0.096 sim', () => {
  const pose = (z, yaw, clip, elapsed) => ({ x: 0, z, lift: 0, yaw, clip, elapsed });
  for (const hand of ['L', 'R']) {
    const clip = `Combo_Uppercut${hand}_Q`;
    const { hitCheckSeconds: start } = questCombo.find((timing) => timing.clip === clip);
    const end = 0.547;
    for (const range of [0.09, 0.096]) {
      for (const defender of ['IdleAggro', ...guardLoops]) {
        for (let phase = 0; phase < 12; phase++) {
          const elapsed = phase / 12;
          const hit = sweptContact(
            pose(0, 0, clip, start),
            pose(0, 0, clip, end),
            pose(range, 180, defender, elapsed),
            pose(range, 180, defender, elapsed + end - start),
            start,
            end,
            hand,
            0.016
          );
          assert.ok(hit, `${clip} at ${range} against ${defender}, phase ${elapsed}`);
        }
      }
    }
  }
});
