#!/usr/bin/env node
/*
 * Buduje warianty "legacy" (składnia ES2015) dla starszych WebView —
 * głównie telewizorów z Androidem, gdzie System WebView bywa sprzed Chrome 85
 * i nie parsuje `?.`, `??`, `||=` itd.
 *
 * Wyniki (commitowane, bo GitHub Pages nie buduje niczego):
 *   assets/index-legacy.js  — transpilowany bundle aplikacji
 *   assets/legacy-app.js    — profiles.js + sync.js + pwa.js w jednym pliku
 *
 * Użycie: node tools/build-legacy.mjs [--target=es2015]
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = (process.argv.find((arg) => arg.startsWith('--target=')) || '--target=es2015').split('=')[1];
const ESBUILD = ['--yes', 'esbuild@0.25.0'];

function esbuild(args) {
  execFileSync('npx', [...ESBUILD, ...args], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
}

const work = mkdtempSync(join(tmpdir(), 'pv-legacy-'));
try {
  // 1. Moduły własne — z importu w sync.js usuwamy ?v=<hash>, bo bundler
  //    nie rozwiązuje zapytań w specyfikatorze.
  const syncSource = readFileSync(join(root, 'sync.js'), 'utf8').replace(
    /(['"]\.\/sync-core\.js)(\?v=[^'"]*)?(['"])/,
    '$1$3',
  );
  writeFileSync(join(work, 'sync.js'), syncSource);
  copyFileSync(join(root, 'sync-core.js'), join(work, 'sync-core.js'));
  copyFileSync(join(root, 'profiles.js'), join(work, 'profiles.js'));
  copyFileSync(join(root, 'pwa.js'), join(work, 'pwa.js'));

  writeFileSync(
    join(work, 'entry.js'),
    "import './profiles.js';\nimport './sync.js';\nimport './pwa.js';\n",
  );

  esbuild([
    join(work, 'entry.js'),
    '--bundle',
    '--minify',
    '--format=iife',
    `--target=${target}`,
    '--charset=utf8',
    `--outfile=${join(root, 'assets/legacy-app.js')}`,
    '--log-level=warning',
  ]);

  // 2. Bundle Reacta (bez importów/exportów) — sama transpilacja składni.
  esbuild([
    join(root, 'assets/index-uRAdpUCe.js'),
    '--minify',
    '--format=iife',
    `--target=${target}`,
    '--charset=utf8',
    `--outfile=${join(root, 'assets/index-legacy.js')}`,
    '--log-level=warning',
  ]);
} finally {
  rmSync(work, { recursive: true, force: true });
}

for (const file of ['assets/legacy-app.js', 'assets/index-legacy.js']) {
  const source = readFileSync(join(root, file), 'utf8');
  const bad = (source.match(/\?\.(?![.\d])/g) || []).length;
  console.log(file, (source.length / 1024).toFixed(0) + ' KB', '| pozostałe ?. :', bad);
}
