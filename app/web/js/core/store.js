// Client-side settings cache and persistent storage manager.
window.FOSS = window.FOSS || {};

(function () {
  var cache = {};
  var listeners = {};

  try {
    var stored = localStorage.getItem("foss_settings");
    if (stored) {
      var parsed = JSON.parse(stored);
      if (parsed && typeof parsed === "object") {
        cache = parsed;
      }
    }
  } catch (e) {
    cache = {};
  }

  function persistCache() {
    try {
      localStorage.setItem("foss_settings", JSON.stringify(cache));
    } catch (e) {
      console.warn("settings persist failed", e);
    }
  }

  function loadAll() {
    return window.FOSS.api("get_settings_all", {}).then(function (res) {
      if (res && res.ok && res.settings) {
        cache = Object.assign({}, cache, res.settings);
        persistCache();
      }
      return cache;
    });
  }

  function get(key, defaultValue) {
    if (cache[key] !== undefined) {
      return cache[key];
    }
    return defaultValue;
  }

  function set(key, value) {
    cache[key] = value;
    persistCache();
    window.FOSS.api("set_setting", { key: key, value: value });
    if (listeners[key]) {
      listeners[key].forEach(function (cb) {
        cb(value);
      });
    }
  }

  function isFavorite(toolId) {
    var favs = get("favorites", []);
    return Array.isArray(favs) && favs.indexOf(toolId) !== -1;
  }

  function toggleFavorite(toolId) {
    var current = get("favorites", []);
    var favs = Array.isArray(current) ? current.slice() : [];
    var idx = favs.indexOf(toolId);
    if (idx === -1) {
      favs.push(toolId);
    } else {
      favs.splice(idx, 1);
    }
    set("favorites", favs);
    window.dispatchEvent(new CustomEvent("foss:favorites-changed", {
      detail: { favorites: favs, toolId: toolId }
    }));
    return idx === -1;
  }

  function subscribe(key, callback) {
    listeners[key] = listeners[key] || [];
    listeners[key].push(callback);
  }

  window.FOSS.store = {
    loadAll: loadAll,
    get: get,
    set: set,
    isFavorite: isFavorite,
    toggleFavorite: toggleFavorite,
    subscribe: subscribe
  };
})();
