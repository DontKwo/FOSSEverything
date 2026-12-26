// Python bridge and background job runner.
window.FOSS = window.FOSS || {};

(function () {
  var readyPromise = null;
  var isReady = false;

  window.addEventListener("pywebviewready", function () {
    isReady = true;
  });

  function isDesktopWebviewHost() {
    if (window.pywebview) return true;
    if (window.chrome && window.chrome.webview) return true;
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pywebview) return true;
    if (window.location && window.location.search && window.location.search.indexOf("desktop=1") !== -1) return true;
    return false;
  }

  function isApiReady() {
    if (isReady) return true;
    if (window.pywebview && window.pywebview.api) {
      if (typeof window.pywebview.api.ping === "function" || Object.keys(window.pywebview.api).length > 0) {
        return true;
      }
    }
    return false;
  }

  function waitForReady() {
    if (isApiReady()) {
      return Promise.resolve();
    }
    if (!readyPromise) {
      readyPromise = new Promise(function (resolve) {
        var checkInterval = null;
        var completeAt = 0;
        var onReady = function () {
          isReady = true;
          if (checkInterval) clearInterval(checkInterval);
          resolve();
        };
        window.addEventListener("pywebviewready", onReady, { once: true });
        checkInterval = setInterval(function () {
          if (isApiReady()) {
            clearInterval(checkInterval);
            resolve();
            return;
          }
          if (isDesktopWebviewHost()) {
            return;
          }
          if (document.readyState === "complete" && window.FOSS.offlineBridge) {
            if (!completeAt) completeAt = Date.now();
            var isFilePage = window.location && window.location.protocol === "file:" && !navigator.webdriver;
            var graceMs = isFilePage ? 300 : 0;
            if (Date.now() - completeAt >= graceMs) {
              clearInterval(checkInterval);
              resolve();
            }
          }
        }, 50);
      });
    }
    return readyPromise;
  }

  function resolveMethod(name) {
    return waitForReady().then(function () {
      if (window.pywebview && window.pywebview.api && typeof window.pywebview.api[name] === "function") {
        return window.pywebview.api[name];
      }
      if (window.FOSS.offlineBridge) {
        return function (params) {
          return window.FOSS.offlineBridge.call(name, params);
        };
      }
      return new Promise(function (resolve, reject) {
        var elapsed = 0;
        var timer = setInterval(function () {
          if (window.pywebview && window.pywebview.api && typeof window.pywebview.api[name] === "function") {
            clearInterval(timer);
            resolve(window.pywebview.api[name]);
            return;
          }
          elapsed += 40;
          if (elapsed >= 10000) {
            clearInterval(timer);
            reject(new Error("API method not available: " + name));
          }
        }, 40);
      });
    });
  }

  function api(name, params, options) {
    var p = params || {};
    var opts = options || {};
    return resolveMethod(name).then(function (fn) {
      return fn(p).then(function (res) {
        if (res && res.ok === false && res.error && !opts.silent) {
          if (window.FOSS.toast) window.FOSS.toast.show(res.error, "error");
        }
        return res;
      });
    }).catch(function (exc) {
      var msg = exc && exc.message ? exc.message : String(exc);
      if (!opts.silent && window.FOSS.toast) window.FOSS.toast.show(msg, "error");
      return { ok: false, error: msg };
    });
  }

  function job(method, params, options) {
    var opts = options || {};
    var onProgress = opts.onProgress || function () {};
    var pollInterval = null;
    var cancelFn = null;

    var jobPromise = new Promise(function (resolve) {
      var settled = false;
      function finish(payload) {
        if (settled) return;
        settled = true;
        if (pollInterval) {
          clearInterval(pollInterval);
          pollInterval = null;
        }
        resolve(payload);
      }

      api("job_start", { method: method, params: params || {} }).then(function (startRes) {
        if (!startRes.ok) {
          finish(startRes);
          return;
        }
        var jobId = startRes.id;
        cancelFn = function () {
          if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
          }
          return api("job_cancel", { id: jobId }).then(function (cRes) {
            finish({ ok: false, cancelled: true, error: "Cancelled" });
            return cRes;
          });
        };
        if (typeof opts.onStart === "function") {
          opts.onStart({ jobId: jobId, cancel: cancelFn });
        }

        function check() {
          if (settled) return;
          api("job_poll", { id: jobId }, { silent: true }).then(function (pollRes) {
            if (!pollRes.ok) {
              finish(pollRes);
              return;
            }
            var rawProg = typeof pollRes.progress === "number" ? pollRes.progress : 0;
            var pct = rawProg;
            if (rawProg > 0 && rawProg <= 1.0) {
              pct = Math.round(rawProg * 100);
            }
            onProgress(pct, pollRes.message || "");

            if (pollRes.state === "done") {
              finish(pollRes.result || { ok: true });
            } else if (pollRes.state === "failed") {
              finish({ ok: false, error: pollRes.error || pollRes.message });
            } else if (pollRes.state === "cancelled") {
              finish({ ok: false, cancelled: true, error: "Cancelled" });
            }
          }).catch(function (err) {
            finish({ ok: false, error: String(err) });
          });
        }

        pollInterval = setInterval(check, 250);
      });
    });

    jobPromise.cancel = function () {
      if (cancelFn) return cancelFn();
      return Promise.resolve({ ok: true });
    };

    return jobPromise;
  }

  window.FOSS.api = api;
  window.FOSS.job = job;
})();
