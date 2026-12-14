/*
 * PureVideo — polifille dla starszych WebView (ES5, bez nowoczesnej składni).
 *
 * Ładowane zawsze jako pierwszy plik. Każda poprawka sprawdza, czy funkcja
 * już istnieje — w nowoczesnych przeglądarkach plik nic nie zmienia.
 *
 * Pokrywa API używane przez bundle i nasze moduły:
 *   Promise.allSettled / Promise.any, String.prototype.replaceAll / at,
 *   Array.prototype.at / findLast / findLastIndex, Object.fromEntries / hasOwn,
 *   queueMicrotask, globalThis, structuredClone.
 */
(function () {
  'use strict';

  /* globalThis */
  if (typeof globalThis === 'undefined') {
    (function () {
      var getter = function () { return this; };
      try {
        Object.defineProperty(Object.prototype, '__globalThis__', { get: getter, configurable: true });
        window.globalThis = window.__globalThis__;
        delete Object.prototype.__globalThis__;
      } catch (error) {
        window.globalThis = window;
      }
    })();
  }

  /* queueMicrotask */
  if (typeof window.queueMicrotask !== 'function') {
    var microtask = function (callback) {
      Promise.resolve().then(callback).catch(function (error) {
        setTimeout(function () { throw error; }, 0);
      });
    };
    window.queueMicrotask = microtask;
    try { if (typeof globalThis !== 'undefined' && globalThis !== window) globalThis.queueMicrotask = microtask; } catch (error) {}
    try { if (typeof self !== 'undefined' && self !== window) self.queueMicrotask = microtask; } catch (error) {}
  }

  /* Promise.allSettled / Promise.any */
  if (typeof Promise !== 'undefined') {
    if (!Promise.allSettled) {
      Promise.allSettled = function (list) {
        return Promise.all(
          Array.prototype.map.call(list, function (item) {
            return Promise.resolve(item).then(
              function (value) { return { status: 'fulfilled', value: value }; },
              function (reason) { return { status: 'rejected', reason: reason }; }
            );
          })
        );
      };
    }
    if (!Promise.any) {
      Promise.any = function (list) {
        return new Promise(function (resolve, reject) {
          var errors = [];
          var items = Array.prototype.slice.call(list);
          var remaining = items.length;
          if (remaining === 0) reject(new Error('All promises were rejected'));
          var countdown = remaining;
          items.forEach(function (item, index) {
            Promise.resolve(item).then(resolve, function (reason) {
              errors[index] = reason;
              countdown -= 1;
              if (countdown === 0) reject(new Error('All promises were rejected'));
            });
          });
        });
      };
    }
  }

  /* String.prototype.replaceAll */
  if (!String.prototype.replaceAll) {
    String.prototype.replaceAll = function (search, replacement) {
      if (search instanceof RegExp) {
        if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
        return this.replace(search, replacement);
      }
      var text = String(this);
      var needle = String(search);
      if (needle === '') return text;
      return text.split(needle).join(String(replacement));
    };
  }

  /* String.prototype.at / Array.prototype.at */
  if (!String.prototype.at) {
    String.prototype.at = function (index) {
      var position = Math.trunc(index) || 0;
      if (position < 0) position += this.length;
      return position < 0 || position >= this.length ? undefined : this.charAt(position);
    };
  }
  if (!Array.prototype.at) {
    Array.prototype.at = function (index) {
      var position = Math.trunc(index) || 0;
      if (position < 0) position += this.length;
      return this[position];
    };
  }

  /* Array.prototype.findLast / findLastIndex */
  if (!Array.prototype.findLast) {
    Array.prototype.findLast = function (predicate, thisArg) {
      for (var index = this.length - 1; index >= 0; index -= 1) {
        if (predicate.call(thisArg, this[index], index, this)) return this[index];
      }
      return undefined;
    };
  }
  if (!Array.prototype.findLastIndex) {
    Array.prototype.findLastIndex = function (predicate, thisArg) {
      for (var index = this.length - 1; index >= 0; index -= 1) {
        if (predicate.call(thisArg, this[index], index, this)) return index;
      }
      return -1;
    };
  }

  /* Object.fromEntries / Object.hasOwn */
  if (!Object.fromEntries) {
    Object.fromEntries = function (entries) {
      var result = {};
      Array.prototype.forEach.call(entries, function (entry) {
        result[entry[0]] = entry[1];
      });
      return result;
    };
  }
  if (!Object.hasOwn) {
    Object.hasOwn = function (object, key) {
      return Object.prototype.hasOwnProperty.call(object, key);
    };
  }

  /* structuredClone (przybliżenie — wystarcza dla danych JSON) */
  if (typeof window.structuredClone !== 'function') {
    var clone = function (value) {
      try {
        return JSON.parse(JSON.stringify(value));
      } catch (error) {
        return value;
      }
    };
    window.structuredClone = clone;
    try { if (typeof globalThis !== 'undefined' && globalThis !== window) globalThis.structuredClone = clone; } catch (error) {}
  }

  /* AbortController — używany przez fetch w niektórych ścieżkach */
  if (typeof window.AbortController === 'undefined') {
    window.AbortController = function () {
      this.signal = { aborted: false, addEventListener: function () {}, removeEventListener: function () {} };
      this.abort = function () { this.signal.aborted = true; };
    };
  }
})();
