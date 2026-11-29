/* Dev utility: runs the full data pipeline in Node and writes a PNG of the tile map for visual inspection. */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { validateCityModel } from '../src/contract';
import { prepareCity } from '../src/engine/data/prepare';
import { generateMockCity, type MockPreset } from '../src/mock/generator';

const preset = (process.argv[2] ?? 'small') as MockPreset;
const out = process.argv[3] ?? `layout-${preset}.png`;
const scale = Number(process.argv[4] ?? (preset === 'large' ? 1 : preset === 'medium' ? 2 : 6));

let t = performance.now();
const model = generateMockCity({ preset, seed: 7 });
console.log('generate', Math.round(performance.now() - t), 'ms');
t = performance.now();
const v = validateCityModel(model);
console.log('validate', Math.round(performance.now() - t), 'ms', v.ok, v.errors.slice(0, 5), v.warnings.slice(0, 5));
t = performance.now();
const data = prepareCity(v.model!, v.warnings);
console.log('prepare', Math.round(performance.now() - t), 'ms', data.timings);
const L = data.layout;
console.log({
  grid: `${L.width}x${L.height}`,
  districts: data.districts.length,
  walls: L.walls.length / 5,
  decor: L.decor.length / 3,
  flows: L.flows.length,
  buildings: data.files.count,
  stats: data.stats,
});
const unplaced = [...data.files.x].filter((x) => x < 0).length;
console.log('unplaced buildings', unplaced);

const colors: Record<number, [number, number, number]> = {
  0: [110, 170, 70],
  1: [200, 180, 140],
  2: [220, 210, 180],
  3: [140, 190, 90],
  4: [90, 90, 100],
  5: [230, 200, 120],
  6: [150, 120, 90],
  7: [50, 120, 50],
  8: [170, 165, 150],
  9: [50, 100, 50],
};
const W = L.width * scale;
const H = L.height * scale;
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0;
  for (let x = 0; x < W; x++) {
    const t = Math.floor(y / scale) * L.width + Math.floor(x / scale);
    let c = colors[L.tiles[t]] ?? [255, 0, 255];
    const b = L.tileBuilding[t] - 1;
    if (b >= 0) {
      const d = data.files.debt[b] / 100;
      c = [Math.round(80 + 175 * d), Math.round(200 - 150 * d), 60];
    } else if (L.tiles[t] === 1 && L.roadTraffic[t] > 0) {
      const d = Math.min(1, L.roadDebt[t] / 60);
      c = [Math.round(200 * (1 - d) + 90 * d), Math.round(180 * (1 - d) + 60 * d), Math.round(140 * (1 - d) + 50 * d)];
    }
    const o = y * (W * 4 + 1) + 1 + x * 4;
    raw[o] = c[0];
    raw[o + 1] = c[1];
    raw[o + 2] = c[2];
    raw[o + 3] = 255;
  }
}
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc = (buf: Buffer) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;
ihdr[9] = 6;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', out, `${W}x${H}`);
