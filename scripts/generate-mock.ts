/*
 * Writes a realistic mock CityModel to disk, e.g. for the backend team or for ?model= URLs.
 *   npm run mock -- --preset small --seed 7 --out public/fixtures/small.json
 *   npm run mock -- --files 2500 --no-history
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { validateCityModel } from '../src/contract';
import { generateMockCity, type MockPreset } from '../src/mock/generator';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const preset = (flag('preset') ?? 'small') as MockPreset;
if (!['small', 'medium', 'large'].includes(preset)) throw new Error(`Unknown preset "${preset}"`);
const seed = Number(flag('seed') ?? 7);
const files = flag('files') ? Number(flag('files')) : undefined;
const history = !args.includes('--no-history');
const out = flag('out') ?? `public/fixtures/${preset}${files ? `-${files}` : ''}-seed${seed}.json`;

const t0 = performance.now();
const model = generateMockCity({ preset, seed, files, history });
const check = validateCityModel(model);
if (!check.ok) {
  console.error('Generated model failed validation:', check.errors);
  process.exit(1);
}
mkdirSync(dirname(out), { recursive: true });
const json = JSON.stringify(model);
writeFileSync(out, json);
console.log(
  `wrote ${out}: ${model.files.length} files, ${model.edges.length} edges, ${model.history?.commits.length ?? 0} commits, ` +
    `${(json.length / 1e6).toFixed(1)} MB in ${Math.round(performance.now() - t0)} ms`,
);
