const { Buffer } = require('node:buffer');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const zlib = require('node:zlib');

const vendor = path.resolve(
  'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons'
);
const python = String.raw`
import json, sys
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen
class Flatten(BasePen):
 def __init__(self, glyphs): super().__init__(glyphs); self.paths=[]; self.path=[]
 def _moveTo(self,p): self.path=[p]; self.paths.append(self.path)
 def _lineTo(self,p): self.path.append(p)
 def _curveToOne(self,a,b,c):
  p=self._getCurrentPoint()
  for i in range(1,17):
   t=i/16; u=1-t
   self.path.append((u**3*p[0]+3*u*u*t*a[0]+3*u*t*t*b[0]+t**3*c[0],u**3*p[1]+3*u*u*t*a[1]+3*u*t*t*b[1]+t**3*c[1]))
 def _qCurveToOne(self,a,b):
  p=self._getCurrentPoint()
  for i in range(1,13):
   t=i/12; u=1-t
   self.path.append((u*u*p[0]+2*u*t*a[0]+t*t*b[0],u*u*p[1]+2*u*t*a[1]+t*t*b[1]))
 def _closePath(self): self.path.append(self.path[0])
 def _endPath(self): pass
font=TTFont(sys.argv[1]); glyphs=font.getGlyphSet(); name=font.getBestCmap()[int(sys.argv[2])]; pen=Flatten(glyphs); glyphs[name].draw(pen); print(json.dumps(pen.paths))
`;
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}
function contours(font, map, glyph) {
  const code = JSON.parse(fs.readFileSync(path.join(vendor, 'glyphmaps', map), 'utf8'))[glyph];
  if (typeof code !== 'number') throw new Error(`Missing glyph ${glyph}`);
  return JSON.parse(
    execFileSync('python', ['-c', python, path.join(vendor, 'Fonts', font), String(code)], {
      encoding: 'utf8',
    })
  );
}
function bake(paths, hex, target) {
  const points = paths.flat();
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const scale = (84 * 4) / Math.max(maxX - minX, maxY - minY);
  const offsetX = (384 - (maxX - minX) * scale) / 2,
    offsetY = (384 - (maxY - minY) * scale) / 2;
  const shapes = paths.map((p) =>
    p.map(([x, y]) => [offsetX + (x - minX) * scale, offsetY + (maxY - y) * scale])
  );
  const coverage = new Uint8Array(96 * 96);
  for (let y = 0; y < 384; y++) {
    const crossings = [];
    for (const shape of shapes)
      for (let i = 1; i < shape.length; i++) {
        const [x1, y1] = shape[i - 1],
          [x2, y2] = shape[i];
        if ((y1 <= y + 0.5 && y2 > y + 0.5) || (y2 <= y + 0.5 && y1 > y + 0.5))
          crossings.push([x1 + ((y + 0.5 - y1) * (x2 - x1)) / (y2 - y1), y2 > y1 ? 1 : -1]);
      }
    crossings.sort((a, b) => a[0] - b[0]);
    let winding = 0,
      previous = 0;
    for (const [x, direction] of crossings) {
      if (winding)
        for (
          let px = Math.max(0, Math.ceil(previous - 0.5));
          px < Math.min(384, Math.ceil(x - 0.5));
          px++
        )
          coverage[Math.floor(y / 4) * 96 + Math.floor(px / 4)]++;
      winding += direction;
      previous = x;
    }
  }
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const raw = Buffer.alloc(96 * (1 + 96 * 4));
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const at = y * 385 + 1 + x * 4;
      raw[at] = rgb[0];
      raw[at + 1] = rgb[1];
      raw[at + 2] = rgb[2];
      raw[at + 3] = Math.round((coverage[y * 96 + x] * 255) / 16);
    }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(96, 0);
  header.writeUInt32BE(96, 4);
  header[8] = 8;
  header[9] = 6;
  fs.writeFileSync(
    target,
    Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', header),
      chunk('IDAT', zlib.deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ])
  );
}
const output = path.resolve('assets/arena/ui/quest-icons');
fs.mkdirSync(output, { recursive: true });
for (const [name, font, map, glyph, active, color] of [
  [
    'punch',
    'MaterialCommunityIcons.ttf',
    'MaterialCommunityIcons.json',
    'boxing-glove',
    'green',
    '22c55e',
  ],
  ['uppercut', 'FontAwesome6_Solid.ttf', 'FontAwesome6Free.json', 'hand-fist', 'red', 'ef4444'],
  [
    'shield',
    'MaterialCommunityIcons.ttf',
    'MaterialCommunityIcons.json',
    'shield',
    'purple',
    'a855f7',
  ],
]) {
  const shapes = contours(font, map, glyph);
  bake(shapes, '64748b', path.join(output, `${name}-gray.png`));
  bake(shapes, color, path.join(output, `${name}-${active}.png`));
}
