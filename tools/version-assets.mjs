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

// 2. profiles.js → własny hash w index.html
const profilesFile = 'profiles.js';
const profilesHash = hashOf(read(profilesFile));

// 3. assety z index.html
const bundleFile = 'assets/index-uRAdpUCe.js';
const cssFile = 'assets/index-YHhoYSUO.css';
const bundleHash = hashOf(read(bundleFile));
const cssHash = hashOf(read(cssFile));

let html = read('index.html');
html = html.replace(/(\.\/profiles\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${profilesHash}$3`);
html = html.replace(/(\.\/sync\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${syncHash}$3`);
html = html.replace(/(\.\/assets\/index-uRAdpUCe\.js)(\?v=[^"']*)?(["'])/g, `$1?v=${bundleHash}$3`);
html = html.replace(/(\.\/assets\/index-YHhoYSUO\.css)(\?v=[^"']*)?(["'])/g, `$1?v=${cssHash}$3`);
write('index.html', html);

console.log('sync-core.js', coreHash);
console.log('profiles.js ', profilesHash);
console.log('sync.js     ', syncHash);
console.log('bundle      ', bundleHash);
console.log('css         ', cssHash);
