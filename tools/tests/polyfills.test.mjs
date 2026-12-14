/*
 * Test polifillów: uruchamia assets/polyfills.js w „starym silniku”
 * (usunięte nowoczesne API) i sprawdza, czy wszystko wraca.
 *
 * Uruchomienie:  node tools/tests/polyfills.test.mjs
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'assets/polyfills.js'), 'utf8');

const results = [];
const check = (name, condition, extra = '') => results.push([condition ? 'OK  ' : 'FAIL', name, extra]);

const windowStub = { addEventListener() {}, setTimeout };
const ctx = vm.createContext({
  window: windowStub,
  self: windowStub,
  console,
  setTimeout,
  Error,
  JSON,
  Math,
  Number,
  Object,
  Array,
  String,
  RegExp,
  Date,
  Promise,
  Symbol,
  Element: function () {},
  document: { createElement: () => ({ style: {} }) },
});
vm.runInContext('window.Promise = Promise;', ctx);

// „stary silnik”: usuwamy to, czego nie ma w WebView z Android TV 8.0
vm.runInContext(`
  delete Promise.prototype.finally;
  delete String.prototype.padStart;
  delete String.prototype.padEnd;
  delete String.prototype.trimStart;
  delete String.prototype.trimEnd;
  delete String.prototype.replaceAll;
  delete Array.prototype.includes;
  delete Array.prototype.flat;
  delete Array.prototype.flatMap;
  delete Array.prototype.at;
  delete Promise.allSettled;
  delete Object.entries;
  delete Object.values;
  delete Object.fromEntries;
  delete Object.hasOwn;
`, ctx);

vm.runInContext(source, ctx);

check('Promise.prototype.finally', vm.runInContext('typeof Promise.prototype.finally', ctx) === 'function');
check('Promise.allSettled', vm.runInContext('typeof Promise.allSettled', ctx) === 'function');
check('String.padStart', vm.runInContext('"7".padStart(3,"0")', ctx) === '007');
check('String.padEnd', vm.runInContext('"7".padEnd(3,".")', ctx) === '7..');
check('String.trimStart/trimEnd', vm.runInContext('" x ".trimStart() + "|" + " x ".trimEnd()', ctx) === 'x | x');
check('String.replaceAll', vm.runInContext('"a-b-a".replaceAll("-", "+")', ctx) === 'a+b+a');
check('Array.includes', vm.runInContext('[1,2].includes(2)', ctx) === true);
check('Array.flat', vm.runInContext('JSON.stringify([1,[2,[3]]].flat(2))', ctx) === '[1,2,3]');
check('Array.flatMap', vm.runInContext('JSON.stringify([1,2].flatMap(function(x){return [x,x];}))', ctx) === '[1,1,2,2]');
check('Array.at', vm.runInContext('[1,2,3].at(-1)', ctx) === 3);
check('Object.entries', vm.runInContext('JSON.stringify(Object.entries({a:1}))', ctx) === '[["a",1]]');
check('Object.values', vm.runInContext('JSON.stringify(Object.values({a:1,b:2}))', ctx) === '[1,2]');
check('Object.fromEntries', vm.runInContext('JSON.stringify(Object.fromEntries([["a",1]]))', ctx) === '{"a":1}');
check('Object.hasOwn', vm.runInContext('Object.hasOwn({a:1},"a")', ctx) === true);
check('ResizeObserver', vm.runInContext('typeof window.ResizeObserver', ctx) === 'function');
check('IntersectionObserver', vm.runInContext('typeof window.IntersectionObserver', ctx) === 'function');
check('AbortSignal + timeout', vm.runInContext('typeof window.AbortSignal.timeout', ctx) === 'function');
check('queueMicrotask', vm.runInContext('typeof queueMicrotask', ctx) === 'function');

// finally: wartość przechodzi dalej, odrzucenie pozostaje odrzuceniem
const flow = vm.runInContext(`
  globalThis.log = [];
  Promise.resolve('v').finally(function () { log.push('fin'); })
    .then(function (v) {
      log.push('then:' + v);
      return Promise.reject(new Error('boom')).finally(function () { log.push('fin2'); })
        .catch(function (e) { log.push('catch:' + e.message); });
    });
  globalThis.log;
`, ctx);
await new Promise((resolve) => setTimeout(resolve, 50));
check('finally zachowuje wartość i błąd', flow.join(',') === 'fin,then:v,fin2,catch:boom', flow.join(','));

// ResizeObserver: observe() woła callback z contentRect
const resize = vm.runInContext(`
  globalThis.sizes = [];
  var target = { getBoundingClientRect: function () { return { width: 1920, height: 1080 }; } };
  new window.ResizeObserver(function (entries) {
    sizes.push(entries[0].contentRect.width);
  }).observe(target);
  globalThis.sizes;
`, ctx);
check('ResizeObserver woła callback', resize.length > 0 && resize[0] === 1920, JSON.stringify(resize));

for (const [status, name, extra] of results) console.log(status, name, extra ? '→ ' + extra : '');
const failed = results.filter((row) => row[0] === 'FAIL').length;
console.log(failed ? `\n${failed} niepowodzeń` : '\npolifille OK');
process.exit(failed ? 1 : 0);
