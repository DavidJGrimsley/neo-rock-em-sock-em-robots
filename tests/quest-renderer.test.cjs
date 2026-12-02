/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.join(__dirname, '..');
const {
  pointViroRendererAt,
  verifiedRendererDir,
} = require('../tools/quest/with-quest-viro-renderer.cjs');

const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8');

test('the Quest renderer initializes thread-local blank textures and skips an unavailable draw', () => {
  const lock = JSON.parse(read('tools/quest/viro-renderer/lock.json'));
  const name = '0012-openxr-render-thread-blank-texture.patch';
  assert.ok(lock.patches.includes(name));
  const patch = read(`tools/quest/viro-renderer/${name}`);
  assert.match(
    patch,
    /if \(!blank\) \{[\s\S]*?initBlankTexture\(context\);[\s\S]*?blank = getBlankTexture\(texture->getType\(\)\);/
  );
  assert.match(patch, /if \(blank\) \{[\s\S]*?blank->getSubstrate\(0, driver, true\)/);
  assert.match(patch, /if \(!substrate\) \{[\s\S]*?return;/);
});

test('the OpenXR pointer patch is pinned, depth-tested, and isolated from click routing', () => {
  const lock = JSON.parse(read('tools/quest/viro-renderer/lock.json'));
  assert.equal(lock.tag, 'v3.0.3');
  assert.equal(lock.revision, '23710240d2cab5d4e866f3dba44ef568d8e563b4');
  assert.equal(lock.ndk, '27.1.12297006');
  assert.equal(
    lock.stockRendererSha256,
    '2b3280493c4a788cc14319e263f1c2769bf3e54b22c9e4cc7673319967ccacd4'
  );
  assert.deepEqual(lock.patches, [
    '0001-openxr-pointer-depth-origin-reticle.patch',
    '0002-openxr-quest-panel-layer.patch',
    '0003-openxr-quest-input-sampler.patch',
    '0004-openxr-quest-rig-sync.patch',
    '0005-openxr-controller-attached-hands.patch',
    '0006-openxr-skeletal-crossfade.patch',
    '0007-openxr-quest-haptics.patch',
    '0008-openxr-menu-pause-view-hud.patch',
    '0009-openxr-near-plane.patch',
    '0010-openxr-pointer-visibility.patch',
    '0011-openxr-allow-headset-sleep.patch',
    '0012-openxr-render-thread-blank-texture.patch',
  ]);
  const patch = read(`tools/quest/viro-renderer/${lock.patches[0]}`);
  assert.doesNotMatch(patch, /anthropic/i);
  assert.match(patch, /kHitSurfaceBias\s+=\s+0\.008f/);
  assert.match(patch, /towardOrigin\.scale\(kHitSurfaceBias\)/);
  assert.match(patch, /setReadsFromDepthBuffer\(true\)/);
  assert.match(patch, /setWritesToDepthBuffer\(false\)/);
  assert.match(patch, /ViroOculus::EyeGaze/);
  assert.match(patch, /ViroOculus::Controller/);
  assert.match(patch, /ViroOculus::LeftController/);
  assert.match(patch, /setSelectable\(false\)/);
  assert.match(patch, /No JNI, Java or JavaScript API changes/);
  assert.doesNotMatch(patch, /kClickGrace|kHoverHysteresis|Java_|node_modules/);
  const build = read('tools/quest/build-viro-renderer.mjs');
  assert.match(
    build,
    /A different \.so hash is recorded in report\.json\. It is not, by itself, an ABI mismatch\./
  );
  assert.match(build, /SONAME differs from stock/);
  assert.match(build, /JNI methods are not exported/);
  assert.match(build, /no pristine v3\.0\.3 rebuild/);
  assert.doesNotMatch(build, /problems\.push\(`hash/);
  assert.match(read('.gitattributes'), /tools\/quest\/viro-renderer\/\*\.patch -text/);
  assert.match(read('.gitignore'), /native\/quest-viro-renderer\//);
});

test('Quest prebuild retargets viro_renderer without touching a phone settings file', () => {
  const crlf =
    "include ':viro_renderer'\r\nproject(':viro_renderer').projectDir = new File('../node_modules/@reactvision/react-viro/android/viro_renderer')\r\n";
  const once = pointViroRendererAt(crlf, '../native/quest-viro-renderer');
  assert.match(
    once,
    /project\(':viro_renderer'\)\.projectDir = new File\('\.\.\/native\/quest-viro-renderer'\) \/\/ Quest pointer, menu layer and input patches$/m
  );
  assert.equal(pointViroRendererAt(once, '../native/quest-viro-renderer'), once);
  // A line written by the earlier pointer-only build is rewritten, not duplicated.
  const older =
    "project(':viro_renderer').projectDir = new File('../native/quest-viro-renderer') // Quest pointer patch\n";
  assert.equal(
    pointViroRendererAt(older, '../native/quest-viro-renderer'),
    "project(':viro_renderer').projectDir = new File('../native/quest-viro-renderer') // Quest pointer, menu layer and input patches\n"
  );
  const lf = "project(':viro_renderer').projectDir = new File('stock')\n";
  assert.match(pointViroRendererAt(lf, 'patched'), /File\('patched'\)/);
  assert.throws(() => pointViroRendererAt('rootProject.name = "app"\n', 'patched'), /found 0/);
  assert.throws(
    () =>
      pointViroRendererAt(
        "project(':viro_renderer').projectDir = new File('a')\nproject(':viro_renderer').projectDir = new File('b')\n",
        'patched'
      ),
    /found 2/
  );
  const output = path.join(repo, 'native/quest-viro-renderer');
  if (!fs.existsSync(path.join(output, 'provenance.json'))) {
    assert.throws(() => verifiedRendererDir(repo), /patched Viro renderer/);
  } else {
    assert.equal(path.resolve(verifiedRendererDir(repo)), path.resolve(output));
  }
});

test('a renderer built without the menu layer patch is rejected at prebuild', () => {
  const crypto = require('node:crypto');
  const os = require('node:os');
  const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const lock = JSON.parse(read('tools/quest/viro-renderer/lock.json'));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'nrq-renderer-test-'));
  try {
    const lockDir = path.join(project, 'tools/quest/viro-renderer');
    fs.mkdirSync(lockDir, { recursive: true });
    for (const file of ['lock.json', ...lock.patches])
      fs.copyFileSync(path.join(repo, 'tools/quest/viro-renderer', file), path.join(lockDir, file));
    const stockDir = path.join(
      project,
      'node_modules/@reactvision/react-viro/android/viro_renderer'
    );
    fs.mkdirSync(stockDir, { recursive: true });
    fs.writeFileSync(path.join(project, 'node_modules/@reactvision/react-viro/package.json'), '{}');
    // Stand-in bytes: the plugin compares hashes, so the lock is pointed at them.
    fs.writeFileSync(path.join(stockDir, 'viro_renderer-release.aar'), 'stock');
    const testLock = {
      ...lock,
      stockAarSha256: sha(path.join(stockDir, 'viro_renderer-release.aar')),
    };
    fs.writeFileSync(path.join(lockDir, 'lock.json'), JSON.stringify(testLock));
    const out = path.join(project, 'native/quest-viro-renderer');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'viro_renderer-release.aar'), 'patched');
    const provenance = (patches) => ({
      viroCore: { revision: lock.revision },
      patches,
      stockAarSha256: testLock.stockAarSha256,
      aarSha256: sha(path.join(out, 'viro_renderer-release.aar')),
    });
    const all = lock.patches.map((file) => ({ file, sha256: sha(path.join(lockDir, file)) }));
    fs.writeFileSync(path.join(out, 'provenance.json'), JSON.stringify(provenance(all)));
    assert.equal(path.resolve(verifiedRendererDir(project)), path.resolve(out));
    // The Stage 02 renderer: pointer patch only, in the old single-patch field.
    fs.writeFileSync(
      path.join(out, 'provenance.json'),
      JSON.stringify({ ...provenance(undefined), patch: all[0] })
    );
    assert.throws(() => verifiedRendererDir(project), /patches/);
    fs.writeFileSync(
      path.join(out, 'provenance.json'),
      JSON.stringify(provenance(all.slice(0, 1)))
    );
    assert.throws(() => verifiedRendererDir(project), /patches/);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('Legacy skeletal tracks interpolate rigid poses and interruptions preserve the current frame', () => {
  const lock = JSON.parse(read('tools/quest/viro-renderer/lock.json'));
  assert.equal(lock.patches[5], '0006-openxr-skeletal-crossfade.patch');
  const patch = read(`tools/quest/viro-renderer/${lock.patches[5]}`);
  assert.match(
    patch,
    /const bool isClipSwitch = !skeleton->getActiveClipName\(\)\.empty\(\) && skeleton->getActiveClipName\(\) != _name;/
  );
  assert.match(
    patch,
    /blendDuration = isClipSwitch \? clipBlendDuration\(_name, _duration\) : 0\.0f;/
  );
  assert.match(
    patch,
    /if \(name == "BlockHit" \|\| name\.compare\(0, 3, "Hit"\) == 0\) \{\r?\n\+\s+return std::min\(0\.02f, duration \* 0\.08f\);/
  );
  for (const prefix of ['Combo_', 'Punch', 'Uppercut', 'Block']) {
    assert.ok(patch.includes(`name.compare(0, ${prefix.length}, "${prefix}") == 0`));
  }
  assert.match(patch, /return std::min\(0\.045f, duration \* 0\.08f\);/);
  assert.match(patch, /return std::min\(0\.10f, duration \* 0\.15f\);/);
  // A duplicate execute before the first frame must still see the outgoing clip.
  assert.deepEqual(patch.match(/->setActiveClipName\([^\r\n]+\);/g), [
    '->setActiveClipName(shared->_name);',
  ]);
  assert.match(
    patch,
    /auto applyBone = [^\r\n]+\{[\s\S]*?bone->setTransform\(m, bone->getTransformType\(\)\);[\s\S]*?shared->_skinner->getSkeleton\(\)->setActiveClipName\(shared->_name\);\r?\n\+\s+\};/
  );
  assert.match(
    patch,
    /void finish\(\) override \{[\s\S]*?_method\(animatable\.get\(\), _keyValues\.back\(\)\);/
  );
  assert.match(
    patch,
    /if \(isLegacy\) \{\r?\n\+\s+animation = std::make_shared<VROSkeletalBoneAnimation>\(applyBone,[\s\S]*?\} else \{\r?\n\+\s+animation = std::make_shared<VROAnimationMatrix4f>\(applyBone,/
  );
  assert.match(patch, /hasPose/);
  assert.match(patch, /value = sampleKeyframes\(t\);\r?\n\+\s+if \(_startPose\.valid/);
  assert.match(patch, /std::upper_bound\(_keyTimes\.begin\(\), _keyTimes\.end\(\), time\)/);
  assert.match(patch, /decomposeBoneMatrix\(_keyValues\[previous\]\)/);
  assert.match(patch, /decomposeBoneMatrix\(_keyValues\[next\]\)/);
  assert.match(patch, /return interpolateBonePoses\(from, to, fraction\);/);
  assert.match(
    patch,
    /if \(from\.q\.dotProduct\(endRotation\) < 0\.0f\) \{\r?\n\+\s+endRotation \*= -1\.0f;/
  );
  assert.match(patch, /VROQuaternion::slerp\(from\.q, endRotation, fraction\)/);
  assert.match(
    patch,
    /composeBoneMatrix\(from\.t\.interpolate\(to\.t, fraction\), rotation,\r?\n\+\s+from\.s\.interpolate\(to\.s, fraction\)\)/
  );
  assert.doesNotMatch(patch, /VROMathInterpolateKeyFrameMatrix4f/);
  assert.match(patch, /^\+\s+VROTransaction::terminate\(transaction, false\);$/m);
  assert.doesNotMatch(patch, /Java_|JNIEXPORT/);
});

test('the skeletal and headset sleep patches match their pinned SHA-256 values', () => {
  const lock = JSON.parse(read('tools/quest/viro-renderer/lock.json'));
  for (const index of [5, 10]) {
    const file = lock.patches[index];
    const bytes = fs.readFileSync(path.join(repo, 'tools/quest/viro-renderer', file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), lock.patchSha256[file], file);
  }
});

test('the OpenXR view clears the keep-screen-on flag at initialization and pause', () => {
  const patch = read('tools/quest/viro-renderer/0011-openxr-allow-headset-sleep.patch');
  const clear =
    /^\+\s+activity\.getWindow\(\)\.clearFlags\(WindowManager\.LayoutParams\.FLAG_KEEP_SCREEN_ON\);$/gm;
  assert.equal([...patch.matchAll(clear)].length, 2);
  assert.match(
    patch,
    /^-\s+activity\.getWindow\(\)\.addFlags\(WindowManager\.LayoutParams\.FLAG_KEEP_SCREEN_ON\);$/m
  );
  assert.match(
    patch,
    /public void onActivityPaused\(Activity activity\) \{[\s\S]*?\+\s+if \(activity == null \|\| mWeakActivity\.get\(\) != activity\) \{[\s\S]*?return;[\s\S]*?\+\s+activity\.getWindow\(\)\.clearFlags/
  );
});

test('OpenXR frame preparation and per-eye rendering both use a 0.05 m near plane', () => {
  const patch = read('tools/quest/viro-renderer/0009-openxr-near-plane.patch');
  assert.match(
    patch,
    /^\+\+\+ b\/android\/sharedCode\/src\/main\/cpp\/VROSceneRendererOpenXR\.cpp$/m
  );
  assert.match(patch, /^\+static constexpr float kOpenXRNearPlane = 0\.05f;$/m);
  assert.match(
    patch,
    /^\+\s+VROMatrix4f leftProjMatrix\s+= xrFovToProjection\(fov0, kOpenXRNearPlane\);$/m
  );
  assert.match(
    patch,
    /^\+\s+VROMatrix4f projMatrix = xrFovToProjection\(view\.fov, kOpenXRNearPlane\);$/m
  );
});

test('menu pointer visibility hides lasers and the reticle without gating hits or haptics', () => {
  const lock = JSON.parse(read('tools/quest/viro-renderer/lock.json'));
  assert.equal(lock.patches[8], '0009-openxr-near-plane.patch');
  assert.equal(lock.patches[9], '0010-openxr-pointer-visibility.patch');
  const patch = read('tools/quest/viro-renderer/0010-openxr-pointer-visibility.patch');
  assert.match(patch, /std::atomic<bool> gVisible\{true\}/);
  assert.match(patch, /memory_order_acquire/);
  assert.match(patch, /memory_order_release/);
  assert.match(patch, /Java_expo_modules_questinput_QuestInputModule_nativeSetPointersVisible/);
  assert.match(patch, /if \(!visible \|\| !quest_pointers::pointersVisible\(\)\)/);
  assert.match(patch, /presenter->updateAimRay\(source, \{\}, \{\}, false\)/);
  assert.match(patch, /stopFuseAnimation\(\)/);
  assert.match(patch, /setEnabled\(show\)/);
  assert.match(patch, /getReticle\(\)->trigger\(\)/);
  assert.match(patch, /VROInputPresenter::onClick\(source, node, clickState, position\)/);
  assert.match(patch, /if \(!quest_pointers::pointersVisible\(\)\) return;/);
  assert.doesNotMatch(
    patch,
    /updateHitNode|xrApplyHapticFeedback|XR_SESSION_STATE_FOCUSED|xrSyncActions/
  );
  const kotlin = read(
    'modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt'
  );
  assert.match(kotlin, /private external fun nativeSetPointersVisible\(visible: Boolean\)/);
  assert.match(kotlin, /Function\("setPointersVisible"\)/);
  assert.match(kotlin, /nativeSetPointersVisible\(true\)/);
  const types = read('modules/quest-input/src/index.ts');
  assert.match(types, /setPointersVisible\?\(visible: boolean\): boolean;/);
});

test('the OpenXR haptics patch uses the existing action set with bounded focused actuation', () => {
  const lock = JSON.parse(read('tools/quest/viro-renderer/lock.json'));
  assert.equal(lock.patches[6], '0007-openxr-quest-haptics.patch');
  const patch = read(`tools/quest/viro-renderer/${lock.patches[6]}`);
  assert.match(patch, /QuestHaptics\.h/);
  assert.match(patch, /applyQuestHaptic/);
  assert.match(patch, /xrApplyHapticFeedback/);
  assert.match(patch, /kFocusedState\s*=\s*XR_SESSION_STATE_FOCUSED/);
  assert.match(patch, /kMaxDurationMs = 500/);
  assert.doesNotMatch(patch, /xrCreateSession|xrCreateActionSet|xrCreateAction/);
});
