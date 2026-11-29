import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const bundle = `${name}-${version}`;
const output = join(root, 'release');
const archiveName = `${bundle}.tar.gz`;
const archive = join(output, archiveName);
const bundledPackages = [
  '@fontsource/lilita-one', '@fontsource/nunito', '@fontsource/space-mono', '@vscode/tree-sitter-wasm',
  'react', 'react-dom', 'scheduler', 'three', 'web-tree-sitter', 'zod', 'zustand',
];

mkdirSync(output, { recursive: true });
const staging = mkdtempSync(join(output, '.stage-'));
try {
  const release = join(staging, bundle);
  const temporaryArchive = join(staging, archiveName);
  mkdirSync(join(release, 'scripts'), { recursive: true });
  mkdirSync(join(release, 'licenses'));
  cpSync(join(root, 'dist'), join(release, 'dist'), { recursive: true });
  copyFileSync(join(root, 'scripts', 'serve.mjs'), join(release, 'scripts', 'serve.mjs'));

  for (const dependency of bundledPackages) {
    const licenseFile = `${dependency.replaceAll('/', '-')}.txt`;
    copyFileSync(join(root, 'node_modules', dependency, 'LICENSE'), join(release, 'licenses', licenseFile));
  }

  writeFileSync(join(release, 'README.md'), [
    `# Gitadel ${version}`,
    '',
    'From this directory, start the built app with Node.js 24 or 26.',
    '',
    '```sh',
    'node scripts/serve.mjs --no-open',
    '```',
    '',
    'Open the displayed loopback URL. The bundled city and training work offline. Opening a GitHub repository requires a network connection.',
    '',
    'The `licenses/` directory contains notices for bundled dependencies.',
    '',
  ].join('\n'));

  execFileSync('tar', ['-czf', temporaryArchive, '-C', staging, bundle], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    stdio: 'inherit',
  });
  const digest = createHash('sha256').update(readFileSync(temporaryArchive)).digest('hex');
  renameSync(temporaryArchive, archive);
  writeFileSync(`${archive}.sha256`, `${digest}  ${archiveName}\n`);
  console.log(`Packaged ${archive}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
