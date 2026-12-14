#!/usr/bin/env node
/*
 * Dopisuje ?v=<hash> do plików JS/CSS w index.html oraz do importu w sync.js,
 * żeby po każdym deployu przeglądarka pobrała nową wersję zamiast trzymać
 * starą kopię z cache (GitHub Pages cache'uje assety).
 *
 * Użycie: node tools/version-assets.mjs
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const write = (file, content) => writeFileSync(join(root, file), content);
const hashOf = (content) => createHash('sha256').update(content).digest('hex').slice(0, 10);

// 1. sync-core.js → jego hash trafia do importu w sync.js (przed policzeniem hasha sync.js)
const coreFile = 'sync-core.js';
const coreHash = hashOf(read(coreFile));

const syncFile = 'sync.js';
let syncSource = read(syncFile);
syncSource = syncSource.replace(
  /(from\s+['"]\.\/sync-core\.js)(\?v=[^'"]*)?(['"])/,
  `$1?v=${coreHash}$3`,
);
const syncHash = hashOf(syncSource);
write(syncFile, syncSource);

// 2. profiles.js i pwa.js → własne hashe w index.html
const profilesFile = 'profiles.js';
const profilesHash = hashOf(read(profilesFile));
const pwaFile = 'pwa.js';
const pwaHash = hashOf(read(pwaFile));

// 3. assety z index.html
const bundleFile = 'assets/index-uRAdpUCe.js';
const cssFile = 'assets/index-YHhoYSUO.css';
const bundleHash = hashOf(read(bundleFile));
const cssHash = hashOf(read(cssFile));

// 3a. polifille + warianty zgodności (tools/build-legacy.mjs) — dla starszych WebView
const polyfillsHash = hashOf(read('assets/polyfills.js'));
const legacyAppFile = 'assets/legacy-app.js';
const legacyBundleFile = 'assets/index-legacy.js';
const legacyAppHash = hashOf(read(legacyAppFile));
const legacyBundleHash = hashOf(read(legacyBundleFile));

let html = read('index.html');
html = html.replace(/(\.\/pwa\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${pwaHash}$3`);
html = html.replace(/(\.\/profiles\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${profilesHash}$3`);
html = html.replace(/(\.\/sync\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${syncHash}$3`);
html = html.replace(/(\.\/assets\/index-uRAdpUCe\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${bundleHash}$3`);
html = html.replace(/(\.\/assets\/index-YHhoYSUO\.css)(\?v=[^"']*)?(["'])/g, `$1?v=${cssHash}$3`);
html = html.replace(/(\.\/assets\/polyfills\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${polyfillsHash}$3`);
html = html.replace(/(\.\/assets\/legacy-app\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${legacyAppHash}$3`);
html = html.replace(/(\.\/assets\/index-legacy\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${legacyBundleHash}$3`);
write('index.html', html);

// 4. sw.js → lista plików powłoki (z aktualnymi ?v=) i wersja cache
const assetRefs = [...html.matchAll(/(?:\.\/)((?:assets\/)?[\w.-]+\.(?:js|css))(\?v=[a-f0-9]+)?/g)]
  .map((match) => './' + match[1] + (match[2] || ''));
const shell = [
  './', './index.html', './offline.html', './manifest.webmanifest', './favicon.svg',
  './static-catalog.json',
  './icons/icon-32.png', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png', './icons/apple-touch-icon-180.png',
  ...new Set(assetRefs),
];
const swVersion = hashOf(shell.join('|') + coreHash + profilesHash + pwaHash + syncHash + legacyAppHash + legacyBundleHash);
let sw = read('sw.js');
sw = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${swVersion}';`);
sw = sw.replace(/const SHELL = .*?;/, 'const SHELL = ' + JSON.stringify(shell) + ';');
write('sw.js', sw);

console.log('sync-core.js', coreHash);
console.log('profiles.js ', profilesHash);
console.log('pwa.js      ', pwaHash);
console.log('sw.js       ', swVersion, '(' + shell.length + ' plików powłoki)');
console.log('sync.js     ', syncHash);
console.log('bundle      ', bundleHash);
console.log('polyfills   ', polyfillsHash);
console.log('legacy-app  ', legacyAppHash);
console.log('legacy-bundl', legacyBundleHash);
console.log('css         ', cssHash);
