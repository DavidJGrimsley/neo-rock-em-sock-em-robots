const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const { compileFunction } = require('node:vm');
const manifest = require('../assets/arena/quest/quest-first-person-extract.json');

// Loading the CLI as a module can regenerate the assets under test.
const extractor = require.resolve('../scripts/quest-first-person-extract.cjs');
const helpers = fs.readFileSync(extractor, 'utf8').split(/\r?\nfunction main\(/)[0];
const { readGlb, readElements, readIndices } = compileFunction(
  helpers + '\nreturn { readGlb, readElements, readIndices };',
  ['require', '__dirname'],
  { filename: extractor }
)(createRequire(extractor), path.dirname(extractor));

for (const side of ['left', 'right']) {
  for (const segment of ['forearm', 'upper']) {
    const { file, bytes, sha256 } = manifest.arms[side][segment];
    test(`${file} is a closed, consistently wound, double-sided shell`, () => {
      const glb = readGlb(path.resolve(__dirname, '../assets/arena/quest', file));
      assert.equal(glb.bytes.length, bytes);
      assert.equal(createHash('sha256').update(glb.bytes).digest('hex'), sha256);
      const vertices = new Map();
      const edges = new Map();
      for (const mesh of glb.json.meshes) {
        for (const primitive of mesh.primitives) {
          assert.equal(glb.json.materials[primitive.material].doubleSided, true);
          const welded = readElements(glb, primitive.attributes.POSITION).map((p) => {
            const key = p.map((v) => Math.round(v * 1e5)).join(':');
            if (!vertices.has(key)) vertices.set(key, vertices.size);
            return vertices.get(key);
          });
          const indices = readIndices(glb, primitive.indices);
          for (let i = 0; i < indices.length; i += 3) {
            const face = indices.slice(i, i + 3).map((index) => welded[index]);
            if (new Set(face).size !== 3) continue;
            face.forEach((a, j) => {
              const b = face[(j + 1) % 3];
              const key = [Math.min(a, b), Math.max(a, b)].join(':');
              if (!edges.has(key)) edges.set(key, []);
              edges.get(key).push(Math.sign(b - a));
            });
          }
        }
      }
      assert.ok(edges.size > 0);
      for (const [edge, directions] of edges) {
        assert.equal(directions.length, 2, `edge ${edge} must have two incident triangles`);
        assert.equal(directions[0] + directions[1], 0, `edge ${edge} has inconsistent winding`);
      }
    });
  }
}
