/*
 * PureVideo — polifille dla starszych WebView (ES5, bez nowoczesnej składni).
 *
 * Ładowane zawsze jako pierwszy plik. Każda poprawka sprawdza, czy funkcja
 * już istnieje — w nowoczesnych przeglądarkach plik nic nie zmienia.
 *
 * Pokrywa API używane przez bundle i nasze moduły:
 *   Promise.allSettled / Promise.any, String.prototype.replaceAll / at,
 *   Array.prototype.at / findLast / findLastIndex, Object.fromEntries / hasOwn,
 *   queueMicrotask, globalThis, structuredClone,
 *   Promise.prototype.finally, String.padStart/padEnd/trimStart/trimEnd,
 *   Array.prototype.includes/flat/flatMap, Object.entries/values,
 *   ResizeObserver, IntersectionObserver, AbortSignal, Element.scrollTo.
 *
 * Próg docelowy: WebView Chromium 58+ (Android TV 8.0, np. Sony Bravia XG80).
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
  /* ------------------------------------------------------------------ *
   * Chromium 58+ — API, których brakuje w WebView z Android TV 8.0
   * ------------------------------------------------------------------ */

  /* Promise.prototype.finally (Chrome 63) */
  if (typeof Promise !== 'undefined' && typeof Promise.prototype.finally !== 'function') {
    Promise.prototype.finally = function (callback) {
      var promise = this.constructor || Promise;
      return this.then(function (value) {
        return promise.resolve(callback()).then(function () { return value; });
      }, function (reason) {
        return promise.resolve(callback()).then(function () { throw reason; });
      });
    };
  }

  /* String.prototype.padStart / padEnd (Chrome 57) */
  if (typeof String.prototype.padStart !== 'function') {
    String.prototype.padStart = function (length, fill) {
      var text = String(this);
      var pad = fill === undefined ? ' ' : String(fill);
      if (text.length >= length || pad === '') return text;
      var missing = length - text.length;
      var repeated = '';
      while (repeated.length < missing) repeated += pad;
      return repeated.slice(0, missing) + text;
    };
  }
  if (typeof String.prototype.padEnd !== 'function') {
    String.prototype.padEnd = function (length, fill) {
      var text = String(this);
      var pad = fill === undefined ? ' ' : String(fill);
      if (text.length >= length || pad === '') return text;
      var missing = length - text.length;
      var repeated = '';
      while (repeated.length < missing) repeated += pad;
      return text + repeated.slice(0, missing);
    };
  }
  if (typeof String.prototype.trimStart !== 'function') {
    String.prototype.trimStart = function () { return String(this).replace(/^\s+/, ''); };
  }
  if (typeof String.prototype.trimEnd !== 'function') {
    String.prototype.trimEnd = function () { return String(this).replace(/\s+$/, ''); };
  }

  /* Array.prototype.includes / flat / flatMap (Chrome 47 / 69 / 69) */
  if (typeof Array.prototype.includes !== 'function') {
    Array.prototype.includes = function (value, from) {
      var start = from === undefined ? 0 : Number(from);
      if (start < 0) start = Math.max(this.length + start, 0);
      for (var i = start; i < this.length; i += 1) {
        if (this[i] === value || (value !== value && this[i] !== this[i])) return true;
      }
      return false;
    };
  }
  if (typeof Array.prototype.flat !== 'function') {
    var flatten = function (list, depth) {
      var output = [];
      for (var i = 0; i < list.length; i += 1) {
        if (Object.prototype.hasOwnProperty.call(list, i)) {
          var item = list[i];
          if (Array.isArray(item) && depth > 0) {
            output = output.concat(flatten(item, depth - 1));
          } else {
            output.push(item);
          }
        }
      }
      return output;
    };
    Array.prototype.flat = function (depth) {
      return flatten(this, depth === undefined ? 1 : Number(depth));
    };
    Array.prototype.flatMap = function (mapper, thisArg) {
      return flatten(Array.prototype.map.call(this, mapper, thisArg), 1);
    };
  }

  /* Object.entries / Object.values (Chrome 54) */
  if (typeof Object.entries !== 'function') {
    Object.entries = function (object) {
      var keys = Object.keys(Object(object));
      var result = [];
      for (var i = 0; i < keys.length; i += 1) result.push([keys[i], object[keys[i]]]);
      return result;
    };
  }
  if (typeof Object.values !== 'function') {
    Object.values = function (object) {
      var keys = Object.keys(Object(object));
      var result = [];
      for (var i = 0; i < keys.length; i += 1) result.push(object[keys[i]]);
      return result;
    };
  }

  /* Element.prototype.scrollTo z obiektem opcji (Chrome 61) */
  if (typeof Element !== 'undefined' && Element.prototype) {
    var nativeScrollTo = Element.prototype.scrollTo;
    Element.prototype.scrollTo = function (left, top) {
      if (left && typeof left === 'object') {
        var options = left;
        if (nativeScrollTo) return nativeScrollTo.call(this, options.left || 0, options.top || 0);
        this.scrollLeft = options.left || 0;
        this.scrollTop = options.top || 0;
        return undefined;
      }
      if (nativeScrollTo) return nativeScrollTo.call(this, left, top);
      this.scrollLeft = left || 0;
      this.scrollTop = top || 0;
      return undefined;
    };
    var nativeWindowScrollTo = window.scrollTo;
    if (typeof nativeWindowScrollTo === 'function') {
      window.scrollTo = function (x, y) {
        if (x && typeof x === 'object') return nativeWindowScrollTo.call(window, x.left || 0, x.top || 0);
        return nativeWindowScrollTo.call(window, x, y);
      };
    }
  }

  /* ResizeObserver (Chrome 64) — przybliżenie na bazie zdarzenia resize */
  if (typeof window.ResizeObserver === 'undefined') {
    var observers = [];
    var notify = function () {
      for (var i = 0; i < observers.length; i += 1) {
        var entry = observers[i];
        if (!entry.target || !entry.target.getBoundingClientRect) continue;
        var rect = entry.target.getBoundingClientRect();
        try {
          entry.callback([{ target: entry.target, contentRect: rect }], entry.instance);
        } catch (error) {
          setTimeout(function () { throw error; }, 0);
        }
      }
    };
    var ResizeObserverShim = function (callback) {
      this.callback = callback;
      this.entries = [];
      var self = this;
      observers.push({ instance: self, callback: callback, target: null });
      this._slot = observers[observers.length - 1];
    };
    ResizeObserverShim.prototype.observe = function (target) {
      this._slot.target = target;
      notify();
    };
    ResizeObserverShim.prototype.unobserve = function () {
      this._slot.target = null;
    };
    ResizeObserverShim.prototype.disconnect = function () {
      this._slot.target = null;
    };
    window.ResizeObserver = ResizeObserverShim;
    window.addEventListener('resize', notify);
  }

  /* IntersectionObserver (Chrome 51) — natychmiast „widoczne” */
  if (typeof window.IntersectionObserver === 'undefined') {
    window.IntersectionObserver = function (callback) {
      this.callback = callback;
    };
    window.IntersectionObserver.prototype.observe = function (target) {
      try {
        this.callback([{
          target: target,
          isIntersecting: true,
          intersectionRatio: 1,
          boundingClientRect: target.getBoundingClientRect ? target.getBoundingClientRect() : {}
        }], this);
      } catch (error) {
        setTimeout(function () { throw error; }, 0);
      }
    };
    window.IntersectionObserver.prototype.unobserve = function () {};
    window.IntersectionObserver.prototype.disconnect = function () {};
    window.IntersectionObserver.prototype.takeRecords = function () { return []; };
  }

  /* AbortSignal (Chrome 66) — potrzebne, bo hls.js robi `instanceof AbortSignal` */
  if (typeof window.AbortSignal === 'undefined') {
    var AbortSignalShim = function () {
      this.aborted = false;
      this.reason = undefined;
      this.onabort = null;
      this._listeners = [];
    };
    AbortSignalShim.prototype.addEventListener = function (type, listener) {
      if (type === 'abort') this._listeners.push(listener);
    };
    AbortSignalShim.prototype.removeEventListener = function (type, listener) {
      if (type !== 'abort') return;
      this._listeners = this._listeners.filter(function (item) { return item !== listener; });
    };
    AbortSignalShim.prototype.dispatchEvent = function () { return true; };
    AbortSignalShim.abort = function () {
      var signal = new AbortSignalShim();
      signal.aborted = true;
      return signal;
    };
    AbortSignalShim.timeout = function (ms) {
      var signal = new AbortSignalShim();
      setTimeout(function () {
        signal.aborted = true;
        signal.reason = new Error('AbortError');
        for (var i = 0; i < signal._listeners.length; i += 1) {
          try { signal._listeners[i].call(signal, { type: 'abort', target: signal }); } catch (error) {}
        }
        if (typeof signal.onabort === 'function') signal.onabort({ type: 'abort', target: signal });
      }, ms);
      return signal;
    };
    window.AbortSignal = AbortSignalShim;

    if (typeof window.AbortController !== 'undefined') {
      var NativeAbortController = window.AbortController;
      window.AbortController = function () {
        var controller = new NativeAbortController();
        if (!(controller.signal instanceof AbortSignalShim)) {
          controller.signal = new AbortSignalShim();
        }
        return controller;
      };
    }
  }
})();
